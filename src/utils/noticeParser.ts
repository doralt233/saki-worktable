import type { Course, ImportanceLevel, SemesterConfig } from '@/types/models';

export interface ParsedNoticeDraft {
  uid: string;
  rawText: string;
  title: string;
  description: string;
  location?: string;
  subtasks: string[];
  importance: ImportanceLevel;
  dueAt?: string;
  remindAt?: string;
  reminders: number[];
  tags: string[];
  courseId?: string;
  matchedCourseName?: string;
  kind: 'deadline' | 'event' | 'general';
  summaryHint: string;
  source?: 'local' | 'ai';
}

const WEEKDAY_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
};

const DATE_PAREN_NOTE_RE =
  '(?:[（(]\\s*(?:(?:星期|周|礼拜)[一二三四五六日天]|今天|今日|明天|明日|后天|大后天|本?周[一二三四五六日天])\\s*[)）])?';

const METADATA_ITEM_PREFIX_RE =
  /^(?:活动时间|报名时间|培训时间|比赛时间|面试时间|上课时间|开始时间|截止时间|结束时间|时间|地点|活动地点|培训地点|比赛地点|面试地点|联系人|联系方式)\s*[：:]/;

const GREETING_LINE_RE =
  /^(?:尊敬的[^：\n]{1,24}[：:]|亲爱的[^：\n]{1,24}[：:]|各位[^：\n]{1,20}[：:]|各班级[^：\n]{1,20}[：:]|全体[^：\n]{1,20}[：:]|大家好[！!。,.，\s]*|同学们好[！!。,.，\s]*|老师们好[！!。,.，\s]*|注\s*[：:]\s*|如有疑问.*|收到请回复.*|谢谢[！!。,.，\s]*)$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLocalDateTimeInput(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(
    date.getDate()
  )}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function cleanNoticeText(raw: string): string {
  return raw
    .replace(/[\u2005\u200b\ufeff\u00a0]/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\[[^\]]{1,8}\]/g, '') // Strip WeChat/QQ emoji tags like [抱拳]
    .replace(/@所有人|@全体成员|@全员/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Splits multiple pasted notices separated by blank lines or horizontal dividers,
 * while keeping structured sub-sections (like "注：" or numbered lists) attached to their lead notice.
 */
export function splitNotices(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const rawParts = normalized
    .split(/\n\s*\n+|^\s*[-—=]{3,}\s*$/m)
    .map((block) => cleanNoticeText(block))
    .filter((block) => block.length > 0);

  const merged: string[] = [];
  for (const part of rawParts) {
    if (
      merged.length > 0 &&
      /^(?:注\s*[：:]|\d{1,2}[、.．)\]]|[①②③④⑤⑥⑦⑧⑨⑩]|如有疑问|收到请回复)/.test(
        part
      )
    ) {
      merged[merged.length - 1] = `${merged[merged.length - 1]}\n${part}`;
      continue;
    }
    merged.push(part);
  }
  return merged;
}

function parseClockTime(
  hourStr?: string,
  minuteStr?: string,
  meridiem?: string,
  isHalf?: boolean
): { hour: number; minute: number; isEndOfDay: boolean } {
  if (!hourStr) {
    return { hour: 18, minute: 0, isEndOfDay: false };
  }
  let hour = Number(hourStr);
  let minute = isHalf ? 30 : minuteStr ? Number(minuteStr) : 0;
  let isEndOfDay = false;

  if (hour === 24 && minute === 0) {
    hour = 23;
    minute = 59;
    isEndOfDay = true;
  } else {
    if (
      meridiem &&
      /^(下午|晚上|傍晚|晚|pm)$/i.test(meridiem) &&
      hour >= 1 &&
      hour < 12
    ) {
      hour += 12;
    } else if (meridiem === '中午' && hour >= 1 && hour <= 3) {
      hour += 12;
    }
    hour = Math.min(23, Math.max(0, hour));
    minute = Math.min(59, Math.max(0, minute));
  }

  return { hour, minute, isEndOfDay };
}

function getMondayOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay() || 7;
  d.setDate(d.getDate() - (day - 1));
  d.setHours(0, 0, 0, 0);
  return d;
}

