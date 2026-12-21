import type { AiApiConfig, ExamItem } from '@/types/models';
import { isVisionUnsupportedError, requestAiJsonCompletion, type AiChatMessage } from '@/services/aiMemoService';
import { extractDataUrlOcrTextForAi, extractImageOcrTextForAi, readPdfPagesForAi, renderImageFileToDataUrlForAi } from '@/utils/pdfScheduleParser';
import { cleanImportedExamTitle } from '@/utils/scheduleImportLabels';

type ExamDraft = Omit<ExamItem, 'id' | 'autoReminderMinutes'>;
const datePattern = /(?:20\d{2})\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}(?:日)?/;
const timePattern = /\b\d{1,2}:\d{2}\b/g;
const clean = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value).normalize('NFKC').trim() : '';

export function validExam(exam: ExamDraft): boolean {
  const date = new Date(exam.date + 'T00:00:00Z');
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  return Boolean(exam.title.trim() && /^\d{4}-\d\d-\d\d$/.test(exam.date) &&
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === exam.date &&
    clock.test(exam.startTime) && clock.test(exam.endTime) && exam.startTime < exam.endTime);
}

function draft(title: string, date: string, times: string[], location: string, seatNumber = ''): ExamDraft {
  const dateMatch = date.match(/(20\d{2})\D+(\d{1,2})\D+(\d{1,2})/);
  const normalizedDate = dateMatch
    ? `${dateMatch[1]}-${dateMatch[2].padStart(2, '0')}-${dateMatch[3].padStart(2, '0')}`
    : (date.match(/\d+/g) ?? []).slice(0, 3).map(n => n.padStart(2, '0')).join('-');
  return {
    title: cleanImportedExamTitle(title), date: normalizedDate,
    startTime: (times[0] ?? '').padStart(times[0] ? 5 : 0, '0'),
    endTime: (times[1] ?? '').padStart(times[1] ? 5 : 0, '0'),
    location: location.trim(), seatNumber: seatNumber.trim(),
  };
}

export const examKey = (exam: ExamDraft) =>
  [exam.title.normalize('NFKC').trim(), exam.date, exam.startTime].join('|');

function unique(exams: ExamDraft[]) {
  return [...new Map(exams.map(exam => [examKey(exam), exam])).values()];
}

const courseHeader = /^(?:考试科目|考试课程(?:名称)?|考试名称|科目(?:名称)?|课程|课程名称|课程名|课程\/环节)$/;
const htmlRows = (source: string) => Array.from(
  new DOMParser().parseFromString(source, 'text/html').querySelectorAll('tr, [role=row], .el-table__row'),
  row => Array.from(row.querySelectorAll(':scope > td, :scope > th, :scope > [role=cell], :scope > [role=gridcell], :scope > [role=columnheader]'),
    cell => clean(cell.textContent))
);

function timelineExams(source: string): ExamDraft[] {
  if (!source.includes('timeline-item')) return [];
  const doc = new DOMParser().parseFromString(source, 'text/html');
  return Array.from(doc.querySelectorAll('.timeline-item')).flatMap(item => {
    const title = clean(item.querySelector('.widget-title')?.textContent)
      .replace(/^\(\s*[A-Z0-9-]+\s*\)\s*/i, '');
    const details = item.querySelector('.widget-main');
    if (!title || !details) return [];
    const lines = details.innerHTML.split(/<br\s*\/?\s*>/i).map(html =>
      clean(new DOMParser().parseFromString(html, 'text/html').body.textContent)
        .replace(/\s+/g, ' '));
    const timing = lines.find(line => /^考试时间\s*:/.test(line));
    const date = timing?.match(datePattern)?.[0];
    if (!date || !timing) return [];
    const field = (label: string) => lines.find(line => line.startsWith(label + ':'))?.slice(label.length + 1).trim();
    return [draft(title, date, timing.match(timePattern) ?? [], field('地点') ?? '', field('座位号'))];
  });
}

export function compactExamSource(source: string) {
  if (!/<\w[\s\S]*>/i.test(source)) return source;
  const exams = timelineExams(source);
  if (exams.length) return JSON.stringify({ exams });
  const rows = htmlRows(source).filter(row => row.length);
  return rows.length ? rows.map(row => row.join(' | ')).join('\n') : (new DOMParser().parseFromString(source, 'text/html').body.textContent ?? '');
}

