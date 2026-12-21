import type {
  AchievementItem,
  AiApiConfig,
  AiProviderPreset,
  AppSettings,
  AppState,
  Course,
  CourseColorToken,
  CustomCardColorItem,
  TimeSlot,
  TimetableProfile,
  TypographySettings,
} from '@/types/models';

export const COURSE_COLOR_PALETTE: CourseColorToken[] = [
  {
    id: 'sky',
    name: '晴空蓝',
    accent: '#007AFF',
    bgLight: 'rgba(0, 122, 255, 0.18)',
    borderLight: 'rgba(0, 122, 255, 0.44)',
    textLight: '#004194',
    bgDark: 'rgba(10, 132, 255, 0.22)',
    borderDark: 'rgba(64, 156, 255, 0.35)',
    textDark: '#8ECAFF',
    surfaceLight: '#EDF5FF',
    surfaceDark: '#132238',
  },
  {
    id: 'indigo',
    name: '星夜靛',
    accent: '#5856D6',
    bgLight: 'rgba(88, 86, 214, 0.18)',
    borderLight: 'rgba(88, 86, 214, 0.44)',
    textLight: '#2E2B8F',
    bgDark: 'rgba(94, 92, 230, 0.24)',
    borderDark: 'rgba(125, 122, 255, 0.36)',
    textDark: '#B5B4FF',
    surfaceLight: '#F1F0FE',
    surfaceDark: '#1B1A38',
  },
  {
    id: 'mint',
    name: '薄荷绿',
    accent: '#34C759',
    bgLight: 'rgba(34, 197, 94, 0.19)',
    borderLight: 'rgba(22, 163, 74, 0.44)',
    textLight: '#145E27',
    bgDark: 'rgba(48, 209, 88, 0.2)',
    borderDark: 'rgba(48, 209, 88, 0.34)',
    textDark: '#87F0A1',
    surfaceLight: '#ECFAF0',
    surfaceDark: '#13291B',
  },
  {
    id: 'amber',
    name: '暖阳橙',
    accent: '#FF9500',
    bgLight: 'rgba(249, 115, 22, 0.18)',
    borderLight: 'rgba(234, 88, 12, 0.44)',
    textLight: '#8C3D00',
    bgDark: 'rgba(255, 159, 10, 0.22)',
    borderDark: 'rgba(255, 179, 64, 0.35)',
    textDark: '#FFC875',
    surfaceLight: '#FFF5E6',
    surfaceDark: '#2A1F10',
  },
  {
    id: 'rose',
    name: '珊瑚粉',
    accent: '#FF2D55',
    bgLight: 'rgba(244, 63, 94, 0.17)',
    borderLight: 'rgba(225, 29, 72, 0.42)',
    textLight: '#910E2A',
    bgDark: 'rgba(255, 55, 95, 0.22)',
    borderDark: 'rgba(255, 100, 130, 0.35)',
    textDark: '#FF9EB0',
    surfaceLight: '#FFF0F3',
    surfaceDark: '#2D141C',
  },
  {
    id: 'teal',
    name: '海盐青',
    accent: '#00C7BE',
    bgLight: 'rgba(20, 184, 166, 0.19)',
    borderLight: 'rgba(13, 148, 136, 0.45)',
    textLight: '#0F5C56',
    bgDark: 'rgba(100, 210, 255, 0.2)',
    borderDark: 'rgba(100, 210, 255, 0.34)',
    textDark: '#8CE5FF',
    surfaceLight: '#EAFBF9',
    surfaceDark: '#122929',
  },
  {
    id: 'violet',
    name: '柔雾紫',
    accent: '#AF52DE',
    bgLight: 'rgba(168, 85, 247, 0.18)',
    borderLight: 'rgba(147, 51, 234, 0.44)',
    textLight: '#5F1B85',
    bgDark: 'rgba(191, 90, 242, 0.22)',
    borderDark: 'rgba(218, 143, 255, 0.35)',
    textDark: '#DFAAFF',
    surfaceLight: '#F6EEFE',
    surfaceDark: '#251735',
  },
  {
    id: 'gold',
    name: '琥珀金',
    accent: '#CC8A00',
    bgLight: 'rgba(234, 179, 8, 0.22)',
    borderLight: 'rgba(202, 138, 4, 0.48)',
    textLight: '#6E4B00',
    bgDark: 'rgba(255, 214, 10, 0.19)',
    borderDark: 'rgba(255, 214, 10, 0.34)',
    textDark: '#FFE478',
    surfaceLight: '#FFF9E5',
    surfaceDark: '#2B230D',
  },
  {
    id: 'cyan',
    name: '冰川青',
    accent: '#06B6D4',
    bgLight: 'rgba(6, 182, 212, 0.18)',
    borderLight: 'rgba(8, 145, 178, 0.44)',
    textLight: '#155E75',
    bgDark: 'rgba(34, 211, 238, 0.2)',
    borderDark: 'rgba(34, 211, 238, 0.34)',
    textDark: '#7AEBFF',
    surfaceLight: '#E8FAFE',
    surfaceDark: '#102730',
  },
  {
    id: 'emerald',
    name: '翡翠绿',
    accent: '#10B981',
    bgLight: 'rgba(16, 185, 129, 0.18)',
    borderLight: 'rgba(5, 150, 105, 0.44)',
    textLight: '#065F46',
    bgDark: 'rgba(52, 211, 153, 0.2)',
    borderDark: 'rgba(52, 211, 153, 0.34)',
    textDark: '#6EE7B7',
    surfaceLight: '#EAFBF5',
    surfaceDark: '#102921',
  },
  {
    id: 'lime',
    name: '青柠绿',
    accent: '#65A30D',
    bgLight: 'rgba(132, 204, 22, 0.2)',
    borderLight: 'rgba(101, 163, 13, 0.46)',
    textLight: '#365314',
    bgDark: 'rgba(163, 230, 53, 0.19)',
    borderDark: 'rgba(163, 230, 53, 0.34)',
    textDark: '#C9F578',
    surfaceLight: '#F3FBE6',
    surfaceDark: '#1D290F',
  },
  {
    id: 'coral',
    name: '霞光橘',
    accent: '#F97316',
    bgLight: 'rgba(249, 115, 22, 0.18)',
    borderLight: 'rgba(234, 88, 12, 0.44)',
    textLight: '#9A3412',
    bgDark: 'rgba(251, 146, 60, 0.22)',
    borderDark: 'rgba(251, 146, 60, 0.35)',
    textDark: '#FDBA74',
    surfaceLight: '#FFF2E8',
    surfaceDark: '#2C1B11',
  },
  {
    id: 'pink',
    name: '樱花粉',
    accent: '#EC4899',
    bgLight: 'rgba(236, 72, 153, 0.17)',
    borderLight: 'rgba(219, 39, 119, 0.42)',
    textLight: '#831843',
    bgDark: 'rgba(244, 114, 182, 0.22)',
    borderDark: 'rgba(244, 114, 182, 0.35)',
    textDark: '#F9A8D4',
    surfaceLight: '#FEF0F7',
    surfaceDark: '#2C1524',
  },
  {
    id: 'fuchsia',
    name: '莓果紫',
    accent: '#D946EF',
    bgLight: 'rgba(217, 70, 239, 0.17)',
    borderLight: 'rgba(192, 38, 211, 0.42)',
    textLight: '#701A75',
    bgDark: 'rgba(232, 121, 249, 0.22)',
    borderDark: 'rgba(232, 121, 249, 0.35)',
    textDark: '#F0ABFC',
    surfaceLight: '#FCF0FE',
    surfaceDark: '#291530',
  },
  {
    id: 'cobalt',
    name: '钴蓝',
    accent: '#2563EB',
    bgLight: 'rgba(37, 99, 235, 0.18)',
    borderLight: 'rgba(29, 78, 216, 0.44)',
    textLight: '#1E3A8A',
    bgDark: 'rgba(96, 165, 250, 0.22)',
    borderDark: 'rgba(96, 165, 250, 0.35)',
    textDark: '#93C5FD',
    surfaceLight: '#EEF3FF',
    surfaceDark: '#131F3B',
  },
  {
    id: 'slate',
    name: '雾凇灰',
    accent: '#64748B',
    bgLight: 'rgba(100, 116, 139, 0.18)',
    borderLight: 'rgba(71, 85, 105, 0.44)',
    textLight: '#334155',
    bgDark: 'rgba(148, 163, 184, 0.22)',
    borderDark: 'rgba(148, 163, 184, 0.36)',
    textDark: '#CBD5E1',
    surfaceLight: '#F1F5F9',
    surfaceDark: '#1E2530',
  },
];