function parseChineseWeekdayTime(
  text: string,
  now: Date,
  semester?: SemesterConfig
): { targetDate: Date; matchedLabel: string } | null {
  // e.g. 本周（14周）周日24：00 / 第14周周日24:00 / 下周三下午3点 / 周五 18:30
  const re =
    /(?:(?<rel>本周|这周|下下周|下周)\s*)?(?:[（(]?\s*第?\s*(?<weekNum>\d{1,2})\s*周\s*[)）]?\s*)?(?:星期|周|礼拜)(?<weekday>[一二三四五六日天])\s*(?<meridiem>早上|上午|中午|下午|傍晚|晚上|晚)?\s*(?:(?<hour>\d{1,2})\s*(?:[:：]\s*(?<minute>\d{1,2})|点\s*(?<half>半)|点(?<minuteCn>\d{1,2})?分?)?)?/;
  const m = text.replace(/(下下周|下周|本周|这周)(?=[一二三四五六日天])/g, '$1周').match(re);
  if (!m || !m.groups) return null;

  const weekdayNum = WEEKDAY_MAP[m.groups.weekday];
  if (!weekdayNum) return null;

  let monday: Date;
  if (m.groups.rel) {
    monday = getMondayOfWeek(now);
    if (m.groups.rel.startsWith('下')) {
      monday.setDate(monday.getDate() + (m.groups.rel === '下下周' ? 14 : 7));
    }
  } else if (m.groups.weekNum && semester?.startDate) {
    const [sy, sm, sd] = semester.startDate.split('-').map(Number);
    monday = new Date(sy, (sm || 1) - 1, sd || 1);
    monday.setHours(0, 0, 0, 0);
    const weekOffset = Math.max(0, Number(m.groups.weekNum) - 1);
    monday.setDate(monday.getDate() + weekOffset * 7);
  } else {
    monday = getMondayOfWeek(now);
  }

  const target = new Date(monday);
  target.setDate(monday.getDate() + (weekdayNum - 1));

  const clock = parseClockTime(
    m.groups.hour,
    m.groups.minute || m.groups.minuteCn,
    m.groups.meridiem,
    Boolean(m.groups.half)
  );
  target.setHours(clock.hour, clock.minute, 0, 0);

  if (!m.groups.rel && !m.groups.weekNum && target.getTime() < now.getTime()) {
    target.setDate(target.getDate() + 7);
  }

  return { targetDate: target, matchedLabel: m[0].trim() };
}

function parseExplicitDateTime(
  text: string,
  now: Date
): { targetDate: Date; matchedLabel: string } | null {
  // 1. Full YYYY年M月D日 or YYYY-MM-DD or YYYY/M/D with optional parenthetical day note & HH:mm
  const fullDateRe = new RegExp(
    `(?<year>20\\d{2})\\s*[年\\-/.]\\s*(?<month>\\d{1,2})\\s*[月\\-/.]\\s*(?<day>\\d{1,2})\\s*[日号]?\\s*${DATE_PAREN_NOTE_RE}\\s*(?<meridiem>早上|上午|中午|下午|傍晚|晚上|晚)?\\s*(?:(?<hour>\\d{1,2})\\s*(?:[:：]\\s*(?<minute>\\d{1,2})|点\\s*(?<half>半)|点(?<minuteCn>\\d{1,2})?分?)?)?`
  );
  const fullMatch = text.match(fullDateRe);
  if (fullMatch && fullMatch.groups) {
    const y = Number(fullMatch.groups.year);
    const mo = Number(fullMatch.groups.month);
    const d = Number(fullMatch.groups.day);
    const clock = parseClockTime(
      fullMatch.groups.hour,
      fullMatch.groups.minute || fullMatch.groups.minuteCn,
      fullMatch.groups.meridiem,
      Boolean(fullMatch.groups.half)
    );
    const dt = new Date(y, mo - 1, d, clock.hour, clock.minute, 0, 0);
    if (!Number.isNaN(dt.getTime())) {
      return { targetDate: dt, matchedLabel: fullMatch[0].trim() };
    }
  }

  // 2. Month + Day without year: e.g. 12月11日 18:30 or 12月9日（明天）10：40-11：40
  const mdRe = new RegExp(
    `(?<month>\\d{1,2})\\s*月\\s*(?<day>\\d{1,2})\\s*[日号]\\s*${DATE_PAREN_NOTE_RE}\\s*(?<meridiem>早上|上午|中午|下午|傍晚|晚上|晚)?\\s*(?:(?<hour>\\d{1,2})\\s*(?:[:：]\\s*(?<minute>\\d{1,2})|点\\s*(?<half>半)|点(?<minuteCn>\\d{1,2})?分?)?)?`
  );
  const mdMatch = text.match(mdRe);
  if (mdMatch && mdMatch.groups) {
    const mo = Number(mdMatch.groups.month);
    const d = Number(mdMatch.groups.day);
    const clock = parseClockTime(
      mdMatch.groups.hour,
      mdMatch.groups.minute || mdMatch.groups.minuteCn,
      mdMatch.groups.meridiem,
      Boolean(mdMatch.groups.half)
    );
    const year = now.getFullYear();
    const dt = new Date(year, mo - 1, d, clock.hour, clock.minute, 0, 0);
    // Roll forward one year if month-day passed by > 60 days
    if (dt.getTime() < now.getTime() - 60 * 24 * 3600 * 1000) {
      dt.setFullYear(year + 1);
    }
    if (!Number.isNaN(dt.getTime())) {
      return { targetDate: dt, matchedLabel: mdMatch[0].trim() };
    }
  }

  return null;
}