export function parseExamSource(source: string): ExamDraft[] {
  const cards = timelineExams(source);
  if (cards.length) return unique(cards);
  const rows: string[][] = /<\w[\s\S]*>/i.test(source)
    ? htmlRows(source)
    : source.split(/\r?\n/).map(line => clean(line).split(/\t|[,，|]/).map(clean));
  let columns: string[] = [];
  const exams: ExamDraft[] = [];
  for (const row of rows) {
    const normalizedHeaders = row.map(cell => cell.replace(/排序$/, '').trim());
    const titleColumn = normalizedHeaders.findIndex(cell => courseHeader.test(cell));
    if (titleColumn >= 0 && normalizedHeaders.some(cell => /时间|日期/.test(cell))) {
      columns = normalizedHeaders;
      continue;
    }
    const text = row.join(' ');
    const date = text.match(datePattern)?.[0];
    const times = text.match(timePattern) ?? [];
    if (!date || !times.length) continue;
    const field = (label: RegExp) => row[columns.findIndex(cell => label.test(cell))] ?? '';
    const prefix = text.slice(0, text.indexOf(date)).replace(/^\d+[.、\s]+/, '').trim();
    const suffix = text.slice(text.lastIndexOf(times.at(-1)!) + times.at(-1)!.length)
      .replace(/^\s*[)）\]；;、-]*/, '').trim();
    const title = field(courseHeader) || prefix;
    if (!title || /^(?:第\s*)?\d+\s*周(?:\s*考试时间)?[:：]?\s*$/.test(title)) continue;
    exams.push(draft(title, date, times,
      field(/^(?:考场|考试地点|考场地点|考试考场|地点|教室|教室名称|考场名称)(?:[(（].*[)）])?$/) || (columns.length ? '' : suffix.replace(/\s*座位(?:号)?\s*[:：]?.*$/, '')),
      field(/座位/) || suffix.match(/座位(?:号)?\s*[:：]?\s*(\w+)/)?.[1]));
  }
  return unique(exams);
}

function sameExamSlot(a: ExamDraft, b: ExamDraft): boolean {
  if (examKey(a) === examKey(b)) return true;
  if (a.date !== b.date || a.startTime !== b.startTime) return false;
  const ta = a.title.normalize('NFKC').trim().toLowerCase();
  const tb = b.title.normalize('NFKC').trim().toLowerCase();
  return Boolean(ta && tb && (ta.includes(tb) || tb.includes(ta)));
}

