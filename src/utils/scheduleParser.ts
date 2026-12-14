import { COURSE_COLOR_PALETTE, WINTER_TIME_SLOTS } from '@/data/sampleData';
import type {
  Course,
  CourseSchedule,
  SemesterConfig,
  TimeSlot,
} from '@/types/models';

export interface ParsedCourseEntry {
  name: string;
  teacher: string;
  location: string;
  dayOfWeek: number; // 1..7
  startSlot: number;
  endSlot: number;
  weeks: number[];
  rawWeekText: string;
}

export interface ParseResult {
  courses: Course[];
  schedules: CourseSchedule[];
  entries: ParsedCourseEntry[];
  extractedTimeSlots?: TimeSlot[];
  warnings: string[];
  strategyUsed:
    | 'qiangzhi'
    | 'zhengfang'
    | 'urp'
    | 'vertical_list'
    | 'flat_table'
    | 'json'
    | 'ics'
    | 'eams'
    | 'pdf'
    | 'pdf_ocr'
    | 'ai'
    | 'ai_vision'
    | 'text'
    | 'generic'
    | 'empty';
}

export interface ExtractedPayload {
  pageUrl?: string;
  title?: string;
  tablesHtml?: string[];
  fallbackHtml?: string;
  rawText?: string;
  preferAi?: boolean;
  pageScreenshotDataUrl?: string;
  structuredItems?: Array<{
    name: string;
    teacher?: string;
    location?: string;
    dayOfWeek: number;
    startSlot: number;
    endSlot: number;
    weekText: string;
  }>;
}

const CLOCK_RANGE_RE = /\d{1,2}:\d{2}\s*[-~～至到—–]\s*\d{1,2}:\d{2}/g;

export function cleanUiNoise(raw: string): string {
  return (raw || '')
    .replace(/[\uE000-\uF8FF]/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/\[(?:ID_MASKED|MASKED)\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripJsonWrappers(raw: string): string {
  let s = (raw || '').replace(/^\uFEFF/, '').trim();
  const fenceMatch = s.match(/^```(?:json|JSON)?\s*([\s\S]*?)\s*```$/);
  if (fenceMatch) {
    s = fenceMatch[1].trim();
  }
  return s;
}

function getDirectTableRows(table: HTMLTableElement): HTMLTableRowElement[] {
  return Array.from(table.querySelectorAll('tr')).filter(
    (tr) => tr.closest('table') === table
  );
}

function getDirectRowCells(row: Element): Element[] {
  return Array.from(row.querySelectorAll('th, td')).filter(
    (cell) => cell.closest('tr') === row
  );
}

const CHINESE_NUM_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
  十一: 11,
  十二: 12,
  十三: 13,
  十四: 14,
};

export function parseChineseSlotIndex(raw: string): number | null {
  const withoutClocks = raw.replace(CLOCK_RANGE_RE, ' ');
  const digitMatch = withoutClocks.match(/第?\s*(\d{1,2})\s*节/);
  if (digitMatch) {
    const val = Number(digitMatch[1]);
    if (val >= 1 && val <= 16) return val;
  }
  const cnMatch = withoutClocks.match(
    /第?\s*(十[一二三四]|[一二三四五六七八九十])\s*节/
  );
  if (cnMatch && CHINESE_NUM_MAP[cnMatch[1]]) {
    return CHINESE_NUM_MAP[cnMatch[1]];
  }
  return null;
}

function padTime(hhmm: string): string {
  const [h, m] = hhmm.split(':');
  return `${String(Number(h)).padStart(2, '0')}:${m.padStart(2, '0')}`;
}

export function parseTimeRangeFromText(
  raw: string
): { start: string; end: string; period: TimeSlot['period'] } | null {
  const match = raw.match(
    /(\d{1,2}:\d{2})\s*[-~～至到—–]\s*(\d{1,2}:\d{2})/
  );
  if (!match) return null;
  const start = padTime(match[1]);
  const end = padTime(match[2]);
  const startHour = Number(start.split(':')[0]);
  const period: TimeSlot['period'] =
    startHour < 12 ? 'morning' : startHour < 18 ? 'afternoon' : 'evening';
  return { start, end, period };
}

/**
 * Parse academic week expressions into a sorted deduplicated array of week integers.
 * Supports patterns like:
 * - "1-16(周)", "1-16周", "4-17 周", "第11周", "第15周"
 * - "1-8,10-16周(单)", "5-14周双周", "1-16(双)", "2-14双周"
 * - "4-5,7,9,11,13,15 周"
 */
export function parseWeekExpression(
  raw: string,
  maxWeeks = 25
): number[] {
  if (!raw || !raw.trim()) {
    return Array.from({ length: 16 }, (_, i) => i + 1);
  }

  let text = cleanUiNoise(raw)
    .replace(/\([^)]*节[^)]*\)|\[[^\]]*节[^\]]*\]/g, '')
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/，/g, ',')
    .replace(/、/g, ',')
    .replace(/[~～—–至到]/g, '-')
    .replace(/\s+/g, '');

  // Global parity modifier only applies when comma-separated prefixes contain no per-segment week/parity modifiers
  let globalParity: 'odd' | 'even' | null = null;
  const lastCommaIdx = text.lastIndexOf(',');
  const prefixBeforeLastComma =
    lastCommaIdx >= 0 ? text.slice(0, lastCommaIdx) : '';
  const hasPerSegmentModifier =
    lastCommaIdx >= 0 && /[周单双()]/.test(prefixBeforeLastComma);
  if (!hasPerSegmentModifier) {
    if (/\(?单周?\)?$/.test(text) || text.endsWith('单')) {
      if (!/\d+-\d+\([单双]\)/.test(text)) {
        globalParity = 'odd';
      }
    } else if (/\(?双周?\)?$/.test(text) || text.endsWith('双')) {
      if (!/\d+-\d+\([单双]\)/.test(text)) {
        globalParity = 'even';
      }
    }
  }

  text = text
    .replace(/第/g, '')
    .replace(/周数[:：]?/g, '')
    .replace(/周次[:：]?/g, '')
    .replace(/\(周\)/g, '')
    .replace(/周/g, '');

  const result = new Set<number>();
  const segments = text.split(',').filter(Boolean);

  for (const seg of segments) {
    let segParity: 'odd' | 'even' | null = globalParity;
    if (seg.includes('单')) segParity = 'odd';
    else if (seg.includes('双')) segParity = 'even';

    const cleanSeg = seg.replace(/[^\d-]/g, '');
    if (!cleanSeg) continue;

    const rangeMatch = cleanSeg.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      let start = Number(rangeMatch[1]);
      let end = Number(rangeMatch[2]);
      if (start > end) [start, end] = [end, start];
      start = Math.max(1, start);
      end = Math.min(maxWeeks, end);
      for (let w = start; w <= end; w++) {
        if (segParity === 'odd' && w % 2 === 0) continue;
        if (segParity === 'even' && w % 2 === 1) continue;
        result.add(w);
      }
      continue;
    }

    const singleMatch = cleanSeg.match(/^(\d+)$/);
    if (singleMatch) {
      const w = Number(singleMatch[1]);
      if (w >= 1 && w <= maxWeeks) {
        if (segParity === 'odd' && w % 2 === 0) continue;
        if (segParity === 'even' && w % 2 === 1) continue;
        result.add(w);
      }
    }
  }

  if (result.size === 0) {
    return Array.from({ length: 16 }, (_, i) => i + 1);
  }

  return Array.from(result).sort((a, b) => a - b);
}

/**
 * Parse slot expressions such as "[01-02节]", "1-2节", "第3,4节", "5-6", "第一节"
 */
export function parseSlotExpression(
  raw: string,
  fallbackStart = 1,
  fallbackEnd = 2
): { startSlot: number; endSlot: number } {
  const withoutClocks = raw.replace(CLOCK_RANGE_RE, ' ');
  const cleaned = withoutClocks
    .replace(/[\[\]()（）第节\s]/g, '')
    .replace(/[~～—–至到]/g, '-');
  const rangeMatch = cleaned.match(/(\d{1,2})-(\d{1,2})/);
  if (rangeMatch) {
    let a = Number(rangeMatch[1]);
    let b = Number(rangeMatch[2]);
    if (a > b) [a, b] = [b, a];
    if (a >= 1 && b >= a && b <= 24) {
      return { startSlot: a, endSlot: b };
    }
  }
  const nums = cleaned
    .match(/\d{1,2}/g)
    ?.map(Number)
    .filter((n) => n >= 1 && n <= 24);
  if (nums && nums.length > 0) {
    return {
      startSlot: Math.min(...nums),
      endSlot: Math.max(...nums),
    };
  }
  const cnIdx = parseChineseSlotIndex(withoutClocks);
  if (cnIdx !== null) {
    return { startSlot: cnIdx, endSlot: cnIdx };
  }
  return { startSlot: fallbackStart, endSlot: fallbackEnd };
}

function parseSlotStrict(raw: string): { startSlot: number; endSlot: number } | null {
  const res = parseSlotExpression(raw, -1, -1);
  if (res.startSlot > 0 && res.endSlot >= res.startSlot) {
    return res;
  }
  return null;
}

function parseDayHeaderIndex(text: string): number | null {
  const t = cleanUiNoise(text).replace(/\s+/g, '');
  if (/星期一|周一|礼拜一|Monday|\bMon\b/i.test(t)) return 1;
  if (/星期二|周二|礼拜二|Tuesday|\bTue\b/i.test(t)) return 2;
  if (/星期三|周三|礼拜三|Wednesday|\bWed\b/i.test(t)) return 3;
  if (/星期四|周四|礼拜四|Thursday|\bThu\b/i.test(t)) return 4;
  if (/星期五|周五|礼拜五|Friday|\bFri\b/i.test(t)) return 5;
  if (/星期六|周六|礼拜六|Saturday|\bSat\b/i.test(t)) return 6;
  if (/星期日|星期天|周日|周天|礼拜日|礼拜天|Sunday|\bSun\b/i.test(t)) return 7;
  return null;
}

function parseTimingAndPeriod(
  timingRaw: string,
  defaultSlots: { startSlot: number; endSlot: number },
  explicitPeriod?: string
): {
  startSlot: number;
  endSlot: number;
  weeks: number[];
  rawWeekText: string;
} {
  const cleaned = cleanUiNoise(timingRaw);
  let startSlot = defaultSlots.startSlot;
  let endSlot = defaultSlots.endSlot;
  let slotMatched = false;

  if (explicitPeriod) {
    const strictPeriod = parseSlotStrict(explicitPeriod);
    if (strictPeriod) {
      startSlot = strictPeriod.startSlot;
      endSlot = strictPeriod.endSlot;
      slotMatched = true;
    }
  }

  const slotTokenMatch = cleaned.match(
    /\(([^)]*节[^)]*)\)|\[([^\]]*节[^\]]*)\]|第?\d{1,2}\s*[-~～到—–]\s*\d{1,2}\s*节|第\d{1,2}节/
  );
  if (!slotMatched && slotTokenMatch) {
    const token = slotTokenMatch[1] || slotTokenMatch[2] || slotTokenMatch[0];
    const strict = parseSlotStrict(token);
    if (strict) {
      startSlot = strict.startSlot;
      endSlot = strict.endSlot;
      slotMatched = true;
    }
  }

  const weekCandidate = cleaned
    .replace(/\([^)]*节[^)]*\)|\[[^\]]*节[^\]]*\]/g, ' ')
    .replace(/第?\d{1,2}\s*[-~～到—–]\s*\d{1,2}\s*节|第\d{1,2}节/g, ' ')
    .trim();

  const rawWeekText = weekCandidate || '1-16周';
  return {
    startSlot,
    endSlot,
    weeks: parseWeekExpression(rawWeekText),
    rawWeekText,
  };
}

function inferRowSlots(
  rowLabel: string,
  rowIdx: number
): { startSlot: number; endSlot: number } {
  const parsed = parseSlotExpression(rowLabel, -1, -1);
  if (parsed.startSlot > 0) {
    return parsed;
  }
  const start = rowIdx * 2 + 1;
  return { startSlot: start, endSlot: start + 1 };
}

function splitHtmlToLines(html: string): string[] {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|span|td|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .split('\n')
    .map((line) => cleanUiNoise(line))
    .filter((line) => Boolean(line) && !/^[-_=]{3,}$/.test(line));
}

function isLikelyHeaderOrTimeLine(line: string): boolean {
  return /^(第?\d{1,2}[-~到]?\d{0,2}节|星期[一二三四五六日天]|周[一二三四五六日天]|\d{2}:\d{2})$/.test(
    line.trim()
  );
}

function isWeekLine(line: string): boolean {
  const cleaned = line.replace(CLOCK_RANGE_RE, '').trim();
  if (!cleaned) return false;
  if (isSlotLine(cleaned) && !/周/.test(cleaned)) return false;
  return (
    /(?:第?\d[\d,\s\-~～]*(?:\([单双周]+\)|[单双]?周))/.test(cleaned) ||
    /^\d+(?:[-,]\d+)*\s*\([单双周]+\)/.test(cleaned)
  );
}

function isSlotLine(line: string): boolean {
  const cleaned = line.replace(CLOCK_RANGE_RE, '').trim();
  if (!cleaned) return false;
  return (
    /(?:^|\[|\]|\s)第?\d{1,2}\s*[-~～到]\s*\d{1,2}\s*节/.test(cleaned) ||
    /^\[\d{1,2}-\d{1,2}节?\]$/.test(cleaned) ||
    /^第\d{1,2}节$/.test(cleaned)
  );
}

function isZhengfangTrailingNoiseLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (/^\d+(?:\.\d+)?$/.test(t)) return true;
  if (/^(?:考查|考试|考察|其他|闭卷|开卷)$/.test(t)) return true;
  if (/^(?:讲课|理论|实验|实践|上机|见习|网络|总|周)?学时\s*[:：]/.test(t)) {
    return true;
  }
  if (/^\d{4}[\u4e00-\u9fa5A-Za-z0-9()（）-]+班$/.test(t)) return true;
  if (
    !/校区|教学楼|实验|楼|室|馆|场|机房|中心|教室/.test(t) &&
    /^[\u4e00-\u9fa5A-Za-z0-9()（）]{2,}-\d{4}$/.test(t)
  ) {
    return true;
  }
  if (/^(?:教学班|教学班组成|考核方式|课程学时组成|选课备注)\s*[:：]?/.test(t)) {
    return true;
  }
  return false;
}

function isLocationText(line: string): boolean {
  if (isZhengfangTrailingNoiseLine(line)) return false;
  return /未排地点|未定地点|校本部|校区|东配|西配|行知|文法|现代教育|虚拟教室|操场|羽毛球|体育馆|教学楼|实验|楼|室|馆|场|区|机房|中心|教室|(?:^|[^0-9])\d{3}(?:$|[^0-9])|(?:^|\s)\d{1,2}-\d{3}\b/.test(
    line
  );
}

function joinWrappedCourseTitle(parts: string[]): string {
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .reduce((acc, cur) => {
      if (!acc) return cur;
      // Join CJK wrapped lines without injecting extra space; keep space if ASCII word boundary
      const prevChar = acc[acc.length - 1];
      const nextChar = cur[0];
      const needsSpace =
        /[A-Za-z0-9]$/.test(prevChar) && /^[A-Za-z0-9]/.test(nextChar);
      return needsSpace ? `${acc} ${cur}` : `${acc}${cur}`;
    }, '');
}

