import {useLan} from '@/hooks/useLan';
import {LanPrompt} from '@/components/LanPanel';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type {
  AppSettings,
  AppState,
  Course,
  CourseSchedule,
  CustomFontMeta,
  DaySwapOverride,
  ExamItem,
  ScheduleOverride,
  SemesterConfig,
  TaskItem,
  TimeSlot,
  TimetableProfile,
  TypographySettings,
} from '@/types/models';
import {
  createEmptyState,
  createSampleState,
  DEFAULT_TYPOGRAPHY,
  normalizeCustomCardColors,
  reassignReservedCourseColors,
  resolveSpecialCardColors,
} from '@/data/sampleData';
import {
  deleteCustomFontBinary,
  importCustomFontFile,
  resolveCssFontFamily,
  restoreStoredCustomFonts,
} from '@/services/fontStorage';
import {
  getRuntimeEnv,
  loadAppState,
  openJwxsImporter,
  saveAppState,
  subscribeJwxsDiagnostic,
  subscribeJwxsExtracted,
  syncScheduledAndroidReminders,
  type DiagnosticSnapshot,
} from '@/services/nativeBridge';
import {
  checkDueReminders,
  collectUpcomingReminderEvents,
  dispatchAlerts,
  type InAppAlert,
} from '@/services/reminderScheduler';
import {
  evaluateAchievements,
  pickEncouragement,
  playCompletionSound,
  triggerConfetti,
} from '@/utils/celebration';
import { popAndRunBackHandler } from '@/utils/backNavigation';
import { isSampleExam, isSampleTask } from '@/utils/sampleFilter';
import { formatYMD, getAcademicWeek } from '@/utils/scheduleResolver';
import type { ExtractedPayload } from '@/utils/scheduleParser';
import {
  applyImportToState,
  clampFontScale,
  clearTimetableCoursesInState,
  createTimetableInState,
  deleteTimetableInState,
  normalizeAppState,
  normalizeTypography,
  renameTimetableInState,
  switchTimetableInState,
  syncActiveTimetable,
} from '@/utils/timetableProfiles';

export type NavTab = 'today' | 'timetable' | 'memo' | 'stats' | 'settings';

export interface ToastNotice {
  id: string;
  message: string;
  subtext?: string;
  undoTaskId?: string;
  isAchievement?: boolean;
}

interface AppContextValue {
  state: AppState;
  loaded: boolean;
  lan: ReturnType<typeof useLan>;
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  selectedWeek: number;
  setSelectedWeek: (week: number) => void;
  isDark: boolean;
  inAppAlerts: InAppAlert[];
  dismissAlert: (id: string) => void;
  snoozeAlertTask: (alert: InAppAlert, minutes: number) => void;
  toast: ToastNotice | null;
  showToast: (notice: Omit<ToastNotice, 'id'>) => void;
  dismissToast: () => void;
  undoLastCompletion: (taskId: string) => void;

  // Pending JWXS import payload & diagnostic snapshot
  pendingExtract: ExtractedPayload | null;
  clearPendingExtract: () => void;
  latestDiagnostic: DiagnosticSnapshot | null;
  clearDiagnostic: () => void;
  launchJwxsImporter: (url?: string, exam?: boolean) => Promise<void>;

  // Mutations
  addTask: (
    task: Omit<TaskItem, 'id' | 'completed' | 'createdAt'>
  ) => TaskItem;
  updateTask: (id: string, patch: Partial<TaskItem>) => void;
  deleteTask: (id: string) => void;
  clearCompletedTasks: () => void;
  toggleTaskComplete: (
    id: string,
    clickOrigin?: { x: number; y: number }
  ) => void;
  toggleSubtask: (taskId: string, subtaskId: string) => void;

  timetables: TimetableProfile[];
  activeTimetable: TimetableProfile;
  switchTimetable: (id: string) => void;
  createTimetable: (name: string, copyFromCurrent?: boolean) => void;
  renameTimetable: (id: string, name: string) => void;
  deleteTimetable: (id: string) => void;
  clearCurrentTimetable: () => void;

  updateTypography: (patch: Partial<TypographySettings>) => void;
  resetTypography: () => void;
  importCustomFont: (
    file: File
  ) => Promise<{ ok: boolean; error?: string; font?: CustomFontMeta }>;
  deleteCustomFont: (id: string) => Promise<void>;

