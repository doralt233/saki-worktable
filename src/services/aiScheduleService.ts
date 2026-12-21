import { cleanImportedCourseName, cleanImportedTeacherName } from '@/utils/scheduleImportLabels';
import type { AiApiConfig, TimeSlot } from '@/types/models';
import {
  isVisionUnsupportedError,
  requestAiJsonCompletion,
  type AiChatMessage,
  type AiMessageContentPart,
} from '@/services/aiMemoService';
import {
  extractDataUrlOcrTextForAi,
  extractImageOcrTextForAi,
  parseSchedulePdfFile,
  renderImageFileToDataUrlForAi,
  renderWeekImageRegionsForAi,
  readPdfPagesForAi,
} from '@/utils/pdfScheduleParser';
import {
  normalizeEntriesToModels,
  parseSlotExpression,
  parseScheduleHtml,
  parseWeekExpression,
  type ExtractedPayload,
  type ParsedCourseEntry,
  type ParseResult,
} from '@/utils/scheduleParser';
import { formatWeeksSummary } from '@/utils/scheduleResolver';

export function compactScheduleSourceForAi(raw: string, maxChars = 42000): string {
  const input = (raw || '').trim();
  if (!input) return '';

  // If HTML, strip scripts/styles/svg/comments and focus on <table> content when large
  let cleaned = input
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');

  if (/<table\b/i.test(cleaned)) {
    const doc = new DOMParser().parseFromString(cleaned, 'text/html');
    const topTables = Array.from(doc.body.querySelectorAll('table')).filter(
      (t) => !t.parentElement?.closest('table')
    );
    const container =
      topTables.length > 0 &&
      topTables.reduce((sum, t) => sum + t.outerHTML.length, 0) >= 120
        ? (() => {
            const box = doc.createElement('div');
            for (const table of topTables) {
              box.appendChild(table.cloneNode(true));
            }
            return box;
          })()
        : doc.body;
    for (const element of container.querySelectorAll('*')) {
      for (const attribute of Array.from(element.attributes)) {
        if (!['rowspan', 'colspan', 'title'].includes(attribute.name)) {
          element.removeAttribute(attribute.name);
        }
      }
    }
    cleaned = container.innerHTML
      .replace(/&nbsp;/g, ' ')
      .replace(/>\s+</g, '><')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  } else {
    cleaned = cleaned
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return cleaned.length > maxChars ? cleaned.slice(0, maxChars) : cleaned;
}

const DAY_NAME_MAP: Record<string, number> = {
  一: 1,
  mon: 1,
  monday: 1,
  二: 2,
  tue: 2,
  tuesday: 2,
  三: 3,
  wed: 3,
  wednesday: 3,
  四: 4,
  thu: 4,
  thursday: 4,
  五: 5,
  fri: 5,
  friday: 5,
  六: 6,
  sat: 6,
  saturday: 6,
  日: 7,
  天: 7,
  sun: 7,
  sunday: 7,
};

function normalizeDayOfWeek(val: unknown): number {
  const num = Number(val);
  if (Number.isInteger(num) && num >= 1 && num <= 7) {
    return num;
  }
  const s = String(val || '')
    .trim()
    .toLowerCase()
    .replace(/^(?:星期|周|礼拜)/, '');
  if (s in DAY_NAME_MAP) return DAY_NAME_MAP[s];
  if (/^[1-7]$/.test(s)) return Number(s);
  return 1;
}

function normalizeWeeksArray(
  weeksVal: unknown,
  weekTextVal: unknown,
  maxWeeks: number
): number[] {
  if (Array.isArray(weeksVal)) {
    const nums = Array.from(
      new Set(
        weeksVal
          .map((v) => Math.round(Number(v)))
          .filter((n) => Number.isFinite(n) && n >= 1 && n <= maxWeeks)
      )
    ).sort((a, b) => a - b);
    if (nums.length > 0) return nums;
  }
  if (typeof weeksVal === 'string' && weeksVal.trim()) {
    return parseWeekExpression(weeksVal, maxWeeks);
  }
  if (typeof weekTextVal === 'string' && weekTextVal.trim()) {
    return parseWeekExpression(weekTextVal, maxWeeks);
  }
  return Array.from({ length: 16 }, (_, i) => i + 1);
}

function buildScheduleSystemPrompt(maxWeeks: number): string {
  return [
    '你是“小祥工作表”的课表结构化提取专家。请把用户提供的课表（纯文本、HTML、JSON、OCR 识别稿或课表截图）精确提取为标准 JSON。',
    '严格只输出纯 JSON（不要输出解释、思考或多余文字，字符串内如需引号请使用中文引号“”避免破坏 JSON），格式如下：',
    '{"courses":[{"name":"课程名","teacher":"教师名或待定","location":"教室地点或待定教室","dayOfWeek":1,"startSlot":1,"endSlot":2,"weeks":[1,2,3],"weekText":"1-16周"}],"timeSlots":[{"index":1,"label":"第1节","start":"08:00","end":"08:45","period":"morning"}]}',
    '提取规则：',
    `1. dayOfWeek 为 1~7 的整数（1=周一 ... 7=周日）；weeks 为 1~${maxWeeks} 的有序周次整数数组（如单周/双周/跳周务必准确展开）。`,
    '2. startSlot 与 endSlot 为节次序号：常规课次 1~24，若课表包含“早读”等前置时段可用 index 0。',
    '3. 若同一门课在不同周次/教室/时间有多次排课，必须拆为多条独立的 course 记录，确保无遗漏。',
    '4. 若原文中未出现具体作息时间表，timeSlots 可返回空数组 []。',
    '5. 逐行逐列核查每个非空课程格，尤其是周末、最下面的节次和同一格内并排的多个教学班。',
    '6. 名称清洗：课程名去掉末尾无意义的序号、下划线编号、星号标记（如（1）、(2)、_01、*、★）及中文课名末尾单独的 A/B 分级字母（保留 C语言、法学（双语）等有区分度的名称）；教师姓名去掉末尾或中间的 *、＊、★、☆ 等标记符号，多位教师用空格或顿号分隔。',
  ].join('\n');
}

export function parseScheduleJsonFromAi(
  rawJson: unknown,
  totalWeeks = 25,
  strategyUsed: 'ai' | 'ai_vision' = 'ai',
  extraWarnings: string[] = []
): ParseResult {
  const maxWeeks = Math.max(18, Math.min(30, totalWeeks || 25));
  const rawList: Array<Record<string, unknown>> = Array.isArray(rawJson)
    ? rawJson
    : rawJson &&
        typeof rawJson === 'object' &&
        Array.isArray((rawJson as { courses?: unknown }).courses)
      ? ((rawJson as { courses: Array<Record<string, unknown>> }).courses)
      : rawJson &&
          typeof rawJson === 'object' &&
          Array.isArray((rawJson as { items?: unknown }).items)
        ? ((rawJson as { items: Array<Record<string, unknown>> }).items)
        : [];

  const entries: ParsedCourseEntry[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rawName = String(item.name || item.courseName || item.title || '').trim();
    const name = cleanImportedCourseName(rawName);
    if (!name) continue;

    const dayOfWeek = normalizeDayOfWeek(item.dayOfWeek ?? item.weekday ?? item.day);
    let startSlot = Number(item.startSlot ?? item.start);
    let endSlot = Number(item.endSlot ?? item.end ?? startSlot);
    if (!Number.isFinite(startSlot) || !Number.isFinite(endSlot)) {
      const slotExpr = String(item.slotExpr || item.slots || item.period || '');
      const parsedSlot = parseSlotExpression(slotExpr, 1, 2);
      startSlot = parsedSlot.startSlot;
      endSlot = parsedSlot.endSlot;
    }
    startSlot = Math.max(0, Math.min(24, Math.round(startSlot)));
    endSlot = Math.max(0, Math.min(24, Math.round(endSlot)));
    if (startSlot > endSlot) {
      [startSlot, endSlot] = [endSlot, startSlot];
    }

    const weeks = normalizeWeeksArray(item.weeks, item.weekText, maxWeeks);
    const rawWeekText =
      typeof item.weekText === 'string' && item.weekText.trim()
        ? item.weekText.trim()
        : formatWeeksSummary(weeks);

    entries.push({
      name,
      teacher: cleanImportedTeacherName(String(item.teacher || '')) || '待定',
      location: String(item.location || item.classroom || '').trim() || '待定教室',
      dayOfWeek,
      startSlot,
      endSlot,
      weeks,
      rawWeekText,
    });
  }

  let extractedTimeSlots: TimeSlot[] | undefined;
  if (
    rawJson &&
    typeof rawJson === 'object' &&
    Array.isArray((rawJson as { timeSlots?: unknown }).timeSlots)
  ) {
    const rawSlots = (rawJson as { timeSlots: Array<Record<string, unknown>> }).timeSlots;
    const normalizedSlots: TimeSlot[] = [];
    for (const s of rawSlots) {
      if (!s || typeof s !== 'object') continue;
      const index = Math.round(Number(s.index));
      if (!Number.isFinite(index) || index < -3 || index > 24) continue;
      const start = String(s.start || '').trim();
      const end = String(s.end || '').trim();
      const label = String(s.label || '').trim() || undefined;
      const startHour = start ? Number(start.split(':')[0]) : 9;
      const periodRaw = String(s.period || '');
      const period: TimeSlot['period'] =
        periodRaw === 'morning' || periodRaw === 'afternoon' || periodRaw === 'evening'
          ? periodRaw
          : startHour < 12
            ? 'morning'
            : startHour < 18
              ? 'afternoon'
              : 'evening';
      if (!normalizedSlots.some((existing) => existing.index === index)) {
        normalizedSlots.push({
          index,
          start,
          end,
          period,
          ...(label ? { label } : {}),
        });
      }
    }
    if (normalizedSlots.length > 0) {
      extractedTimeSlots = normalizedSlots.sort((a, b) => a.index - b.index);
    }
  }

  if (entries.length === 0) {
    return {
      courses: [],
      schedules: [],
      entries: [],
      warnings: [
        ...extraWarnings,
        'AI 未从该内容中提取出有效课程记录，可尝试补充更清晰的课表文字或截图。',
      ],
      strategyUsed: 'empty',
    };
  }

  const warnings = [
    `AI 已识别提取 ${entries.length} 条排课记录，请在下方核对课程名、教师、节次与周次。`,
    ...extraWarnings,
  ];
  return normalizeEntriesToModels(
    entries,
    warnings,
    strategyUsed,
    extractedTimeSlots
  );
}

// Keep the webpage's explicit week/room splits even when AI collapses them.
function reconcileTable(local: ParseResult, ai: ParseResult): ParseResult {
  const key = (e: ParsedCourseEntry) => [
    cleanImportedCourseName(e.name.normalize('NFKC')).replace(/\s/g, ''),
    e.dayOfWeek, e.startSlot, e.endSlot,
  ].join('|');
  const missing = (value: string) => !value || /^(待定(教室)?|未知(教师)?|未指定|暂无)$/.test(value.trim());
  const rows = local.entries.map(e => ({ ...e }));
  const added: ParsedCourseEntry[] = [];
  const matched = new Set<ParsedCourseEntry>();
  let conflicts = 0;
  for (const candidate of ai.entries) {
    const matches = rows.filter(row => key(row) === key(candidate) &&
      row.weeks.some(w => candidate.weeks.includes(w)));
    if (!matches.length) {
      added.push(candidate);
      continue;
    }
    for (const row of matches) matched.add(row);
    if (matches.length !== 1 || matches[0].weeks.join() !== candidate.weeks.join()) {
      conflicts++;
      continue;
    }
    const row = matches[0];
    for (const field of ['teacher', 'location'] as const) {
      if (missing(row[field]) && !missing(candidate[field])) row[field] = candidate[field];
    }
  }
  const warnings = [...ai.warnings, ...local.warnings];
  const recovered = rows.length - matched.size;
  if (recovered) warnings.unshift(`AI 漏识别了 ${recovered} 条排课，已从网页补回，请核对预览。`);
  if (conflicts) warnings.push('部分周次与网页不一致，已保留网页中的分周安排，请核对。');
  if (added.length) warnings.push(`AI 另识别出 ${added.length} 条网页解析未匹配的排课，请核对是否重复。`);
  const slots = new Map([...ai.extractedTimeSlots ?? [], ...local.extractedTimeSlots ?? []]
    .map(slot => [slot.index, slot]));
  return normalizeEntriesToModels([...rows, ...added], warnings, ai.strategyUsed,
    slots.size ? [...slots.values()].sort((a,b) => a.index - b.index) : undefined);
}

export async function parseScheduleTextWithAi(
  rawText: string,
  options: {
    aiConfig: AiApiConfig;
    totalWeeks?: number;
    onProgress?: (msg: string) => void;
    extraWarnings?: string[];
  }
): Promise<ParseResult> {
  const source = compactScheduleSourceForAi(rawText, Infinity);
  const compacted = source.slice(0, 42000);
  if (!compacted) {
    throw new Error('请先提供需要识别的课表文本或源码');
  }

  const maxWeeks = Math.max(18, Math.min(30, options.totalWeeks || 25));
  options.onProgress?.(`正在调用 AI (${options.aiConfig.model}) 解析课表...`);

  const messages: AiChatMessage[] = [
    { role: 'system', content: buildScheduleSystemPrompt(maxWeeks) },
    {
      role: 'user',
      content: `请从以下课表内容中提取全部课程排课：\n\n${compacted}`,
    },
  ];

  const warnings = [
    ...(options.extraWarnings ?? []),
    ...(source.length > compacted.length ? ['课表文本超过单次识别上限，请分段导入或上传 PDF。'] : []),
  ];
  const local = /<table\b/i.test(rawText) ? parseScheduleHtml(rawText) : null;
  try {
    const { json, truncated } = await requestAiJsonCompletion(options.aiConfig, messages, {
      maxTokens: 4096,
      temperature: 0.1,
      preferJsonObject: true,
    });
    const result = parseScheduleJsonFromAi(json, maxWeeks, 'ai', [
      ...warnings,
      ...(truncated ? ['模型输出达到长度上限，部分课程可能缺失。请分段识别。'] : []),
    ]);
    if (local?.entries.length && result.entries.length === 0) {
      return { ...local, warnings: [...local.warnings, ...warnings, 'AI 未返回有效排课，已保留网页表格识别结果。'] };
    }
    return local?.entries.length ? reconcileTable(local, result) : result;
  } catch (error) {
    if (!local?.entries.length) throw error;
    return { ...local, warnings: [...local.warnings, ...warnings,
      `AI 识别失败，已保留网页表格识别结果：${error instanceof Error ? error.message : String(error)}`] };
  }
}

async function recognizeDataUrlsWithAiVision(
  dataUrls: string[],
  aiConfig: AiApiConfig,
  maxWeeks: number
): Promise<ParseResult> {
  const parts: AiMessageContentPart[] = [
    {
      type: 'text',
      text: (dataUrls.length === 7 ? '七张图分别是周一到周日，以上方的 Day 编号为星期。每张图左侧是节次，右侧是当天课程。并排课格分别提取，空格不要填。' : '') +
        '请仔细识别课表截图中的所有课程格子（课程名、教师、地点、星期、开始与结束节次、周次范围及作息时间），严格按 JSON Schema 输出。',
    },
    ...dataUrls.map(
      (url): AiMessageContentPart => ({
        type: 'image_url',
        image_url: { url, detail: 'high' },
      })
    ),
  ];

  const { json, truncated } = await requestAiJsonCompletion(
    aiConfig,
    [
      { role: 'system', content: buildScheduleSystemPrompt(maxWeeks) },
      { role: 'user', content: parts },
    ],
    { maxTokens: 4096, temperature: 0.1, preferJsonObject: true }
  );
  return parseScheduleJsonFromAi(json, maxWeeks, 'ai_vision',
    truncated ? ['模型输出达到长度上限，部分课程可能缺失。请裁成较小的截图分次识别。'] : []);
}

export async function parseScheduleImageWithAi(
  file: File,
  options: {
    aiConfig: AiApiConfig;
    totalWeeks?: number;
    onProgress?: (msg: string) => void;
  }
): Promise<ParseResult> {
  const maxWeeks = Math.max(18, Math.min(30, options.totalWeeks || 25));
  options.onProgress?.('正在压缩课表图片并准备 AI 识图...');
  const regions = await renderWeekImageRegionsForAi(file);
  const dataUrls = regions.length === 7 ? regions : [await renderImageFileToDataUrlForAi(file)];

  try {
    options.onProgress?.(`正在调用 AI 视觉模型 (${options.aiConfig.model}) 识别课表...`);
    try {
      return await recognizeDataUrlsWithAiVision(dataUrls, options.aiConfig, maxWeeks);
    } catch (multiErr) {
      const msg = multiErr instanceof Error ? multiErr.message : String(multiErr || '');
      const noRetry = /HTTP\s*(?:401|403|429)|Unauthorized|API key|密钥|rate limit/i.test(msg);
      if (regions.length !== 7 || isVisionUnsupportedError(multiErr) || noRetry) {
        throw multiErr;
      }
      options.onProgress?.('分列多图识别失败，正在降级为整张压缩课表图重试...');
      const singleUrl = await renderImageFileToDataUrlForAi(file);
      return await recognizeDataUrlsWithAiVision([singleUrl], options.aiConfig, maxWeeks);
    }
  } catch (err) {
    if (!isVisionUnsupportedError(err)) {
      throw err;
    }
    // Model doesn't support vision inputs -> extract text via local OCR and pass to AI text mode
    options.onProgress?.('当前模型不支持直接看图，已切换为「本地 OCR 提取文字 + AI 整理」...');
    const ocrText = await extractImageOcrTextForAi(file, options.onProgress);
    if (!ocrText.trim()) {
      throw new Error('当前模型不支持视觉识图，且本地 OCR 未提取到有效文字');
    }
    return await parseScheduleTextWithAi(ocrText, {
      ...options,
      extraWarnings: [
        `模型「${options.aiConfig.model}」不支持直接看图，已自动先用本地 OCR 识字再由 AI 结构化整理。`,
      ],
    });
  }
}

export async function parseScheduleFileWithAi(
  file: File,
  options: {
    aiConfig: AiApiConfig;
    totalWeeks?: number;
    onProgress?: (msg: string) => void;
  }
): Promise<ParseResult> {
  const lower = file.name.toLowerCase();
  const maxWeeks = Math.max(18, Math.min(30, options.totalWeeks || 25));

  if (/\.(png|jpe?g|webp|bmp)$/.test(lower) || file.type.startsWith('image/')) {
    return await parseScheduleImageWithAi(file, options);
  }

  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    const entries: ParsedCourseEntry[] = [];
    const slots = new Map<number, TimeSlot>();
    const warnings: string[] = [];
    let usedVision = false;
    for await (const page of readPdfPagesForAi(file)) {
      options.onProgress?.(`正在识别 PDF 第 ${page.pageNo}/${page.totalPages} 页…`);
      try {
        let result = page.text.length >= 40
          ? await parseScheduleTextWithAi(page.text, { ...options, onProgress: undefined })
          : undefined;
        if (!result?.entries.length) {
          const image = await page.renderImage();
          if (image) {
            result = await recognizeDataUrlsWithAiVision([image], options.aiConfig, maxWeeks);
            usedVision = true;
          }
        }
        if (!result?.entries.length) {
          warnings.push(`PDF 第 ${page.pageNo} 页未识别到排课，请核对原页。`);
          continue;
        }
        warnings.push(...result.warnings
          .filter(warning => !warning.startsWith('AI 已识别提取'))
          .map(warning => `PDF 第 ${page.pageNo} 页：${warning}`));
        entries.push(...result.entries);
        for (const slot of result.extractedTimeSlots ?? []) {
          if (!slots.has(slot.index)) slots.set(slot.index, slot);
        }
      } catch (err) {
        if (isVisionUnsupportedError(err)) {
          options.onProgress?.('当前模型不支持看图，正在使用离线 PDF OCR 补充识别…');
          const offline = await parseSchedulePdfFile(file, options.onProgress);
          return normalizeEntriesToModels(
            [...entries, ...offline.entries],
            [...warnings, ...offline.warnings, '模型无法识别扫描页，已用离线识别补充，请核对结果。'],
            offline.strategyUsed,
            offline.extractedTimeSlots
          );
        }
        warnings.push(`PDF 第 ${page.pageNo} 页识别失败：${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (!entries.length) throw new Error(warnings.join('\n') || '未能从 PDF 中识别到排课');
    return normalizeEntriesToModels(entries, warnings, usedVision ? 'ai_vision' : 'ai',
      slots.size ? [...slots.values()].sort((a, b) => a.index - b.index) : undefined);

  }

  options.onProgress?.(`正在读取 ${file.name} 并交由 AI 解析...`);
  const text = await file.text();
  return await parseScheduleTextWithAi(text, options);
}

export async function parseExtractedPayloadWithAi(
  payload: ExtractedPayload,
  options: {
    aiConfig: AiApiConfig;
    totalWeeks?: number;
    onProgress?: (msg: string) => void;
  }
): Promise<ParseResult> {
  const maxWeeks = Math.max(18, Math.min(30, options.totalWeeks || 25));
  const combinedSource = [
    ...(payload.tablesHtml ?? []),
    payload.fallbackHtml ?? '',
    payload.rawText ?? '',
  ]
    .filter(Boolean)
    .join('\n');
  const compacted = compactScheduleSourceForAi(combinedSource, Infinity);

  if (compacted.length >= 40) {
    const textRes = await parseScheduleTextWithAi(combinedSource, options);
    if (textRes.entries.length > 0 || !payload.pageScreenshotDataUrl) {
      return textRes;
    }
  }

  if (payload.pageScreenshotDataUrl) {
    options.onProgress?.(
      `正在调用 AI 视觉模型 (${options.aiConfig.model}) 识别内置浏览器页面截图...`
    );
    try {
      return await recognizeDataUrlsWithAiVision(
        [payload.pageScreenshotDataUrl],
        options.aiConfig,
        maxWeeks
      );
    } catch (err) {
      if (!isVisionUnsupportedError(err)) {
        throw err;
      }
      options.onProgress?.('当前模型不支持直接看图，正在改用本地 OCR 提取网页截图文字 + AI 整理...');
      const ocrText = await extractDataUrlOcrTextForAi(
        payload.pageScreenshotDataUrl,
        options.onProgress
      );
      if (!ocrText.trim()) {
        throw new Error('当前模型不支持视觉识图，且本地 OCR 未提取到有效文字');
      }
      return await parseScheduleTextWithAi(ocrText, {
        ...options,
        extraWarnings: [
          `模型「${options.aiConfig.model}」不支持直接看图，已自动用本地 OCR 读取网页截图后交由 AI 整理。`,
        ],
      });
    }
  }

  throw new Error('内置浏览器未抓取到可用于 AI 识别的课表内容或页面截图');
}