function parseSpokenCnInt(raw: string): number | null {
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return Number(raw);
  const digitMap: Record<string, number> = {
    零: 0,
    〇: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  if (raw.length === 1 && raw in digitMap) return digitMap[raw];
  if (raw === '十') return 10;
  if (raw.startsWith('十') && raw.length === 2 && raw[1] in digitMap) {
    return 10 + digitMap[raw[1]];
  }
  if (raw.endsWith('十') && raw.length === 2 && raw[0] in digitMap) {
    return digitMap[raw[0]] * 10;
  }
  if (raw.length === 3 && raw[1] === '十' && raw[0] in digitMap && raw[2] in digitMap) {
    return digitMap[raw[0]] * 10 + digitMap[raw[2]];
  }
  return null;
}

/**
 * Normalizes spoken Chinese clock expressions (e.g. "明天下午三点半" -> "明天下午3点半")
 * for time parsing without altering the user's original description text.
 */
export function normalizeSpokenChineseTime(text: string): string {
  const clockText = text.replace(/点([一三])刻/g, (_, quarter) =>
    quarter === '一' ? '点15分' : '点45分'
  );
  return clockText.replace(
    /(早上|上午|中午|下午|傍晚|晚上|晚|早|今早|明早|今晚|明晚|(?:星期|礼拜|周)[一二三四五六日天]|今天|今日|明天|明日|后天|大后天|[\d日号]|\s|^)([零一二两三四五六七八九十]{1,3})点(半|[零一二三四五六七八九十]{1,3}分?)?/g,
    (full, prefix: string, cnHour: string, tail?: string) => {
      const hour = parseSpokenCnInt(cnHour);
      if (hour === null || hour > 24) return full;
      let tailOut = tail || '';
      if (tailOut && tailOut !== '半') {
        const minRaw = tailOut.replace(/分$/, '');
        const minVal = parseSpokenCnInt(minRaw);
        if (minVal !== null && minVal < 60) {
          tailOut = `${minVal}分`;
        }
      }
      return `${prefix}${hour}点${tailOut}`;
    }
  );
}

function parseRelativeDayTime(
  text: string,
  now: Date
): { targetDate: Date; matchedLabel: string } | null {
  const relRe =
    /(?<dayWord>今天|今日|今早|今晚|明天|明日|明早|明晚|大后天|后天)\s*(?<meridiem>早上|上午|中午|下午|傍晚|晚上|晚)?\s*(?:(?<hour>\d{1,2})\s*(?:[:：]\s*(?<minute>\d{1,2})|点\s*(?<half>半)|点(?<minuteCn>\d{1,2})?分?)?)?/;
  const m = text.match(relRe);
  if (!m || !m.groups) return null;

  const target = new Date(now);
  const word = m.groups.dayWord;
  if (word === '明天' || word === '明日' || word === '明早' || word === '明晚') {
    target.setDate(target.getDate() + 1);
  } else if (word === '后天') {
    target.setDate(target.getDate() + 2);
  } else if (word === '大后天') {
    target.setDate(target.getDate() + 3);
  }

  const fallbackMeridiem =
    word === '今晚' || word === '明晚'
      ? '晚'
      : word === '今早' || word === '明早'
        ? '早'
        : m.groups.meridiem;
  const clock = m.groups.hour
    ? parseClockTime(
        m.groups.hour,
        m.groups.minute || m.groups.minuteCn,
        fallbackMeridiem,
        Boolean(m.groups.half)
      )
    : word === '今晚' || word === '明晚'
      ? { hour: 20, minute: 0, isEndOfDay: false }
      : word === '今早' || word === '明早'
        ? { hour: 9, minute: 0, isEndOfDay: false }
        : { hour: 18, minute: 0, isEndOfDay: false };

  target.setHours(clock.hour, clock.minute, 0, 0);
  return { targetDate: target, matchedLabel: m[0].trim() };
}

function deduplicateConsecutiveWords(text: string): string {
  return text.replace(/([\u4e00-\u9fa5]{2,4})\1+/g, '$1');
}

function cleanBookTitle(rawTitle: string): string {
  let s = deduplicateConsecutiveWords(rawTitle.trim())
    .replace(/^关于/, '')
    .replace(/(?:的)?(?:紧急|重要)?通知$/, '')
    .trim();

  const verbLead = s.match(/^(招募|举办|开展|评选|征集)(.{4,})$/);
  if (verbLead) {
    s = `${verbLead[2]}${verbLead[1]}`;
  }
  return s.trim();
}

function extractNoticeTitle(cleaned: string): string {
  const bookMatch = cleaned.match(/《([^》]{4,64})》/);
  if (bookMatch?.[1]) {
    const refined = cleanBookTitle(bookMatch[1]);
    if (refined.length >= 4) {
      return refined.length > 42 ? `${refined.slice(0, 40)}…` : refined;
    }
  }

  const meaningfulLines = cleaned
    .split('\n')
    .map((line) =>
      line
        .replace(/^我是[^，。！\n]{2,18}[。！!]?\s*/, '')
        .trim()
    )
    .filter((line) => line.length > 0 && !GREETING_LINE_RE.test(line));

  const joinedBody = (meaningfulLines.join('\n') || cleaned)
    .replace(
      /^(?:【[^】]+】\s*)?(?:紧急通知|重要通知|活动通知|课程通知|温馨提示|通知|各位同学|同学们|大家好)\s*[：:,，!！]?\s*/,
      ''
    )
    .replace(/^我是[^，。！\n]{2,18}[。！!]?\s*/, '')
    .trim();

  const firstLine = joinedBody.split('\n')[0] || joinedBody;
  const firstSentence = firstLine.split(/[。！？!?;；]/)[0] || firstLine;

  let candidate = deduplicateConsecutiveWords(firstSentence);
  const subjectMatch = candidate.match(
    /^(.{4,42}?)(?:将于|将在|拟于|定于|于\s*(?:本周|第?\d+周|20\d{2}|\d{1,2}月|今天|明天))/
  );
  if (subjectMatch && subjectMatch[1]) {
    candidate = subjectMatch[1];
  }

  candidate = candidate
    .replace(/(?:即将开始|即将结束|即将截止|即将召开|即将举行)$/, '')
    .replace(/[，,、：:\s]+$/, '')
    .trim();

  if (candidate.length < 3) {
    candidate = firstSentence.slice(0, 32).trim();
  }
  if (candidate.length > 42) {
    candidate = `${candidate.slice(0, 40)}…`;
  }
  return candidate || '通知待办事项';
}

function extractCoreEventTheme(cleaned: string): string {
  const bookMatch = cleaned.match(/《([^》]{4,64})》/);
  if (bookMatch?.[1]) {
    const core = cleanBookTitle(bookMatch[1])
      .replace(/(?:招募|报名|通知)$/, '')
      .replace(/比赛志愿者$/, '志愿者')
      .trim();
    if (core.length > 20) {
      const compactMatch = core.match(/(20\d{2}.{2,16}?)$/);
      if (compactMatch && compactMatch[1].length >= 6) {
        return compactMatch[1];
      }
      return core.slice(0, 18);
    }
    if (core.length >= 3) return core;
  }

  const base = extractNoticeTitle(cleaned)
    .replace(/…$/, '')
    .replace(/(?:的)?通知$/, '')
    .trim();
  return base.length > 18 ? base.slice(0, 18) : base;
}

function detectKind(text: string): 'deadline' | 'event' | 'general' {
  const eventScore =
    (text.match(/比赛|演讲|讲座|会议|开会|活动|观赛|签到|集合|面试|开幕|参会|培训|志愿/g) ?? [])
      .length;
  const deadlineScore =
    (text.match(/结束|截止|过期|提交|网课|作业|实验报告|考试|测验|无后补|DDL|报名|录取/gi) ?? [])
      .length;

  if (eventScore > 0 && eventScore >= deadlineScore) {
    return 'event';
  }
  if (deadlineScore > 0) {
    return 'deadline';
  }
  return 'general';
}

function detectImportance(text: string): ImportanceLevel {
  if (/过期无后补|无后补|紧急|必须|必交|考试|期末|答辩|最终截止|务必|最后期限|先报先得|额满即止|均需到场/.test(text)) {
    return 3;
  }
  if (/通知|提交|完成|填表|比赛|会议|讲座|作业|实验|网课|观赛|报名|培训|志愿/.test(text)) {
    return 2;
  }
  return 1;
}

function extractTags(text: string): string[] {
  const rules: Array<[RegExp, string]> = [
    [/网课|超星|尔雅|智慧树|慕课/, '网课'],
    [/考试|测验|期末|补考/, '考试'],
    [/作业|习题/, '作业'],
    [/实验|报告/, '实验'],
    [/志愿|马拉松|社会实践/, '志愿服务'],
    [/培训|岗前培训|讲座/, '培训'],
    [/比赛|竞赛|演讲|征文/, '比赛'],
    [/会议|开会|班会/, '会议'],
    [/填表|报名|统计|登记|问卷|录取/, '报名'],
  ];
  const tags: string[] = [];
  for (const [re, tag] of rules) {
    if (re.test(text) && !tags.includes(tag)) {
      tags.push(tag);
    }
  }
  if (tags.length === 0) {
    tags.push('通知');
  }
  return tags.slice(0, 3);
}

function matchCourse(text: string, courses: Course[]): Course | undefined {
  let best: Course | undefined;
  let bestLen = 0;
  for (const c of courses) {
    const coreName = c.name.replace(/[_\-]\d{1,3}$/, '').trim();
    if (coreName.length < 2) continue;
    if (text.includes(coreName) && coreName.length > bestLen) {
      best = c;
      bestLen = coreName.length;
    }
  }
  return best;
}

function cleanExtractedLocation(raw: string): string {
  return raw
    .replace(
      /(?:进行|开展|召开|举办|举行|参加|出席|集合|开小组会|开班会|开会|上课|自习|复习|考试|测验|面试|答辩|报到|签到).*$/,
      ''
    )
    .replace(/[的了呀吧呢，,、：:\s]+$/, '')
    .trim();
}

export function extractLocation(text: string): string | undefined {
  const onlineMatch = text.match(
    /(?:腾讯会议|钉钉会议|飞书会议|Zoom会议?)(?:号|房间号|ID)?[\s：:]*([\d\-]{5,15})?/i
  );
  if (onlineMatch) {
    return onlineMatch[0].replace(/\s+/g, ' ').trim();
  }

  const explicitMatch = text.match(
    /(?:地点|位置|开会地点|活动地点|培训地点|面试地点|考试地点|上课地点|教室|场馆|会议室)\s*[：:在为是]\s*([^\n，,。！？!?;；]{2,32})/
  );
  if (explicitMatch?.[1]) {
    const cleaned = cleanExtractedLocation(explicitMatch[1]);
    if (cleaned.length >= 2) return cleaned;
  }

  const prepMatch = text.match(
    /(?:在|去|前往|到|至)\s*([^\n，,。！？!?;；在去到至]{2,24}?(?:校区|教学楼|实验楼|行政楼|图书馆|自习室|研讨室|会议室|报告厅|大礼堂|礼堂|体育馆|操场|实验室|阶梯教室|多媒体教室|教室|机房|食堂|宿舍|中心|楼)(?:[一二三四五六七八九十层楼室\dA-Za-z\- ]{0,14}(?:学术报告厅|研讨室|自习室|会议室|报告厅|实验室|机房|教室|室|[A-Za-z]?\d{2,4}|\d{1,2}-\d{3}))?|(?:在|去|前往|到|至)\s*([^\n，,。！？!?;；在去到至]{1,18}?(?:\d{1,2}-\d{3}|[A-Za-z]?\d{3,4}室?)))/
  );
  const rawPrep = prepMatch?.[1] || prepMatch?.[2];
  if (rawPrep) {
    const cleaned = cleanExtractedLocation(rawPrep);
    if (
      cleaned.length >= 2 &&
      !/^(?:这|那|这里|那里|微信|QQ|网上|线上|手机|电脑)$/.test(cleaned)
    ) {
      return cleaned;
    }
  }

  return undefined;
}

const ACTION_VERB_RE =
  /(?:带好|携带|带上|带来|带|打印|提交|上交|递交|交|准备|预习|复习|观看|考|填表|填写|填报|报名|签到|签字|购买|买|发送|发给|整理|撰写|写|修改|核对|确认|联系|预约|上传|下载|背诵|背|完成|做|领取|领|归还|还|收拾|检查|搜索|进群|到岗|到场|参加|查看|不得|禁止|染发)/;

function splitNumberedItems(text: string): string[] {
  const lines = text.split('\n');
  const items: string[] = [];
  let current = '';
  const itemStartRe = /^(?:[\d]{1,2}[、.．)\]]|[①②③④⑤⑥⑦⑧⑨⑩]|[-•·*]\s+)/;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (itemStartRe.test(line)) {
      if (current) items.push(current);
      current = line;
    } else if (current) {
      if (/^(?:如有疑问|收到请回复|谢谢)/.test(line)) {
        items.push(current);
        current = '';
      } else {
        current = `${current}${line}`;
      }
    }
  }
  if (current) items.push(current);
  return items;
}