  saveCourseWithSchedules: (
    course: Omit<Course, 'id'> & { id?: string },
    schedules: Array<Omit<CourseSchedule, 'id' | 'courseId'> & { id?: string }>
  ) => void;
  deleteCourse: (courseId: string) => void;
  applyImportedSchedule: (
    courses: Course[],
    schedules: CourseSchedule[],
    options: {
      mode: 'clear_all' | 'replace_import' | 'merge';
      targetTimetable: 'current' | 'new';
      newTimetableName?: string;
      extractedTimeSlots?: TimeSlot[];
      removeSampleExams?: boolean;
    }
  ) => void;

  upsertOverride: (override: Omit<ScheduleOverride, 'id'> & { id?: string }) => void;
  deleteOverride: (scheduleId: string, week: number) => void;

  addDaySwap: (swap: Omit<DaySwapOverride, 'id'>) => void;
  deleteDaySwap: (id: string) => void;

  saveExam: (
    exam: Omit<ExamItem, 'id'> & { id?: string },
    createReviewTask?: boolean
  ) => void;
  deleteExam: (id: string) => void;

  updateSemester: (patch: Partial<SemesterConfig>) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  replaceFullState: (nextState: AppState) => void;
  loadDemoData: () => void;
  clearAllData: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

declare global {
  interface Window {
    __campusHandleAndroidBack?: () => boolean;
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [state, setState] = useState<AppState>(() => createSampleState());
  const [loaded, setLoaded] = useState(false);
  const [activeTab, setActiveTabState] = useState<NavTab>('today');
  const activeTabRef = useRef<NavTab>('today');
  const lastExitPromptRef = useRef<number>(0);
  const [selectedWeek, setSelectedWeek] = useState<number>(10);
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );
  const [inAppAlerts, setInAppAlerts] = useState<InAppAlert[]>([]);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [pendingExtract, setPendingExtract] =
    useState<ExtractedPayload | null>(null);
  const [latestDiagnostic, setLatestDiagnostic] =
    useState<DiagnosticSnapshot | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const stateRef = useRef<AppState>(state);
  const lan = useLan(stateRef,setState);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Initial load from Electron/localStorage
  useEffect(() => {
    let mounted = true;
    loadAppState().then((stored) => {
      if (!mounted) return;
      if (stored && stored.version === 1) {
        const normalized = normalizeAppState(stored);
        setState(normalized);
        setSelectedWeek(getAcademicWeek(normalized.semester, new Date()));
      } else {
        const sample = normalizeAppState(createSampleState());
        setState(sample);
        saveAppState(sample).catch(() => {});
      }
      setLoaded(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Persist on state changes (debounced slightly)
  useEffect(() => {
    if (!loaded) return;
    if (getRuntimeEnv() === 'capacitor-android') {
      void saveAppState(state);
      return;
    }
    const handle = window.setTimeout(() => {
      saveAppState(state).catch(() => {});
    }, 180);
    return () => window.clearTimeout(handle);
  }, [state, loaded]);

  // Listen to system dark mode
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  const isDark =
    state.settings.theme === 'dark' ||
    (state.settings.theme === 'system' && systemDark);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

  const typography = normalizeTypography(state.settings.typography);

  // Restore user-imported custom fonts from IndexedDB
  useEffect(() => {
    if (!loaded) return;
    restoreStoredCustomFonts(typography.customFonts).catch(() => {});
  }, [loaded, typography.customFonts]);

  // Apply global font scale, font family, and text color overrides
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(
      '--app-font-scale',
      String(clampFontScale(typography.fontScale))
    );
    root.style.setProperty(
      '--app-font-family',
      resolveCssFontFamily(typography)
    );
    const activeColor = isDark
      ? typography.textColorDark
      : typography.textColorLight;
    if (activeColor && activeColor.trim()) {
      root.setAttribute('data-custom-text-color', 'true');
      root.style.setProperty('--app-text-custom', activeColor.trim());
    } else {
      root.removeAttribute('data-custom-text-color');
      root.style.removeProperty('--app-text-custom');
    }
  }, [
    isDark,
    typography.fontScale,
    typography.fontFamilyId,
    typography.textColorLight,
    typography.textColorDark,
    typography.customFonts,
  ]);

  const setActiveTab = useCallback((nextTab: NavTab) => {
    if (nextTab !== activeTabRef.current) {
      activeTabRef.current = nextTab;
      setActiveTabState(nextTab);
    }
  }, []);

  // Subscribe to Electron JWXS extraction & diagnostic events
  useEffect(() => {
    const unsubExtract = subscribeJwxsExtracted((payload) => {
      setPendingExtract(payload);
      setActiveTab('timetable');
    });
    const unsubDiag = subscribeJwxsDiagnostic((snapshot) => {
      setLatestDiagnostic(snapshot);
      setActiveTab('timetable');
    });
    return () => {
      unsubExtract();
      unsubDiag();
    };
  }, [setActiveTab]);

  // Reminder polling every 30s
  useEffect(() => {
    if (!loaded) return;
    const tick = () => {
      const due = checkDueReminders(state, new Date());
      if (due.length > 0) {
        setInAppAlerts((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const fresh = due.filter((d) => !existingIds.has(d.id));
          return fresh.length > 0 ? [...fresh, ...prev].slice(0, 6) : prev;
        });
        if (getRuntimeEnv() !== 'capacitor-android') dispatchAlerts(due).catch(() => {});
      }
    };
    tick();
    const timer = window.setInterval(tick, 30000);
    return () => window.clearInterval(timer);
  }, [state, loaded]);

  const showToast = useCallback((notice: Omit<ToastNotice, 'id'>) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    const id = `toast-${Date.now()}`;
    setToast({ ...notice, id });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 5200);
  }, []);

  // Android owns delivery. Rebuild the rolling plan on edit, launch and resume.
  useEffect(() => {
    if (!loaded || getRuntimeEnv() !== 'capacitor-android') return;
    const refresh = () => {
      const plan = collectUpcomingReminderEvents(stateRef.current, new Date(), 366 * 24);
      syncScheduledAndroidReminders(plan).catch(() =>
        showToast({ message: '后台提醒同步失败，请在设置中检查通知权限并重新打开应用。' }));
    };
    refresh();
    const resume = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', resume);
    return () => document.removeEventListener('visibilitychange', resume);
  }, [state, loaded, showToast]);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(null);
  }, []);