export const DEFAULT_EXAM_COLOR_ID = 'rose';
export const DEFAULT_MEMO_COLOR_ID = 'amber';
export const MAX_CUSTOM_CARD_COLORS = 24;

export type CardColorSettings = Pick<
  AppSettings,
  'examCardColor' | 'memoCardColor' | 'customCardColors'
>;

export function normalizeHexColor(raw?: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const m3 = trimmed.match(/^#?([0-9a-fA-F]{3})$/);
  if (m3) {
    const [r, g, b] = m3[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const m6 = trimmed.match(/^#?([0-9a-fA-F]{6})$/);
  if (m6) {
    return `#${m6[1]}`.toUpperCase();
  }
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, ratioB));
  return rgbToHex(
    r1 + (r2 - r1) * t,
    g1 + (g2 - g1) * t,
    b1 + (b2 - b1) * t
  );
}

export function normalizeCustomCardColors(
  raw?: CustomCardColorItem[]
): CustomCardColorItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: CustomCardColorItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const accent = normalizeHexColor(item.accent);
    if (!id || !accent || seen.has(id)) continue;
    seen.add(id);
    const name =
      typeof item.name === 'string' && item.name.trim()
        ? item.name.trim().slice(0, 16)
        : accent;
    result.push({ id, name, accent });
    if (result.length >= MAX_CUSTOM_CARD_COLORS) break;
  }
  return result;
}