export async function recognizeExams(input: { text?: string; image?: string }, config: AiApiConfig) {
  const raw = input.text ?? '';
  const local = raw ? parseExamSource(raw).filter(validExam) : [];
  const text = compactExamSource(raw);
  const systemPrompt = '提取明确的考试安排，按行核对整页。只返回 JSON 对象 {"exams":[{"title":"","date":"YYYY-MM-DD","startTime":"HH:mm","endTime":"HH:mm","location":"","seatNumber":""}]}。考试名称请去除前置课程编号（如 (0101)）以及末尾无意义的序号或标记符号（如（1）、(2)、_01、*），保持科目名简洁。缺失字段留空，不猜测日期、时间、考场或座号。过滤与考试无关的内容，每场独立一条。';
  const sendVisionOrText = async (): Promise<{ json: unknown; truncated: boolean; ocrFallbackWarning?: string }> => {
    const useImage = Boolean(input.image && !local.length);
    const messages: AiChatMessage[] = [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: useImage
          ? [{ type: 'text', text: '识别图中的考试安排。' }, { type: 'image_url', image_url: { url: input.image!, detail: 'high' } }]
          : text.slice(0, 42000),
      },
    ];
    try {
      const res = await requestAiJsonCompletion(config, messages, { temperature: 0.1 });
      return { json: res.json, truncated: res.truncated };
    } catch (err) {
      if (!useImage || !input.image || !isVisionUnsupportedError(err)) {
        throw err;
      }
      const ocrText = await extractDataUrlOcrTextForAi(input.image);
      if (!ocrText.trim()) {
        throw new Error('当前模型不支持视觉识图，且本地 OCR 未提取到有效文字');
      }
      const res = await requestAiJsonCompletion(config, [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: ocrText.slice(0, 42000) },
      ], { temperature: 0.1 });
      return {
        json: res.json,
        truncated: res.truncated,
        ocrFallbackWarning: `模型「${config.model}」不支持直接看图，已改用本地 OCR 提取文字并由 AI 整理。`,
      };
    }
  };
  const { json, truncated, ocrFallbackWarning } = await sendVisionOrText();
  const list = (json as { exams?: unknown } | null)?.exams;
  const exams = Array.isArray(list) ? list.flatMap(row => {
    const title = clean(row?.title);
    return title ? [draft(title, clean(row.date), [clean(row.startTime), clean(row.endTime)], clean(row.location), clean(row.seatNumber))] : [];
  }) : [];
  const remaining = new Set(local);
  let repaired = 0;
  const merged = unique(exams).map(candidate => {
    const matches = [...remaining].filter(row => sameExamSlot(candidate, row));
    const exact = matches.find(row => examKey(row) === examKey(candidate));
    // Only restore missing keys when the source identifies one exam unambiguously.
    if (!matches.length && (!candidate.date || !candidate.startTime)) {
      matches.push(...local.filter(row =>
        row.title.normalize('NFKC') === candidate.title.normalize('NFKC') &&
        (!candidate.date || row.date === candidate.date) &&
        (!candidate.startTime || row.startTime === candidate.startTime)));
    }
    const source = exact ?? (matches.length === 1 ? matches[0] : undefined);
    if (!source) return candidate;
    remaining.delete(source);
    const result = {
      ...candidate,
      date: source.date,
      startTime: source.startTime,
      endTime: validExam(candidate) ? candidate.endTime : source.endTime,
      location: candidate.location || source.location,
      seatNumber: candidate.seatNumber || source.seatNumber,
    };
    if (result.date !== candidate.date || result.startTime !== candidate.startTime ||
        result.endTime !== candidate.endTime || result.location !== candidate.location ||
        result.seatNumber !== candidate.seatNumber) repaired++;
    return result;
  });
  const unrecovered = [...remaining];
  return {
    exams: unique([...merged, ...unrecovered]),
    warning: [
      ocrFallbackWarning ?? '',
      repaired ? `已从原文补全 ${repaired} 场考试的缺失信息。` : '',
      truncated || text.length > 42000 ? 'AI 输入或输出已截断，请核对是否漏项。' : '',
      unrecovered.length ? `已保留本地提取的 ${unrecovered.length} 场考试，请核对预览。` : '',
    ].filter(Boolean).join(' '),
  };
}

export async function recognizeExamFile(file: File, config?: AiApiConfig) {
  const exams: ExamDraft[] = [];
  const warnings: string[] = [];
  const parse = async (text: string, image?: string) => {
    if (!config) { exams.push(...parseExamSource(text)); return; }
    const result = await recognizeExams({ text, image }, config);
    exams.push(...result.exams);
    if (result.warning) warnings.push(result.warning);
  };
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
    for await (const page of readPdfPagesForAi(file)) {
      try {
        const text = page.text;
        if (config && !parseExamSource(text).length && !text.match(datePattern)) {
          await parse(text, await page.renderImage());
        } else if (!config && !parseExamSource(text).length) {
          const image = await page.renderImage();
          const imageFile = image ? new File([await (await fetch(image)).blob()], 'page.jpg', { type: 'image/jpeg' }) : undefined;
          await parse(imageFile ? await extractImageOcrTextForAi(imageFile) : text);
        } else await parse(text);
      } catch (error) {
        warnings.push(`第 ${page.pageNo} 页识别失败：${error instanceof Error ? error.message : String(error)}`);
      }
    }
  } else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(file.name)) {
    if (config) await parse('', await renderImageFileToDataUrlForAi(file));
    else await parse(await extractImageOcrTextForAi(file));
  } else await parse(await file.text());
  return { exams: unique(exams), warning: warnings.join(' ') };
}