function parseQiangzhiCell(
  cellEl: Element,
  dayOfWeek: number,
  defaultSlots: { startSlot: number; endSlot: number },
  warnings: string[]
): ParsedCourseEntry[] {
  const entries: ParsedCourseEntry[] = [];
  const kbBlocks = Array.from(
    cellEl.querySelectorAll('.kbcontent, .kbcontent1')
  );
  const targetElements = kbBlocks.length > 0 ? kbBlocks : [cellEl];

  for (const block of targetElements) {
    if (
      kbBlocks.length > 1 &&
      block.classList.contains('kbcontent1') &&
      cellEl.querySelector('.kbcontent')
    ) {
      continue;
    }

    const rawHtml = block.innerHTML || '';
    if (!rawHtml.trim() || rawHtml.trim() === '&nbsp;') continue;

    const subHtmlChunks = rawHtml
      .split(/(?:-{5,}|<hr\s*\/?>)/i)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const chunkHtml of subHtmlChunks) {
      const container = block.ownerDocument.createElement('div');
      container.innerHTML = chunkHtml;

      const textLines = splitHtmlToLines(chunkHtml);
      if (textLines.length === 0) continue;

      const fontTeacher = container.querySelector(
        'font[title="老师"], font[title="教师"]'
      );
      const fontWeek = container.querySelector(
        'font[title="周次(节次)"], font[title="周次"]'
      );
      const fontRoom = container.querySelector(
        'font[title="教室"], font[title="上课地点"]'
      );

      let name = '';
      for (const node of Array.from(container.childNodes)) {
        if (node.nodeType === 3) {
          const val = (node.textContent || '').replace(/\s+/g, ' ').trim();
          if (val && !/^[-]+$/.test(val)) {
            name = val;
            break;
          }
        } else if (node.nodeType === 1) {
          const el = node as Element;
          if (
            el.tagName.toLowerCase() !== 'font' &&
            el.tagName.toLowerCase() !== 'br'
          ) {
            const val = (el.textContent || '').replace(/\s+/g, ' ').trim();
            if (val) {
              name = val;
              break;
            }
          }
        }
      }

      if (!name) {
        name = textLines[0] || '';
      }
      name = name.replace(/\s+/g, ' ').trim();
      if (!name || isLikelyHeaderOrTimeLine(name)) continue;

      const teacher =
        fontTeacher?.textContent?.trim() ||
        (textLines.length >= 2 && !isWeekLine(textLines[1]) && !isSlotLine(textLines[1])
          ? textLines[1]
          : '');
      const weekAndSlotRaw =
        fontWeek?.textContent?.trim() ||
        textLines.find(isWeekLine) ||
        '1-16周';
      const slotLine = textLines.find(line => line !== name && isSlotLine(line) && !isWeekLine(line));
      const location =
        fontRoom?.textContent?.trim() ||
        textLines.find(
          (l) =>
            l !== name &&
            l !== teacher &&
            l !== weekAndSlotRaw && l !== slotLine &&
            !/^\[\d+/.test(l)
        ) ||
        '';

      const slotBracketMatch = weekAndSlotRaw.match(/\[([^\]]+)\]/);
      const slotText = slotBracketMatch?.[1] || slotLine;
      const { startSlot, endSlot } = slotText
        ? parseSlotExpression(
            slotText,
            defaultSlots.startSlot,
            defaultSlots.endSlot
          )
        : defaultSlots;

      const weekPart = weekAndSlotRaw.replace(/\[[^\]]+\]/g, '').trim();
      const weeks = parseWeekExpression(weekPart);

      if (weeks.length === 0) {
        warnings.push(
          `课程「${name}」未能识别周次（${weekPart}），已默认设为 1-16 周`
        );
      }

      entries.push({
        name,
        teacher: teacher || '未知教师',
        location: location || '待定教室',
        dayOfWeek,
        startSlot,
        endSlot,
        weeks,
        rawWeekText: weekPart,
      });
    }
  }

  return entries;
}

/**
 * Split flat line arrays when a single cell contains multiple courses stacked vertically.
 */
function splitFlatLinesIntoCourseChunks(lines: string[]): string[][] {
  const weekIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (isWeekLine(lines[i])) {
      weekIndices.push(i);
    }
  }

  if (weekIndices.length <= 1) {
    return [lines];
  }

  const chunks: string[][] = [];
  let cursorStart = 0;

  for (let k = 0; k < weekIndices.length; k++) {
    const curWeekIdx = weekIndices[k];
    const nextWeekIdx =
      k + 1 < weekIndices.length ? weekIndices[k + 1] : lines.length;

    let chunkEnd = nextWeekIdx;
    if (k + 1 < weekIndices.length) {
      // Advance through current course's slot/location/teacher/trailing metadata while reserving
      // the next course's title line right before nextWeekIdx.
      let afterIdx = curWeekIdx;
      const latestAllowedBeforeTitle = nextWeekIdx - 1;
      if (afterIdx + 1 < latestAllowedBeforeTitle && isSlotLine(lines[afterIdx + 1])) {
        afterIdx++;
      }
      if (
        afterIdx + 1 < nextWeekIdx &&
        isLocationText(lines[afterIdx + 1]) &&
        !lines[afterIdx + 1].includes('*')
      ) {
        afterIdx++;
      }
      // Consume optional teacher line when at least 1 title line remains before nextWeekIdx
      if (
        afterIdx + 2 < nextWeekIdx &&
        !isSlotLine(lines[afterIdx + 1]) &&
        !isZhengfangTrailingNoiseLine(lines[afterIdx + 1]) &&
        !isLocationText(lines[afterIdx + 1])
      ) {
        afterIdx++;
      }
      while (
        afterIdx + 1 < nextWeekIdx &&
        isZhengfangTrailingNoiseLine(lines[afterIdx + 1])
      ) {
        afterIdx++;
      }
      // If a trailing slot line immediately precedes nextWeekIdx, keep it with the next course
      let titleReserve = nextWeekIdx - 1;
      if (titleReserve > afterIdx && isSlotLine(lines[titleReserve])) {
        titleReserve--;
      }
      chunkEnd = Math.min(Math.max(curWeekIdx + 1, titleReserve), afterIdx + 1);
      if (afterIdx >= titleReserve) {
        chunkEnd = Math.max(curWeekIdx + 1, titleReserve);
      } else {
        chunkEnd = Math.min(nextWeekIdx, afterIdx + 1);
      }
    }

    const slice = lines.slice(cursorStart, chunkEnd);
    if (slice.length > 0) {
      chunks.push(slice);
    }
    cursorStart = chunkEnd;
  }

  return chunks.length > 0 ? chunks : [lines];
}

function parseGenericBlockLines(
  lines: string[],
  dayOfWeek: number,
  defaultSlots: { startSlot: number; endSlot: number }
): ParsedCourseEntry | null {
  if (lines.length === 0) return null;

  const weekIdx = lines.findIndex((l) => isWeekLine(l));
  const slotIdx = lines.findIndex((l, idx) =>
    idx >= Math.max(0, weekIdx) ? isSlotLine(l) : isSlotLine(l)
  );

  // Extract slots
  let startSlot = defaultSlots.startSlot;
  let endSlot = defaultSlots.endSlot;
  if (slotIdx >= 0) {
    const slotCandidate = lines[slotIdx].replace(/\[[^\]]*周[^\]]*\]/g, ' ');
    const parsed = parseSlotExpression(
      slotCandidate,
      defaultSlots.startSlot,
      defaultSlots.endSlot
    );
    startSlot = parsed.startSlot;
    endSlot = parsed.endSlot;
  } else if (weekIdx >= 0) {
    const bracketMatches = Array.from(
      lines[weekIdx].matchAll(/(?:\[([^\]]+)\]|[(（]([^)）]+)[)）])/g)
    );
    for (const bm of bracketMatches) {
      const inner = (bm[1] || bm[2] || '').trim();
      if (!inner || /周|单|双/.test(inner)) continue;
      const parsed = parseSlotStrict(inner);
      if (parsed) {
        startSlot = parsed.startSlot;
        endSlot = parsed.endSlot;
        break;
      }
    }
  }

  let weekRaw = '1-16周';
  if (weekIdx >= 0) {
    const line = lines[weekIdx];
    const weekBracket = line.match(/\[([^\]]*周[^\]]*)\]/)?.[1];
    weekRaw = weekBracket
      ? weekBracket.trim()
      : line
          .replace(/\[[^\]]+\]/g, ' ')
          .replace(/[(（][^()（）]*节[^()（）]*[)）]/g, ' ')
          .trim();
  }

  // Determine metadata boundary
  const metaBoundaryCandidates = [weekIdx, slotIdx].filter((i) => i >= 0);
  const firstMetaIdx =
    metaBoundaryCandidates.length > 0
      ? Math.min(...metaBoundaryCandidates)
      : lines.length;
  const lastMetaIdx =
    metaBoundaryCandidates.length > 0
      ? Math.max(...metaBoundaryCandidates)
      : -1;

  // Location (and optional trailing teacher line, e.g., Zhengfang puts teacher after room)
  let location = '';
  let trailingTeacher = '';
  if (lastMetaIdx >= 0 && lastMetaIdx + 1 < lines.length) {
    const tailLines = lines
      .slice(lastMetaIdx + 1)
      .filter((l) => !isZhengfangTrailingNoiseLine(l));
    if (tailLines.length === 1) {
      if (isLocationText(tailLines[0])) {
        location = tailLines[0];
      } else {
        trailingTeacher = tailLines[0];
      }
    } else if (tailLines.length > 1) {
      const locParts = tailLines.filter((l) => isLocationText(l));
      const nonLocParts = tailLines.filter((l) => !isLocationText(l));
      if (locParts.length > 0) {
        location = locParts.join(' ').trim();
        trailingTeacher = nonLocParts[0]?.trim() || '';
      } else {
        location = tailLines[0];
        trailingTeacher = tailLines[1]?.trim() || '';
      }
    }
  }

  // Head lines (before week/slot) contain course name & teacher
  const headLines = lines.slice(0, firstMetaIdx);
  let name = '';
  let teacher = trailingTeacher;

  if (headLines.length === 1) {
    name = headLines[0];
  } else if (headLines.length >= 2) {
    const starIdx = headLines.findIndex((l) => l.includes('*'));
    if (starIdx > 0) {
      name = joinWrappedCourseTitle(headLines.slice(0, starIdx));
      teacher = headLines.slice(starIdx).join(' ').trim();
    } else {
      // Check if line 1 looks like wrapped course code e.g., "论_01" before teacher
      const secondStarIdx = headLines
        .slice(1)
        .findIndex((l) => l.includes('*'));
      if (secondStarIdx > 0) {
        const splitAt = secondStarIdx + 1;
        name = joinWrappedCourseTitle(headLines.slice(0, splitAt));
        teacher = headLines.slice(splitAt).join(' ').trim();
      } else {
        name = headLines[0];
        const remaining = headLines.slice(1);
        if (!location) {
          const locIdx = remaining.findIndex((l) => isLocationText(l));
          if (locIdx >= 0) {
            location = remaining[locIdx];
            teacher = remaining
              .filter((_, i) => i !== locIdx)
              .join(' ')
              .trim();
          } else {
            teacher = remaining.join(' ').trim();
          }
        } else {
          teacher = remaining.join(' ').trim();
        }
      }
    }
  }

  if (!name || isLikelyHeaderOrTimeLine(name)) return null;

  return {
    name,
    teacher: teacher || '未知教师',
    location: location || '待定教室',
    dayOfWeek,
    startSlot,
    endSlot,
    weeks: parseWeekExpression(weekRaw),
    rawWeekText: weekRaw,
  };
}

function parseTimetableConBlock(
  block: Element,
  dayOfWeek: number,
  defaultSlots: { startSlot: number; endSlot: number }
): ParsedCourseEntry | null {
  const titleEl = block.querySelector('.title');
  if (!titleEl) return null;

  const rawTitle = cleanCourseTitleLine(titleEl.textContent || '');
  if (!rawTitle || isLikelyHeaderOrTimeLine(rawTitle)) return null;

  const fields: Record<string, string> = {};
  const paragraphs = Array.from(block.querySelectorAll('p'));
  for (const p of paragraphs) {
    let val = cleanUiNoise(p.textContent || '');
    if (!val || isZhengfangTrailingNoiseLine(val)) continue;

    const labelEl = p.querySelector('[title], [data-original-title]');
    let labelKey = labelEl
      ? cleanUiNoise(
          labelEl.getAttribute('title') ||
            labelEl.getAttribute('data-original-title') ||
            ''
        )
      : '';

    if (!labelKey) {
      const iconClass = Array.from(p.querySelectorAll('span, i'))
        .map((el) => (typeof el.className === 'string' ? el.className : ''))
        .join(' ');
      if (iconClass.includes('glyphicon-time') || iconClass.includes('fa-clock')) {
        labelKey = '节/周';
      } else if (
        iconClass.includes('glyphicon-map-marker') ||
        iconClass.includes('fa-map-marker')
      ) {
        labelKey = '上课地点';
      } else if (
        iconClass.includes('glyphicon-user') ||
        iconClass.includes('fa-user')
      ) {
        labelKey = '教师';
      }
    }

    if (labelKey) {
      val = val.replace(
        new RegExp(`^${labelKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[：:\\s]*`),
        ''
      );
      if (val && !fields[labelKey]) {
        fields[labelKey] = val.trim();
      }
      continue;
    }

    if (!fields['节/周'] && (isWeekLine(val) || isSlotLine(val))) {
      fields['节/周'] = val.trim();
    } else if (!fields['上课地点'] && isLocationText(val)) {
      fields['上课地点'] = val.trim();
    }
  }

  const timing =
    fields['节/周'] || fields['节次'] || fields['周次'] || fields['上课时间'] || '';
  const location =
    fields['上课地点'] || fields['教室'] || fields['地点'] || fields['场地'] || '';
  const teacher =
    fields['教师'] || fields['任课教师'] || fields['老师'] || '';

  if (!timing && !location && !teacher) {
    return null;
  }

  const parsedTiming = parseTimingAndPeriod(timing, defaultSlots);
  return {
    name: rawTitle,
    teacher: teacher || '未知教师',
    location: location || '待定教室',
    dayOfWeek,
    startSlot: parsedTiming.startSlot,
    endSlot: parsedTiming.endSlot,
    weeks: parsedTiming.weeks,
    rawWeekText: parsedTiming.rawWeekText,
  };
}

function parseZhengfangOrGenericCell(
  cellEl: Element,
  dayOfWeek: number,
  defaultSlots: { startSlot: number; endSlot: number }
): ParsedCourseEntry[] {
  const entries: ParsedCourseEntry[] = [];

  // Fallback day/slot hint from URP ("1_1") or Zhengfang ("1-1") cell id
  let resolvedDay = dayOfWeek;
  let cellStartHint = defaultSlots.startSlot;
  const idMatch = (cellEl.id || '').match(/^([1-7])[_-](\d{1,2})$/);
  if (idMatch) {
    resolvedDay = Number(idMatch[1]);
    cellStartHint = Number(idMatch[2]);
  }

  const cellText = cleanUiNoise(cellEl.textContent || '');
  if (hasKeyValueCourseFields(cellText)) {
    const kvEntries = parseKeyValueCourseBlocks(
      cellEl,
      resolvedDay,
      defaultSlots
    );
    if (kvEntries.length > 0) {
      return kvEntries;
    }
  }

  // 1. Explicit course block classes (outermost only to avoid nested duplicates)
  const blockSelector = '.timetable_con, .kb_item, .course-item, .class_div';
  const conBlocks = Array.from(cellEl.querySelectorAll(blockSelector)).filter(
    (node) => !node.parentElement?.closest(blockSelector)
  );

  // 2. Generic child card blocks (e.g., URP / TCU wraps each course card in its own div/li/p)
  let targets: Element[] = conBlocks;
  if (targets.length === 0) {
    const childCards = Array.from(cellEl.children).filter((child) => {
      const txt = child.textContent || '';
      if (!isWeekLine(txt) && !isSlotLine(txt)) return false;
      const linesInChild = splitHtmlToLines(child.innerHTML || '');
      return linesInChild.length >= 2;
    });
    if (childCards.length >= 2) {
      targets = childCards;
    } else {
      targets = [cellEl];
    }
  }

  for (const target of targets) {
    if (
      target.classList?.contains('timetable_con') ||
      target.classList?.contains('course-item')
    ) {
      const structuredCon = parseTimetableConBlock(
        target,
        resolvedDay,
        defaultSlots
      );
      if (structuredCon) {
        entries.push(structuredCon);
        continue;
      }
    }

    const cloned = target.cloneNode(true) as Element;
    cloned
      .querySelectorAll('.tools, .dropdown-menu, button, .btn-group')
      .forEach((noise) => noise.remove());

    const classNumAttr = Number(
      target.getAttribute('classNum') || target.getAttribute('classnum') || '0'
    );
    const blockDefaultSlots =
      classNumAttr > 0 && classNumAttr <= 8
        ? {
            startSlot: cellStartHint,
            endSlot: Math.min(24, cellStartHint + classNumAttr - 1),
          }
        : defaultSlots;

    const rawHtml = cloned.innerHTML || '';
    if (!rawHtml.trim() || rawHtml.trim() === '&nbsp;') continue;

    // Also split by explicit divider lines / <hr>
    const subChunks = rawHtml
      .split(/(?:-{5,}|<hr\s*\/?>)/i)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const chunkHtml of subChunks) {
      const lines = splitHtmlToLines(chunkHtml);
      if (lines.length === 0) continue;

      const courseLineGroups = splitFlatLinesIntoCourseChunks(lines);
      for (const group of courseLineGroups) {
        const parsed = parseGenericBlockLines(
          group,
          resolvedDay,
          blockDefaultSlots
        );
        if (parsed) {
          entries.push(parsed);
        }
      }
    }
  }

  return entries;
}