export function buildCustomColorToken(item: CustomCardColorItem): CourseColorToken {
  const accent = normalizeHexColor(item.accent) ?? '#0EA5E9';
  const [r, g, b] = hexToRgb(accent);
  const name = item.name?.trim() || accent;
  return {
    id: item.id,
    name,
    accent,
    bgLight: `rgba(${r}, ${g}, ${b}, 0.18)`,
    borderLight: `rgba(${r}, ${g}, ${b}, 0.44)`,
    textLight: mixHex(accent, '#0F172A', 0.52),
    bgDark: `rgba(${r}, ${g}, ${b}, 0.24)`,
    borderDark: `rgba(${r}, ${g}, ${b}, 0.40)`,
    textDark: mixHex(accent, '#FFFFFF', 0.56),
    surfaceLight: mixHex(accent, '#FFFFFF', 0.88),
    surfaceDark: mixHex(accent, '#0F172A', 0.8),
  };
}

export function getAllCardColors(
  settings?: Pick<AppSettings, 'customCardColors'>
): CourseColorToken[] {
  const custom = normalizeCustomCardColors(settings?.customCardColors).map(
    buildCustomColorToken
  );
  return [...COURSE_COLOR_PALETTE, ...custom];
}

export function getCourseColorToken(
  colorId?: string,
  settings?: CardColorSettings
): CourseColorToken {
  const all = getAllCardColors(settings);
  const found = all.find((c) => c.id === colorId);
  if (found) return found;
  const rawHex = normalizeHexColor(colorId);
  if (rawHex) {
    return buildCustomColorToken({ id: colorId!, name: rawHex, accent: rawHex });
  }
  return COURSE_COLOR_PALETTE[0];
}

export function resolveSpecialCardColors(
  settings?: CardColorSettings
): { examColorId: string; memoColorId: string } {
  const all = getAllCardColors(settings);
  const validIds = new Set(all.map((c) => c.id));
  const examColorId =
    settings?.examCardColor && validIds.has(settings.examCardColor)
      ? settings.examCardColor
      : DEFAULT_EXAM_COLOR_ID;
  let memoColorId =
    settings?.memoCardColor && validIds.has(settings.memoCardColor)
      ? settings.memoCardColor
      : DEFAULT_MEMO_COLOR_ID;
  if (memoColorId === examColorId) {
    const preferredFallback = ['amber', 'gold', 'rose'].find(
      (id) => id !== examColorId && validIds.has(id)
    );
    memoColorId =
      preferredFallback ??
      all.find((c) => c.id !== examColorId)?.id ??
      DEFAULT_MEMO_COLOR_ID;
  }
  return { examColorId, memoColorId };
}

export function getExamColorToken(settings?: CardColorSettings): CourseColorToken {
  return getCourseColorToken(
    resolveSpecialCardColors(settings).examColorId,
    settings
  );
}

export function getMemoColorToken(settings?: CardColorSettings): CourseColorToken {
  return getCourseColorToken(
    resolveSpecialCardColors(settings).memoColorId,
    settings
  );
}