  useEffect(() => {
    window.__campusHandleAndroidBack = () => {
      if (popAndRunBackHandler()) {
        return true;
      }
      const now = Date.now();
      if (now - lastExitPromptRef.current >= 2000) {
        lastExitPromptRef.current = now;
        showToast({ message: '再按一次返回键退出小祥工作表' });
        return true;
      }
      return false;
    };
    return () => {
      delete window.__campusHandleAndroidBack;
    };
  }, [showToast]);

  const dismissAlert = useCallback((id: string) => {
    setInAppAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const snoozeAlertTask = useCallback(
    (alert: InAppAlert, minutes: number) => {
      if (alert.taskId) {
        const snoozeTime = new Date(
          Date.now() + minutes * 60 * 1000
        ).toISOString();
        const nextTasks = stateRef.current.tasks.map((t) =>
          t.id === alert.taskId ? { ...t, snoozedUntil: snoozeTime } : t
        );
        const nextState = { ...stateRef.current, tasks: nextTasks };
        stateRef.current = nextState;
        setState(nextState);
      }
      setInAppAlerts((prev) => prev.filter((a) => a.id !== alert.id));
      showToast({ message: `已延后 ${minutes} 分钟后再次提醒` });
    },
    [showToast]
  );

  const launchJwxsImporter = useCallback(
    async (customUrl?: string, exam = false) => {
      const targetUrl = customUrl || state.settings.jwxsUrl;
      const result = await openJwxsImporter(targetUrl, exam);
      if (result) {
        setPendingExtract(result);
      }
    },
    [state.settings.jwxsUrl]
  );

  const addTask = useCallback(
    (input: Omit<TaskItem, 'id' | 'completed' | 'createdAt'>): TaskItem => {
      const newTask: TaskItem = {
        ...input,
        id: `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        completed: false,
        createdAt: new Date().toISOString(),
        isSample: false,
      };
      const nextTasks = [newTask, ...stateRef.current.tasks];
      const nextState = { ...stateRef.current, tasks: nextTasks };
      stateRef.current = nextState;
      setState(nextState);
      showToast({ message: `已添加任务「${newTask.title}」` });
      return newTask;
    },
    [showToast]
  );

  const updateTask = useCallback((id: string, patch: Partial<TaskItem>) => {
    const nextTasks = stateRef.current.tasks.map((t) =>
      t.id === id ? { ...t, ...patch, isSample: false } : t
    );
    const nextState = { ...stateRef.current, tasks: nextTasks };
    stateRef.current = nextState;
    setState(nextState);
  }, []);

  const deleteTask = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== id),
    }));
  }, []);

  const clearCompletedTasks = useCallback(() => {
    const completedCount = stateRef.current.tasks.filter(
      (t) => t.completed
    ).length;
    if (completedCount === 0) return;
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => !t.completed),
    }));
    showToast({
      message: `已清空 ${completedCount} 条已完成备忘`,
    });
  }, [showToast]);

  const toggleTaskComplete = useCallback(
    (id: string, clickOrigin?: { x: number; y: number }) => {
      const target = state.tasks.find((t) => t.id === id);
      if (!target) return;

      const now = new Date();
      const willComplete = !target.completed;
      const todayKey = formatYMD(now);

      const isHigh = target.importance === 3;
      const baseXp = isHigh ? 40 : target.importance === 2 ? 25 : 15;
      const xpGain = willComplete ? baseXp : 0;

      if (isSampleTask(target)) {
        setState((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  completed: willComplete,
                  completedAt: willComplete ? now.toISOString() : undefined,
                }
              : t
          ),
        }));
        if (willComplete) {
          if (state.settings.soundEnabled) {
            playCompletionSound(isHigh ? 'high' : 'normal');
          }
          if (state.settings.confettiEnabled) {
            triggerConfetti(clickOrigin, isHigh ? 'high' : 'normal');
          }
          setInAppAlerts((prev) => prev.filter((a) => a.taskId !== id));
          showToast({
            message: '示例任务已完成（不计入真实成就与经验）',
            undoTaskId: id,
          });
        }
        return;
      }

      const isEarly =
        willComplete &&
        target.dueAt &&
        new Date(target.dueAt).getTime() - now.getTime() >= 24 * 3600 * 1000;

      let unlockedBadgeTitle: string | null = null;

      setState((prev) => {
        const nextTasks = prev.tasks.map((t) =>
          t.id === id
            ? {
                ...t,
                completed: willComplete,
                completedAt: willComplete ? now.toISOString() : undefined,
              }
            : t
        );

        const prevDay = prev.dailyStats[todayKey] ?? {
          date: todayKey,
          completedCount: 0,
          highPriorityCompleted: 0,
          xpEarned: 0,
        };

        const nextDailyStats = {
          ...prev.dailyStats,
          [todayKey]: willComplete
            ? {
                ...prevDay,
                completedCount: prevDay.completedCount + 1,
                highPriorityCompleted:
                  prevDay.highPriorityCompleted + (isHigh ? 1 : 0),
                xpEarned: prevDay.xpEarned + xpGain,
              }
            : {
                ...prevDay,
                completedCount: Math.max(0, prevDay.completedCount - 1),
                highPriorityCompleted: Math.max(
                  0,
                  prevDay.highPriorityCompleted - (isHigh ? 1 : 0)
                ),
                xpEarned: Math.max(0, prevDay.xpEarned - xpGain),
              },
        };

        const draftState: AppState = {
          ...prev,
          tasks: nextTasks,
          dailyStats: nextDailyStats,
          totalXp: willComplete
            ? prev.totalXp + xpGain
            : Math.max(0, prev.totalXp - 15),
          earlyCompletionsCount: isEarly
            ? prev.earlyCompletionsCount + 1
            : prev.earlyCompletionsCount,
        };

        const { achievements, newlyUnlocked } = evaluateAchievements(
          draftState,
          now
        );
        if (newlyUnlocked.length > 0) {
          unlockedBadgeTitle = newlyUnlocked[0].title;
        }

        return {
          ...draftState,
          achievements,
        };
      });

      if (willComplete) {
        if (state.settings.soundEnabled) {
          playCompletionSound(
            unlockedBadgeTitle ? 'achievement' : isHigh ? 'high' : 'normal'
          );
        }
        if (state.settings.confettiEnabled) {
          triggerConfetti(clickOrigin, isHigh ? 'high' : 'normal');
        }
        setInAppAlerts((prev) => prev.filter((a) => a.taskId !== id));
        showToast({
          message: unlockedBadgeTitle
            ? `解锁新成就「${unlockedBadgeTitle}」!`
            : pickEncouragement(isHigh),
          subtext: `+${xpGain} 经验值${isEarly ? ' · 提前 24h+ 完成！' : ''}`,
          undoTaskId: id,
          isAchievement: Boolean(unlockedBadgeTitle),
        });
      }
    },
    [state.tasks, state.settings.soundEnabled, state.settings.confettiEnabled, showToast]
  );

  const undoLastCompletion = useCallback(
    (taskId: string) => {
      const t = state.tasks.find((item) => item.id === taskId);
      if (t && t.completed) {
        toggleTaskComplete(taskId);
        dismissToast();
      }
    },
    [state.tasks, toggleTaskComplete, dismissToast]
  );

  const toggleSubtask = useCallback((taskId: string, subtaskId: string) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              subtasks: t.subtasks.map((s) =>
                s.id === subtaskId ? { ...s, done: !s.done } : s
              ),
            }
          : t
      ),
    }));
  }, []);

  const saveCourseWithSchedules = useCallback(
    (
      courseInput: Omit<Course, 'id'> & { id?: string },
      scheduleInputs: Array<
        Omit<CourseSchedule, 'id' | 'courseId'> & { id?: string }
      >
    ) => {
      const courseId =
        courseInput.id ||
        `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

      const savedCourse: Course = {
        ...courseInput,
        id: courseId,
        isSample: false,
      };

      const savedSchedules: CourseSchedule[] = scheduleInputs.map((s, idx) => ({
        ...s,
        id: s.id || `s-${courseId}-${idx}-${Date.now().toString(36)}`,
        courseId,
      }));

      const wasExisting = stateRef.current.courses.some((c) => c.id === courseId);
      setState((prev) => {
        const exists = prev.courses.some((c) => c.id === courseId);
        const nextCourses = exists
          ? prev.courses.map((c) => (c.id === courseId ? savedCourse : c))
          : [...prev.courses, savedCourse];

        const previousCourseScheduleIds = new Set(
          prev.schedules
            .filter((s) => s.courseId === courseId)
            .map((s) => s.id)
        );
        const survivingScheduleIds = new Set(savedSchedules.map((s) => s.id));
        const nextOverrides = exists
          ? prev.overrides.filter(
              (o) =>
                !previousCourseScheduleIds.has(o.scheduleId) ||
                survivingScheduleIds.has(o.scheduleId)
            )
          : prev.overrides;

        const filteredSchedules = prev.schedules.filter(
          (s) => s.courseId !== courseId
        );
        const draft: AppState = syncActiveTimetable({
          ...prev,
          courses: nextCourses,
          schedules: [...filteredSchedules, ...savedSchedules],
          overrides: nextOverrides,
        });
        const { achievements } = evaluateAchievements(draft);
        return { ...draft, achievements };
      });
      showToast({
        message: wasExisting
          ? `已替换更新课程「${savedCourse.name}」`
          : `已保存课程「${savedCourse.name}」`,
      });
    },
    [showToast]
  );

  const deleteCourse = useCallback(
    (courseId: string) => {
      setState((prev) => {
        const deletedSchedIds = new Set(
          prev.schedules
            .filter((s) => s.courseId === courseId)
            .map((s) => s.id)
        );
        return syncActiveTimetable({
          ...prev,
          courses: prev.courses.filter((c) => c.id !== courseId),
          schedules: prev.schedules.filter((s) => s.courseId !== courseId),
          overrides: prev.overrides.filter(
            (o) => !deletedSchedIds.has(o.scheduleId)
          ),
        });
      });
      showToast({ message: '已移除该课程及其排课安排' });
    },
    [showToast]
  );

  const applyImportedSchedule = useCallback(
    (
      importedCourses: Course[],
      importedSchedules: CourseSchedule[],
      options: {
        mode: 'clear_all' | 'replace_import' | 'merge';
        targetTimetable: 'current' | 'new';
        newTimetableName?: string;
        extractedTimeSlots?: TimeSlot[];
        removeSampleExams?: boolean;
      }
    ) => {
      let removedSampleExamCount = 0;
      if (options.removeSampleExams) {
        const sampleExamIds = new Set<string>();
        for (const ex of stateRef.current.exams ?? []) {
          if (isSampleExam(ex)) sampleExamIds.add(ex.id);
        }
        for (const tt of stateRef.current.timetables ?? []) {
          for (const ex of tt.exams ?? []) {
            if (isSampleExam(ex)) sampleExamIds.add(ex.id);
          }
        }
        removedSampleExamCount = sampleExamIds.size;
      }

      setState((prev) => {
        const sanitizedCourses = importedCourses.map((c) => ({
          ...c,
          isSample: false,
        }));
        const applied = applyImportToState(
          prev,
          sanitizedCourses,
          importedSchedules,
          options
        );
        const { achievements } = evaluateAchievements(applied);
        return { ...applied, achievements };
      });
      const timeSyncTip =
        options.extractedTimeSlots && options.extractedTimeSlots.length > 0
          ? `，并同步 ${options.extractedTimeSlots.length} 节作息时间`
          : '';
      const targetTip =
        options.targetTimetable === 'new'
          ? `到新课表「${options.newTimetableName?.trim() || '教务导入课表'}」`
          : options.mode === 'clear_all'
            ? '（已清空原课表）'
            : '';
      const sampleExamTip =
        removedSampleExamCount > 0
          ? `，并已清理 ${removedSampleExamCount} 场示例考试`
          : '';
      showToast({
        message: `成功导入 ${importedCourses.length} 门课程（${importedSchedules.length} 条排课）${targetTip}${timeSyncTip}${sampleExamTip}`,
      });
    },
    [showToast]
  );

  const switchTimetable = useCallback(
    (id: string) => {
      setState((prev) => {
        const next = switchTimetableInState(prev, id);
        setSelectedWeek(getAcademicWeek(next.semester, new Date()));
        const target = next.timetables?.find((t) => t.id === id);
        if (target) {
          showToast({ message: `已切换至课表「${target.name}」` });
        }
        return next;
      });
    },
    [showToast]
  );

  const createTimetable = useCallback(
    (name: string, copyFromCurrent = false) => {
      setState((prev) => {
        const next = createTimetableInState(prev, name, { copyFromCurrent });
        setSelectedWeek(getAcademicWeek(next.semester, new Date()));
        const created = next.timetables?.[next.timetables.length - 1];
        if (created) {
          showToast({
            message: `已${copyFromCurrent ? '复制并创建' : '新建'}课表「${created.name}」`,
          });
        }
        return next;
      });
    },
    [showToast]
  );

  const renameTimetable = useCallback(
    (id: string, name: string) => {
      if (!name.trim()) return;
      setState((prev) => renameTimetableInState(prev, id, name));
      showToast({ message: `课表已重命名为「${name.trim()}」` });
    },
    [showToast]
  );

  const deleteTimetable = useCallback(
    (id: string) => {
      setState((prev) => {
        if ((prev.timetables?.length ?? 1) <= 1) {
          showToast({ message: '至少需要保留 1 份课表' });
          return prev;
        }
        const next = deleteTimetableInState(prev, id);
        setSelectedWeek(getAcademicWeek(next.semester, new Date()));
        showToast({ message: '已删除该课表' });
        return next;
      });
    },
    [showToast]
  );

  const clearCurrentTimetable = useCallback(() => {
    setState((prev) => clearTimetableCoursesInState(prev));
    showToast({ message: '已清空当前课表的所有课程与排课' });
  }, [showToast]);

  const updateTypography = useCallback((patch: Partial<TypographySettings>) => {
    setState((prev) => {
      const current = normalizeTypography(prev.settings.typography);
      const nextTypography = normalizeTypography({
        ...current,
        ...patch,
      });
      return {
        ...prev,
        settings: {
          ...prev.settings,
          typography: nextTypography,
        },
      };
    });
  }, []);

  const resetTypography = useCallback(() => {
    setState((prev) => {
      const current = normalizeTypography(prev.settings.typography);
      return {
        ...prev,
        settings: {
          ...prev.settings,
          typography: {
            ...DEFAULT_TYPOGRAPHY,
            customFonts: current.customFonts,
          },
        },
      };
    });
    showToast({ message: '已恢复默认字号、字色与系统字体' });
  }, [showToast]);

  const importCustomFont = useCallback(
    async (
      file: File
    ): Promise<{ ok: boolean; error?: string; font?: CustomFontMeta }> => {
      try {
        const meta = await importCustomFontFile(file);
        setState((prev) => {
          const current = normalizeTypography(prev.settings.typography);
          return {
            ...prev,
            settings: {
              ...prev.settings,
              typography: {
                ...current,
                fontFamilyId: meta.id,
                customFonts: [...current.customFonts, meta],
              },
            },
          };
        });
        showToast({ message: `已导入并应用字体「${meta.name}」` });
        return { ok: true, font: meta };
      } catch (err) {
        const message =
          err instanceof Error ? err.message : '导入字体文件失败';
        return { ok: false, error: message };
      }
    },
    [showToast]
  );

  const deleteCustomFont = useCallback(
    async (id: string) => {
      await deleteCustomFontBinary(id);
      setState((prev) => {
        const current = normalizeTypography(prev.settings.typography);
        const remaining = current.customFonts.filter((f) => f.id !== id);
        return {
          ...prev,
          settings: {
            ...prev.settings,
            typography: {
              ...current,
              fontFamilyId:
                current.fontFamilyId === id ? 'system' : current.fontFamilyId,
              customFonts: remaining,
            },
          },
        };
      });
      showToast({ message: '已移除该自定义字体' });
    },
    [showToast]
  );

  const upsertOverride = useCallback(
    (ovInput: Omit<ScheduleOverride, 'id'> & { id?: string }) => {
      setState((prev) => {
        const filtered = prev.overrides.filter(
          (o) =>
            !(
              o.scheduleId === ovInput.scheduleId &&
              o.week === ovInput.week
            )
        );
        const created: ScheduleOverride = {
          ...ovInput,
          id: ovInput.id || `ov-${Date.now().toString(36)}`,
        };
        return syncActiveTimetable({
          ...prev,
          overrides: [...filtered, created],
        });
      });
      showToast({
        message:
          ovInput.type === 'cancel'
            ? `已标记第 ${ovInput.week} 周该节停课`
            : `已保存第 ${ovInput.week} 周临时调课`,
      });
    },
    [showToast]
  );

  const deleteOverride = useCallback(
    (scheduleId: string, week: number) => {
      setState((prev) =>
        syncActiveTimetable({
          ...prev,
          overrides: prev.overrides.filter(
            (o) => !(o.scheduleId === scheduleId && o.week === week)
          ),
        })
      );
      showToast({ message: `已恢复第 ${week} 周原始排课` });
    },
    [showToast]
  );

  const addDaySwap = useCallback(
    (swap: Omit<DaySwapOverride, 'id'>) => {
      setState((prev) =>
        syncActiveTimetable({
          ...prev,
          daySwaps: [
            ...prev.daySwaps.filter((d) => d.targetDate !== swap.targetDate),
            { ...swap, id: `swap-${Date.now().toString(36)}` },
          ],
        })
      );
      showToast({ message: `已设置调休规则：${swap.targetDate}` });
    },
    [showToast]
  );

  const deleteDaySwap = useCallback((id: string) => {
    setState((prev) =>
      syncActiveTimetable({
        ...prev,
        daySwaps: prev.daySwaps.filter((d) => d.id !== id),
      })
    );
  }, []);

  const saveExam = useCallback(
    (
      examInput: Omit<ExamItem, 'id'> & { id?: string },
      createReviewTask = false
    ) => {
      const id = examInput.id || `ex-${Date.now().toString(36)}`;
      const saved: ExamItem = { ...examInput, id, isSample: false };
      const wasExisting = stateRef.current.exams.some((e) => e.id === id);
      setState((prev) => {
        const exists = prev.exams.some((e) => e.id === id);
        const nextExams = exists
          ? prev.exams.map((e) => (e.id === id ? saved : e))
          : [...prev.exams, saved];

        let nextTasks = prev.tasks;
        if (createReviewTask && !exists) {
          const dueAt = `${saved.date}T${saved.startTime}`;
          nextTasks = [
            {
              id: `t-exam-${Date.now().toString(36)}`,
              title: `备考复习：${saved.title}`,
              description: `考场：${saved.location}${saved.seatNumber ? ` · 座位 ${saved.seatNumber}` : ''}`,
              importance: 3,
              dueAt,
              courseId: saved.courseId,
              tags: ['考试复习'],
              subtasks: [
                { id: 'st-rev-1', title: '梳理重点章节与错题集', done: false },
                { id: 'st-rev-2', title: '做一套历年真题模拟', done: false },
              ],
              completed: false,
              reminders: [4320, 1440, 120],
              createdAt: new Date().toISOString(),
              isSample: false,
            },
            ...prev.tasks,
          ];
        }

        const draft: AppState = syncActiveTimetable({
          ...prev,
          exams: nextExams,
          tasks: nextTasks,
        });
        const { achievements } = evaluateAchievements(draft);
        return { ...draft, achievements };
      });
      showToast({
        message: wasExisting
          ? `已更新考试「${saved.title}」`
          : `已保存考试「${saved.title}」`,
      });
    },
    [showToast]
  );

  const deleteExam = useCallback((id: string) => {
    setState((prev) =>
      syncActiveTimetable({
        ...prev,
        exams: prev.exams.filter((e) => e.id !== id),
      })
    );
  }, []);

  const updateSemester = useCallback((patch: Partial<SemesterConfig>) => {
    setState((prev) =>
      syncActiveTimetable({
        ...prev,
        semester: { ...prev.semester, ...patch },
      })
    );
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setState((prev) => {
      const mergedSettings = { ...prev.settings, ...patch };
      if (
        patch.examCardColor === undefined &&
        patch.memoCardColor === undefined &&
        patch.customCardColors === undefined
      ) {
        return {
          ...prev,
          settings: mergedSettings,
        };
      }
      const customCardColors = normalizeCustomCardColors(
        mergedSettings.customCardColors
      );
      const { examColorId, memoColorId } = resolveSpecialCardColors({
        ...mergedSettings,
        customCardColors,
      });
      const nextSettings: AppSettings = {
        ...mergedSettings,
        customCardColors,
        examCardColor: examColorId,
        memoCardColor: memoColorId,
      };
      const nextCourses = reassignReservedCourseColors(prev.courses, nextSettings);
      const nextTimetables = prev.timetables?.map((tt) => ({
        ...tt,
        courses: reassignReservedCourseColors(tt.courses, nextSettings),
      }));
      return {
        ...prev,
        settings: nextSettings,
        courses: nextCourses,
        ...(nextTimetables ? { timetables: nextTimetables } : {}),
      };
    });
  }, []);

  const replaceFullState = useCallback(
    (nextState: AppState) => {
      const normalized = normalizeAppState(nextState);
      setState(normalized);
      setSelectedWeek(getAcademicWeek(normalized.semester, new Date()));
      showToast({ message: '已恢复备份数据' });
    },
    [showToast]
  );

  const loadDemoData = useCallback(() => {
    const sample = normalizeAppState(createSampleState());
    setState(sample);
    setSelectedWeek(10);
    showToast({ message: '已加载大学生示例课表与待办数据' });
  }, [showToast]);

  const clearAllData = useCallback(() => {
    const empty = normalizeAppState(createEmptyState());
    setState(empty);
    setSelectedWeek(1);
    showToast({ message: '已清空本地数据' });
  }, [showToast]);

  const timetables = state.timetables ?? [];
  const activeTimetable =
    timetables.find((t) => t.id === state.activeTimetableId) ??
    timetables[0] ?? {
      id: state.activeTimetableId || 'tt-default',
      name: '主课表',
      semester: state.semester,
      courses: state.courses,
      schedules: state.schedules,
      overrides: state.overrides,
      daySwaps: state.daySwaps,
      exams: state.exams,
      createdAt: new Date().toISOString(),
    };

  return (
    <AppContext.Provider
      value={{
        state,
        loaded,
        lan,
        activeTab,
        setActiveTab,
        selectedWeek,
        setSelectedWeek,
        isDark,
        inAppAlerts,
        dismissAlert,
        snoozeAlertTask,
        toast,
        showToast,
        dismissToast,
        undoLastCompletion,
        pendingExtract,
        clearPendingExtract: () => setPendingExtract(null),
        latestDiagnostic,
        clearDiagnostic: () => setLatestDiagnostic(null),
        launchJwxsImporter,
        timetables,
        activeTimetable,
        switchTimetable,
        createTimetable,
        renameTimetable,
        deleteTimetable,
        clearCurrentTimetable,
        updateTypography,
        resetTypography,
        importCustomFont,
        deleteCustomFont,
        addTask,
        updateTask,
        deleteTask,
        clearCompletedTasks,
        toggleTaskComplete,
        toggleSubtask,
        saveCourseWithSchedules,
        deleteCourse,
        applyImportedSchedule,
        upsertOverride,
        deleteOverride,
        addDaySwap,
        deleteDaySwap,
        saveExam,
        deleteExam,
        updateSemester,
        updateSettings,
        replaceFullState,
        loadDemoData,
        clearAllData,
      }}
    >
      {children}
      <LanPrompt />
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
