import { isSampleExam } from '@/utils/sampleFilter';
import {
  AI_PROVIDER_PRESETS,
  DEFAULT_AI_CONFIG,
  DEFAULT_SETTINGS,
  DEFAULT_TYPOGRAPHY,
  normalizeCustomCardColors,
  reassignReservedCourseColors,
  resolveSpecialCardColors,
  WINTER_TIME_SLOTS,
} from '@/data/sampleData';
import { reconcileAchievementsAndStats } from '@/utils/celebration';
import type {
  AiApiConfig,
  AiProviderPreset,
  AppState,
  Course,
  CourseSchedule,
  TimeSlot,
  TimetableProfile,
  TypographySettings,
} from '@/types/models';

export function clampFontScale(scale?: number): number {
  if (typeof scale !== 'number' || Number.isNaN(scale)) return 1;
  return Math.min(1.35, Math.max(0.85, Math.round(scale * 100) / 100));
}

export function normalizeTypography(
  raw?: Partial<TypographySettings>
): TypographySettings {
  return {
    fontScale: clampFontScale(raw?.fontScale),
    fontFamilyId:
      typeof raw?.fontFamilyId === 'string' && raw.fontFamilyId.trim()
        ? raw.fontFamilyId
        : DEFAULT_TYPOGRAPHY.fontFamilyId,
    textColorLight:
      typeof raw?.textColorLight === 'string' ? raw.textColorLight : '',
    textColorDark:
      typeof raw?.textColorDark === 'string' ? raw.textColorDark : '',
    customFonts: Array.isArray(raw?.customFonts) ? raw.customFonts : [],
  };
}

export function normalizeAiConfig(raw?: Partial<AiApiConfig>): AiApiConfig {
  const validProviders = new Set<AiProviderPreset>(
    AI_PROVIDER_PRESETS.map((p) => p.id)
  );
  const provider: AiProviderPreset =
    raw?.provider && validProviders.has(raw.provider)
      ? raw.provider
      : DEFAULT_AI_CONFIG.provider;
  const preset =
    AI_PROVIDER_PRESETS.find((p) => p.id === provider) ?? AI_PROVIDER_PRESETS[0];

  const enabled = Boolean(raw?.enabled);
  const apiKey = typeof raw?.apiKey === 'string' ? raw.apiKey.trim() : '';
  const baseUrl =
    typeof raw?.baseUrl === 'string'
      ? raw.baseUrl.trim()
      : preset.baseUrl || DEFAULT_AI_CONFIG.baseUrl;
  const rawModel =
    typeof raw?.model === 'string'
      ? raw.model.trim()
      : preset.defaultModel || DEFAULT_AI_CONFIG.model;

  const isLegacyDefaultDeepSeek =
    provider === 'deepseek' &&
    !enabled &&
    !apiKey &&
    rawModel === 'deepseek-chat';

  return {
    enabled,
    provider,
    baseUrl,
    apiKey,
    model: isLegacyDefaultDeepSeek ? preset.defaultModel : rawModel,
  };
}

function projectProfileToState(
  state: AppState,
  profile: TimetableProfile
): AppState {
  return {
    ...state,
    activeTimetableId: profile.id,
    semester: profile.semester,
    courses: profile.courses,
    schedules: profile.schedules,
    overrides: profile.overrides,
    daySwaps: profile.daySwaps,
    exams: profile.exams,
  };
}