export function getAvailableCourseColors(
  settings?: CardColorSettings
): CourseColorToken[] {
  const { examColorId, memoColorId } = resolveSpecialCardColors(settings);
  return getAllCardColors(settings).filter(
    (c) => c.id !== examColorId && c.id !== memoColorId
  );
}

export function pickNextCourseColor(
  index: number,
  settings?: CardColorSettings
): CourseColorToken {
  const available = getAvailableCourseColors(settings);
  const safeIndex = Math.abs(Math.floor(index)) % available.length;
  return available[safeIndex];
}

export function resolveCourseColorToken(
  colorId?: string,
  settings?: CardColorSettings
): CourseColorToken {
  const available = getAvailableCourseColors(settings);
  const found = available.find((c) => c.id === colorId);
  return found ?? available[0];
}

export function reassignReservedCourseColors(
  courses: Course[],
  settings?: CardColorSettings
): Course[] {
  const all = getAllCardColors(settings);
  const validIds = new Set(all.map((c) => c.id));
  const { examColorId, memoColorId } = resolveSpecialCardColors(settings);
  const isInvalidOrReserved = (colorId: string) =>
    colorId === examColorId ||
    colorId === memoColorId ||
    (colorId.startsWith('custom-') && !validIds.has(colorId));

  const hasConflict = courses.some((c) => isInvalidOrReserved(c.color));
  if (!hasConflict) return courses;

  const available = getAvailableCourseColors(settings);
  const counts = new Map<string, number>();
  for (const token of available) {
    counts.set(token.id, 0);
  }
  for (const course of courses) {
    if (counts.has(course.color)) {
      counts.set(course.color, (counts.get(course.color) ?? 0) + 1);
    }
  }

  return courses.map((course) => {
    if (!isInvalidOrReserved(course.color)) {
      return course;
    }
    let best = available[0].id;
    let bestCount = Infinity;
    for (const token of available) {
      const count = counts.get(token.id) ?? 0;
      if (count < bestCount) {
        bestCount = count;
        best = token.id;
      }
    }
    counts.set(best, (counts.get(best) ?? 0) + 1);
    return { ...course, color: best };
  });
}

export const TCU_TIME_SLOTS: TimeSlot[] = [
  { index: 1, start: '08:00', end: '08:45', period: 'morning' },
  { index: 2, start: '08:50', end: '09:35', period: 'morning' },
  { index: 3, start: '10:05', end: '10:50', period: 'morning' },
  { index: 4, start: '10:55', end: '11:40', period: 'morning' },
  { index: 5, start: '14:00', end: '14:45', period: 'afternoon' },
  { index: 6, start: '14:50', end: '15:35', period: 'afternoon' },
  { index: 7, start: '16:00', end: '16:45', period: 'afternoon' },
  { index: 8, start: '16:50', end: '17:35', period: 'afternoon' },
  { index: 9, start: '19:00', end: '19:45', period: 'evening' },
  { index: 10, start: '19:50', end: '20:35', period: 'evening' },
  { index: 11, start: '20:45', end: '21:30', period: 'evening' },
  { index: 12, start: '21:35', end: '22:20', period: 'evening' },
];

export const SUMMER_TIME_SLOTS: TimeSlot[] = [
  { index: 1, start: '08:00', end: '08:45', period: 'morning' },
  { index: 2, start: '08:55', end: '09:40', period: 'morning' },
  { index: 3, start: '10:00', end: '10:45', period: 'morning' },
  { index: 4, start: '10:55', end: '11:40', period: 'morning' },
  { index: 5, start: '14:00', end: '14:45', period: 'afternoon' },
  { index: 6, start: '14:55', end: '15:40', period: 'afternoon' },
  { index: 7, start: '16:00', end: '16:45', period: 'afternoon' },
  { index: 8, start: '16:55', end: '17:40', period: 'afternoon' },
  { index: 9, start: '19:00', end: '19:45', period: 'evening' },
  { index: 10, start: '19:55', end: '20:40', period: 'evening' },
  { index: 11, start: '20:50', end: '21:35', period: 'evening' },
  { index: 12, start: '21:45', end: '22:30', period: 'evening' },
];