const KV_FIELD_LABELS_RE =
  /(?:上课周数|周数|周次|上课周次|起止周|节次|上课节次|校区|上课地点|教室|地点|场地|授课地点|任课教师|授课教师|主讲教师|教师|老师|教学班组成|教学班|考核方式|考核|选课备注|课程学时组成|周学时|总学时|学分)\s*[:：]/g;

function hasKeyValueCourseFields(text: string): boolean {
  return /(?:周数|周次|上课地点|教师|任课教师)\s*[:：]/.test(text);
}

function cleanCourseTitleLine(raw: string): string {
  return cleanUiNoise(raw)
    .replace(/^[\u2022\u25CF\u25A0\u2605\u2726\u266A◆◇●★☆•·\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isLegendOrNoiseLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (/^(?:学号|姓名|注[:：]|备注|说明|打印时间)/.test(t)) return true;
  if (/实验学时.*讲课学时|红色斜体为待筛选|蓝色为已选上/.test(t)) return true;
  if (/^(?:课程信息|课表信息|星期|节次|时间)$/.test(t)) return true;
  return false;
}

function extractLabeledFieldsFromBlock(blockText: string): {
  title: string;
  weekText: string;
  slotText: string;
  campus: string;
  location: string;
  teacher: string;
} {
  const normalized = blockText
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .trim();

  // Locate first key-value field occurrence
  KV_FIELD_LABELS_RE.lastIndex = 0;
  const matches: Array<{ key: string; index: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = KV_FIELD_LABELS_RE.exec(normalized)) !== null) {
    matches.push({
      key: m[0].replace(/\s*[:：]$/, ''),
      index: m.index,
      end: m.index + m[0].length,
    });
  }

  let title = '';
  if (matches.length > 0) {
    const headRaw = normalized.slice(0, matches[0].index);
    const headLines = headRaw
      .split('\n')
      .map((l) => cleanCourseTitleLine(l))
      .filter((l) => l && !isLegendOrNoiseLine(l));
    title = joinWrappedCourseTitle(headLines);
  } else {
    const lines = normalized
      .split('\n')
      .map((l) => cleanCourseTitleLine(l))
      .filter((l) => l && !isLegendOrNoiseLine(l));
    title = lines[0] || '';
  }

  const values: Record<string, string> = {};
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].end;
    const stop = i + 1 < matches.length ? matches[i + 1].index : normalized.length;
    const rawVal = normalized
      .slice(start, stop)
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      // Strip trailing stray glyph icon chars before next label
      .replace(/[\uE000-\uF8FF\u{1F300}-\u{1FAFF}]+$/u, '')
      .trim();
    if (!values[matches[i].key]) {
      values[matches[i].key] = rawVal;
    }
  }

  const weekText =
    values['周数'] ||
    values['上课周数'] ||
    values['周次'] ||
    values['上课周次'] ||
    values['起止周'] ||
    '';
  const slotText = values['节次'] || values['上课节次'] || '';
  const campus = values['校区'] || '';
  const rawRoom =
    values['上课地点'] ||
    values['教室'] ||
    values['地点'] ||
    values['场地'] ||
    values['授课地点'] ||
    '';
  const teacher =
    values['教师'] ||
    values['任课教师'] ||
    values['授课教师'] ||
    values['主讲教师'] ||
    values['老师'] ||
    '';

  let location = rawRoom.trim();
  if (campus && location) {
    if (!location.includes(campus)) {
      location = `${campus} ${location}`;
    }
  } else if (!location && campus) {
    location = campus;
  }

  return {
    title: cleanCourseTitleLine(title),
    weekText: weekText.trim(),
    slotText: slotText.trim(),
    campus: campus.trim(),
    location: location.trim(),
    teacher: teacher.trim(),
  };
}

/**
 * Parses key-value style course blocks (e.g. Zhengfang modern "列表" mode:
 * "早读(理论) 周数：7-17周 校区:仙葫校区 上课地点：1-404 教师：管理员2 ...").
 */
function parseKeyValueCourseBlocks(
  source: Element | string,
  dayOfWeek: number,
  defaultSlots: { startSlot: number; endSlot: number }
): ParsedCourseEntry[] {
  let blockTexts: string[] = [];

  if (typeof source !== 'string') {
    // 1. Try explicit child course containers that each contain week/teacher/location metadata
    const candidateChildren = Array.from(
      source.querySelectorAll(':scope > div, :scope > li, :scope > p, :scope > section, :scope > article')
    ).filter((el) => hasKeyValueCourseFields(el.textContent || ''));

    if (candidateChildren.length >= 2) {
      blockTexts = candidateChildren.map((el) =>
        (el.innerHTML || el.textContent || '')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<\/(p|div|li|tr|span)>/gi, '\n')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/gi, ' ')
      );
    } else {
      const rawHtml = source.innerHTML || '';
      const plain = rawHtml
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|li|tr)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&');
      blockTexts = splitKeyValueTextIntoCourseChunks(plain);
    }
  } else {
    blockTexts = splitKeyValueTextIntoCourseChunks(source);
  }

  const entries: ParsedCourseEntry[] = [];
  for (const chunk of blockTexts) {
    const parsed = extractLabeledFieldsFromBlock(chunk);
    if (!parsed.title || isLegendOrNoiseLine(parsed.title)) continue;
    // Skip fragments that look purely like metadata leftover without a real course title
    if (isLikelyHeaderOrTimeLine(parsed.title)) continue;

    const slots = parsed.slotText
      ? parseSlotExpression(
          parsed.slotText,
          defaultSlots.startSlot,
          defaultSlots.endSlot
        )
      : defaultSlots;

    const weekRaw = parsed.weekText || '1-16周';
    const weeks = parseWeekExpression(weekRaw);

    entries.push({
      name: parsed.title,
      teacher: parsed.teacher || '未知教师',
      location: parsed.location || '待定教室',
      dayOfWeek,
      startSlot: slots.startSlot,
      endSlot: slots.endSlot,
      weeks,
      rawWeekText: weekRaw,
    });
  }

  return entries;
}

function splitKeyValueTextIntoCourseChunks(plainText: string): string[] {
  const normalized = plainText
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    // Ensure a line break before each course title when "学分：X 课程名 周数：" is flattened onto one line
    .replace(/(学分\s*[:：]\s*\d+(?:\.\d+)?)\s+(?=[^\n:：]{2,40}?\s+(?:周数|周次|节次|校区)\s*[:：])/g, '$1\n')
    .replace(/(?:周数|周次)\s*[:：]/g, (m) => `\n${m}`);

  const lines = normalized
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => Boolean(l) && !isLegendOrNoiseLine(l));

  if (lines.length === 0) return [];

  const chunks: string[] = [];
  let cur: string[] = [];
  let curHasMeta = false;

  for (const line of lines) {
    const lineHasMeta = hasKeyValueCourseFields(line);
    const startsWithMetaLabel =
      /^(?:上课周数|周数|周次|上课周次|起止周|节次|上课节次|校区|上课地点|教室|地点|场地|授课地点|任课教师|授课教师|主讲教师|教师|老师|教学班组成|教学班|考核方式|考核|选课备注|课程学时组成|周学时|总学时|学分)\s*[:：]/.test(
        line
      );

    if (curHasMeta && !startsWithMetaLabel && !lineHasMeta) {
      // New non-KV line after a completed KV block -> starts the next course card
      chunks.push(cur.join('\n'));
      cur = [line];
      curHasMeta = false;
      continue;
    }

    if (curHasMeta && /^(?:周数|周次)\s*[:：]/.test(line) && cur.length > 0) {
      // If a title line was appended at end of cur right before "周数:", peel it off into next chunk
      const prev = cur[cur.length - 1];
      if (!hasKeyValueCourseFields(prev) && !/[:：]/.test(prev)) {
        cur.pop();
        if (cur.length > 0) {
          chunks.push(cur.join('\n'));
        }
        cur = [prev, line];
        curHasMeta = true;
        continue;
      }
    }

    cur.push(line);
    if (lineHasMeta) curHasMeta = true;
  }

  if (cur.length > 0) {
    chunks.push(cur.join('\n'));
  }

  return chunks;
}

/**
 * Strategy A: Vertical list timetable (e.g. Zhengfang "列表" mode: 星期 | 节次 | 课表信息).
 */
function tryParseVerticalListTable(
  table: HTMLTableElement
): { entries: ParsedCourseEntry[]; extractedTimeSlots?: TimeSlot[] } {
  const rows = getDirectTableRows(table);
  if (rows.length < 2) return { entries: [] };

  let headerIdx = -1;
  let dayCol = 0;
  let slotCol = 1;
  let infoCol = 2;

  for (let r = 0; r < Math.min(4, rows.length); r++) {
    const cells = getDirectRowCells(rows[r]);
    if (cells.length < 2 || cells.length > 5) continue;
    let foundDay = -1;
    let foundSlot = -1;
    let foundInfo = -1;
    let colOffset = 0;
    for (const c of cells) {
      const span = Number(c.getAttribute('colspan') || '1') || 1;
      const t = (c.textContent || '').replace(/\s+/g, '');
      if (foundDay < 0 && /^(?:星期|周次|日期)$/.test(t)) foundDay = colOffset;
      else if (foundSlot < 0 && /^(?:节次|节|时间|课节)$/.test(t)) foundSlot = colOffset;
      else if (
        foundInfo < 0 &&
        /课表信息|课程信息|课程明细|课程内容|课表/.test(t)
      ) {
        foundInfo = colOffset;
      }
      colOffset += span;
    }

    if (foundDay >= 0 && foundInfo >= 0) {
      headerIdx = r;
      dayCol = foundDay;
      slotCol = foundSlot >= 0 ? foundSlot : -1;
      infoCol = foundInfo;
      break;
    }
  }

  // Heuristic detection even without explicit <th> header row (including mobile #kblist_table)
  if (headerIdx < 0) {
    const firstRowCols = getDirectRowCells(rows[0]).length;
    if (firstRowCols > 5) {
      return { entries: [] };
    }
    const distinctDays = new Set<number>();
    for (const row of rows.slice(0, 40)) {
      const firstCell = getDirectRowCells(row)[0];
      if (!firstCell) continue;
      const cellTrimmed = cleanUiNoise(firstCell.textContent || '').replace(
        /\s+/g,
        ''
      );
      if (
        !/^(?:星期[一二三四五六日天]|周[一二三四五六日天]|礼拜[一二三四五六日天])$/.test(
          cellTrimmed
        )
      ) {
        continue;
      }
      const d = parseDayHeaderIndex(cellTrimmed);
      if (d !== null) distinctDays.add(d);
    }
    const tableText = table.textContent || '';
    const hasWeekdayRowHeader = distinctDays.size >= 2;
    const hasHorizontalWeekHeader =
      getDirectRowCells(rows[0]).filter(
        (c) => parseDayHeaderIndex(c.textContent || '') !== null
      ).length >= 3;

    if (!hasWeekdayRowHeader || hasHorizontalWeekHeader) {
      return { entries: [] };
    }
    if (!hasKeyValueCourseFields(tableText) && !isWeekLine(tableText)) {
      return { entries: [] };
    }
    headerIdx = -1;
    dayCol = 0;
    slotCol = 1;
    infoCol = 2;
  }

  const occupied: Record<string, string> = {};
  const entries: ParsedCourseEntry[] = [];
  const detectedNamedSlots = new Map<number, TimeSlot>();
  let nextPreMorningSlot = 0;
  let nextLateCustomSlot = 13;
  let currentDay = 1;
  let currentSlots = { startSlot: 1, endSlot: 2 };
  let currentNamedSlotIndex: number | null = null;
  let currentNamedLabel = '';

  const resolveSlotLabelCell = (rawSlotText: string) => {
    const cleanSlot = cleanUiNoise(rawSlotText);
    const namedPeriod = detectNamedPeriodRow(cleanSlot);
    if (namedPeriod) {
      const existing = Array.from(detectedNamedSlots.values()).find(
        (s) => s.label === namedPeriod.label
      );
      let assignedIdx: number;
      if (existing) {
        assignedIdx = existing.index;
      } else if (namedPeriod.isPreMorning) {
        assignedIdx = nextPreMorningSlot;
        nextPreMorningSlot -= 1;
      } else {
        while (detectedNamedSlots.has(nextLateCustomSlot)) {
          nextLateCustomSlot += 1;
        }
        assignedIdx = nextLateCustomSlot;
        nextLateCustomSlot += 1;
      }
      if (!detectedNamedSlots.has(assignedIdx)) {
        const timeRange = parseTimeRangeFromText(cleanSlot);
        detectedNamedSlots.set(assignedIdx, {
          index: assignedIdx,
          start: timeRange?.start ?? '',
          end: timeRange?.end ?? '',
          period: namedPeriod.period,
          label: namedPeriod.label,
        });
      }
      currentSlots = { startSlot: assignedIdx, endSlot: assignedIdx };
      currentNamedSlotIndex = assignedIdx;
      currentNamedLabel = namedPeriod.label;
      return;
    }

    const strict = parseSlotStrict(cleanSlot);
    if (strict) {
      currentSlots = strict;
      currentNamedSlotIndex = null;
      currentNamedLabel = '';
    }
  };

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const cells = getDirectRowCells(rows[r]);
    if (cells.length === 0) continue;

    // Handle full-width weekday divider rows (e.g. <tr class="active"><td colspan="2">星期一</td></tr>)
    if (cells.length === 1) {
      const singleText = cleanUiNoise(cells[0].textContent || '').replace(
        /\s+/g,
        ''
      );
      if (
        /^(?:星期[一二三四五六日天]|周[一二三四五六日天]|礼拜[一二三四五六日天])$/.test(
          singleText
        )
      ) {
        const parsedDay = parseDayHeaderIndex(singleText);
        if (parsedDay !== null) {
          currentDay = parsedDay;
          continue;
        }
      }
    }

    // Resolve logical column mapping accounting for previous rowspans
    const rowCellsByCol = new Map<number, Element>();
    let colCursor = 0;

    for (const cell of cells) {
      while (occupied[`${r}:${colCursor}`]) {
        colCursor++;
      }
      const colspan = Number(cell.getAttribute('colspan') || '1') || 1;
      const rowspan = Number(cell.getAttribute('rowspan') || '1') || 1;
      rowCellsByCol.set(colCursor, cell);

      if (rowspan > 1 || colspan > 1) {
        for (let dr = 0; dr < rowspan; dr++) {
          for (let dc = 0; dc < colspan; dc++) {
            if (dr === 0 && dc === 0) continue;
            occupied[`${r + dr}:${colCursor + dc}`] = '1';
          }
        }
      }
      colCursor += colspan;
    }

    const dayCell = rowCellsByCol.get(dayCol);
    if (dayCell && cells.length !== 2) {
      const parsedDay = parseDayHeaderIndex(dayCell.textContent || '');
      if (parsedDay !== null) currentDay = parsedDay;
    }

    const slotCell = slotCol >= 0 ? rowCellsByCol.get(slotCol) : undefined;
    if (slotCell && cells.length !== 2) {
      resolveSlotLabelCell(slotCell.textContent || '');
    }

    let infoCell = rowCellsByCol.get(infoCol);
    if (!infoCell && cells.length === 1) {
      infoCell = cells[0];
    } else if (cells.length === 2) {
      const firstTxt = cleanUiNoise(cells[0].textContent || '');
      const firstCompact = firstTxt.replace(/\s+/g, '');
      const isPureDay = /^(?:星期[一二三四五六日天]|周[一二三四五六日天]|礼拜[一二三四五六日天])$/.test(
        firstCompact
      );
      if (isPureDay) {
        const firstDay = parseDayHeaderIndex(firstCompact);
        if (firstDay !== null) currentDay = firstDay;
      } else {
        resolveSlotLabelCell(firstTxt);
      }
      infoCell = cells[1];
    } else if (!infoCell && cells.length >= 3) {
      infoCell = cells[cells.length - 1];
    }

    if (!infoCell) continue;
    const infoTxt = (infoCell.textContent || '').trim();
    if (!infoTxt || /^无课程|暂无课程/.test(infoTxt)) continue;

    const cellEntries = hasKeyValueCourseFields(infoTxt)
      ? parseKeyValueCourseBlocks(infoCell, currentDay, currentSlots)
      : parseZhengfangOrGenericCell(infoCell, currentDay, currentSlots);

    if (currentNamedSlotIndex !== null) {
      for (const entry of cellEntries) {
        const isVirtualHighSingle =
          entry.startSlot === entry.endSlot && entry.startSlot >= 13;
        const nameMatchesNamedRow =
          Boolean(currentNamedLabel) &&
          (entry.name.includes(currentNamedLabel) ||
            /早读|早自习|晚读|晚自习/.test(entry.name));
        if (isVirtualHighSingle || nameMatchesNamedRow) {
          entry.startSlot = currentNamedSlotIndex;
          entry.endSlot = currentNamedSlotIndex;
        }
      }
    }

    entries.push(...cellEntries);
  }

  const extractedTimeSlots = Array.from(detectedNamedSlots.values()).sort(
    (a, b) => a.index - b.index
  );

  return {
    entries,
    extractedTimeSlots:
      extractedTimeSlots.length > 0 ? extractedTimeSlots : undefined,
  };
}

