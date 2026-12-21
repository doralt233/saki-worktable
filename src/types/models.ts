export type ThemeMode = 'light' | 'dark' | 'system';

export type PeriodKind = 'morning' | 'afternoon' | 'evening';

export interface TimeSlot {
  index: number;
  start: string; // HH:mm
  end: string;   // HH:mm
  period: PeriodKind;
  label?: string; // Optional custom label (e.g., "早读", "晚读")
}

export interface SemesterConfig {
  id: string;
  name: string;
  startDate: string; // YYYY-MM-DD (Monday of Week 1)
  totalWeeks: number;
  timeSlots: TimeSlot[];
  seasonPreset: 'tcu' | 'summer' | 'winter' | 'custom';
}

export interface Course {
  id: string;
  name: string;
  shortName?: string; // Optional concise name displayed on weekly timetable grid
  teacher: string;
  color: string; // CourseColorId or hex
  credit?: number;
  notes?: string;
  source: 'tcu_import' | 'custom';
  isSample?: boolean;
}

export interface CourseSchedule {
  id: string;
  courseId: string;
  dayOfWeek: number; // 1 (Mon) .. 7 (Sun)
  startSlot: number; // 1-based slot index (or <= 0 for custom pre-morning slots)
  endSlot: number;   // slot index
  location: string;
  teacher?: string;  // optional per-schedule teacher override
  weeks: number[];   // sorted 1-based week numbers
  customStartTime?: string; // optional explicit HH:mm override for this schedule
  customEndTime?: string;   // optional explicit HH:mm override for this schedule
}

export interface ScheduleOverride {
  id: string;
  scheduleId: string;
  week: number;
  type: 'modify' | 'cancel';
  newDayOfWeek?: number;
  newStartSlot?: number;
  newEndSlot?: number;
  newLocation?: string;
  note?: string;
}

export interface DaySwapOverride {
  id: string;
  targetDate: string; // YYYY-MM-DD
  useDayOfWeek: number; // 1..7
  label: string;
}

export interface ExamItem {
  id: string;
  title: string;
  courseId?: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  location: string;
  seatNumber?: string;
  notes?: string;
  autoReminderMinutes: number[];
  isSample?: boolean;
}

export interface TaskSubItem {
  id: string;
  title: string;
  done: boolean;
}

export type ImportanceLevel = 1 | 2 | 3; // 1: 低, 2: 中, 3: 高
export type QuadrantId = 'do_first' | 'schedule' | 'delegate' | 'eliminate';

export interface TaskItem {
  id: string;
  title: string;
  description?: string;
  location?: string;
  importance: ImportanceLevel;
  manualUrgency?: ImportanceLevel;
  dueAt?: string; // ISO datetime string or YYYY-MM-DDTHH:mm
  timetableEndTime?: string; // Optional HH:mm end time when shown on timetable
  showOnTimetable?: boolean;
  remindAt?: string; // Custom exact reminder time (YYYY-MM-DDTHH:mm)
  courseId?: string;
  tags: string[];
  subtasks: TaskSubItem[];
  completed: boolean;
  completedAt?: string;
  reminders: number[]; // minutes before dueAt
  snoozedUntil?: string;
  createdAt: string;
  isSample?: boolean;
}

export interface DailyStat {
  date: string; // YYYY-MM-DD
  completedCount: number;
  highPriorityCompleted: number;
  xpEarned: number;
}

export interface AchievementItem {
  id: string;
  title: string;
  description: string;
  icon: string;
  unlockedAt?: string;
  progress: number;
  target: number;
}

export interface TimetableProfile {
  id: string;
  name: string;
  semester: SemesterConfig;
  courses: Course[];
  schedules: CourseSchedule[];
  overrides: ScheduleOverride[];
  daySwaps: DaySwapOverride[];
  exams: ExamItem[];
  createdAt: string;
}

export interface CustomFontMeta {
  id: string;
  name: string;
  family: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  addedAt: string;
}

export interface TypographySettings {
  fontScale: number; // 0.85 .. 1.35
  fontFamilyId: string; // 'system' | 'sans-cn' | 'serif-cn' | 'kai-cn' | 'mono' | CustomFontMeta.id
  textColorLight: string; // '' = theme default
  textColorDark: string; // '' = theme default
  customFonts: CustomFontMeta[];
}

export type AiProviderPreset =
  | 'deepseek'
  | 'qwen'
  | 'openai'
  | 'gemini'
  | 'siliconflow'
  | 'custom';

export interface AiApiConfig {
  enabled: boolean;
  provider: AiProviderPreset;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export type TaskSort = 'smart' | `${'dueAt' | 'createdAt' | 'remindAt'}-${'asc' | 'desc'}`;

export interface CustomCardColorItem {
  id: string;
  name: string;
  accent: string; // #RRGGBB
}

export interface AppSettings {
  memoSort?: TaskSort;
  todaySort?: TaskSort;
  theme: ThemeMode;
  soundEnabled: boolean;
  confettiEnabled: boolean;
  classReminderMinutes: number;
  dailyBriefTime: string; // HH:mm
  dailyBriefEnabled?: boolean;
  autoLaunch?: boolean;
  autoLaunchSilent?: boolean;
  jwxsUrl: string;
  minimizeToTray: boolean;
  showNonCurrentWeekCourses: boolean;
  hideEmptyWeekend?: boolean; // Auto-hide Sat/Sun on weekly grid when weekend has no items (default true)
  timetableRowScale?: number; // 0.9 .. 2.2 (default 1.0)
  examCardColor?: string; // Reserved palette id for exam cards
  memoCardColor?: string; // Reserved palette id for timetable memo cards
  customCardColors?: CustomCardColorItem[]; // User-defined theme colors
  typography?: TypographySettings;
  ai?: AiApiConfig;
}

export interface AppState {
  version: number;
  activeTimetableId?: string;
  timetables?: TimetableProfile[];
  semester: SemesterConfig;
  courses: Course[];
  schedules: CourseSchedule[];
  overrides: ScheduleOverride[];
  daySwaps: DaySwapOverride[];
  exams: ExamItem[];
  tasks: TaskItem[];
  dailyStats: Record<string, DailyStat>;
  achievements: AchievementItem[];
  totalXp: number;
  earlyCompletionsCount: number;
  settings: AppSettings;
}

export interface CourseColorToken {
  id: string;
  name: string;
  accent: string;
  bgLight: string;
  borderLight: string;
  textLight: string;
  bgDark: string;
  borderDark: string;
  textDark: string;
  surfaceLight: string;
  surfaceDark: string;
}