export const WINTER_TIME_SLOTS: TimeSlot[] = [
  { index: 1, start: '08:00', end: '08:45', period: 'morning' },
  { index: 2, start: '08:55', end: '09:40', period: 'morning' },
  { index: 3, start: '10:00', end: '10:45', period: 'morning' },
  { index: 4, start: '10:55', end: '11:40', period: 'morning' },
  { index: 5, start: '13:30', end: '14:15', period: 'afternoon' },
  { index: 6, start: '14:25', end: '15:10', period: 'afternoon' },
  { index: 7, start: '15:30', end: '16:15', period: 'afternoon' },
  { index: 8, start: '16:25', end: '17:10', period: 'afternoon' },
  { index: 9, start: '18:30', end: '19:15', period: 'evening' },
  { index: 10, start: '19:25', end: '20:10', period: 'evening' },
  { index: 11, start: '20:20', end: '21:05', period: 'evening' },
  { index: 12, start: '21:15', end: '22:00', period: 'evening' },
];

export const DEFAULT_ACHIEVEMENTS: AchievementItem[] = [
  {
    id: 'first_blood',
    title: '初露锋芒',
    description: '完成人生中的第 1 项待办任务',
    icon: 'sparkles',
    progress: 0,
    target: 1,
  },
  {
    id: 'ddl_terminator',
    title: 'DDL 终结者',
    description: '累计 5 次在截止前 24 小时以上提前交卷',
    icon: 'zap',
    progress: 0,
    target: 5,
  },
  {
    id: 'high_priority_hunter',
    title: '高优收割机',
    description: '攻克 10 项「高重要度」关键任务',
    icon: 'target',
    progress: 0,
    target: 10,
  },
  {
    id: 'streak_3',
    title: '三日成习',
    description: '连续 3 天每天都有任务打卡记录',
    icon: 'flame',
    progress: 0,
    target: 3,
  },
  {
    id: 'streak_7',
    title: '七日连击',
    description: '保持连续 7 天推进学习计划',
    icon: 'trophy',
    progress: 0,
    target: 7,
  },
  {
    id: 'course_importer',
    title: '校园通达',
    description: '成功录入至少 4 门课程安排',
    icon: 'calendar',
    progress: 0,
    target: 4,
  },
  {
    id: 'exam_planner',
    title: '考场从容',
    description: '将考试安排纳入日程统筹管理',
    icon: 'graduation',
    progress: 0,
    target: 1,
  },
  {
    id: 'century_xp',
    title: '百尺竿头',
    description: '累计获得 500 点学习成就经验值',
    icon: 'award',
    progress: 0,
    target: 500,
  },
];

export const DEFAULT_TYPOGRAPHY: TypographySettings = {
  fontScale: 1,
  fontFamilyId: 'system',
  textColorLight: '',
  textColorDark: '',
  customFonts: [],
};

export interface BuiltinFontPreset {
  id: string;
  name: string;
  description: string;
  stack: string;
}

export const BUILTIN_FONT_PRESETS: BuiltinFontPreset[] = [
  {
    id: 'system',
    name: '系统默认',
    description: '苹方 / 微软雅黑 / SF Pro',
    stack:
      "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif",
  },
  {
    id: 'sans-cn',
    name: '清朗黑体',
    description: '现代无衬线中文',
    stack:
      "'Noto Sans SC', 'Source Han Sans SC', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
  },
  {
    id: 'serif-cn',
    name: '典雅宋体',
    description: '纸质书卷衬线风',
    stack:
      "'Noto Serif SC', 'Source Han Serif SC', 'Songti SC', 'SimSun', Georgia, serif",
  },
  {
    id: 'kai-cn',
    name: '温润楷体',
    description: '手写课堂笔记感',
    stack:
      "'LXGW WenKai', 'Kaiti SC', 'KaiTi', 'STKaiti', 'BiauKai', serif",
  },
  {
    id: 'mono',
    name: '清晰等宽',
    description: '时间表数字对齐佳',
    stack:
      "'JetBrains Mono', 'Cascadia Mono', 'SF Mono', 'Consolas', 'PingFang SC', 'Microsoft YaHei', monospace",
  },
];

export interface TextColorPreset {
  id: string;
  label: string;
  value: string;
}

export const LIGHT_TEXT_COLOR_PRESETS: TextColorPreset[] = [
  { id: 'default', label: '跟随主题', value: '' },
  { id: 'ink', label: '深墨黑', value: '#0f172a' },
  { id: 'navy', label: '月夜深蓝', value: '#172554' },
  { id: 'slate', label: '高级灰调', value: '#334155' },
  { id: 'brown', label: '暖棕护眼', value: '#3b2f2f' },
];