/**
 * Strategy B: Flat course detail / listing table
 * (e.g. columns like 课程名称 | 任课教师 | 上课时间(周数/节次) | 上课地点, and URP #infoTable / #other-course with rowspan).
 */
function tryParseFlatListTable(
  table: HTMLTableElement
): ParsedCourseEntry[] {
  const rows = getDirectTableRows(table);
  if (rows.length < 2) return [];

  let headerIdx = -1;
  let nameCol = -1;
  let teacherCol = -1;
  let timeCol = -1;
  let weekCol = -1;
  let dayCol = -1;
  let slotCol = -1;
  let locationCol = -1;

  for (let r = 0; r < Math.min(3, rows.length); r++) {
    const cells = getDirectRowCells(rows[r]);
    if (cells.length < 3) continue;
    let colOffset = 0;
    cells.forEach((c) => {
      const span = Number(c.getAttribute('colspan') || '1') || 1;
      const t = (c.textContent || '').replace(/\s+/g, '');
      if (nameCol < 0 && /课程名|课程名称|科目/.test(t)) nameCol = colOffset;
      else if (teacherCol < 0 && /教师|老师|主讲/.test(t)) teacherCol = colOffset;
      else if (
        timeCol < 0 &&
        /^(?:上课时间|时间地点|排课时间|时间|实验时间)$/.test(t)
      ) {
        timeCol = colOffset;
      } else if (weekCol < 0 && /周数|周次|起止周/.test(t)) {
        weekCol = colOffset;
      } else if (dayCol < 0 && /^(?:星期|周几)$/.test(t)) dayCol = colOffset;
      else if (slotCol < 0 && /节次|课节/.test(t)) slotCol = colOffset;
      else if (locationCol < 0 && /上课地点|地点|教室|场地/.test(t)) {
        locationCol = colOffset;
      }
      colOffset += span;
    });

    if (nameCol >= 0 && (timeCol >= 0 || weekCol >= 0 || dayCol >= 0)) {
      headerIdx = r;
      break;
    }
    nameCol = -1;
    teacherCol = -1;
    timeCol = -1;
    weekCol = -1;
    dayCol = -1;
    slotCol = -1;
    locationCol = -1;
  }

  if (headerIdx < 0) return [];

  const entries: ParsedCourseEntry[] = [];
  const occupied: Record<string, string> = {};
  const carriedCells: Record<string, Element> = {};

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const cells = getDirectRowCells(rows[r]);
    if (cells.length === 0) continue;

    const rowCellsByCol = new Map<number, Element>();
    let colCursor = 0;

    for (const cell of cells) {
      while (occupied[`${r}:${colCursor}`]) {
        if (carriedCells[`${r}:${colCursor}`] && !rowCellsByCol.has(colCursor)) {
          rowCellsByCol.set(colCursor, carriedCells[`${r}:${colCursor}`]);
        }
        colCursor++;
      }
      const colspan = Number(cell.getAttribute('colspan') || '1') || 1;
      const rowspan = Number(cell.getAttribute('rowspan') || '1') || 1;
      rowCellsByCol.set(colCursor, cell);

      if (rowspan > 1 || colspan > 1) {
        for (let dr = 0; dr < rowspan; dr++) {
          for (let dc = 0; dc < colspan; dc++) {
            if (dr === 0 && dc === 0) continue;
            occupied[`${r + dr}:${colCursor + dc}`] = '1';
            if (dc === 0) {
              carriedCells[`${r + dr}:${colCursor}`] = cell;
            }
          }
        }
      }
      colCursor += colspan;
    }
    while (occupied[`${r}:${colCursor}`]) {
      if (carriedCells[`${r}:${colCursor}`] && !rowCellsByCol.has(colCursor)) {
        rowCellsByCol.set(colCursor, carriedCells[`${r}:${colCursor}`]);
      }
      colCursor++;
    }

    const nameCell = rowCellsByCol.get(nameCol);
    const name = cleanCourseTitleLine(nameCell?.textContent || '');
    if (!name || isLegendOrNoiseLine(name)) continue;

    const teacher =
      teacherCol >= 0
        ? cleanUiNoise(rowCellsByCol.get(teacherCol)?.textContent || '')
        : '';
    const baseLocation =
      locationCol >= 0
        ? cleanUiNoise(
            (rowCellsByCol.get(locationCol)?.textContent || '').replace(
              /\s*(?:\/|>>)\s*/g,
              ' '
            )
          )
        : '';

    const timeRaw =
      timeCol >= 0 ? (rowCellsByCol.get(timeCol)?.textContent || '').trim() : '';

    if (timeRaw) {
      const segments = timeRaw
        .split(/[;；\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const seg of segments) {
        const d =
          parseDayHeaderIndex(seg) ??
          (dayCol >= 0
            ? parseDayHeaderIndex(rowCellsByCol.get(dayCol)?.textContent || '')
            : null);
        if (!d) continue;

        const braceWeek =
          seg.match(/[\{｛\[]([^}｝\]]*周[^}｝\]]*)[\}｝\]]/)?.[1] ||
          seg.match(/(?:第?\d[\d,\s\-~～]*(?:周\s*(?:\([单双]\)|[单双]周?)|(?:\([单双周]+\)|[单双]?周)))/)?.[0] ||
          (weekCol >= 0 ? rowCellsByCol.get(weekCol)?.textContent || '' : '') ||
          '1-16周';

        const segForSlot = seg
          .replace(/[\{｛\[][^}｝\]]*周[^}｝\]]*[\}｝\]]/g, ' ')
          .replace(/(?:第?\d[\d,\s\-~～]*(?:周\s*(?:\([单双]\)|[单双]周?)|(?:\([单双周]+\)|[单双]?周)))/g, ' ');
        const slotMatch =
          parseSlotStrict(segForSlot) ??
          (slotCol >= 0
            ? parseSlotStrict(rowCellsByCol.get(slotCol)?.textContent || '')
            : null) ??
          { startSlot: 1, endSlot: 2 };

        const segLocation =
          baseLocation ||
          seg
            .replace(/星期[一二三四五六日天]|周[一二三四五六日天]/g, '')
            .replace(/[\{｛][^}｝]*[\}｝]/g, '')
            .replace(/第?\d{1,2}\s*[-~～到]\s*\d{1,2}\s*节?/g, '')
            .replace(/\s*(?:\/|>>)\s*/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        entries.push({
          name,
          teacher: teacher || '未知教师',
          location: segLocation || '待定教室',
          dayOfWeek: d,
          startSlot: slotMatch.startSlot,
          endSlot: slotMatch.endSlot,
          weeks: parseWeekExpression(braceWeek),
          rawWeekText: braceWeek.trim(),
        });
      }
      continue;
    }

    const d =
      dayCol >= 0
        ? parseDayHeaderIndex(rowCellsByCol.get(dayCol)?.textContent || '')
        : null;
    if (!d) continue;
    const slots =
      (slotCol >= 0
        ? parseSlotStrict(rowCellsByCol.get(slotCol)?.textContent || '')
        : null) ?? {
        startSlot: 1,
        endSlot: 2,
      };
    const weekRaw =
      (weekCol >= 0 ? rowCellsByCol.get(weekCol)?.textContent?.trim() : '') ||
      '1-16周';

    entries.push({
      name,
      teacher: teacher || '未知教师',
      location: baseLocation || '待定教室',
      dayOfWeek: d,
      startSlot: slots.startSlot,
      endSlot: slots.endSlot,
      weeks: parseWeekExpression(weekRaw),
      rawWeekText: weekRaw,
    });
  }

  return entries;
}

/**
 * Strategy D: Plain-text / table-less timetable parser.
 * Supports segmented vertical-list text, key-value pasted text, and single-line schedule summaries.
 */
export function parseScheduleText(rawText: string): ParseResult {
  const warnings: string[] = [];
  if (!rawText || !rawText.trim()) {
    return {
      courses: [],
      schedules: [],
      entries: [],
      warnings: ['未提供可解析的课表文本'],
      strategyUsed: 'empty',
    };
  }

  const normalized = rawText
    .replace(/[０-９]/g, (ch) => String(ch.charCodeAt(0) - 0xff10))
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\t+/g, '  ')
    .trim();

  const lines = normalized
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => Boolean(l) && !isLegendOrNoiseLine(l));

  const entries: ParsedCourseEntry[] = [];
  let currentDay: number | null = null;
  let currentSlots: { startSlot: number; endSlot: number } | null = null;
  let bufferLines: string[] = [];

  const flushBuffer = () => {
    if (bufferLines.length === 0 || currentDay === null) {
      bufferLines = [];
      return;
    }
    const joined = bufferLines.join('\n');
    const slots = currentSlots ?? { startSlot: 1, endSlot: 2 };
    if (hasKeyValueCourseFields(joined)) {
      entries.push(...parseKeyValueCourseBlocks(joined, currentDay, slots));
    } else {
      const chunks = splitFlatLinesIntoCourseChunks(bufferLines);
      for (const ch of chunks) {
        const parsed = parseGenericBlockLines(ch, currentDay, slots);
        if (parsed) entries.push(parsed);
      }
    }
    bufferLines = [];
  };

  for (const line of lines) {
    // Pure weekday marker line (e.g. "星期一" or "周一")
    if (/^(?:星期[一二三四五六日天]|周[一二三四五六日天])$/.test(line)) {
      flushBuffer();
      currentDay = parseDayHeaderIndex(line);
      currentSlots = null;
      continue;
    }

    // Pure slot marker line (e.g. "14-14", "1-2", "第3-4节")
    if (
      /^(?:第?\d{1,2}\s*[-~～到]\s*\d{1,2}\s*节?|\d{1,2}-\d{1,2}|第\d{1,2}节)$/.test(
        line
      )
    ) {
      const strict = parseSlotStrict(line);
      if (strict && currentDay !== null) {
        flushBuffer();
        currentSlots = strict;
        continue;
      }
    }

    // Inline natural schedule line containing weekday + slot or week (e.g., "高等数学 星期一 1-2节 1-16周 东配206")
    const inlineDay = parseDayHeaderIndex(line);
    const weekToken = line.match(/第?\d+(?:\s*[-~～—–至到,，、]\s*\d+)*\s*[单双]?周(?:\s*[（(][单双]周?[）)]|[单双]周)?/);
    const slotToken = line.match(/第?\d{1,2}(?:\s*[-~～—–至到,，、]\s*\d{1,2})*\s*节/);
    if (inlineDay && (slotToken || weekToken) && !hasKeyValueCourseFields(line)) {
      flushBuffer();
      const weekMatch = weekToken?.[0] ?? '1-16周';
      const withoutWeek = weekToken ? line.replace(weekToken[0], ' ') : line;
      const slotText = slotToken?.[0] ?? withoutWeek.match(/(?:^|\s)(\d{1,2}[-~～]\d{1,2})(?=\s|$)/)?.[1];
      const strictSlot = slotText ? parseSlotStrict(slotText) : currentDay === inlineDay ? currentSlots : null;
      if (!strictSlot) {
        warnings.push(`未能确定节次，请补充后重试：${line}`);
        continue;
      }
      const remainder = withoutWeek
        .replace(/(?:星期|周|礼拜)[一二三四五六日天]|\b(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)\b/ig, ' ')
        .replace(slotText ?? '', ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const parts = remainder.split(/\s+/).filter(Boolean);
      const [name, ...details] = parts;
      const locIdx = details.findIndex(isLocationText);
      const location = locIdx < 0 ? '待定教室' : details[locIdx];
      const teacher = details.filter((_, index) => index !== locIdx).join(' ');

      if (name && !isLegendOrNoiseLine(name)) {
        entries.push({
          name: cleanCourseTitleLine(name),
          teacher: teacher || '未知教师',
          location: location || '待定教室',
          dayOfWeek: inlineDay,
          startSlot: strictSlot.startSlot,
          endSlot: strictSlot.endSlot,
          weeks: parseWeekExpression(weekMatch),
          rawWeekText: weekMatch,
        });
        continue;
      }
    }

    bufferLines.push(line);
  }
  flushBuffer();

  if (entries.length === 0) {
    return {
      courses: [],
      schedules: [],
      entries: [],
      warnings: warnings.length ? warnings : ['未能从文本中识别出有效的课程信息'],
      strategyUsed: 'empty',
    };
  }

  return normalizeEntriesToModels(entries, warnings, 'text');
}

function parseBitmapWeeks(bitmap: string): { weeks: number[]; raw: string } {
  const clean = bitmap.replace(/[^01]/g, '');
  if (!clean || !clean.includes('1')) {
    return { weeks: Array.from({ length: 16 }, (_, i) => i + 1), raw: '1-16周' };
  }
  const weeks: number[] = [];
  if (clean[0] === '1') {
    for (let i = 0; i < clean.length; i++) {
      if (clean[i] === '1') weeks.push(i + 1);
    }
  } else {
    for (let i = 1; i < clean.length; i++) {
      if (clean[i] === '1') weeks.push(i);
    }
  }
  if (weeks.length === 0) {
    return { weeks: Array.from({ length: 16 }, (_, i) => i + 1), raw: '1-16周' };
  }
  return {
    weeks,
    raw: `${weeks[0]}-${weeks[weeks.length - 1]}周`,
  };
}