function stripNumberPrefix(raw: string): string {
  return raw
    .replace(/^[\d一二三四五六七八九十]+[、.．)\]]\s*/, '')
    .replace(/^[①②③④⑤⑥⑦⑧⑨⑩•·\-—*]\s*/, '')
    .replace(/[。！？!?;；，,\s]+$/, '')
    .trim();
}

export function extractActionSubtasks(text: string): string[] {
  const results: string[] = [];
  const pushUnique = (rawItem: string) => {
    const cleaned = stripNumberPrefix(rawItem)
      .replace(/^(?:报名方式|报名渠道|注意事项|温馨提示)\s*[：:]\s*/, '')
      .replace(
        /^(?:记得|别忘了|不要忘了|需要|还要|还得|顺便|务必|请大家|请各位|请务必|请|包括|以及|还有|然后|并且)\s*/,
        ''
      )
      .replace(/[。！？!?;；，,\s]+$/, '')
      .trim();
    if (cleaned.length < 2) return;
    if (METADATA_ITEM_PREFIX_RE.test(cleaned)) return;
    if (/^(?:以上|以下|通知|详情|谢谢|收到|大家)$/.test(cleaned)) return;

    const finalItem =
      cleaned.length > 68 ? `${cleaned.slice(0, 66).replace(/[，,、\s]+$/, '')}…` : cleaned;
    if (!results.includes(finalItem)) {
      results.push(finalItem);
    }
  };

  // 1. Explicit numbered or bulleted list items (supports wrapped lines)
  const numberedItems = splitNumberedItems(text);
  if (numberedItems.length >= 2) {
    for (const item of numberedItems) {
      const body = stripNumberPrefix(item);
      if (METADATA_ITEM_PREFIX_RE.test(body)) continue;
      if (body.length > 68) {
        const subClauses = body
          .split(/[，,；;]/)
          .map((c) => c.trim())
          .filter(
            (c) =>
              c.length >= 4 &&
              !METADATA_ITEM_PREFIX_RE.test(c) &&
              !/^(?:时间为|地点为|预计)/.test(c)
          );
        if (subClauses.length > 0) {
          for (const sub of subClauses.slice(0, 2)) {
            pushUnique(sub);
            if (results.length >= 8) break;
          }
          continue;
        }
      }
      pushUnique(body);
      if (results.length >= 8) break;
    }
    return results;
  }

  // 2. Spoken / inline action clauses ("记得...", "顺便...", "需要...")
  const clauses = text
    .split(/[。！？!?;；\n，,]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  for (const clause of clauses) {
    const hasTrigger =
      /^(?:记得|别忘了|不要忘了|还要|还得|顺便|需要|务必|我要|帮我|还要记得|必须|按要求|不得|禁止)/.test(
        clause
      );
    const hasInlineTrigger =
      /(?:记得|别忘了|顺便|需携带|请携带|请带好|需要准备|包括|须按要求)\s*([^\n]{2,})/.exec(
        clause
      );
    if (!hasTrigger && !hasInlineTrigger) continue;

    const actionBody = hasTrigger
      ? clause.replace(
          /^(?:记得|别忘了|不要忘了|还要|还得|顺便|需要|务必|我要|帮我|还要记得)+/,
          ''
        )
      : hasInlineTrigger![1];

    const subParts = actionBody
      .split(/[、]|(?:以及|并且|还有|顺便|然后)/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const part of subParts) {
      if (ACTION_VERB_RE.test(part) || (hasTrigger && subParts.length >= 1)) {
        pushUnique(part);
      }
      if (results.length >= 8) break;
    }
    if (results.length >= 8) break;
  }

  return results;
}

export function computeRecommendedReminders(
  targetDate: Date | null,
  kind: 'deadline' | 'event' | 'general',
  now: Date
): {
  dueAt?: string;
  remindAt: string;
  reminders: number[];
  summaryHint: string;
} {
  if (!targetDate) {
    const fallback = new Date(now);
    fallback.setHours(20, 0, 0, 0);
    if (fallback.getTime() <= now.getTime()) {
      fallback.setDate(fallback.getDate() + 1);
      fallback.setHours(9, 0, 0, 0);
    }
    return {
      dueAt: undefined,
      remindAt: formatLocalDateTimeInput(fallback),
      reminders: [],
      summaryHint: '未识别到明确截止时间，已为你推荐默认提醒时刻（可自由调整）',
    };
  }

  const dueAt = formatLocalDateTimeInput(targetDate);
  const diffHours = (targetDate.getTime() - now.getTime()) / (3600 * 1000);

  if (kind === 'event') {
    let remind = new Date(targetDate.getTime() - 60 * 60 * 1000);
    if (diffHours <= 1) {
      remind = new Date(
        Math.max(
          now.getTime() + 10 * 60 * 1000,
          targetDate.getTime() - 15 * 60 * 1000
        )
      );
    }
    return {
      dueAt,
      remindAt: formatLocalDateTimeInput(remind),
      reminders: diffHours >= 24 ? [1440, 60] : [60],
      summaryHint: `已识别活动开始时间，自动建议开场前提醒 (${formatLocalDateTimeInput(remind).replace('T', ' ')})`,
    };
  }

  // Deadline / general task
  let remind: Date;
  let reminders: number[];
  if (diffHours > 36) {
    remind = new Date(targetDate);
    remind.setDate(remind.getDate() - 1);
    remind.setHours(19, 0, 0, 0);
    reminders = [1440, 120];
  } else if (diffHours > 6) {
    remind = new Date(targetDate.getTime() - 4 * 3600 * 1000);
    if (remind.getHours() < 8) {
      remind.setDate(remind.getDate() - 1);
      remind.setHours(21, 0, 0, 0);
    }
    reminders = [240, 60];
  } else if (diffHours > 0.5) {
    remind = new Date(
      Math.max(
        now.getTime() + 15 * 60 * 1000,
        targetDate.getTime() - 60 * 60 * 1000
      )
    );
    reminders = [60, 15];
  } else {
    remind = new Date(now.getTime() + 15 * 60 * 1000);
    reminders = [15];
  }

  return {
    dueAt,
    remindAt: formatLocalDateTimeInput(remind),
    reminders,
    summaryHint: `已识别截止时间，自动建议提前提醒 (${formatLocalDateTimeInput(remind).replace('T', ' ')})`,
  };
}

interface StageClassification {
  stageKey: 'signup' | 'admission' | 'training' | 'interview' | 'activity' | 'other';
  stageLabel: string;
  kind: 'deadline' | 'event' | 'general';
  importance: ImportanceLevel;
}

function classifyNoticeStage(itemBody: string, fullContext: string): StageClassification {
  if (/报名时间|开始报名|进行报名|网上报名|抢报/.test(itemBody)) {
    return {
      stageKey: 'signup',
      stageLabel: '报名',
      kind: 'deadline',
      importance: 3,
    };
  }
  if (/查看.*?录取|公布录取|录取结果|公示名单|是否被录取/.test(itemBody)) {
    return {
      stageKey: 'admission',
      stageLabel: '查看录取',
      kind: 'deadline',
      importance: 2,
    };
  }
  if (/岗前培训/.test(itemBody)) {
    return {
      stageKey: 'training',
      stageLabel: '岗前培训',
      kind: 'event',
      importance: 3,
    };
  }
  if (/培训/.test(itemBody)) {
    return {
      stageKey: 'training',
      stageLabel: '培训',
      kind: 'event',
      importance: 3,
    };
  }
  if (/面试|初试|复试/.test(itemBody)) {
    return {
      stageKey: 'interview',
      stageLabel: '面试',
      kind: 'event',
      importance: 3,
    };
  }
  if (/活动时间|正式活动|志愿服务|比赛|竞赛|开幕/.test(itemBody)) {
    const isVolunteer = /志愿/.test(fullContext);
    return {
      stageKey: 'activity',
      stageLabel: isVolunteer ? '志愿活动' : /比赛|竞赛/.test(itemBody) ? '比赛活动' : '正式活动',
      kind: 'event',
      importance: 2,
    };
  }
  return {
    stageKey: 'other',
    stageLabel: '重要节点',
    kind: detectKind(itemBody),
    importance: detectImportance(itemBody),
  };
}

function extractStageSubtasks(
  stageKey: StageClassification['stageKey'],
  itemBody: string,
  extraBodies: string[]
): string[] {
  const tasks: string[] = [];
  const push = (val: string) => {
    const cleaned = val
      .replace(/^(?:报名方式|报名渠道|注意事项|温馨提示)\s*[：:]\s*/, '')
      .replace(/[。！？!?;；，,\s]+$/, '')
      .trim();
    if (cleaned.length < 2) return;
    if (METADATA_ITEM_PREFIX_RE.test(cleaned)) return;
    if (!tasks.includes(cleaned)) tasks.push(cleaned);
  };

  for (const extra of extraBodies) {
    const cleanedExtra = extra.replace(/^(?:报名方式|报名渠道|注意事项|温馨提示)\s*[：:]\s*/, '');
    if (/先报先得|额满即止|优先/.test(cleanedExtra)) {
      const parts = cleanedExtra
        .split(/[，,；;]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const mainMethod = parts
        .filter((p) => !/^(?:先报先得|额满即止)/.test(p) && !/学生优先$/.test(p))
        .join('，');
      const notePart = parts
        .filter((p) => /^(?:先报先得|额满即止)/.test(p) || /学生优先$/.test(p))
        .join('，');
      if (mainMethod) push(mainMethod.replace(/进行报名$/, '报名'));
      if (notePart) push(notePart);
    } else {
      push(cleanedExtra);
    }
  }

  if (stageKey === 'admission') {
    if (/是否被录取/.test(itemBody)) push('查看自己是否被录取');
    if (/按要求进群|进群、培训/.test(itemBody)) {
      push('被录取后按要求进群、培训和到岗');
    } else if (/按要求/.test(itemBody)) {
      const m = itemBody.match(/(?:须|需)?(按要求[^，。；;]{2,28})/);
      if (m?.[1]) push(m[1]);
    }
  } else if (stageKey === 'training') {
    if (/均需到场|到场参加/.test(itemBody)) {
      push('全体志愿者准时到场参加岗前培训');
    } else {
      push('按时参加培训');
    }
  } else if (stageKey === 'activity') {
    if (tasks.length === 0) {
      push('按时到岗参加活动');
    } else {
      push('按时到岗参加志愿服务');
    }
  } else if (stageKey === 'signup') {
    const timeRange = itemBody.match(/(\d{1,2}[:：]\d{2}\s*[-~～至到—–]\s*\d{1,2}[:：]\d{2})/);
    if (timeRange?.[1] && tasks.length === 0) {
      push(`${timeRange[1].replace(/：/g, ':')} 完成报名`);
    }
  }

  return tasks.slice(0, 6);
}

/**
 * Splits a multi-stage structured notice (e.g. a recruitment notice with numbered
 * signup / admission-check / training / event dates and companion rules) into
 * chronologically ordered memo drafts. Only triggers when >= 2 numbered entries
 * carry distinct dates/times, leaving single-event checklists untouched.
 */
export function expandStructuredMultiEventNotice(
  cleanedBlock: string,
  options?: {
    now?: Date;
    semester?: SemesterConfig;
    courses?: Course[];
  }
): ParsedNoticeDraft[] | null {
  const numbered = splitNumberedItems(cleanedBlock);
  if (numbered.length < 2) return null;

  const now = options?.now ?? new Date();
  const courses = options?.courses ?? [];

  interface AnalyzedItem {
    raw: string;
    body: string;
    dateResult: { targetDate: Date; matchedLabel: string } | null;
  }

  const analyzed: AnalyzedItem[] = numbered.map((item) => {
    const body = stripNumberPrefix(item);
    const timeReady = normalizeSpokenChineseTime(body);
    const dateResult =
      parseExplicitDateTime(timeReady, now) ??
      parseChineseWeekdayTime(timeReady, now, options?.semester) ??
      parseRelativeDayTime(timeReady, now);
    return { raw: item, body, dateResult };
  });

  const timedItems = analyzed.filter((it) => it.dateResult !== null);
  if (timedItems.length < 2) return null;

  const distinctTimestamps = new Set(
    timedItems.map((it) => formatLocalDateTimeInput(it.dateResult!.targetDate))
  );
  if (distinctTimestamps.size < 2) return null;

  const coreTheme = extractCoreEventTheme(cleanedBlock);
  const fullCourse = matchCourse(cleanedBlock, courses);
  const fullTags = extractTags(cleanedBlock);

  // Classify each timed item into a semantic stage
  const stages = timedItems.map((item, idx) => {
    const cls = classifyNoticeStage(item.body, cleanedBlock);
    return {
      idx,
      item,
      cls,
      companionBodies: [] as string[],
    };
  });

  // Attach undated numbered items (e.g. signup method, dress/hair rules) to matching stage
  const undatedItems = analyzed.filter((it) => it.dateResult === null);
  for (const extra of undatedItems) {
    if (/报名方式|报名渠道|报名入口|报名流程|搜索|APP|扫码|填写/.test(extra.body)) {
      const target =
        stages.find((s) => s.cls.stageKey === 'signup') ?? stages[0];
      target.companionBodies.push(extra.body);
      continue;
    }
    if (/不得|禁止|注意|须知|着装|染发|携带|自备|要求/.test(extra.body)) {
      const target =
        stages.find((s) => s.cls.stageKey === 'activity') ??
        stages[stages.length - 1];
      target.companionBodies.push(extra.body);
      continue;
    }
    stages[stages.length - 1].companionBodies.push(extra.body);
  }

  // Sort stages chronologically by targetDate
  stages.sort(
    (a, b) =>
      a.item.dateResult!.targetDate.getTime() -
      b.item.dateResult!.targetDate.getTime()
  );

  return stages.map((st, sIdx) => {
    const dt = st.item.dateResult!.targetDate;
    const rec = computeRecommendedReminders(dt, st.cls.kind, now);
    const location = extractLocation(
      [st.item.body, ...st.companionBodies].join('\n')
    );
    const subtasks = extractStageSubtasks(
      st.cls.stageKey,
      st.item.body,
      st.companionBodies
    );
    const descParts = [
      coreTheme ? `【${coreTheme}】` : '',
      st.item.body,
      ...st.companionBodies,
    ].filter(Boolean);
    const summaryText = descParts.join('\n');

    const extraHints: string[] = [];
    if (location) extraHints.push(`地点: ${location}`);
    if (subtasks.length > 0) extraHints.push(`${subtasks.length} 项待办`);

    return {
      uid: `notice-${Date.now().toString(36)}-${sIdx}`,
      rawText: cleanedBlock,
      title: `${coreTheme} · ${st.cls.stageLabel}`,
      description: summaryText,
      location,
      subtasks,
      importance: st.cls.importance,
      dueAt: rec.dueAt,
      remindAt: rec.remindAt,
      reminders: rec.reminders,
      tags: fullTags,
      courseId: fullCourse?.id,
      matchedCourseName: fullCourse?.name,
      kind: st.cls.kind,
      summaryHint:
        extraHints.length > 0
          ? `${rec.summaryHint} · ${extraHints.join(' · ')}`
          : rec.summaryHint,
      source: 'local',
    };
  });
}

export function parseNoticeBlock(
  rawBlock: string,
  options?: {
    now?: Date;
    semester?: SemesterConfig;
    courses?: Course[];
    index?: number;
  }
): ParsedNoticeDraft {
  const cleanedBlock = cleanNoticeText(rawBlock);
  const timeSearchText = normalizeSpokenChineseTime(cleanedBlock);
  const now = options?.now ?? new Date();
  const courses = options?.courses ?? [];
  const idx = options?.index ?? 0;

  // Prefer explicit YYYY-MM-DD / M月D日 first, then week+weekday, then relative day
  const dateResult =
    parseExplicitDateTime(timeSearchText, now) ??
    parseChineseWeekdayTime(timeSearchText, now, options?.semester) ??
    parseRelativeDayTime(timeSearchText, now);

  const kind = detectKind(cleanedBlock);
  const importance = detectImportance(cleanedBlock);
  const title = extractNoticeTitle(cleanedBlock);
  const location = extractLocation(cleanedBlock);
  const subtasks = extractActionSubtasks(cleanedBlock);
  const tags = extractTags(cleanedBlock);
  const matched = matchCourse(cleanedBlock, courses);
  const { dueAt, remindAt, reminders, summaryHint } =
    computeRecommendedReminders(
      dateResult ? dateResult.targetDate : null,
      kind,
      now
    );

  const extraHints: string[] = [];
  if (location) extraHints.push(`地点: ${location}`);
  if (subtasks.length > 0) extraHints.push(`${subtasks.length} 项待办`);

  return {
    uid: `notice-${Date.now().toString(36)}-${idx}`,
    rawText: cleanedBlock,
    title,
    description: cleanedBlock,
    location,
    subtasks,
    importance,
    dueAt,
    remindAt,
    reminders,
    tags,
    courseId: matched?.id,
    matchedCourseName: matched?.name,
    kind,
    summaryHint:
      extraHints.length > 0
        ? `${summaryHint} · ${extraHints.join(' · ')}`
        : summaryHint,
    source: 'local',
  };
}

export function parseNoticesText(
  rawText: string,
  options?: {
    now?: Date;
    semester?: SemesterConfig;
    courses?: Course[];
  }
): ParsedNoticeDraft[] {
  const blocks = splitNotices(rawText);
  const out: ParsedNoticeDraft[] = [];
  for (const block of blocks) {
    const multi = expandStructuredMultiEventNotice(block, options);
    if (multi && multi.length > 0) {
      out.push(...multi);
    } else {
      out.push(
        parseNoticeBlock(block, {
          ...options,
          index: out.length,
        })
      );
    }
  }
  return out;
}