export const DARK_TEXT_COLOR_PRESETS: TextColorPreset[] = [
  { id: 'default', label: '跟随主题', value: '' },
  { id: 'snow', label: '月白高亮', value: '#f8fafc' },
  { id: 'ice', label: '冰蓝柔光', value: '#e0f2fe' },
  { id: 'warm', label: '暖米护眼', value: '#fef3c7' },
  { id: 'lavender', label: '星夜浅紫', value: '#ede9fe' },
];

export interface AiProviderPresetMeta {
  id: AiProviderPreset;
  name: string;
  baseUrl: string;
  defaultModel: string;
  models: string[];
  placeholder: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPresetMeta[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-flash',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
    placeholder: 'sk-...',
  },
  {
    id: 'qwen',
    name: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen3.8-flash',
    models: [
      'qwen3.8-flash',
      'qwen3.7-plus',
      'qwen4-max',
      'qwen-plus',
      'qwen-max',
    ],
    placeholder: 'sk-...',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6-luna',
    models: [
      'gpt-6-luna',
      'gpt-6.2-sol',
      'gpt-6.2-astra',
      'gpt-6.1-terra',
      'gpt-5.4-mini',
    ],
    placeholder: 'sk-...',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-4-hydrogen',
    models: [
      'gemini-4-hydrogen',
      'gemini-4-argon',
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ],
    placeholder: 'AIza...',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V4.1-Flash',
    models: [
      'deepseek-ai/DeepSeek-V4.1-Flash',
      'Qwen/Qwen3-32B',
      'Qwen/Qwen3-8B',
      'deepseek-ai/DeepSeek-V3.2',
      'deepseek-ai/DeepSeek-R1',
    ],
    placeholder: 'sk-...',
  },
  {
    id: 'custom',
    name: '自定义接口',
    baseUrl: '',
    defaultModel: '',
    models: [],
    placeholder: '输入兼容 OpenAI /chat/completions 的密钥',
  },
];

export const DEFAULT_AI_CONFIG: AiApiConfig = {
  enabled: false,
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-flash',
};

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  soundEnabled: true,
  confettiEnabled: true,
  classReminderMinutes: 15,
  dailyBriefTime: '07:45',
  dailyBriefEnabled: false,
  autoLaunch: false,
  autoLaunchSilent: true,
  jwxsUrl: 'https://jwxs.tcu.edu.cn/',
  minimizeToTray: true,
  showNonCurrentWeekCourses: true,
  hideEmptyWeekend: true,
  timetableRowScale: 1,
  examCardColor: DEFAULT_EXAM_COLOR_ID,
  memoCardColor: DEFAULT_MEMO_COLOR_ID,
  customCardColors: [],
  typography: { ...DEFAULT_TYPOGRAPHY, customFonts: [] },
  ai: { ...DEFAULT_AI_CONFIG },
};

function formatDateYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getMondayWeeksAgo(weeksAgo: number, now = new Date()): string {
  const d = new Date(now);
  const day = d.getDay() || 7; // 1..7
  d.setDate(d.getDate() - (day - 1) - weeksAgo * 7);
  return formatDateYMD(d);
}