function unquoteJsArg(arg: string): string {
  const trimmed = arg.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function splitJsArgs(argsStr: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: string | null = null;
  let parenDepth = 0;
  for (let i = 0; i < argsStr.length; i++) {
    const ch = argsStr[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && i + 1 < argsStr.length) {
        cur += argsStr[++i];
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '(') {
      parenDepth++;
      cur += ch;
    } else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      cur += ch;
    } else if (ch === ',' && parenDepth === 0) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Strategy E: Shuwei / EAMS <script> TaskActivity blocks
 * (e.g. `activity = new TaskActivity(...); index = 0*unitCount+0; table0.activities[index]...`).
 */
export function tryParseEamsTaskActivity(rawSource: string): ParseResult | null {
  if (!rawSource.includes('TaskActivity(')) return null;

  const unitMatch = rawSource.match(/var\s+unitCount\s*=\s*(\d+)/);
  const unitCount = unitMatch ? Math.max(1, Number(unitMatch[1])) : 12;

  const taskHeadRe = /new\s+TaskActivity\s*\(/g;
  const matches: Array<{ index: number; end: number; args: string[] }> = [];
  let m: RegExpExecArray | null;
  while ((m = taskHeadRe.exec(rawSource)) !== null) {
    let cursor = m.index + m[0].length;
    let depth = 1;
    let quote: string | null = null;
    while (cursor < rawSource.length && depth > 0) {
      const ch = rawSource[cursor];
      if (quote) {
        if (ch === '\\') cursor++;
        else if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '(') {
        depth++;
      } else if (ch === ')') {
        depth--;
      }
      cursor++;
    }
    if (depth === 0) {
      const argsBody = rawSource.slice(m.index + m[0].length, cursor - 1);
      matches.push({
        index: m.index,
        end: cursor,
        args: splitJsArgs(argsBody),
      });
    }
  }
  if (matches.length === 0) return null;

  const rawSlots: Array<{
    key: string;
    name: string;
    teacher: string;
    location: string;
    dayOfWeek: number;
    slot: number;
    weeks: number[];
    rawWeekText: string;
  }> = [];

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const prevEnd = i === 0 ? Math.max(0, cur.index - 800) : matches[i - 1].end;
    const preWindow = rawSource.slice(prevEnd, cur.index);
    const postStop =
      i + 1 < matches.length
        ? matches[i + 1].index
        : Math.min(rawSource.length, cur.end + 1500);
    const postWindow = rawSource.slice(cur.end, postStop);

    const pushedTeachers: string[] = [];
    const pushRe = /actTeacherName\.push\((["'])(.*?)\1\)/g;
    let pm: RegExpExecArray | null;
    while ((pm = pushRe.exec(preWindow)) !== null) {
      if (pm[2].trim()) pushedTeachers.push(pm[2].trim());
    }

    const args = cur.args;
    let teacher = unquoteJsArg(args[1] || '');
    if (/actTeacherName/i.test(teacher) || !teacher) {
      teacher = pushedTeachers.join(' ') || '未知教师';
    }
    const name = cleanCourseTitleLine(unquoteJsArg(args[3] || ''));
    const location = unquoteJsArg(args[5] || '') || '待定教室';
    const bitmap = unquoteJsArg(args[6] || '');
    if (!name) continue;

    const { weeks, raw: rawWeekText } = parseBitmapWeeks(bitmap);

    const idxRe = /index\s*=\s*(\d+)\s*\*\s*(?:unitCount|\d+)\s*\+\s*(\d+)/g;
    let im: RegExpExecArray | null;
    while ((im = idxRe.exec(postWindow)) !== null) {
      const dayIdx = Number(im[1]);
      const slotIdx = Number(im[2]);
      const dayOfWeek = dayIdx + 1;
      const slot = slotIdx + 1;
      if (dayOfWeek >= 1 && dayOfWeek <= 7 && slot >= 1 && slot <= Math.max(16, unitCount)) {
        rawSlots.push({
          key: `${name}|${teacher}|${location}|${weeks.join(',')}|${dayOfWeek}`,
          name,
          teacher,
          location,
          dayOfWeek,
          slot,
          weeks,
          rawWeekText,
        });
      }
    }
  }

  if (rawSlots.length === 0) return null;

  // Merge consecutive slots for the same activity on the same day
  const byKey = new Map<string, typeof rawSlots>();
  for (const s of rawSlots) {
    const list = byKey.get(s.key) || [];
    list.push(s);
    byKey.set(s.key, list);
  }

  const entries: ParsedCourseEntry[] = [];
  for (const group of byKey.values()) {
    group.sort((a, b) => a.slot - b.slot);
    let startSlot = group[0].slot;
    let endSlot = group[0].slot;
    for (let i = 1; i < group.length; i++) {
      if (group[i].slot <= endSlot + 1) {
        endSlot = Math.max(endSlot, group[i].slot);
      } else {
        entries.push({
          name: group[0].name,
          teacher: group[0].teacher,
          location: group[0].location,
          dayOfWeek: group[0].dayOfWeek,
          startSlot,
          endSlot,
          weeks: group[0].weeks,
          rawWeekText: group[0].rawWeekText,
        });
        startSlot = group[i].slot;
        endSlot = group[i].slot;
      }
    }
    entries.push({
      name: group[0].name,
      teacher: group[0].teacher,
      location: group[0].location,
      dayOfWeek: group[0].dayOfWeek,
      startSlot,
      endSlot,
      weeks: group[0].weeks,
      rawWeekText: group[0].rawWeekText,
    });
  }

  return entries.length > 0 ? normalizeEntriesToModels(entries, [], 'eams') : null;
}

function parseJsonDayValue(raw: unknown): number | null {
  if (typeof raw === 'number' && raw >= 1 && raw <= 7) return raw;
  const str = String(raw || '').trim();
  if (/^[1-7]$/.test(str)) return Number(str);
  return parseDayHeaderIndex(str);
}

function extractJsonPayloadRoot(rawData: unknown): unknown {
  let cur: unknown = rawData;
  for (let depth = 0; depth < 2; depth++) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) break;
    const obj = cur as Record<string, unknown>;
    if (
      Array.isArray(obj.sanitizedTablesHtml) ||
      Array.isArray(obj.tablesHtml) ||
      typeof obj.fallbackHtml === 'string' ||
      typeof obj.rawText === 'string' ||
      Array.isArray(obj.structuredItems) ||
      Array.isArray(obj.xkxx) ||
      Array.isArray(obj.dateList) ||
      Array.isArray(obj.kbList) ||
      Array.isArray(obj.rows) ||
      Array.isArray(obj.cells) ||
      (obj.version === 1 && Array.isArray(obj.courses) && Array.isArray(obj.schedules))
    ) {
      break;
    }
    const next = obj.data ?? obj.result ?? obj.body ?? obj.list;
    if (next && typeof next === 'object') {
      cur = next;
    } else {
      break;
    }
  }
  return cur;
}

/**
 * Strategy F: Direct JSON timetable parser (snapshot, AppState backup, URP/Zhengfang API, base.apk rows/cells).
 */
export function tryParseScheduleJson(rawText: string): ParseResult | null {
  const trimmed = stripJsonWrappers(rawText);
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(trimmed);
  } catch {
    return null;
  }

  const data = extractJsonPayloadRoot(parsedRaw);
  const entries: ParsedCourseEntry[] = [];
  const obj =
    data && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;

  // 0. CampusFlow diagnostic snapshot JSON or extracted payload JSON
  if (
    obj &&
    (Array.isArray(obj.sanitizedTablesHtml) ||
      Array.isArray(obj.tablesHtml) ||
      typeof obj.fallbackHtml === 'string' ||
      typeof obj.sanitizedApiJson === 'string' ||
      typeof obj.rawText === 'string' ||
      Array.isArray(obj.structuredItems))
  ) {
    const rawTables = Array.isArray(obj.sanitizedTablesHtml)
      ? obj.sanitizedTablesHtml
      : obj.tablesHtml;
    const tablesHtml = Array.isArray(rawTables)
      ? rawTables.filter(
          (t): t is string => typeof t === 'string' && t.trim().length > 0
        )
      : [];
    const fallbackHtml =
      typeof obj.fallbackHtml === 'string' && obj.fallbackHtml.trim()
        ? obj.fallbackHtml
        : undefined;
    const sanitizedApiJson =
      typeof obj.sanitizedApiJson === 'string' && obj.sanitizedApiJson.trim()
        ? obj.sanitizedApiJson.trim()
        : undefined;
    const payloadRawText =
      typeof obj.rawText === 'string' && obj.rawText.trim()
        ? obj.rawText
        : undefined;
    const structuredItems = Array.isArray(obj.structuredItems)
      ? (obj.structuredItems as ExtractedPayload['structuredItems'])
      : undefined;

    const snapCandidates: ParseResult[] = [];
    if (
      tablesHtml.length > 0 ||
      fallbackHtml ||
      payloadRawText ||
      (structuredItems && structuredItems.length > 0)
    ) {
      const snapRes = parseExtractedPayload({
        pageUrl: typeof obj.pageUrl === 'string' ? obj.pageUrl : undefined,
        title: typeof obj.title === 'string' ? obj.title : undefined,
        tablesHtml,
        fallbackHtml,
        rawText: payloadRawText,
        structuredItems,
      });
      if (snapRes.entries.length > 0) {
        snapCandidates.push(snapRes);
      }
    }

    if (sanitizedApiJson) {
      const apiRes = tryParseScheduleJson(sanitizedApiJson);
      if (apiRes && apiRes.entries.length > 0) {
        snapCandidates.push(apiRes);
      }
    }

    if (snapCandidates.length > 0) {
      snapCandidates.sort(compareParseCandidates);
      return snapCandidates[0];
    }
  }

  // 0.5 CampusFlow AppState JSON backup (timetables or direct courses + schedules)
  if (
    obj &&
    obj.version === 1 &&
    Array.isArray(obj.courses) &&
    Array.isArray(obj.schedules)
  ) {
    const activeProfile = Array.isArray(obj.timetables)
      ? (obj.timetables as Array<Record<string, unknown>>).find(
          (t) => t && t.id === obj.activeTimetableId
        ) || (obj.timetables as Array<Record<string, unknown>>)[0]
      : null;

    const coursesArr = Array.isArray(activeProfile?.courses)
      ? (activeProfile.courses as Array<Record<string, unknown>>)
      : (obj.courses as Array<Record<string, unknown>>);
    const schedulesArr = Array.isArray(activeProfile?.schedules)
      ? (activeProfile.schedules as Array<Record<string, unknown>>)
      : (obj.schedules as Array<Record<string, unknown>>);
    const semesterObj = (activeProfile?.semester || obj.semester) as
      | Record<string, unknown>
      | undefined;
    const backupTimeSlots = Array.isArray(semesterObj?.timeSlots)
      ? (semesterObj.timeSlots as TimeSlot[])
      : undefined;

    const courseById = new Map<string, Record<string, unknown>>();
    for (const c of coursesArr) {
      if (c && typeof c.id === 'string') {
        courseById.set(c.id, c);
      }
    }

    for (const s of schedulesArr) {
      if (!s || typeof s !== 'object') continue;
      const course =
        typeof s.courseId === 'string' ? courseById.get(s.courseId) : undefined;
      const name = cleanCourseTitleLine(
        String(course?.name || s.courseName || s.name || '')
      );
      const dayOfWeek = parseJsonDayValue(s.dayOfWeek ?? s.day);
      const startSlot = Number(s.startSlot || 0);
      const endSlot = Number(s.endSlot || startSlot);
      if (!name || !dayOfWeek || startSlot < 1 || endSlot < startSlot) continue;
      const weeks = Array.isArray(s.weeks)
        ? (s.weeks as unknown[])
            .map(Number)
            .filter((w) => Number.isFinite(w) && w >= 1 && w <= 30)
        : Array.from({ length: 16 }, (_, i) => i + 1);
      entries.push({
        name,
        teacher: cleanUiNoise(
          String(s.teacher || course?.teacher || '未知教师')
        ),
        location: cleanUiNoise(String(s.location || '待定教室')),
        dayOfWeek,
        startSlot,
        endSlot: Math.min(16, endSlot),
        weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
        rawWeekText: weeks.length > 0 ? weeks.join(',') + '周' : '1-16周',
      });
    }

    if (entries.length > 0) {
      return normalizeEntriesToModels(entries, [], 'json', backupTimeSlots);
    }
  }

  // 1. URP AJAX format: xkxx / dateList
  if (obj && (Array.isArray(obj.xkxx) || Array.isArray(obj.dateList))) {
    const handleUrpCourse = (courseObj: Record<string, unknown>) => {
      const name = cleanCourseTitleLine(String(courseObj.courseName || ''));
      const teacher =
        cleanUiNoise(String(courseObj.attendClassTeacher || '')) || '未知教师';
      const tpList = Array.isArray(courseObj.timeAndPlaceList)
        ? (courseObj.timeAndPlaceList as Array<Record<string, unknown>>)
        : [];
      for (const tp of tpList) {
        const dayOfWeek = parseJsonDayValue(tp.classDay);
        const startSlot = Number(tp.classSessions || 0);
        const cont = Math.max(1, Number(tp.continuingSession || 1));
        if (!name || !dayOfWeek || startSlot < 1 || startSlot > 16) continue;
        const endSlot = Math.min(16, startSlot + cont - 1);
        const weekDesc =
          cleanUiNoise(String(tp.weekDescription || '1-16周')) || '1-16周';
        const location =
          [tp.campusName, tp.teachingBuildingName, tp.classroomName]
            .map((v) => cleanUiNoise(String(v || '')))
            .filter(Boolean)
            .join(' ') || '待定教室';
        entries.push({
          name,
          teacher,
          location,
          dayOfWeek,
          startSlot,
          endSlot,
          weeks: parseWeekExpression(weekDesc),
          rawWeekText: weekDesc,
        });
      }
    };

    if (Array.isArray(obj.xkxx)) {
      for (const bucket of obj.xkxx) {
        if (bucket && typeof bucket === 'object') {
          for (const val of Object.values(bucket as Record<string, unknown>)) {
            if (val && typeof val === 'object') {
              handleUrpCourse(val as Record<string, unknown>);
            }
          }
        }
      }
    }

    if (entries.length === 0 && Array.isArray(obj.dateList)) {
      for (const plan of obj.dateList) {
        if (
          plan &&
          typeof plan === 'object' &&
          Array.isArray((plan as Record<string, unknown>).selectCourseList)
        ) {
          for (const sc of (plan as Record<string, unknown>)
            .selectCourseList as Array<Record<string, unknown>>) {
            handleUrpCourse(sc);
          }
        }
      }
    }
  }

  // 2. Compatible grid/list JSON { cells: [...] } (from compatible DOM extractors)
  if (obj && Array.isArray(obj.cells)) {
    for (const rawCell of obj.cells as Array<Record<string, unknown>>) {
      if (!rawCell || typeof rawCell !== 'object') continue;
      const dayOfWeek = parseJsonDayValue(
        rawCell.day ?? rawCell.dayOfWeek ?? rawCell.xqj ?? rawCell.dayText
      );
      if (!dayOfWeek) continue;
      const periodStr = cleanUiNoise(String(rawCell.period || rawCell.jcs || ''));
      const strictPeriod = periodStr ? parseSlotStrict(periodStr) : null;
      const defaultSlots = strictPeriod || { startSlot: 1, endSlot: 2 };

      if (rawCell.name) {
        const name = cleanCourseTitleLine(String(rawCell.name || ''));
        if (!name || isLikelyHeaderOrTimeLine(name)) continue;
        const parsedTiming = parseTimingAndPeriod(
          String(rawCell.timing || rawCell.weeks || rawCell.text || ''),
          defaultSlots,
          periodStr || undefined
        );
        entries.push({
          name,
          teacher: cleanUiNoise(String(rawCell.teacher || '')) || '未知教师',
          location: cleanUiNoise(String(rawCell.location || '')) || '待定教室',
          dayOfWeek,
          startSlot: parsedTiming.startSlot,
          endSlot: parsedTiming.endSlot,
          weeks: parsedTiming.weeks,
          rawWeekText: parsedTiming.rawWeekText,
        });
        continue;
      }

      const rawCellText = String(rawCell.text || '').trim();
      if (!rawCellText) continue;
      if (hasKeyValueCourseFields(rawCellText)) {
        entries.push(
          ...parseKeyValueCourseBlocks(rawCellText, dayOfWeek, defaultSlots)
        );
      } else {
        const lines = rawCellText
          .split(/\r?\n+/)
          .map((l) => cleanUiNoise(l))
          .filter((l) => Boolean(l) && !isLegendOrNoiseLine(l));
        const groups = splitFlatLinesIntoCourseChunks(lines);
        for (const group of groups) {
          const parsed = parseGenericBlockLines(group, dayOfWeek, defaultSlots);
          if (parsed) entries.push(parsed);
        }
      }
    }
  }

  // 3. Zhengfang kbList / structured rows JSON / generic array
  const listCandidate =
    obj && Array.isArray(obj.kbList)
      ? (obj.kbList as Array<Record<string, unknown>>)
      : obj && Array.isArray(obj.rows)
        ? (obj.rows as Array<Record<string, unknown>>)
        : Array.isArray(data)
          ? (data as Array<Record<string, unknown>>)
          : [];

  for (const item of listCandidate) {
    if (!item || typeof item !== 'object') continue;
    const name = cleanCourseTitleLine(
      String(item.kcmc || item.courseName || item.name || '')
    );
    const dayOfWeek = parseJsonDayValue(
      item.xqj ?? item.xqjmc ?? item.dayOfWeek ?? item.classDay ?? item.day
    );
    if (!name || !dayOfWeek) continue;

    const timingStr = cleanUiNoise(String(item.timing || ''));
    const slotExpr = cleanUiNoise(String(item.jcs || item.jcor || item.period || ''));
    const startSlotNum = Number(item.startSlot || 0);
    const endSlotNum = Number(item.endSlot || item.startSlot || 0);
    const explicitPeriod =
      slotExpr ||
      (startSlotNum >= 1 && endSlotNum >= startSlotNum
        ? `${startSlotNum}-${endSlotNum}节`
        : '');

    if (timingStr) {
      const parsedTiming = parseTimingAndPeriod(
        timingStr,
        { startSlot: startSlotNum || 1, endSlot: endSlotNum || 2 },
        explicitPeriod || undefined
      );
      const weeksOverride = Array.isArray(item.weeks)
        ? (item.weeks as unknown[])
            .map(Number)
            .filter((w) => Number.isFinite(w) && w >= 1 && w <= 30)
        : null;
      entries.push({
        name,
        teacher: cleanUiNoise(String(item.xm || item.teacher || '')) || '未知教师',
        location:
          [item.xqmc, item.cdmc, item.location]
            .map((v) => cleanUiNoise(String(v || '')))
            .filter(Boolean)
            .join(' ') || '待定教室',
        dayOfWeek,
        startSlot: parsedTiming.startSlot,
        endSlot: parsedTiming.endSlot,
        weeks:
          weeksOverride && weeksOverride.length > 0
            ? weeksOverride
            : parsedTiming.weeks,
        rawWeekText: parsedTiming.rawWeekText,
      });
      continue;
    }

    const slotParsed =
      (explicitPeriod ? parseSlotStrict(explicitPeriod) : null) ??
      (startSlotNum >= 1
        ? {
            startSlot: startSlotNum,
            endSlot: Math.max(startSlotNum, endSlotNum || startSlotNum),
          }
        : null);
    if (!slotParsed) continue;

    const weeksOverride = Array.isArray(item.weeks)
      ? (item.weeks as unknown[])
          .map(Number)
          .filter((w) => Number.isFinite(w) && w >= 1 && w <= 30)
      : null;
    const weekRaw = cleanUiNoise(
      String(item.zcd || item.weekDescription || (typeof item.weeks === 'string' ? item.weeks : '') || '1-16周')
    );
    const teacher =
      cleanUiNoise(String(item.xm || item.teacher || '')) || '未知教师';
    const location =
      [item.xqmc, item.cdmc, item.location]
        .map((v) => cleanUiNoise(String(v || '')))
        .filter(Boolean)
        .join(' ') || '待定教室';

    entries.push({
      name,
      teacher,
      location,
      dayOfWeek,
      startSlot: slotParsed.startSlot,
      endSlot: slotParsed.endSlot,
      weeks:
        weeksOverride && weeksOverride.length > 0
          ? weeksOverride
          : parseWeekExpression(weekRaw),
      rawWeekText: weekRaw,
    });
  }

  // Remap virtual high single-slots for named reading/self-study periods in kbList JSON (e.g. 早读 (14-14节))
  const jsonNamedSlots = new Map<number, TimeSlot>();
  for (const e of entries) {
    if (e.startSlot === e.endSlot && e.startSlot >= 13) {
      if (/早读|早自习/.test(e.name)) {
        const label = e.name.includes('早自习') ? '早自习' : '早读';
        e.startSlot = 0;
        e.endSlot = 0;
        if (!jsonNamedSlots.has(0)) {
          jsonNamedSlots.set(0, {
            index: 0,
            start: '',
            end: '',
            period: 'morning',
            label,
          });
        }
      } else if (/晚读|晚自习/.test(e.name)) {
        const label = e.name.includes('晚自习') ? '晚自习' : '晚读';
        if (!jsonNamedSlots.has(e.startSlot)) {
          jsonNamedSlots.set(e.startSlot, {
            index: e.startSlot,
            start: '',
            end: '',
            period: 'evening',
            label,
          });
        }
      }
    }
  }
  const extraSlots =
    jsonNamedSlots.size > 0
      ? Array.from(jsonNamedSlots.values()).sort((a, b) => a.index - b.index)
      : undefined;

  return entries.length > 0
    ? normalizeEntriesToModels(entries, [], 'json', extraSlots)
    : null;
}

function compareParseCandidates(a: ParseResult, b: ParseResult): number {
  if (b.entries.length !== a.entries.length) {
    return b.entries.length - a.entries.length;
  }
  const aSlots = a.extractedTimeSlots?.length || 0;
  const bSlots = b.extractedTimeSlots?.length || 0;
  if (bSlots !== aSlots) {
    return bSlots - aSlots;
  }
  return b.courses.length - a.courses.length;
}

/**
 * Parse raw HTML (containing one or more <table> elements, list layouts, JSON, scripts, or plain text)
 * into CampusFlow courses & schedules.
 */
export function parseScheduleHtml(rawHtml: string): ParseResult {
  const warnings: string[] = [];
  if (!rawHtml || !rawHtml.trim()) {
    return {
      courses: [],
      schedules: [],
      entries: [],
      warnings: ['未提供可解析的网页 HTML 内容'],
      strategyUsed: 'empty',
    };
  }

  const trimmed = stripJsonWrappers(rawHtml);

  // Direct iCalendar (.ics) import
  if (/BEGIN:VCALENDAR/i.test(trimmed) && /BEGIN:VEVENT/i.test(trimmed)) {
    return parseScheduleIcs(rawHtml);
  }

  // Direct JSON paste (snapshot, AppState backup, URP/Zhengfang API, base.apk rows/cells)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const jsonRes = tryParseScheduleJson(trimmed);
    if (jsonRes && jsonRes.courses.length > 0) {
      return jsonRes;
    }
  }

  // Shuwei / EAMS inline <script> TaskActivity extraction (must run before DOM parsing)
  if (trimmed.includes('TaskActivity(')) {
    const eamsRes = tryParseEamsTaskActivity(trimmed);
    if (eamsRes && eamsRes.courses.length > 0) {
      return eamsRes;
    }
  }

  // Pure text paste without HTML tags -> go directly to text parser
  if (!/<[a-z][\s\S]*>/i.test(trimmed)) {
    return parseScheduleText(trimmed);
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  const tables = Array.from(doc.querySelectorAll('table'));
  const candidates: ParseResult[] = [];

  // Check for embedded captured schedule JSON (from built-in browser "导出 HTML")
  const embeddedScripts = Array.from(
    doc.querySelectorAll('script#campusflow-captured-schedule')
  );
  for (const scriptEl of embeddedScripts) {
    const scriptText = (scriptEl.textContent || '')
      .replace(/<\\\//g, '</')
      .trim();
    if (scriptText) {
      const embeddedRes = tryParseScheduleJson(scriptText);
      if (embeddedRes && embeddedRes.entries.length > 0) {
        candidates.push(embeddedRes);
      }
    }
  }

  const isStaticAjaxShell =
    /ajaxStudentSchedule|xskbcx_cxXsgrkb|kbgrid_table_0/.test(rawHtml) &&
    (/<div[^>]+id=["']mycoursetable["'][^>]*>\s*<\/div>/i.test(rawHtml) ||
      /<div[^>]+id=["']infoTable["'][^>]*>\s*<\/div>/i.test(rawHtml));

  if (tables.length === 0) {
    if (candidates.length > 0) {
      candidates.sort(compareParseCandidates);
      return candidates[0];
    }
    const textFallback = parseScheduleText(doc.body?.textContent || rawHtml);
    if (textFallback.courses.length > 0) {
      return textFallback;
    }
    return {
      courses: [],
      schedules: [],
      entries: [],
      warnings: [
        isStaticAjaxShell
          ? '检测到这是异步加载课表的网页静态源码（如 URP / 正方系统的「查看源代码」，实际课程需登录后由接口动态填充）。请改用：①「内置浏览器」登录后抓取；②在 F12 Elements 面板右键复制 <body> 的 outerHTML 或粘贴课表 JSON 接口返回；③导出课表 PDF 后使用「PDF 导入」。'
          : '当前页面内容中未检测到可识别的课表结构',
      ],
      strategyUsed: 'empty',
    };
  }

  // Score and evaluate each table across grid, vertical_list, and flat_table strategies
  let bestGridTable: HTMLTableElement | null = null;
  let bestGridScore = -1;
  let detectedGridStrategy: ParseResult['strategyUsed'] = 'generic';

  for (const table of tables) {
    // Strategy A: Vertical list table (e.g., Zhengfang list view: 星期 | 节次 | 课表信息)
    const verticalParsed = tryParseVerticalListTable(table);
    if (verticalParsed.entries.length > 0) {
      candidates.push(
        normalizeEntriesToModels(
          verticalParsed.entries,
          [...warnings],
          'vertical_list',
          verticalParsed.extractedTimeSlots
        )
      );
      continue;
    }

    // Strategy B: Flat listing table (e.g., 课程名称 | 教师 | 上课时间 | 地点)
    const flatEntries = tryParseFlatListTable(table);
    if (flatEntries.length > 0) {
      candidates.push(
        normalizeEntriesToModels(flatEntries, [...warnings], 'flat_table')
      );
      continue;
    }

    // Strategy C scoring: Traditional 2D grid table
    const id = (table.id || '').toLowerCase();
    const cls = (table.className || '').toLowerCase();
    const text = table.textContent || '';
    let score = 0;
    let tblStrategy: ParseResult['strategyUsed'] = 'generic';

    if (id.includes('kbtable') || table.querySelector('.kbcontent')) {
      score += 50;
      tblStrategy = 'qiangzhi';
    } else if (
      id.includes('coursetable') ||
      Boolean(table.querySelector('.class_div'))
    ) {
      score += 48;
      tblStrategy = 'urp';
    } else if (
      id.includes('kbgrid') ||
      id.includes('ylkbtable') ||
      table.querySelector('.timetable_con')
    ) {
      score += 45;
      tblStrategy = 'zhengfang';
    } else if (cls.includes('urp') || id.includes('course')) {
      score += 30;
      tblStrategy = 'urp';
    }

    if (table.querySelector('table')) {
      score -= 45;
    }

    const weekdayHits = [
      /星期一|周一/,
      /星期二|周二/,
      /星期三|周三/,
      /星期四|周四/,
      /星期五|周五/,
    ].filter((re) => re.test(text)).length;
    score += weekdayHits * 8;
    score += Math.min(20, getDirectTableRows(table).length);

    if (score > bestGridScore) {
      bestGridScore = score;
      bestGridTable = table;
      detectedGridStrategy = tblStrategy;
    }
  }

  if (bestGridTable && bestGridScore >= 16) {
    const gridRes = parseGridTable(
      bestGridTable,
      detectedGridStrategy,
      [...warnings]
    );
    if (gridRes.entries.length > 0 || candidates.length === 0) {
      candidates.push(gridRes);
    }
  }

  if (candidates.length > 0) {
    candidates.sort(compareParseCandidates);
    if (candidates[0].entries.length > 0) {
      return candidates[0];
    }
  }

  // Final fallback: reconstruct from body plain text
  const textFallback = parseScheduleText(doc.body?.textContent || rawHtml);
  if (textFallback.courses.length > 0) {
    return textFallback;
  }

  return {
    courses: [],
    schedules: [],
    entries: [],
    warnings: [
      isStaticAjaxShell
        ? '检测到这是异步加载课表的网页静态源码（如 URP / 正方系统的「查看源代码」，实际课程需登录后由接口动态填充）。请改用：①「内置浏览器」登录后抓取；②在 F12 Elements 面板右键复制 <body> 的 outerHTML 或粘贴课表 JSON 接口返回；③导出课表 PDF 后使用「PDF 导入」。'
        : '已读取页面，但未识别出有效的课表排课数据，请确认已进入【个人课表】页面或尝试 PDF / 列表视图导入',
    ],
    strategyUsed: 'empty',
  };
}

function detectNamedPeriodRow(text: string): {
  label: string;
  period: TimeSlot['period'];
  isPreMorning: boolean;
} | null {
  const t = cleanUiNoise(text).replace(/\s+/g, '');
  if (!t) return null;
  if (/早读|早自习/.test(t)) {
    return {
      label: t.includes('早自习') ? '早自习' : '早读',
      period: 'morning',
      isPreMorning: true,
    };
  }
  if (/午读|午休/.test(t)) {
    return {
      label: t.includes('午休') ? '午休' : '午读',
      period: 'afternoon',
      isPreMorning: false,
    };
  }
  if (/晚读|晚自习/.test(t)) {
    return {
      label: t.includes('晚自习') ? '晚自习' : '晚读',
      period: 'evening',
      isPreMorning: false,
    };
  }
  return null;
}

function parseGridTable(
  bestTable: HTMLTableElement,
  detectedStrategy: ParseResult['strategyUsed'],
  warnings: string[]
): ParseResult {

  const rows = getDirectTableRows(bestTable);
  let dayColumnMap: Map<number, number> = new Map();
  let headerRowIdx = -1;
  let headerTotalCols = 0;

  for (let r = 0; r < Math.min(4, rows.length); r++) {
    const cells = getDirectRowCells(rows[r]);
    const tempMap = new Map<number, number>();
    let colOffset = 0;
    let foundDays = 0;

    for (const cell of cells) {
      const span = Number(cell.getAttribute('colspan') || '1') || 1;
      const day = parseDayHeaderIndex(cell.textContent || '');
      if (day !== null) {
        foundDays++;
        // Map EVERY spanned sub-column to this weekday so side-by-side cards both resolve!
        for (let k = 0; k < span; k++) {
          tempMap.set(colOffset + k, day);
        }
      }
      colOffset += span;
    }

    if (foundDays >= 3) {
      dayColumnMap = tempMap;
      headerRowIdx = r;
      headerTotalCols = colOffset;
      break;
    }
  }

  // Fallback column mapping: only assume col 1..7 = Mon..Sun if rows are wide enough (>= 6 cols)
  if (dayColumnMap.size === 0) {
    const maxCols = rows.reduce((m, row) => {
      const count = getDirectRowCells(row).reduce(
        (s, c) => s + (Number(c.getAttribute('colspan') || '1') || 1),
        0
      );
      return Math.max(m, count);
    }, 0);
    if (maxCols < 5) {
      return normalizeEntriesToModels([], warnings, detectedStrategy);
    }
    for (let d = 1; d <= 7; d++) {
      dayColumnMap.set(d, d);
    }
    headerRowIdx = 0;
    headerTotalCols = maxCols;
    warnings.push('表头星期列采用标准位置推断（第 2~8 列对应周一~周日）');
  }

  // Detect leading-column offset when body rows have an extra period-group column ("上午"/"下午")
  // that the header row did not cover with colspan="2".
  if (headerRowIdx + 1 < rows.length) {
    const sampleBodyCells = getDirectRowCells(rows[headerRowIdx + 1]);
    const bodyLogicalCols = sampleBodyCells.reduce(
      (sum, c) => sum + (Number(c.getAttribute('colspan') || '1') || 1),
      0
    );
    const colDelta = bodyLogicalCols - headerTotalCols;
    if (colDelta > 0 && colDelta <= 2) {
      const shifted = new Map<number, number>();
      for (const [colIdx, day] of dayColumnMap.entries()) {
        shifted.set(colIdx + colDelta, day);
      }
      dayColumnMap = shifted;
    }
  }

  const firstWeekdayCol = Math.min(...Array.from(dayColumnMap.keys()));

  // Pre-scan slot bounds per row to support accurate rowspan -> endSlot resolution
  const rowSlotBounds: Array<{ startSlot: number; endSlot: number } | null> =
    new Array(rows.length).fill(null);
  const scanOccupied: Record<string, number> = {};
  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const cells = getDirectRowCells(rows[r]);
    let colCursor = 0;
    let foundBound: { startSlot: number; endSlot: number } | null = null;
    for (const cell of cells) {
      while (scanOccupied[`${r}:${colCursor}`]) {
        colCursor++;
      }
      const colspan = Number(cell.getAttribute('colspan') || '1') || 1;
      const rowspan = Number(cell.getAttribute('rowspan') || '1') || 1;
      if (rowspan > 1 || colspan > 1) {
        for (let dr = 0; dr < rowspan; dr++) {
          for (let dc = 0; dc < colspan; dc++) {
            if (dr === 0 && dc === 0) continue;
            scanOccupied[`${r + dr}:${colCursor + dc}`] = 1;
          }
        }
      }
      if (colCursor < firstWeekdayCol) {
        const cellText = cleanUiNoise(cell.textContent || '');
        const cnIdx = parseChineseSlotIndex(cellText);
        if (cnIdx !== null) {
          foundBound = { startSlot: cnIdx, endSlot: cnIdx };
        } else {
          const parsedRowSlot = parseSlotExpression(cellText, -1, -1);
          if (parsedRowSlot.startSlot > 0) {
            foundBound = parsedRowSlot;
          }
        }
      }
      colCursor += colspan;
    }
    rowSlotBounds[r] = foundBound;
  }

  const occupied: Record<string, number> = {};
  const entries: ParsedCourseEntry[] = [];
  const detectedTimeSlotsMap = new Map<number, TimeSlot>();
  let classRowCounter = 0;
  let nextPreMorningSlot = 0;
  let nextLateCustomSlot = 13;

  const isQiangzhi =
    bestTable.id === 'kbtable' || Boolean(bestTable.querySelector('.kbcontent'));
  if (isQiangzhi) detectedStrategy = 'qiangzhi';

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const cells = getDirectRowCells(rows[r]);
    if (cells.length === 0) continue;

    const firstCellText = (cells[0].textContent || '').trim();
    if (/备注|说明|合计/.test(firstCellText) && cells.length <= 3) {
      continue;
    }

    // Collect leading non-weekday label texts (e.g., "上午", "早上", "早读", "第一节(08:00-08:45)")
    let colCursor = 0;
    let rowSlotIndex: number | null = null;
    let rowNamedSlotIndex: number | null = null;
    let rowNamedLabel = '';
    let rowSlotFallback = inferRowSlots(firstCellText, classRowCounter);

    for (const cell of cells) {
      while (occupied[`${r}:${colCursor}`]) {
        colCursor++;
      }

      const colspan = Number(cell.getAttribute('colspan') || '1') || 1;
      const rowspan = Number(cell.getAttribute('rowspan') || '1') || 1;

      if (rowspan > 1 || colspan > 1) {
        for (let dr = 0; dr < rowspan; dr++) {
          for (let dc = 0; dc < colspan; dc++) {
            if (dr === 0 && dc === 0) continue;
            occupied[`${r + dr}:${colCursor + dc}`] = 1;
          }
        }
      }

      const cellText = cleanUiNoise(cell.textContent || '');

      if (colCursor < firstWeekdayCol) {
        const cnIdx = parseChineseSlotIndex(cellText);
        const timeRange = parseTimeRangeFromText(cellText);
        const namedPeriod = detectNamedPeriodRow(cellText);
        if (cnIdx !== null) {
          rowSlotIndex = cnIdx;
          rowSlotFallback = { startSlot: cnIdx, endSlot: cnIdx };
          if (timeRange && !detectedTimeSlotsMap.has(cnIdx)) {
            detectedTimeSlotsMap.set(cnIdx, {
              index: cnIdx,
              start: timeRange.start,
              end: timeRange.end,
              period: timeRange.period,
            });
          }
        } else {
          const parsedRowSlot = parseSlotExpression(cellText, -1, -1);
          if (parsedRowSlot.startSlot > 0) {
            rowSlotFallback = parsedRowSlot;
            if (namedPeriod && !detectedTimeSlotsMap.has(parsedRowSlot.startSlot)) {
              detectedTimeSlotsMap.set(parsedRowSlot.startSlot, {
                index: parsedRowSlot.startSlot,
                start: timeRange?.start ?? '',
                end: timeRange?.end ?? '',
                period: namedPeriod.period,
                label: namedPeriod.label,
              });
              rowNamedSlotIndex = parsedRowSlot.startSlot;
              rowNamedLabel = namedPeriod.label;
            }
          } else if (namedPeriod) {
            let assignedIdx: number;
            if (namedPeriod.isPreMorning) {
              assignedIdx = nextPreMorningSlot;
              nextPreMorningSlot -= 1;
            } else {
              while (detectedTimeSlotsMap.has(nextLateCustomSlot)) {
                nextLateCustomSlot += 1;
              }
              assignedIdx = nextLateCustomSlot;
              nextLateCustomSlot += 1;
            }
            rowSlotIndex = assignedIdx;
            rowNamedSlotIndex = assignedIdx;
            rowNamedLabel = namedPeriod.label;
            rowSlotFallback = { startSlot: assignedIdx, endSlot: assignedIdx };
            if (!detectedTimeSlotsMap.has(assignedIdx)) {
              detectedTimeSlotsMap.set(assignedIdx, {
                index: assignedIdx,
                start: timeRange?.start ?? '',
                end: timeRange?.end ?? '',
                period: namedPeriod.period,
                label: namedPeriod.label,
              });
            }
          }
        }
      } else {
        const dayOfWeek = dayColumnMap.get(colCursor);
        if (dayOfWeek !== undefined) {
          const baseStart = rowSlotIndex ?? rowSlotFallback.startSlot;
          let cellSlots = rowSlotFallback;
          if (rowspan > 1) {
            const endRowIdx = Math.min(rows.length - 1, r + rowspan - 1);
            const endRowBound = rowSlotBounds[endRowIdx];
            const resolvedEnd =
              endRowBound && endRowBound.endSlot >= baseStart
                ? endRowBound.endSlot
                : Math.min(24, baseStart + rowspan - 1);
            cellSlots = { startSlot: baseStart, endSlot: resolvedEnd };
          }

          const parsedCell = isQiangzhi
            ? parseQiangzhiCell(cell, dayOfWeek, cellSlots, warnings)
            : parseZhengfangOrGenericCell(cell, dayOfWeek, cellSlots);

          if (rowNamedSlotIndex !== null) {
            for (const entry of parsedCell) {
              const isVirtualHighSingle =
                entry.startSlot === entry.endSlot && entry.startSlot >= 13;
              const nameMatchesNamedRow =
                Boolean(rowNamedLabel) &&
                (entry.name.includes(rowNamedLabel) ||
                  /早读|早自习|晚读|晚自习/.test(entry.name));
              if (isVirtualHighSingle || nameMatchesNamedRow) {
                entry.startSlot = rowNamedSlotIndex;
                entry.endSlot = rowNamedSlotIndex;
              }
            }
          }

          entries.push(...parsedCell);
        }
      }

      colCursor += colspan;
    }

    classRowCounter++;
  }

  const extractedTimeSlots = Array.from(detectedTimeSlotsMap.values()).sort(
    (a, b) => a.index - b.index
  );

  return normalizeEntriesToModels(
    entries,
    warnings,
    detectedStrategy,
    extractedTimeSlots.length > 0 ? extractedTimeSlots : undefined
  );
}

export function parseExtractedPayload(payload: ExtractedPayload): ParseResult {
  const candidates: ParseResult[] = [];
  if (payload.tablesHtml && payload.tablesHtml.length > 0) {
    for (const tblHtml of payload.tablesHtml) {
      const res = parseScheduleHtml(tblHtml);
      if (res.entries.length > 0) candidates.push(res);
    }
    if (payload.tablesHtml.length > 1) {
      const combinedRes = parseScheduleHtml(payload.tablesHtml.join('\n'));
      if (combinedRes.entries.length > 0) candidates.push(combinedRes);
    }
  }

  if (payload.fallbackHtml) {
    const fallbackRes = parseScheduleHtml(payload.fallbackHtml);
    if (fallbackRes.entries.length > 0) {
      candidates.push(fallbackRes);
    }
  }

  if (candidates.length > 0) {
    candidates.sort(compareParseCandidates);
    return candidates[0];
  }

  if (payload.rawText) {
    const textRes = parseScheduleText(payload.rawText);
    if (textRes.courses.length > 0) {
      return textRes;
    }
  }

  if (payload.structuredItems && payload.structuredItems.length > 0) {
    const entries: ParsedCourseEntry[] = payload.structuredItems.map(
      (item) => ({
        name: item.name,
        teacher: item.teacher || '未知教师',
        location: item.location || '待定教室',
        dayOfWeek: item.dayOfWeek,
        startSlot: item.startSlot,
        endSlot: item.endSlot,
        weeks: parseWeekExpression(item.weekText),
        rawWeekText: item.weekText,
      })
    );
    return normalizeEntriesToModels(entries, [], 'generic');
  }

  return {
    courses: [],
    schedules: [],
    entries: [],
    warnings: [
      '未能在当前教务网页中找到课表数据，请先点开「个人课表 / 学期理论课表」再尝试导入。',
    ],
    strategyUsed: 'empty',
  };
}

export function normalizeEntriesToModels(
  entries: ParsedCourseEntry[],
  warnings: string[],
  strategyUsed: ParseResult['strategyUsed'],
  extractedTimeSlots?: TimeSlot[]
): ParseResult {
  const seenKeys = new Set<string>();
  const uniqueEntries: ParsedCourseEntry[] = [];

  for (const e of entries) {
    const key = `${e.name}|${e.teacher}|${e.dayOfWeek}|${e.startSlot}-${e.endSlot}|${e.weeks.join(',')}|${e.location}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    uniqueEntries.push(e);
  }

  // Group Course by name so identical course across different weeks/teachers/rooms shares one color
  const courseMap = new Map<string, Course>();
  const schedules: CourseSchedule[] = [];
  let colorIdx = 0;

  for (const entry of uniqueEntries) {
    const courseKey = entry.name;
    let course = courseMap.get(courseKey);
    if (!course) {
      const color =
        COURSE_COLOR_PALETTE[colorIdx % COURSE_COLOR_PALETTE.length].id;
      colorIdx++;
      course = {
        id: `c-imp-${courseMap.size + 1}-${Date.now().toString(36)}`,
        name: entry.name,
        teacher: entry.teacher,
        color,
        source: 'tcu_import',
      };
      courseMap.set(courseKey, course);
    }

    schedules.push({
      id: `s-imp-${schedules.length + 1}-${Date.now().toString(36)}`,
      courseId: course.id,
      dayOfWeek: entry.dayOfWeek,
      startSlot: entry.startSlot,
      endSlot: entry.endSlot,
      location: entry.location,
      teacher: entry.teacher,
      weeks: entry.weeks,
    });
  }

  return {
    courses: Array.from(courseMap.values()),
    schedules,
    entries: uniqueEntries,
    extractedTimeSlots,
    warnings,
    strategyUsed,
  };
}

function unescapeIcsValue(text: string): string {
  return (text || '').replace(/\\([nN,;\\])/g, (_, ch: string) =>
    ch === 'n' || ch === 'N' ? '\n' : ch
  );
}

interface ParsedIcsDateTime {
  ymd: string;
  dayOfWeek: number;
  minutes: number | null;
}

function formatUtcYmd(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function ymdToUtcMs(ymd: string): number | null {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function ymdWeekday(ymd: string): number {
  const ms = ymdToUtcMs(ymd);
  if (ms === null) return 1;
  const jsDay = new Date(ms).getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

function alignYmdToMonday(ymd: string): string {
  const ms = ymdToUtcMs(ymd);
  if (ms === null) return ymd;
  const jsDay = new Date(ms).getUTCDay();
  const delta = (jsDay + 6) % 7;
  return formatUtcYmd(ms - delta * 86400000);
}

function parseIcsDateTime(raw: string): ParsedIcsDateTime | null {
  const cleaned = raw.trim();
  const m = cleaned.match(
    /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/i
  );
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (m[4] === undefined) {
    const ymd = `${m[1]}-${m[2]}-${m[3]}`;
    return { ymd, dayOfWeek: ymdWeekday(ymd), minutes: null };
  }
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  const isUtc = Boolean(m[7]);
  if (isUtc) {
    // Convert UTC timestamp to Asia/Shanghai (UTC+8)
    const sh = new Date(
      Date.UTC(year, month - 1, day, hour, minute, second) + 8 * 3600 * 1000
    );
    const ymd = `${sh.getUTCFullYear()}-${String(sh.getUTCMonth() + 1).padStart(
      2,
      '0'
    )}-${String(sh.getUTCDate()).padStart(2, '0')}`;
    const minutes = sh.getUTCHours() * 60 + sh.getUTCMinutes();
    return { ymd, dayOfWeek: ymdWeekday(ymd), minutes };
  }
  const ymd = `${m[1]}-${m[2]}-${m[3]}`;
  return { ymd, dayOfWeek: ymdWeekday(ymd), minutes: hour * 60 + minute };
}

function parseClockMinutes(hhmm?: string): number | null {
  if (!hhmm || !hhmm.trim()) return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function inferSlotsFromMinutes(
  startMin: number | null,
  endMin: number | null,
  refSlots: TimeSlot[]
): { startSlot: number; endSlot: number } {
  const timedSlots = refSlots
    .map((s) => ({
      index: s.index,
      start: parseClockMinutes(s.start),
      end: parseClockMinutes(s.end),
    }))
    .filter(
      (s): s is { index: number; start: number; end: number } =>
        s.start !== null && s.end !== null
    );

  if (startMin === null || timedSlots.length === 0) {
    return { startSlot: 1, endSlot: 2 };
  }

  let bestStart = timedSlots[0];
  let bestStartDiff = Math.abs(timedSlots[0].start - startMin);
  for (const s of timedSlots) {
    const diff = Math.abs(s.start - startMin);
    if (diff < bestStartDiff) {
      bestStartDiff = diff;
      bestStart = s;
    }
  }

  const effectiveEndMin =
    endMin !== null && endMin >= startMin ? endMin : startMin + 45;
  const candidatesAfter = timedSlots.filter((s) => s.index >= bestStart.index);
  let bestEnd = bestStart;
  let bestEndDiff = Math.abs(bestStart.end - effectiveEndMin);
  for (const s of candidatesAfter) {
    const diff = Math.abs(s.end - effectiveEndMin);
    if (diff < bestEndDiff) {
      bestEndDiff = diff;
      bestEnd = s;
    }
  }

  return {
    startSlot: bestStart.index,
    endSlot: Math.max(bestStart.index, bestEnd.index),
  };
}

function findIcsColonIndex(line: string): number {
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ':' && !inQuotes) {
      return i;
    }
  }
  return -1;
}

function expandWeeklyRruleYmds(
  startYmd: string,
  rruleRaw: string,
  exdatesRaw: string[]
): string[] {
  const exdateSet = new Set<string>();
  for (const ex of exdatesRaw) {
    for (const part of ex.split(',')) {
      const parsed = parseIcsDateTime(part.trim());
      if (parsed) exdateSet.add(parsed.ymd);
    }
  }

  const startMs = ymdToUtcMs(startYmd);
  if (startMs === null) return [startYmd];

  if (!rruleRaw.trim()) {
    return exdateSet.has(startYmd) ? [] : [startYmd];
  }

  const parts: Record<string, string> = {};
  for (const seg of rruleRaw.split(';')) {
    const eq = seg.indexOf('=');
    if (eq > 0) {
      parts[seg.slice(0, eq).trim().toUpperCase()] = seg
        .slice(eq + 1)
        .trim()
        .toUpperCase();
    }
  }

  if (parts.FREQ && parts.FREQ !== 'WEEKLY') {
    return exdateSet.has(startYmd) ? [] : [startYmd];
  }

  const interval = Math.max(1, Number(parts.INTERVAL || '1') || 1);
  const untilParsed = parts.UNTIL ? parseIcsDateTime(parts.UNTIL) : null;
  const untilMs = untilParsed ? ymdToUtcMs(untilParsed.ymd) : null;
  const count = parts.COUNT
    ? Math.min(30, Math.max(1, Number(parts.COUNT) || 1))
    : untilMs !== null
      ? 30
      : 16;

  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const curMs = startMs + i * interval * 7 * 86400000;
    if (untilMs !== null && curMs > untilMs) break;
    const ymd = formatUtcYmd(curMs);
    if (!exdateSet.has(ymd)) {
      out.push(ymd);
    }
  }
  return out;
}

function compactWeeksLabel(weeks: number[]): string {
  if (weeks.length === 0) return '1-16周';
  const sorted = [...new Set(weeks)].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return `${ranges.join(',')}周`;
}

/**
 * Parse iCalendar (.ics) timetable exports (both CampusFlow's lossless export
 * with X-CAMPUSFLOW-* attributes and standard third-party .ics files).
 */
export function parseScheduleIcs(
  rawIcs: string,
  referenceSemester?: Pick<SemesterConfig, 'startDate' | 'totalWeeks' | 'timeSlots'>
): ParseResult {
  const warnings: string[] = [];
  const normalized = (rawIcs || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r?\n[ \t]/g, '');

  if (!/BEGIN:VCALENDAR/i.test(normalized) || !/BEGIN:VEVENT/i.test(normalized)) {
    return {
      courses: [],
      schedules: [],
      entries: [],
      warnings: ['未检测到有效的 .ics 日历事件（BEGIN:VCALENDAR / BEGIN:VEVENT）'],
      strategyUsed: 'empty',
    };
  }

  const lines = normalized.split(/\r?\n/).map((l) => l.trimEnd());
  let calSemesterStart = '';
  let icsTimeSlots: TimeSlot[] | undefined;

  interface RawVEvent {
    uid: string;
    summary: string;
    location: string;
    description: string;
    dtstart: string;
    dtend: string;
    rrule: string;
    exdates: string[];
    cfSlots: string;
    cfWeek: string;
    cfTeacher: string;
  }

  const rawEvents: RawVEvent[] = [];
  let inEvent = false;
  let current: RawVEvent | null = null;

  for (const line of lines) {
    if (!line.trim()) continue;
    const upper = line.trim().toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      inEvent = true;
      current = {
        uid: '',
        summary: '',
        location: '',
        description: '',
        dtstart: '',
        dtend: '',
        rrule: '',
        exdates: [],
        cfSlots: '',
        cfWeek: '',
        cfTeacher: '',
      };
      continue;
    }
    if (upper === 'END:VEVENT') {
      if (inEvent && current) {
        rawEvents.push(current);
      }
      inEvent = false;
      current = null;
      continue;
    }

    const colonIdx = findIcsColonIndex(line);
    if (colonIdx <= 0) continue;
    const rawKey = line.slice(0, colonIdx);
    const val = line.slice(colonIdx + 1);
    const semiIdx = rawKey.indexOf(';');
    const propName = (semiIdx >= 0 ? rawKey.slice(0, semiIdx) : rawKey)
      .trim()
      .toUpperCase();

    if (!inEvent) {
      if (propName === 'X-CAMPUSFLOW-SEMESTER-START') {
        const cleanedDate = unescapeIcsValue(val).trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(cleanedDate)) {
          calSemesterStart = cleanedDate;
        }
      } else if (propName === 'X-CAMPUSFLOW-TIMESLOTS') {
        try {
          const parsedSlots = JSON.parse(unescapeIcsValue(val));
          if (
            Array.isArray(parsedSlots) &&
            parsedSlots.length > 0 &&
            parsedSlots.every(
              (s) =>
                s &&
                typeof s.index === 'number' &&
                typeof s.start === 'string' &&
                typeof s.end === 'string'
            )
          ) {
            icsTimeSlots = parsedSlots as TimeSlot[];
          }
        } catch {
          // Ignore malformed optional X-CAMPUSFLOW-TIMESLOTS header
        }
      }
      continue;
    }

    if (!current) continue;
    switch (propName) {
      case 'UID':
        current.uid = unescapeIcsValue(val).trim();
        break;
      case 'SUMMARY':
        current.summary = unescapeIcsValue(val).trim();
        break;
      case 'LOCATION':
        current.location = unescapeIcsValue(val).trim();
        break;
      case 'DESCRIPTION':
        current.description = unescapeIcsValue(val).trim();
        break;
      case 'DTSTART':
        current.dtstart = val.trim();
        break;
      case 'DTEND':
        current.dtend = val.trim();
        break;
      case 'RRULE':
        current.rrule = val.trim();
        break;
      case 'EXDATE':
        current.exdates.push(val.trim());
        break;
      case 'X-CAMPUSFLOW-SLOTS':
        current.cfSlots = unescapeIcsValue(val).trim();
        break;
      case 'X-CAMPUSFLOW-WEEK':
        current.cfWeek = unescapeIcsValue(val).trim();
        break;
      case 'X-CAMPUSFLOW-TEACHER':
        current.cfTeacher = unescapeIcsValue(val).trim();
        break;
      default:
        break;
    }
  }

  const refSlots =
    icsTimeSlots && icsTimeSlots.length > 0
      ? icsTimeSlots
      : referenceSemester?.timeSlots && referenceSemester.timeSlots.length > 0
        ? referenceSemester.timeSlots
        : WINTER_TIME_SLOTS;

  interface ExpandedCourseInstance {
    name: string;
    teacher: string;
    location: string;
    ymd: string;
    dayOfWeek: number;
    startSlot: number;
    endSlot: number;
    explicitWeek: number | null;
  }

  const instances: ExpandedCourseInstance[] = [];
  const inferredCustomSlots = new Map<number, TimeSlot>();
  let skippedExamCount = 0;

  for (const ev of rawEvents) {
    const summary = cleanCourseTitleLine(ev.summary);
    if (!summary) continue;

    if (/^cf-exam-/i.test(ev.uid) || /^[\[【]考试[\]】]/.test(summary)) {
      skippedExamCount++;
      continue;
    }

    const dtStart = parseIcsDateTime(ev.dtstart);
    if (!dtStart) continue;
    const dtEnd = ev.dtend ? parseIcsDateTime(ev.dtend) : null;

    // Resolve teacher
    let teacher = cleanUiNoise(ev.cfTeacher);
    if (!teacher && ev.description) {
      const descTeacher = ev.description.match(
        /(?:教师|任课教师|老师)\s*[:：]\s*([^|\n]+)/
      );
      if (descTeacher?.[1]) {
        teacher = cleanUiNoise(descTeacher[1]);
      }
    }
    if (!teacher || teacher === '未知') teacher = '未知教师';

    // Resolve location
    const rawLoc = cleanUiNoise(ev.location);
    const location = !rawLoc || rawLoc === '待定' ? '待定教室' : rawLoc;

    // Resolve slots
    let startSlot: number | null = null;
    let endSlot: number | null = null;

    if (ev.cfSlots) {
      const commaMatch = ev.cfSlots.match(/^(-?\d+)\s*,\s*(-?\d+)$/);
      const dashMatch = ev.cfSlots.match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
      if (commaMatch) {
        const a = Number(commaMatch[1]);
        const b = Number(commaMatch[2]);
        startSlot = Math.min(a, b);
        endSlot = Math.max(a, b);
      } else if (dashMatch) {
        const a = Number(dashMatch[1]);
        const b = Number(dashMatch[2]);
        startSlot = Math.min(a, b);
        endSlot = Math.max(a, b);
      }
    }

    if (startSlot === null && ev.description) {
      const labeledCandidates = refSlots
        .filter((s) => Boolean(s.label?.trim()))
        .sort((a, b) => (b.label?.length ?? 0) - (a.label?.length ?? 0));
      const matchedNamed = labeledCandidates.find((s) =>
        ev.description.includes(s.label!.trim())
      );
      if (matchedNamed) {
        startSlot = matchedNamed.index;
        endSlot = matchedNamed.index;
      } else {
        const slotDescMatch = ev.description.match(
          /第?\s*(\d{1,2})\s*[-~～到]\s*(\d{1,2})\s*节|第\s*(\d{1,2})\s*节/
        );
        if (slotDescMatch) {
          const parsedSlot = parseSlotStrict(slotDescMatch[0]);
          if (parsedSlot) {
            startSlot = parsedSlot.startSlot;
            endSlot = parsedSlot.endSlot;
          }
        }
      }
    }

    if (startSlot === null) {
      if (
        /早读|早自习/.test(summary) &&
        dtStart.minutes !== null &&
        dtStart.minutes < 8 * 60
      ) {
        startSlot = 0;
        endSlot = 0;
        if (!icsTimeSlots && !inferredCustomSlots.has(0)) {
          inferredCustomSlots.set(0, {
            index: 0,
            start: '',
            end: '',
            period: 'morning',
            label: summary.includes('早自习') ? '早自习' : '早读',
          });
        }
      } else {
        const inferred = inferSlotsFromMinutes(
          dtStart.minutes,
          dtEnd?.minutes ?? null,
          refSlots
        );
        startSlot = inferred.startSlot;
        endSlot = inferred.endSlot;
      }
    }

    // Explicit week if present on single-week event
    let explicitWeek: number | null = null;
    if (!ev.rrule) {
      const cfW = Number(ev.cfWeek);
      if (Number.isInteger(cfW) && cfW >= 1 && cfW <= 30) {
        explicitWeek = cfW;
      } else {
        const uidWeek = ev.uid.match(/^cf-class-.*-w(\d+)@/i);
        if (uidWeek) {
          const w = Number(uidWeek[1]);
          if (w >= 1 && w <= 30) explicitWeek = w;
        } else if (ev.description) {
          const descWeek = ev.description.match(/第\s*(\d{1,2})\s*周/);
          if (descWeek) {
            const w = Number(descWeek[1]);
            if (w >= 1 && w <= 30) explicitWeek = w;
          }
        }
      }
    }

    const occurrenceYmds = expandWeeklyRruleYmds(
      dtStart.ymd,
      ev.rrule,
      ev.exdates
    );

    for (const ymd of occurrenceYmds) {
      instances.push({
        name: summary,
        teacher,
        location,
        ymd,
        dayOfWeek: ymdWeekday(ymd),
        startSlot: startSlot!,
        endSlot: endSlot ?? startSlot!,
        explicitWeek,
      });
    }
  }

  if (skippedExamCount > 0) {
    warnings.push(`已自动跳过 ${skippedExamCount} 条考试日程（仅导入常规课程）`);
  }

  if (instances.length === 0) {
    return {
      courses: [],
      schedules: [],
      entries: [],
      warnings:
        warnings.length > 0
          ? warnings
          : ['未在 .ics 文件中找到可导入的课程日程'],
      strategyUsed: 'empty',
    };
  }

  const allYmdsSorted = instances.map((i) => i.ymd).sort();
  const earliestYmd = allYmdsSorted[0];
  let baseMonday = alignYmdToMonday(earliestYmd);
  if (calSemesterStart) {
    baseMonday = alignYmdToMonday(calSemesterStart);
  } else if (
    referenceSemester?.startDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(referenceSemester.startDate)
  ) {
    const refMs = ymdToUtcMs(alignYmdToMonday(referenceSemester.startDate));
    const earMs = ymdToUtcMs(earliestYmd);
    if (refMs !== null && earMs !== null) {
      const diffDays = (earMs - refMs) / 86400000;
      if (diffDays >= -7 && diffDays <= 220) {
        baseMonday = alignYmdToMonday(referenceSemester.startDate);
      }
    }
  }

  const baseMondayMs = ymdToUtcMs(baseMonday) ?? 0;

  interface GroupedIcsEntry {
    name: string;
    teacher: string;
    location: string;
    dayOfWeek: number;
    startSlot: number;
    endSlot: number;
    weeks: Set<number>;
  }

  const grouped = new Map<string, GroupedIcsEntry>();
  for (const inst of instances) {
    let week = inst.explicitWeek;
    if (week === null) {
      const instMs = ymdToUtcMs(inst.ymd);
      if (instMs !== null) {
        week = Math.floor((instMs - baseMondayMs) / (7 * 86400000)) + 1;
      }
    }
    const clampedWeek = Math.min(30, Math.max(1, week ?? 1));
    const key = `${inst.name}|${inst.teacher}|${inst.location}|${inst.dayOfWeek}|${inst.startSlot}|${inst.endSlot}`;
    let group = grouped.get(key);
    if (!group) {
      group = {
        name: inst.name,
        teacher: inst.teacher,
        location: inst.location,
        dayOfWeek: inst.dayOfWeek,
        startSlot: inst.startSlot,
        endSlot: inst.endSlot,
        weeks: new Set<number>(),
      };
      grouped.set(key, group);
    }
    group.weeks.add(clampedWeek);
  }

  const entries: ParsedCourseEntry[] = Array.from(grouped.values()).map((g) => {
    const weeks = Array.from(g.weeks).sort((a, b) => a - b);
    return {
      name: g.name,
      teacher: g.teacher,
      location: g.location,
      dayOfWeek: g.dayOfWeek,
      startSlot: g.startSlot,
      endSlot: g.endSlot,
      weeks,
      rawWeekText: compactWeeksLabel(weeks),
    };
  });

  const finalExtractedSlots =
    icsTimeSlots && icsTimeSlots.length > 0
      ? icsTimeSlots
      : inferredCustomSlots.size > 0
        ? Array.from(inferredCustomSlots.values()).sort(
            (a, b) => a.index - b.index
          )
        : undefined;

  return normalizeEntriesToModels(
    entries,
    warnings,
    'ics',
    finalExtractedSlots
  );
}