function makeTimetableId(): string {
  return `tt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Ensures older single-timetable states and incomplete settings migrate cleanly
 * to the multi-timetable schema without losing existing courses or user data.
 */
export function normalizeAppState(raw: AppState): AppState {
  const customCardColors = normalizeCustomCardColors(
    raw.settings?.customCardColors
  );
  const { examColorId, memoColorId } = resolveSpecialCardColors({
    ...raw.settings,
    customCardColors,
  });
  const settings = {
    ...DEFAULT_SETTINGS,
    ...raw.settings,
    customCardColors,
    examCardColor: examColorId,
    memoCardColor: memoColorId,
    typography: normalizeTypography(raw.settings?.typography),
    ai: normalizeAiConfig(raw.settings?.ai),
  };

  let timetables: TimetableProfile[] =
    Array.isArray(raw.timetables) && raw.timetables.length > 0
      ? raw.timetables.map((tt, idx) => ({
          id: tt.id || `tt-migrated-${idx + 1}`,
          name: tt.name || `课表 ${idx + 1}`,
          semester: tt.semester ?? raw.semester,
          courses: reassignReservedCourseColors(
            Array.isArray(tt.courses) ? tt.courses : [],
            settings
          ),
          schedules: Array.isArray(tt.schedules) ? tt.schedules : [],
          overrides: Array.isArray(tt.overrides) ? tt.overrides : [],
          daySwaps: Array.isArray(tt.daySwaps) ? tt.daySwaps : [],
          exams: Array.isArray(tt.exams) ? tt.exams : [],
          createdAt: tt.createdAt || new Date().toISOString(),
        }))
      : [
          {
            id: 'tt-default',
            name: '主课表',
            semester: raw.semester,
            courses: reassignReservedCourseColors(
              Array.isArray(raw.courses) ? raw.courses : [],
              settings
            ),
            schedules: Array.isArray(raw.schedules) ? raw.schedules : [],
            overrides: Array.isArray(raw.overrides) ? raw.overrides : [],
            daySwaps: Array.isArray(raw.daySwaps) ? raw.daySwaps : [],
            exams: Array.isArray(raw.exams) ? raw.exams : [],
            createdAt: new Date().toISOString(),
          },
        ];

  const active =
    timetables.find((t) => t.id === raw.activeTimetableId) ?? timetables[0];

  // If raw had top-level data created before timetables array sync, prefer active profile
  // unless legacy migration just created it above.
  const base: AppState = {
    ...raw,
    settings,
    timetables,
    activeTimetableId: active.id,
  };
  return reconcileAchievementsAndStats(projectProfileToState(base, active));
}

/**
 * Syncs top-level timetable fields (semester, courses, schedules, overrides,
 * daySwaps, exams) back into the active entry inside state.timetables.
 */
export function syncActiveTimetable(state: AppState): AppState {
  const existing = state.timetables;
  if (!existing || existing.length === 0) {
    return normalizeAppState(state);
  }
  const activeId = state.activeTimetableId || existing[0].id;
  const hasMatch = existing.some((t) => t.id === activeId);
  const targetId = hasMatch ? activeId : existing[0].id;

  const updated = existing.map((tt) =>
    tt.id === targetId
      ? {
          ...tt,
          semester: state.semester,
          courses: state.courses,
          schedules: state.schedules,
          overrides: state.overrides,
          daySwaps: state.daySwaps,
          exams: state.exams,
        }
      : tt
  );

  return {
    ...state,
    activeTimetableId: targetId,
    timetables: updated,
  };
}

export function switchTimetableInState(
  state: AppState,
  targetId: string
): AppState {
  const synced = syncActiveTimetable(state);
  const target = synced.timetables?.find((t) => t.id === targetId);
  if (!target) return synced;
  return projectProfileToState(synced, target);
}

export function createTimetableInState(
  state: AppState,
  name: string,
  options?: { copyFromCurrent?: boolean; now?: Date }
): AppState {
  const synced = syncActiveTimetable(state);
  const now = options?.now ?? new Date();
  const trimmedName =
    name.trim() || `课表 ${(synced.timetables?.length ?? 0) + 1}`;
  const newId = makeTimetableId();

  let newProfile: TimetableProfile;
  if (options?.copyFromCurrent) {
    const courseIdMap = new Map<string, string>();
    const copiedCourses: Course[] = synced.courses.map((c, idx) => {
      const nextId = `c-${Date.now().toString(36)}-${idx}`;
      courseIdMap.set(c.id, nextId);
      return { ...c, id: nextId };
    });

    const schedIdMap = new Map<string, string>();
    const copiedSchedules: CourseSchedule[] = synced.schedules.map((s, idx) => {
      const nextId = `s-${Date.now().toString(36)}-${idx}`;
      schedIdMap.set(s.id, nextId);
      return {
        ...s,
        id: nextId,
        courseId: courseIdMap.get(s.courseId) ?? s.courseId,
        weeks: [...s.weeks],
      };
    });

    newProfile = {
      id: newId,
      name: trimmedName,
      semester: {
        ...synced.semester,
        id: `sem-${newId}`,
        timeSlots: synced.semester.timeSlots.map((t) => ({ ...t })),
      },
      courses: copiedCourses,
      schedules: copiedSchedules,
      overrides: synced.overrides.map((ov, idx) => ({
        ...ov,
        id: `ov-${Date.now().toString(36)}-${idx}`,
        scheduleId: schedIdMap.get(ov.scheduleId) ?? ov.scheduleId,
      })),
      daySwaps: synced.daySwaps.map((sw, idx) => ({
        ...sw,
        id: `swap-${Date.now().toString(36)}-${idx}`,
      })),
      exams: synced.exams.map((ex, idx) => ({
        ...ex,
        id: `ex-${Date.now().toString(36)}-${idx}`,
        courseId: ex.courseId
          ? courseIdMap.get(ex.courseId) ?? ex.courseId
          : undefined,
        autoReminderMinutes: [...ex.autoReminderMinutes],
      })),
      createdAt: now.toISOString(),
    };
  } else {
    newProfile = {
      id: newId,
      name: trimmedName,
      semester: {
        ...synced.semester,
        id: `sem-${newId}`,
        timeSlots:
          synced.semester.timeSlots.length > 0
            ? synced.semester.timeSlots.map((t) => ({ ...t }))
            : WINTER_TIME_SLOTS.map((t) => ({ ...t })),
      },
      courses: [],
      schedules: [],
      overrides: [],
      daySwaps: [],
      exams: [],
      createdAt: now.toISOString(),
    };
  }

  const nextState: AppState = {
    ...synced,
    timetables: [...(synced.timetables ?? []), newProfile],
  };
  return projectProfileToState(nextState, newProfile);
}

export function renameTimetableInState(
  state: AppState,
  timetableId: string,
  newName: string
): AppState {
  const trimmed = newName.trim();
  if (!trimmed) return state;
  const synced = syncActiveTimetable(state);
  return {
    ...synced,
    timetables: (synced.timetables ?? []).map((tt) =>
      tt.id === timetableId ? { ...tt, name: trimmed } : tt
    ),
  };
}

export function deleteTimetableInState(
  state: AppState,
  timetableId: string
): AppState {
  const synced = syncActiveTimetable(state);
  const currentList = synced.timetables ?? [];
  if (currentList.length <= 1) return synced;

  const remaining = currentList.filter((t) => t.id !== timetableId);
  if (remaining.length === currentList.length) return synced;

  const nextActive =
    synced.activeTimetableId === timetableId
      ? remaining[0]
      : remaining.find((t) => t.id === synced.activeTimetableId) ?? remaining[0];

  return projectProfileToState(
    {
      ...synced,
      timetables: remaining,
    },
    nextActive
  );
}

export function clearTimetableCoursesInState(state: AppState): AppState {
  const synced = syncActiveTimetable(state);
  return syncActiveTimetable({
    ...synced,
    courses: [],
    schedules: [],
    overrides: [],
  });
}

function mergeTimeSlots(
  existingSlots: TimeSlot[],
  extractedTimeSlots?: TimeSlot[],
  minTotalSlots = 0
): { timeSlots: TimeSlot[]; updated: boolean } {
  const hasExtracted = Boolean(
    extractedTimeSlots && extractedTimeSlots.length > 0
  );
  const maxExistingPos = existingSlots.reduce(
    (m, s) => Math.max(m, s.index),
    0
  );
  const targetMax = Math.min(24, minTotalSlots);
  if (!hasExtracted && targetMax <= maxExistingPos) {
    return { timeSlots: existingSlots, updated: false };
  }

  const extractedMap = new Map(
    (extractedTimeSlots ?? []).map((slot) => [slot.index, slot])
  );
  const merged = existingSlots.map((existing) => {
    const ext = extractedMap.get(existing.index);
    if (!ext) return existing;
    return {
      ...existing,
      start: ext.start || existing.start,
      end: ext.end || existing.end,
      label: existing.label?.trim() ? existing.label : ext.label,
      period: ext.period || existing.period,
    };
  });

  const newPreMorning: TimeSlot[] = [];
  const newAfter: TimeSlot[] = [];
  for (const extra of extractedTimeSlots ?? []) {
    if (!merged.some((s) => s.index === extra.index)) {
      if (extra.index <= 0) {
        newPreMorning.push(extra);
      } else {
        newAfter.push(extra);
      }
    }
  }
  newPreMorning.sort((a, b) => a.index - b.index);
  newAfter.sort((a, b) => a.index - b.index);
  const ordered: TimeSlot[] = [...newPreMorning, ...merged, ...newAfter];

  const parseMinutes = (hhmm: string): number => {
    const [h, m] = hhmm.split(':').map(Number);
    return (Number.isNaN(h) ? 8 : h) * 60 + (Number.isNaN(m) ? 0 : m);
  };
  const fmtMinutes = (mins: number): string => {
    const clamped = Math.min(23 * 60 + 55, Math.max(0, mins));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  let curMaxPos = ordered.reduce((m, s) => Math.max(m, s.index), 0);
  while (curMaxPos < targetMax) {
    const nextIdx = curMaxPos + 1;
    const prevTimed = [...ordered].reverse().find((s) => Boolean(s.end));
    const prevEndMins = prevTimed ? parseMinutes(prevTimed.end) : 8 * 60;
    const startMins = Math.min(23 * 60 + 5, prevEndMins + 10);
    const endMins = Math.min(23 * 60 + 50, startMins + 45);
    const startHour = Math.floor(startMins / 60);
    const period: TimeSlot['period'] =
      startHour < 12 ? 'morning' : startHour < 18 ? 'afternoon' : 'evening';
    ordered.push({
      index: nextIdx,
      start: fmtMinutes(startMins),
      end: fmtMinutes(endMins),
      period,
    });
    curMaxPos = nextIdx;
  }

  return { timeSlots: ordered, updated: true };
}

export function applyImportToState(
  state: AppState,
  importedCourses: Course[],
  importedSchedules: CourseSchedule[],
  options: {
    mode: 'clear_all' | 'replace_import' | 'merge';
    targetTimetable: 'current' | 'new';
    newTimetableName?: string;
    extractedTimeSlots?: TimeSlot[];
    removeSampleExams?: boolean;
  }
): AppState {
  let working = syncActiveTimetable(state);

  if (options.removeSampleExams) {
    working = {
      ...working,
      exams: working.exams.filter((ex) => !isSampleExam(ex)),
      timetables: (working.timetables ?? []).map((tt) => ({
        ...tt,
        exams: tt.exams.filter((ex) => !isSampleExam(ex)),
      })),
    };
  }

  if (options.targetTimetable === 'new') {
    const newName =
      options.newTimetableName?.trim() ||
      `教务导入 ${new Date().toISOString().slice(5, 10)}`;
    working = createTimetableInState(working, newName, {
      copyFromCurrent: false,
    });
  }

  let nextCourses: Course[];
  let nextSchedules: CourseSchedule[];
  let nextOverrides = working.overrides;

  if (options.targetTimetable === 'new' || options.mode === 'clear_all') {
    nextCourses = [...importedCourses];
    nextSchedules = [...importedSchedules];
    nextOverrides = [];
  } else if (options.mode === 'replace_import') {
    const importedIds = new Set(
      working.courses
        .filter((c) => c.source === 'tcu_import')
        .map((c) => c.id)
    );
    const removedSchedIds = new Set(
      working.schedules
        .filter((s) => importedIds.has(s.courseId))
        .map((s) => s.id)
    );
    nextCourses = [
      ...working.courses.filter((c) => c.source !== 'tcu_import'),
      ...importedCourses,
    ];
    nextSchedules = [
      ...working.schedules.filter((s) => !importedIds.has(s.courseId)),
      ...importedSchedules,
    ];
    nextOverrides = working.overrides.filter(
      (ov) => !removedSchedIds.has(ov.scheduleId)
    );
  } else {
    nextCourses = [...working.courses, ...importedCourses];
    nextSchedules = [...working.schedules, ...importedSchedules];
  }

  const maxImportedSlot = nextSchedules.reduce(
    (max, s) => Math.max(max, s.endSlot),
    0
  );
  const slotMerge = mergeTimeSlots(
    working.semester.timeSlots,
    options.extractedTimeSlots,
    maxImportedSlot
  );

  const nextSemester = slotMerge.updated
    ? {
        ...working.semester,
        timeSlots: slotMerge.timeSlots,
        seasonPreset: 'custom' as const,
      }
    : working.semester;

  return syncActiveTimetable({
    ...working,
    semester: nextSemester,
    courses: nextCourses,
    schedules: nextSchedules,
    overrides: nextOverrides,
  });
}