function addHoursISO(hours: number, now = new Date()): string {
  const d = new Date(now.getTime() + hours * 3600 * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}T${hh}:${mm}`;
}

function addDaysYMD(days: number, now = new Date()): string {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  return formatDateYMD(d);
}

export function createEmptyState(now = new Date()): AppState {
  const semester = {
    id: 'sem-default',
    name: '2026-2027 第一学期',
    startDate: getMondayWeeksAgo(0, now),
    totalWeeks: 20,
    timeSlots: WINTER_TIME_SLOTS.map((s) => ({ ...s })),
    seasonPreset: 'winter' as const,
  };
  const profile: TimetableProfile = {
    id: 'tt-default',
    name: '主课表',
    semester,
    courses: [],
    schedules: [],
    overrides: [],
    daySwaps: [],
    exams: [],
    createdAt: now.toISOString(),
  };

  return {
    version: 1,
    activeTimetableId: profile.id,
    timetables: [profile],
    semester,
    courses: [],
    schedules: [],
    overrides: [],
    daySwaps: [],
    exams: [],
    tasks: [],
    dailyStats: {},
    achievements: DEFAULT_ACHIEVEMENTS.map((a) => ({ ...a })),
    totalXp: 0,
    earlyCompletionsCount: 0,
    settings: {
      ...DEFAULT_SETTINGS,
      typography: { ...DEFAULT_TYPOGRAPHY, customFonts: [] },
    },
  };
}

export function createSampleState(now = new Date()): AppState {
  const week1Monday = getMondayWeeksAgo(9, now); // Currently Week 10

  const courses = [
    {
      id: 'c-ds',
      name: '数据结构与算法',
      teacher: '张明远',
      color: 'sky',
      credit: 4,
      notes: '注意实验课提前提交 Git 仓库链接',
      source: 'tcu_import' as const,
      isSample: true,
    },
    {
      id: 'c-math',
      name: '概率论与数理统计',
      teacher: '李静雯',
      color: 'indigo',
      credit: 3,
      source: 'tcu_import' as const,
      isSample: true,
    },
    {
      id: 'c-eng',
      name: '学术英语写作',
      teacher: '王晓琳',
      color: 'mint',
      credit: 2,
      source: 'tcu_import' as const,
      isSample: true,
    },
    {
      id: 'c-arch',
      name: '计算机组成原理',
      teacher: '陈志强',
      color: 'cobalt',
      credit: 3.5,
      source: 'tcu_import' as const,
      isSample: true,
    },
    {
      id: 'c-pe',
      name: '羽毛球专项',
      teacher: '赵健',
      color: 'teal',
      credit: 1,
      source: 'tcu_import' as const,
      isSample: true,
    },
    {
      id: 'c-self',
      name: '算法竞赛集训自习',
      teacher: '自主规划',
      color: 'violet',
      notes: '每周三晚在图书馆四楼刷题复盘',
      source: 'custom' as const,
      isSample: true,
    },
  ];

  const allWeeks = Array.from({ length: 16 }, (_, i) => i + 1);
  const oddWeeks = allWeeks.filter((w) => w % 2 === 1);

  const schedules = [
    {
      id: 's-1',
      courseId: 'c-ds',
      dayOfWeek: 1,
      startSlot: 1,
      endSlot: 2,
      location: '现代教育中心 B302',
      weeks: allWeeks,
    },
    {
      id: 's-2',
      courseId: 'c-math',
      dayOfWeek: 1,
      startSlot: 5,
      endSlot: 6,
      location: '东配楼 204',
      weeks: allWeeks,
    },
    {
      id: 's-3',
      courseId: 'c-arch',
      dayOfWeek: 2,
      startSlot: 3,
      endSlot: 4,
      location: '现代教育中心 A401',
      weeks: allWeeks,
    },
    {
      id: 's-4',
      courseId: 'c-eng',
      dayOfWeek: 3,
      startSlot: 1,
      endSlot: 2,
      location: '国际交流中心 305',
      weeks: allWeeks,
    },
    {
      id: 's-5',
      courseId: 'c-self',
      dayOfWeek: 3,
      startSlot: 9,
      endSlot: 10,
      location: '图书馆 4F 研讨区',
      weeks: allWeeks,
    },
    {
      id: 's-6',
      courseId: 'c-ds',
      dayOfWeek: 4,
      startSlot: 5,
      endSlot: 6,
      location: '计算机实验楼 502',
      weeks: oddWeeks,
    },
    {
      id: 's-7',
      courseId: 'c-math',
      dayOfWeek: 4,
      startSlot: 3,
      endSlot: 4,
      location: '东配楼 204',
      weeks: allWeeks,
    },
    {
      id: 's-8',
      courseId: 'c-pe',
      dayOfWeek: 5,
      startSlot: 5,
      endSlot: 6,
      location: '体育馆 2 号场地',
      weeks: allWeeks,
    },
    {
      id: 's-9',
      courseId: 'c-arch',
      dayOfWeek: 7,
      startSlot: 3,
      endSlot: 4,
      location: '现代教育中心 A401',
      weeks: allWeeks,
    },
  ];

  const tasks = [
    {
      id: 't-1',
      title: '提交《数据结构》红黑树实验报告',
      description: '补充插入/删除旋转复杂度对比图与边界测试用例截图',
      importance: 3 as const,
      dueAt: addHoursISO(16, now),
      courseId: 'c-ds',
      tags: ['实验', '必交'],
      subtasks: [
        { id: 'st-1', title: '跑通 10 万节点性能基准测试', done: true },
        { id: 'st-2', title: '整理实验心得并导出 PDF', done: false },
      ],
      completed: false,
      reminders: [1440, 120, 30],
      createdAt: new Date(now.getTime() - 48 * 3600 * 1000).toISOString(),
      isSample: true,
    },
    {
      id: 't-2',
      title: '完成概率论第四章习题集（1~12题）',
      description: '重点复盘正态分布标准化与条件期望公式',
      importance: 3 as const,
      dueAt: addHoursISO(52, now),
      courseId: 'c-math',
      tags: ['作业'],
      subtasks: [],
      completed: false,
      reminders: [1440, 60],
      createdAt: new Date(now.getTime() - 24 * 3600 * 1000).toISOString(),
      isSample: true,
    },
    {
      id: 't-3',
      title: '预约下周四体育馆羽毛球测试场地',
      importance: 1 as const,
      dueAt: addHoursISO(18, now),
      courseId: 'c-pe',
      tags: ['生活'],
      subtasks: [],
      completed: false,
      reminders: [60],
      createdAt: new Date(now.getTime() - 12 * 3600 * 1000).toISOString(),
      isSample: true,
    },
    {
      id: 't-4',
      title: '精读英语学术论文 Abstract 范文 3 篇',
      importance: 2 as const,
      dueAt: addHoursISO(110, now),
      courseId: 'c-eng',
      tags: ['复习', '阅读'],
      subtasks: [
        { id: 'st-3', title: '摘录转折句式 10 句', done: false },
      ],
      completed: false,
      reminders: [1440],
      createdAt: new Date(now.getTime() - 30 * 3600 * 1000).toISOString(),
      isSample: true,
    },
    {
      id: 't-5',
      title: '整理宿舍书桌并归还图书馆借阅书籍',
      importance: 1 as const,
      manualUrgency: 1 as const,
      tags: ['生活'],
      subtasks: [],
      completed: false,
      reminders: [],
      createdAt: new Date(now.getTime() - 72 * 3600 * 1000).toISOString(),
      isSample: true,
    },
    {
      id: 't-6',
      title: '核对计算机组成原理期中实验分组名单',
      importance: 2 as const,
      completed: true,
      completedAt: new Date(now.getTime() - 6 * 3600 * 1000).toISOString(),
      courseId: 'c-arch',
      tags: ['实验'],
      subtasks: [],
      reminders: [],
      createdAt: new Date(now.getTime() - 60 * 3600 * 1000).toISOString(),
      isSample: true,
    },
  ];

  const exams = [
    {
      id: 'ex-1',
      title: '概率论与数理统计 · 期中随堂测验',
      courseId: 'c-math',
      date: addDaysYMD(6, now),
      startTime: '14:00',
      endTime: '15:40',
      location: '东配楼 204',
      seatNumber: '3排08座',
      notes: '允许携带无编程功能的科学计算器',
      autoReminderMinutes: [1440, 60],
      isSample: true,
    },
    {
      id: 'ex-2',
      title: '数据结构与算法 · 机考模拟',
      courseId: 'c-ds',
      date: addDaysYMD(12, now),
      startTime: '18:30',
      endTime: '20:30',
      location: '计算机实验楼 502',
      seatNumber: 'A区-24号机',
      notes: '提前 15 分钟到达考场调试编译器环境',
      autoReminderMinutes: [1440, 120],
      isSample: true,
    },
  ];

  const dailyStats: AppState['dailyStats'] = {};

  const semester = {
    id: 'sem-2026-fall',
    name: '2026-2027 第一学期',
    startDate: week1Monday,
    totalWeeks: 20,
    timeSlots: WINTER_TIME_SLOTS.map((s) => ({ ...s })),
    seasonPreset: 'winter' as const,
  };

  const defaultProfile: TimetableProfile = {
    id: 'tt-default',
    name: '主课表（示例）',
    semester,
    courses,
    schedules,
    overrides: [],
    daySwaps: [],
    exams,
    createdAt: now.toISOString(),
  };

  return {
    version: 1,
    activeTimetableId: defaultProfile.id,
    timetables: [defaultProfile],
    semester,
    courses,
    schedules,
    overrides: [],
    daySwaps: [],
    exams,
    tasks,
    dailyStats,
    achievements: DEFAULT_ACHIEVEMENTS.map((a) => ({ ...a })),
    totalXp: 0,
    earlyCompletionsCount: 0,
    settings: {
      ...DEFAULT_SETTINGS,
      typography: { ...DEFAULT_TYPOGRAPHY, customFonts: [] },
    },
  };
}
