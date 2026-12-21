import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarCog,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FolderKanban,
  Globe,
  GraduationCap,
  MapPin,
  Plus,
  RefreshCw,
  Repeat,
  Settings,
  User,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  getExamColorToken,
  getMemoColorToken,
  resolveCourseColorToken,
} from '@/data/sampleData';
import {
  computeTimeRangeGridFractions,
  computeVisibleWeekdays,
  exportToICS,
  formatSlotLabel,
  formatSlotRangeLabel,
  formatWeeksSummary,
  formatYMD,
  getAcademicWeek,
  getCourseGridDisplayName,
  getMemoCardLayoutMetrics,
  getMobileCourseTypography,
  getSlotTimes,
  getSlotVisualSpan,
  getWeekDateRange,
  groupOverlappingTimetableItems,
  normalizeTimetableRowScale,
  resolveExamsForWeek,
  resolveTaskTimetableRange,
  resolveWeekSessions,
} from '@/utils/scheduleResolver';
import type { Course, ExamItem, TaskItem } from '@/types/models';
import { exportTextFile } from '@/services/nativeBridge';
import { pushBackHandler } from '@/utils/backNavigation';
import { CourseModal } from '@/components/CourseModal';
import { TaskModal } from '@/components/TaskModal';
import { ExamImportModal } from '@/components/ExamImportModal';
import { ExamModal } from '@/components/ExamModal';
import { ImportModal } from '@/components/ImportModal';
import { TimetableManagerModal } from '@/components/TimetableManagerModal';
import {
  DaySwapModal,
  TimeSlotsModal,
} from '@/components/TimetableToolsModals';

const DAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const SHORT_DAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

export const TimetablePage: React.FC = () => {
  const {
    state,
    timetables,
    activeTimetable,
    switchTimetable,
    selectedWeek,
    setSelectedWeek,
    isDark,
    pendingExtract,
    latestDiagnostic,
    updateSettings,
    showToast,
  } = useApp();
  const currentAcademicWeek = getAcademicWeek(state.semester, new Date());
  const todayYmd = formatYMD(new Date());
  const examColor = getExamColorToken(state.settings);
  const memoColor = getMemoColorToken(state.settings);

  const [mobileDay, setMobileDay] = useState<number>(() => {
    const d = new Date().getDay();
    return d === 0 ? 7 : d;
  });
  const [mobileViewMode, setMobileViewMode] = useState<'day' | 'week' | 'list'>(() => {
    try {
      const saved = localStorage.getItem('campusflow.timetable.layout');
      if (saved === 'day' || saved === 'list') return saved;
    } catch { /* Storage is optional. */ }
    return 'week';
  });
  useEffect(() => {
    try { localStorage.setItem('campusflow.timetable.layout', mobileViewMode); } catch { /* Storage is optional. */ }
  }, [mobileViewMode]);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [mobileShowAllSlots, setMobileShowAllSlots] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [examImportOpen, setExamImportOpen] = useState(false);
  const [editingTimetableTask, setEditingTimetableTask] = useState<TaskItem | null>(null);

  useEffect(() => {
    if (!examImportOpen && (pendingExtract || latestDiagnostic)) {
      setImportOpen(true);
    }
  }, [pendingExtract, latestDiagnostic, examImportOpen]);

  useEffect(() => {
    if (!mobileToolsOpen) return;
    return pushBackHandler('timetable-mobile-tools', () => {
      setMobileToolsOpen(false);
    });
  }, [mobileToolsOpen]);
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [focusScheduleId, setFocusScheduleId] = useState<string | null>(null);
  const [presetDay, setPresetDay] = useState(1);
  const [presetSlot, setPresetSlot] = useState(1);

  const [examModalOpen, setExamModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<ExamItem | null>(null);
  const [timeSlotsOpen, setTimeSlotsOpen] = useState(false);
  const [daySwapOpen, setDaySwapOpen] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const [overlapSelections, setOverlapSelections] = useState<Record<string, number>>({});

  const cycleOverlapGroup = (groupKey: string, total: number, delta = 1) => {
    if (total <= 1) return;
    setOverlapSelections((prev) => {
      const current = prev[groupKey] ?? 0;
      const next = (((current + delta) % total) + total) % total;
      return { ...prev, [groupKey]: next };
    });
  };

  const { start: weekStart, end: weekEnd, days } = useMemo(
    () => getWeekDateRange(state.semester, selectedWeek),
    [state.semester, selectedWeek]
  );

  const { sessions, swapsByDay } = useMemo(
    () => resolveWeekSessions(state, selectedWeek),
    [state, selectedWeek]
  );

  const weekExams = useMemo(() => {
    const exams = resolveExamsForWeek(state, selectedWeek).map((item) => ({
      ...item,
      task: undefined as TaskItem | undefined,
    }));
    const slots = state.semester.timeSlots;
    for (const task of state.tasks) {
      if (!task.showOnTimetable) continue;
      const range = resolveTaskTimetableRange(task);
      if (!range) continue;
      const day = days.find((item) => item.ymd === range.date);
      if (!day) continue;
      const frac = computeTimeRangeGridFractions(slots, range.startTime, range.endTime);
      const startSlot = slots[frac.startRow - 1]?.index ?? frac.startRow;
      const endSlot = slots[frac.endRow - 1]?.index ?? frac.endRow;
      exams.push({
        exam: {
          id: 'memo-' + task.id,
          title: task.title,
          date: day.ymd,
          startTime: range.startTime,
          endTime: range.endTime,
          location: task.location ?? '',
          autoReminderMinutes: [],
        },
        task,
        dayOfWeek: day.dayOfWeek,
        startSlot,
        endSlot,
      });
    }
    return exams;
  }, [state, selectedWeek, days]);

  const openTimetableItem = (exam: ExamItem, task?: TaskItem) => {
    if (task) setEditingTimetableTask(task);
    else { setEditingExam(exam); setExamModalOpen(true); }
  };

  interface GridCourseCard {
    id: string;
    scheduleId: string;
    course: Course;
    teacher: string;
    location: string;
    dayOfWeek: number;
    startSlot: number;
    endSlot: number;
    startTime: string;
    endTime: string;
    isCurrentWeek: boolean;
    isOverridden: boolean;
    hasCustomTime?: boolean;
    weeksLabel: string;
  }

  type TimetableGridItem =
    | {
        id: string;
        kind: 'course';
        dayOfWeek: number;
        startRow: number;
        endRow: number;
        startFraction: number;
        endFraction: number;
        priority: number; // 1 = current week course, 3 = non-current week course
        label: string;
        courseCard: GridCourseCard;
      }
    | {
        id: string;
        kind: 'exam';
        dayOfWeek: number;
        startRow: number;
        endRow: number;
        startFraction: number;
        endFraction: number;
        priority: number; // 0 = exam
        label: string;
        exam: ExamItem;
      }
    | {
        id: string;
        kind: 'memo';
        dayOfWeek: number;
        startRow: number;
        endRow: number;
        topPercent: number;
        heightPercent: number;
        startFraction: number;
        endFraction: number;
        priority: number; // 2 = memo
        label: string;
        task: TaskItem;
        startTime: string;
        endTime: string;
        location: string;
      };

  const gridCourseCards = useMemo(() => {
    const courseMap = new Map(state.courses.map((c) => [c.id, c]));
    const scheduleById = new Map(state.schedules.map((s) => [s.id, s]));
    const activeIds = new Set(sessions.map((s) => s.scheduleId));

    const rawCards: GridCourseCard[] = [];

    for (const s of sessions) {
      const baseSched = scheduleById.get(s.scheduleId);
      rawCards.push({
        id: `active-${s.scheduleId}`,
        scheduleId: s.scheduleId,
        course: s.course,
        teacher: s.teacher,
        location: s.location,
        dayOfWeek: s.dayOfWeek,
        startSlot: s.startSlot,
        endSlot: s.endSlot,
        startTime: s.startTime,
        endTime: s.endTime,
        isCurrentWeek: true,
        isOverridden: s.isOverridden,
        hasCustomTime: Boolean(baseSched?.customStartTime || baseSched?.customEndTime),
        weeksLabel: baseSched ? formatWeeksSummary(baseSched.weeks) : '',
      });
    }

    if (state.settings.showNonCurrentWeekCourses) {
      for (const s of state.schedules) {
        if (s.weeks.includes(selectedWeek) || activeIds.has(s.id)) continue;
        const course = courseMap.get(s.courseId);
        if (!course) continue;
        const { startTime, endTime } = getSlotTimes(
          state.semester.timeSlots,
          s.startSlot,
          s.endSlot,
          s.customStartTime,
          s.customEndTime
        );
        rawCards.push({
          id: `ghost-${s.id}`,
          scheduleId: s.id,
          course,
          teacher: s.teacher || course.teacher,
          location: s.location,
          dayOfWeek: s.dayOfWeek,
          startSlot: s.startSlot,
          endSlot: s.endSlot,
          startTime,
          endTime,
          isCurrentWeek: false,
          isOverridden: false,
          hasCustomTime: Boolean(s.customStartTime || s.customEndTime),
          weeksLabel: formatWeeksSummary(s.weeks),
        });
      }
    }

    return rawCards;
  }, [
    state.courses,
    state.schedules,
    state.settings.showNonCurrentWeekCourses,
    state.semester.timeSlots,
    selectedWeek,
    sessions,
  ]);

  const handleExportICS = async () => {
    const ics = exportToICS(state);
    const defaultName = `${state.semester.name}-课表与考试.ics`;
    const res = await exportTextFile({
      defaultName,
      content: ics,
      mimeType: 'text/calendar',
      filters: [{ name: 'iCalendar', extensions: ['ics'] }],
    });
    if (res.ok) {
      showToast({
        message: `已导出至：${res.displayPath || res.filePath || defaultName}`,
      });
    } else if (!res.canceled) {
      showToast({
        message: `导出失败：${res.error || '请稍后重试'}`,
      });
    }
  };

  const timeSlots = state.semester.timeSlots;
  const rowScale = normalizeTimetableRowScale(state.settings.timetableRowScale);
  const desktopRowMinPx = Math.round(66 * rowScale);

  const mobileMaxUsedRow = useMemo(() => {
    let maxRow = Math.min(timeSlots.length, 8);
    timeSlots.forEach((slot, idx) => {
      if (slot.label?.trim()) {
        maxRow = Math.max(maxRow, idx + 1);
      }
    });
    for (const c of gridCourseCards) {
      const span = getSlotVisualSpan(timeSlots, c.startSlot, c.endSlot);
      if (span.endRow > maxRow) maxRow = span.endRow;
    }
    for (const ex of weekExams) {
      const span = getSlotVisualSpan(timeSlots, ex.startSlot, ex.endSlot);
      if (span.endRow > maxRow) maxRow = span.endRow;
    }
    return Math.min(timeSlots.length, Math.max(1, maxRow));
  }, [gridCourseCards, weekExams, timeSlots]);

  const mobileVisibleSlots = useMemo(() => {
    if (mobileShowAllSlots) return timeSlots;
    return timeSlots.slice(0, mobileMaxUsedRow);
  }, [timeSlots, mobileShowAllSlots, mobileMaxUsedRow]);

  const mobileRowMinPx = Math.round(
    (mobileVisibleSlots.length <= 8 ? 48 : 43) * rowScale
  );

  const buildOverlapGroupsForSlots = (
    targetSlots: typeof timeSlots,
    clampToSlots: boolean
  ) => {
    const maxVisible = targetSlots.length;
    if (maxVisible === 0) return [];
    const groups: Array<{ groupKey: string; items: TimetableGridItem[] }> = [];

    for (let day = 1; day <= 7; day++) {
      const dayItems: TimetableGridItem[] = [];

      for (const card of gridCourseCards) {
        if (card.dayOfWeek !== day) continue;
        const fullSpan = getSlotVisualSpan(timeSlots, card.startSlot, card.endSlot);
        if (clampToSlots && fullSpan.startRow > maxVisible) continue;
        const rawSpan = clampToSlots
          ? {
              startRow: Math.max(1, fullSpan.startRow),
              endRow: Math.min(maxVisible, fullSpan.endRow),
            }
          : fullSpan;
        dayItems.push({
          id: card.id,
          kind: 'course',
          dayOfWeek: day,
          startRow: rawSpan.startRow,
          endRow: rawSpan.endRow,
          startFraction: rawSpan.startRow - 1,
          endFraction: rawSpan.endRow,
          priority: card.isCurrentWeek ? 1 : 3,
          label: `${card.isCurrentWeek ? '课程' : '非本周'}：${card.course.name}`,
          courseCard: card,
        });
      }

      for (const entry of weekExams) {
        if (entry.dayOfWeek !== day) continue;
        if (entry.task) {
          const frac = computeTimeRangeGridFractions(
            targetSlots,
            entry.exam.startTime,
            entry.exam.endTime
          );
          if (clampToSlots) {
            const fullFrac = computeTimeRangeGridFractions(
              timeSlots,
              entry.exam.startTime,
              entry.exam.endTime
            );
            if (fullFrac.startRow > maxVisible) continue;
          }
          dayItems.push({
            id: `memo-${entry.task.id}`,
            kind: 'memo',
            dayOfWeek: day,
            startRow: frac.startRow,
            endRow: frac.endRow,
            topPercent: frac.topPercent,
            heightPercent: frac.heightPercent,
            startFraction: frac.startFraction,
            endFraction: frac.endFraction,
            priority: 2,
            label: `备忘：${entry.task.title} (${entry.exam.startTime}-${entry.exam.endTime})`,
            task: entry.task,
            startTime: entry.exam.startTime,
            endTime: entry.exam.endTime,
            location: entry.exam.location,
          });
        } else {
          const fullSpan = getSlotVisualSpan(timeSlots, entry.startSlot, entry.endSlot);
          if (clampToSlots && fullSpan.startRow > maxVisible) continue;
          const span = clampToSlots
            ? {
                startRow: Math.max(1, fullSpan.startRow),
                endRow: Math.min(maxVisible, fullSpan.endRow),
              }
            : fullSpan;
          dayItems.push({
            id: `exam-${entry.exam.id}`,
            kind: 'exam',
            dayOfWeek: day,
            startRow: span.startRow,
            endRow: span.endRow,
            startFraction: span.startRow - 1,
            endFraction: span.endRow,
            priority: 0,
            label: `考试：${entry.exam.title}${entry.exam.seatNumber ? `（座位 ${entry.exam.seatNumber}）` : ''}`,
            exam: entry.exam,
          });
        }
      }

      groups.push(...groupOverlappingTimetableItems(dayItems));
    }

    return groups;
  };

  const desktopOverlapGroups = useMemo(
    () => buildOverlapGroupsForSlots(timeSlots, false),
    [gridCourseCards, weekExams, timeSlots]
  );

  const mobileOverlapGroups = useMemo(
    () => buildOverlapGroupsForSlots(mobileVisibleSlots, true),
    [gridCourseCards, weekExams, mobileVisibleSlots, timeSlots]
  );

  const mobileMonthNumber = (days[3]?.date ?? weekStart).getMonth() + 1;

  const hideEmptyWeekend = state.settings.hideEmptyWeekend ?? true;
  const hasWeekendItems = useMemo(
    () =>
      gridCourseCards.some((c) => c.dayOfWeek >= 6) ||
      weekExams.some((e) => e.dayOfWeek >= 6),
    [gridCourseCards, weekExams]
  );
  const visibleDayNumbers = useMemo(
    () =>
      computeVisibleWeekdays({
        hideEmptyWeekend,
        items: [...gridCourseCards, ...weekExams],
      }),
    [hideEmptyWeekend, gridCourseCards, weekExams]
  );
  const visibleDays = useMemo(
    () => days.filter((d) => visibleDayNumbers.includes(d.dayOfWeek)),
    [days, visibleDayNumbers]
  );
  const dayToGridCol = useMemo(() => {
    const map = new Map<number, number>();
    visibleDayNumbers.forEach((dayNum, idx) => {
      map.set(dayNum, idx + 2);
    });
    return map;
  }, [visibleDayNumbers]);
  const isCompact5Col = visibleDayNumbers.length === 5;

  const openNewCourseAt = (day: number, slot: number) => {
    setEditingCourse(null);
    setFocusScheduleId(null);
    setPresetDay(day);
    setPresetSlot(slot);
    setCourseModalOpen(true);
  };

  const openEditSession = (course: Course, scheduleId: string) => {
    setEditingCourse(course);
    setFocusScheduleId(scheduleId);
    setCourseModalOpen(true);
  };

  const mobileDaySessions = sessions.filter((s) => s.dayOfWeek === mobileDay);
  const mobileDayExams = weekExams.filter((e) => e.dayOfWeek === mobileDay);

  const weekSwipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const weekSwipeHandlers = {
    onTouchStart(event: React.TouchEvent) {
      weekSwipe.current = null;
      if (event.touches.length !== 1 ||
          (event.target instanceof Element && event.target.closest('select, input, textarea'))) return;
      const touch = event.touches[0];
      weekSwipe.current = { x: touch.clientX, y: touch.clientY, id: touch.identifier };
    },
    onTouchCancel() {
      weekSwipe.current = null;
    },
    onTouchEnd(event: React.TouchEvent) {
      const start = weekSwipe.current;
      weekSwipe.current = null;
      if (!start || event.touches.length) return;
      const touch = Array.from(event.changedTouches).find(item => item.identifier === start.id);
      if (!touch) return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (event.cancelable) event.preventDefault();
      const next = Math.max(1, Math.min(state.semester.totalWeeks, selectedWeek + (dx < 0 ? 1 : -1)));
      if (next !== selectedWeek) setSelectedWeek(next);
    },
  };

  return (
    <div className="space-y-2.5 md:space-y-4">
      {/* Desktop Top Action Toolbar (unchanged on >= md) */}
      <div className="hidden md:flex glass-panel rounded-[26px] p-4 flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Multi-Timetable Switcher + Manager */}
          <div className="inline-flex items-center gap-1.5 glass-pill rounded-2xl p-1 pl-2.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              课表
            </span>
            <select
              value={activeTimetable.id}
              onChange={(e) => switchTimetable(e.target.value)}
              aria-label="切换当前课表"
              className="bg-transparent text-sm font-bold text-slate-900 dark:text-slate-100 pr-2 py-1 rounded-xl focus:outline-none max-w-[160px]"
            >
              {timetables.map((tt) => (
                <option
                  key={tt.id}
                  value={tt.id}
                  className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  {tt.name} ({tt.courses.length}门)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setManagerOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-blue-500/12 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20"
            >
              <FolderKanban className="w-3.5 h-3.5" />
              管理
            </button>
          </div>

          <div className="inline-flex items-center gap-1 glass-pill rounded-2xl p-1">
            <button
              type="button"
              onClick={() => setSelectedWeek(Math.max(1, selectedWeek - 1))}
              aria-label="上一周"
              className="p-1.5 rounded-xl hover:bg-white/70 dark:hover:bg-white/10"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2.5 text-sm font-semibold min-w-[84px] text-center">
              第 {selectedWeek} 周
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedWeek(
                  Math.min(state.semester.totalWeeks, selectedWeek + 1)
                )
              }
              aria-label="下一周"
              className="p-1.5 rounded-xl hover:bg-white/70 dark:hover:bg-white/10"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {selectedWeek !== currentAcademicWeek && (
            <button
              type="button"
              onClick={() => setSelectedWeek(currentAcademicWeek)}
              className="px-3 py-1.5 rounded-xl text-xs font-medium bg-blue-500/12 text-blue-600 dark:text-blue-300"
            >
              回到本周 (第{currentAcademicWeek}周)
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-[0.8125rem] font-semibold bg-blue-500 text-white shadow-md shadow-blue-500/25 hover:bg-blue-600 transition-colors"
          >
            <Globe className="w-4 h-4" />
            教务网页导入
          </button>

          <button
            type="button"
            onClick={() => openNewCourseAt(1, timeSlots[0]?.index ?? 1)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-2xl text-[0.8125rem] font-medium glass-pill hover:bg-white dark:hover:bg-white/15"
          >
            <Plus className="w-4 h-4" />
            添加课程
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingExam(null);
              setExamModalOpen(true);
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-2xl text-[0.8125rem] font-medium glass-pill hover:bg-white dark:hover:bg-white/15"
          >
            <GraduationCap className="w-4 h-4 text-rose-500" />
            添加考试
          </button>

          <button
            type="button"
            onClick={() => setTimeSlotsOpen(true)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-2xl text-[0.8125rem] font-medium glass-pill hover:bg-white dark:hover:bg-white/15"
          >
            <CalendarCog className="w-4 h-4" />
            作息设置
          </button>

          <button
            type="button"
            onClick={() => setDaySwapOpen(true)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-2xl text-[0.8125rem] font-medium glass-pill hover:bg-white dark:hover:bg-white/15"
          >
            <Repeat className="w-4 h-4" />
            调休
          </button>

          <button
            type="button"
            onClick={() =>
              updateSettings({
                showNonCurrentWeekCourses:
                  !state.settings.showNonCurrentWeekCourses,
              })
            }
            className={`inline-flex items-center gap-1 px-3 py-2 rounded-2xl text-[0.8125rem] font-medium glass-pill hover:bg-white dark:hover:bg-white/15 ${
              state.settings.showNonCurrentWeekCourses
                ? 'text-blue-700 dark:text-blue-300'
                : 'text-slate-600'
            }`}
          >
            {state.settings.showNonCurrentWeekCourses ? (
              <Eye className="w-4 h-4" />
            ) : (
              <EyeOff className="w-4 h-4" />
            )}
            {state.settings.showNonCurrentWeekCourses ? '显示非本周' : '仅看本周'}
          </button>

          <button
            type="button"
            onClick={() =>
              updateSettings({
                hideEmptyWeekend: !hideEmptyWeekend,
              })
            }
            title="周六日均无安排时自动切为 5 列宽网格"
            className={`inline-flex items-center gap-1 px-3 py-2 rounded-2xl text-[0.8125rem] font-medium glass-pill hover:bg-white dark:hover:bg-white/15 ${
              hideEmptyWeekend
                ? 'text-blue-700 dark:text-blue-300'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {hideEmptyWeekend ? '自动隐周末' : '常显 7 天'}
          </button>

          <button
            type="button"
            onClick={handleExportICS}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-2xl text-[0.8125rem] font-medium glass-pill hover:bg-white dark:hover:bg-white/15"
          >
            <Download className="w-4 h-4" />
            导出 .ics
          </button>
        </div>
      </div>

      {/* Compact Mobile Header (inspired by reference single-screen layout) */}
      <div className="md:hidden touch-pan-y glass-panel rounded-[20px] p-2.5 space-y-2" {...weekSwipeHandlers}>
        {/* Line 1: Icon + Timetable Selector + Quick Actions */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <img
              src="./app-icon.png"
              alt="小祥工作表"
              className="w-6 h-6 object-contain shrink-0"
            />
            <select
              value={activeTimetable.id}
              onChange={(e) => switchTimetable(e.target.value)}
              aria-label="切换当前课表"
              className="bg-transparent text-sm font-bold text-slate-900 dark:text-slate-100 py-0.5 pr-1 focus:outline-none truncate min-w-0 max-w-[140px]"
            >
              {timetables.map((tt) => (
                <option
                  key={tt.id}
                  value={tt.id}
                  className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  {tt.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold bg-blue-500 text-white shadow-sm"
            >
              <Globe className="w-3 h-3" />
              导入
            </button>
            <button
              type="button"
              onClick={() => openNewCourseAt(mobileDay, timeSlots[0]?.index ?? 1)}
              aria-label="添加课程"
              className="p-1.5 rounded-xl glass-pill text-slate-800 dark:text-slate-100"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMobileToolsOpen((v) => !v)}
              aria-label="更多课表工具"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl text-xs font-medium ${
                mobileToolsOpen
                  ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                  : 'glass-pill text-slate-700 dark:text-slate-200'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              工具
            </button>
          </div>
        </div>

        {/* Line 2: Week Nav + Date Range + View Mode Toggle */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedWeek(Math.max(1, selectedWeek - 1))}
              aria-label="上一周"
              className="p-1 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-bold whitespace-nowrap">
              第 {selectedWeek} 周
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedWeek(
                  Math.min(state.semester.totalWeeks, selectedWeek + 1)
                )
              }
              aria-label="下一周"
              className="p-1 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <span className="text-[0.6875rem] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              {weekStart.getMonth() + 1}.{weekStart.getDate()}-
              {weekEnd.getMonth() + 1}.{weekEnd.getDate()}
            </span>
            {selectedWeek !== currentAcademicWeek && (
              <button
                type="button"
                onClick={() => setSelectedWeek(currentAcademicWeek)}
                className="px-2 py-0.5 rounded-lg text-[0.6875rem] font-semibold bg-blue-500/15 text-blue-700 dark:text-blue-300 whitespace-nowrap"
              >
                本周
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[0.6875rem] text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {sessions.length}节
            </span>

          </div>
        </div>

        <div className="flex gap-2" aria-label="课表显示方式">
          {([['week', '周网格'], ['list', '周列表'], ['day', '按天查看']] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={mobileViewMode === value}
              className="flex-1 glass-pill rounded-lg px-2 py-1.5 text-xs font-semibold aria-pressed:bg-blue-600 aria-pressed:text-white"
              onClick={() => setMobileViewMode(value)}>{label}</button>
          ))}
        </div>

        {/* Collapsible Mobile Tools Drawer */}
        {mobileToolsOpen && (
          <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-slate-900/8 dark:border-white/10">
            <button
              type="button"
              onClick={() => {
                setMobileToolsOpen(false);
                setManagerOpen(true);
              }}
              className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl text-xs font-medium glass-pill"
            >
              <FolderKanban className="w-3.5 h-3.5 text-blue-500" />
              管理课表
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileToolsOpen(false);
                setEditingExam(null);
                setExamModalOpen(true);
              }}
              className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl text-xs font-medium glass-pill"
            >
              <GraduationCap className="w-3.5 h-3.5 text-rose-500" />
              添加考试
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileToolsOpen(false);
                setTimeSlotsOpen(true);
              }}
              className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl text-xs font-medium glass-pill"
            >
              <CalendarCog className="w-3.5 h-3.5" />
              作息设置
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileToolsOpen(false);
                setDaySwapOpen(true);
              }}
              className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl text-xs font-medium glass-pill"
            >
              <Repeat className="w-3.5 h-3.5" />
              调休换课
            </button>
            <button
              type="button"
              onClick={() =>
                updateSettings({
                  showNonCurrentWeekCourses:
                    !state.settings.showNonCurrentWeekCourses,
                })
              }
              className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl text-xs font-medium glass-pill ${
                state.settings.showNonCurrentWeekCourses
                  ? 'text-blue-700 dark:text-blue-300'
                  : 'text-slate-500'
              }`}
            >
              {state.settings.showNonCurrentWeekCourses ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" />
              )}
              {state.settings.showNonCurrentWeekCourses ? '含非本周' : '仅本周'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileToolsOpen(false);
                handleExportICS();
              }}
              className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl text-xs font-medium glass-pill"
            >
              <Download className="w-3.5 h-3.5" />
              导出 .ics
            </button>
            <button
              type="button"
              onClick={() =>
                updateSettings({
                  hideEmptyWeekend: !hideEmptyWeekend,
                })
              }
              className={`col-span-3 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl text-xs font-medium glass-pill ${
                hideEmptyWeekend
                  ? 'text-blue-700 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {hideEmptyWeekend
                ? '周末无课自动隐藏（已开启，点此常显 7 天）'
                : '当前常显 7 天（点此开启周末无课自动隐藏）'}
            </button>
          </div>
        )}

        {/* Day Pills for Mobile Day Mode */}
        {mobileViewMode === 'day' && (
          <div className="grid grid-cols-7 gap-1 pt-1">
            {days.map((d) => {
              const active = mobileDay === d.dayOfWeek;
              const isToday = d.ymd === todayYmd;
              return (
                <button
                  key={d.dayOfWeek}
                  type="button"
                  onClick={() => setMobileDay(d.dayOfWeek)}
                  className={`py-1.5 rounded-xl flex flex-col items-center text-xs transition-all ${
                    active
                      ? 'bg-blue-500 text-white shadow-sm'
                      : isToday
                        ? 'bg-blue-500/12 text-blue-600 dark:text-blue-300 font-semibold'
                        : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span>{DAY_LABELS[d.dayOfWeek - 1]}</span>
                  <span className="text-[0.6875rem] opacity-85">
                    {d.date.getDate()}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Mobile Single-Screen Weekly Grid (5-Day Auto Wide or 7-Day Full) */}
      {mobileViewMode === 'week' && (
        <div className="md:hidden touch-pan-y glass-panel rounded-[20px] px-1.5 py-2 space-y-1.5" {...weekSwipeHandlers}>
          {/* Month + Weekday Header (fitting 100% width, zero horizontal scroll) */}
          <div
            className="grid gap-[2px] items-center"
            style={{
              gridTemplateColumns: `34px repeat(${visibleDays.length}, minmax(0, 1fr))`,
            }}
          >
            <div className="text-center leading-tight text-[10px] font-semibold text-slate-600 dark:text-slate-300">
              <div>{mobileMonthNumber}</div>
              <div>月</div>
            </div>
            {visibleDays.map((d) => {
              const isToday = d.ymd === todayYmd;
              const swap = swapsByDay[d.dayOfWeek];
              return (
                <div
                  key={d.dayOfWeek}
                  className={`py-1 rounded-lg text-center leading-tight transition-colors ${
                    isToday
                      ? 'bg-blue-500 text-white shadow-sm'
                      : 'text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <div className="text-[11px] font-bold">
                    {SHORT_DAY_LABELS[d.dayOfWeek - 1]}
                  </div>
                  <div
                    className={`text-[10px] tabular-nums ${
                      isToday
                        ? 'text-blue-100'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {d.date.getDate()}
                    {swap ? '·调' : ''}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Grid Body */}
          <div
            className="grid gap-[2px] relative"
            style={{
              gridTemplateColumns: `34px repeat(${visibleDays.length}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${mobileVisibleSlots.length}, minmax(${mobileRowMinPx}px, auto))`,
            }}
          >
            {mobileVisibleSlots.map((slot, rowIdx) => {
              const visualRow = rowIdx + 1;
              return (
                <React.Fragment key={`m-slot-${slot.index}-${rowIdx}`}>
                  <div
                    style={{ gridColumn: 1, gridRow: visualRow }}
                    className="flex flex-col items-center justify-center rounded-md bg-slate-900/[0.04] dark:bg-white/[0.05] text-center px-[1px] py-0.5 overflow-hidden"
                  >
                    <span className="text-[10.5px] font-bold text-slate-800 dark:text-slate-100 leading-none truncate max-w-full">
                      {formatSlotLabel(slot, true)}
                    </span>
                    {slot.start && (
                      <span className="text-[8px] font-medium text-slate-600 dark:text-slate-300 tabular-nums leading-none mt-0.5">
                        {slot.start}
                      </span>
                    )}
                    {slot.end && (
                      <span className="text-[8px] text-slate-500 dark:text-slate-400 tabular-nums leading-none mt-[1px]">
                        {slot.end}
                      </span>
                    )}
                  </div>

                  {visibleDayNumbers.map((day) => (
                    <button
                      key={`m-empty-${slot.index}-${rowIdx}-${day}`}
                      type="button"
                      aria-label={`在${DAY_LABELS[day - 1]}${formatSlotLabel(slot)}添加课程`}
                      onClick={() => openNewCourseAt(day, slot.index)}
                      style={{ gridColumn: dayToGridCol.get(day) ?? day + 1, gridRow: visualRow }}
                      className="rounded-md border border-slate-900/[0.05] dark:border-white/[0.05] active:bg-blue-500/15"
                    />
                  ))}
                </React.Fragment>
              );
            })}

            {/* Unified Full-Width Mobile Grid Items with Overlap Switcher & Memo Percentage Overlay */}
            {mobileOverlapGroups.map((group) => {
              const total = group.items.length;
              const activeIdx = Math.min(total - 1, overlapSelections[group.groupKey] ?? 0);
              const activeItem = group.items[activeIdx];
              if (!activeItem) return null;
              const gridCol = dayToGridCol.get(activeItem.dayOfWeek);
              if (gridCol === undefined) return null;
              const groupTitle =
                total > 1
                  ? `该时段共 ${total} 项：\n${group.items.map((it, idx) => `${idx + 1}. ${it.label}`).join('\n')}`
                  : undefined;

              const renderMobileSwitcher = (tone: 'dark' | 'rose' | 'amber') => {
                if (total <= 1) return null;
                const switcherStyle =
                  tone === 'rose'
                    ? { backgroundColor: examColor.accent, color: '#FFFFFF' }
                    : tone === 'amber'
                      ? { backgroundColor: memoColor.accent, color: '#FFFFFF' }
                      : undefined;
                const toneClass =
                  tone === 'dark'
                    ? 'bg-slate-900/80 dark:bg-white/90 text-white dark:text-slate-900'
                    : '';
                return (
                  <button
                    type="button"
                    aria-label={`切换重叠项，当前 ${activeIdx + 1}/${total}`}
                    title={groupTitle}
                    onClick={(e) => {
                      e.stopPropagation();
                      cycleOverlapGroup(group.groupKey, total, 1);
                    }}
                    style={switcherStyle}
                    className={`shrink-0 inline-flex items-center gap-[1px] px-1 py-[1px] rounded text-[8px] font-bold leading-none shadow-sm ${toneClass}`}
                  >
                    <RefreshCw className="w-2 h-2" />
                    <span>{activeIdx + 1}/{total}</span>
                  </button>
                );
              };

              const spanRows = activeItem.endRow - activeItem.startRow + 1;
              const effectiveRows = spanRows * rowScale;

              if (activeItem.kind === 'memo') {
                const { task, startTime, endTime, location } = activeItem;
                const memoMetrics = getMemoCardLayoutMetrics({
                  spanRows,
                  rowHeightPx: mobileRowMinPx,
                  rowGapPx: 2,
                  heightPercent: activeItem.heightPercent,
                  isMobile: true,
                });
                const openMemo = () => openTimetableItem(
                  {
                    id: 'memo-' + task.id,
                    title: task.title,
                    date: days[activeItem.dayOfWeek - 1]?.ymd ?? todayYmd,
                    startTime,
                    endTime,
                    location,
                    autoReminderMinutes: [],
                  },
                  task
                );
                const mobileMemoPad =
                  memoMetrics.density === 'regular'
                    ? 'rounded-lg px-[3px] py-[2px] gap-[2px]'
                    : 'rounded-lg px-[2.5px] py-[1.5px] gap-[1px]';
                return (
                  <div
                    key={`m-group-${group.groupKey}`}
                    style={{
                      gridColumn: gridCol,
                      gridRow: `${activeItem.startRow} / ${activeItem.endRow + 1}`,
                    }}
                    className="relative pointer-events-none z-[25]"
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      title={`${task.title}\n时间：${startTime}-${endTime}${location ? `\n地点：${location}` : ''}`}
                      onClick={openMemo}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openMemo();
                        }
                      }}
                      style={
                        {
                          position: 'absolute',
                          left: '0px',
                          right: '0px',
                          top: `max(0px, min(${activeItem.topPercent}%, calc(100% - ${memoMetrics.minHeightPx}px)))`,
                          '--memo-h': `${activeItem.heightPercent}%`,
                          '--memo-min-h': `${memoMetrics.minHeightPx}px`,
                          backgroundColor: isDark ? memoColor.bgDark : memoColor.bgLight,
                          borderColor: isDark ? memoColor.borderDark : memoColor.borderLight,
                          borderLeftColor: memoColor.accent,
                          color: isDark ? memoColor.textDark : memoColor.textLight,
                        } as React.CSSProperties
                      }
                      className={`timetable-memo-card pointer-events-auto mobile-timetable-card ${mobileMemoPad} text-left border border-l-[2.5px] flex flex-col justify-start overflow-hidden cursor-pointer ${
                        total > 1 ? 'shadow-sm' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-[2px] min-w-0">
                        <span
                          className="inline-flex flex-wrap items-baseline text-[7.5px] font-bold leading-[1.06] tabular-nums opacity-90 min-w-0"
                          style={{ color: isDark ? memoColor.textDark : memoColor.textLight }}
                        >
                          <span className="whitespace-nowrap">{startTime}</span>
                          <span className="whitespace-nowrap">-{endTime}</span>
                        </span>
                        {renderMobileSwitcher('amber')}
                      </div>
                      <div
                        className={`${
                          memoMetrics.density === 'regular'
                            ? 'text-[9.5px] leading-[1.14]'
                            : task.title.trim().length > 8
                              ? 'text-[8.5px] leading-[1.12]'
                              : 'text-[9px] leading-[1.12]'
                        } font-bold break-words [overflow-wrap:anywhere]`}
                      >
                        {task.title}
                      </div>
                      {memoMetrics.density === 'regular' && location && (
                        <div className="text-[8px] leading-[1.1] opacity-90 break-words [overflow-wrap:anywhere]">
                          {location}
                        </div>
                      )}
                    </div>
                  </div>
                );
              }

              if (activeItem.kind === 'exam') {
                const { exam } = activeItem;
                const examTitleSize =
                  exam.title.trim().length > 10 ? 'text-[9px]' : 'text-[10px]';
                return (
                  <div
                    key={`m-group-${group.groupKey}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => openTimetableItem(exam, undefined)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openTimetableItem(exam, undefined);
                      }
                    }}
                    style={{
                      gridColumn: gridCol,
                      gridRow: `${activeItem.startRow} / ${activeItem.endRow + 1}`,
                      backgroundColor: isDark ? examColor.bgDark : examColor.bgLight,
                      borderColor: isDark ? examColor.borderDark : examColor.borderLight,
                      color: isDark ? examColor.textDark : examColor.textLight,
                    }}
                    className={`mobile-timetable-card z-30 rounded-lg p-[3px] text-left border flex flex-col justify-start gap-[2px] overflow-hidden cursor-pointer ${
                      total > 1 ? 'shadow-sm' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-[2px] min-w-0">
                      <div className="flex flex-wrap items-center gap-x-[2px] gap-y-[1px] min-w-0 leading-none">
                        <span
                          className="inline-block px-1 py-[1px] rounded text-white text-[7.5px] font-bold leading-none shrink-0"
                          style={{ backgroundColor: examColor.accent }}
                        >
                          考
                        </span>
                        <span className="inline-flex flex-wrap items-baseline text-[8px] font-bold leading-[1.08] tabular-nums">
                          <span className="whitespace-nowrap">{exam.startTime}</span>
                          <span className="whitespace-nowrap">-{exam.endTime}</span>
                        </span>
                      </div>
                      {renderMobileSwitcher('rose')}
                    </div>
                    <div
                      className={`${examTitleSize} font-bold leading-[1.15] break-words [overflow-wrap:anywhere]`}
                    >
                      {exam.title}
                    </div>
                    {exam.location && (
                      <div className="text-[8.5px] leading-[1.14] opacity-90 break-words [overflow-wrap:anywhere]">
                        {exam.location}
                      </div>
                    )}
                    {exam.seatNumber && (
                      <div className="text-[8px] font-bold leading-[1.1] break-words [overflow-wrap:anywhere]">
                        座:{exam.seatNumber}
                      </div>
                    )}
                  </div>
                );
              }

              const card = activeItem.courseCard;
              const token = resolveCourseColorToken(card.course.color, state.settings);
              const isCurrentWeek = card.isCurrentWeek;
              const dayInfo = days[card.dayOfWeek - 1];
              const isTodayCol = dayInfo?.ymd === todayYmd;
              const displayName = getCourseGridDisplayName(card.course);
              const mobileTypo = getMobileCourseTypography({
                displayName,
                location: card.location,
                effectiveRows,
                isCompact5Col,
              });

              return (
                <div
                  key={`m-group-${group.groupKey}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => openEditSession(card.course, card.scheduleId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openEditSession(card.course, card.scheduleId);
                    }
                  }}
                  style={{
                    gridColumn: gridCol,
                    gridRow: `${activeItem.startRow} / ${activeItem.endRow + 1}`,
                    ...(isCurrentWeek
                      ? {
                          backgroundColor: isDark ? token.bgDark : token.bgLight,
                          borderColor: isDark ? token.borderDark : token.borderLight,
                        }
                      : {}),
                  }}
                  className={`mobile-timetable-card rounded-lg p-[3px] text-left flex flex-col justify-start gap-[2px] overflow-hidden relative transition-transform active:scale-[0.98] cursor-pointer ${
                    isCurrentWeek
                      ? `z-20 border ${
                          isTodayCol ? 'ring-1 ring-blue-500/50' : ''
                        }`
                      : 'z-10 border border-dashed border-slate-400/55 dark:border-slate-500/45 bg-slate-200/80 dark:bg-slate-800/80 opacity-90'
                  } ${total > 1 ? 'shadow-sm' : ''}`}
                >
                  <div className="flex items-start justify-between gap-[2px] min-w-0">
                    <div
                      className={`min-w-0 flex-1 ${mobileTypo.titleSizeClass} font-bold leading-[1.14] break-words [overflow-wrap:anywhere] ${
                        !isCurrentWeek ? 'text-slate-700 dark:text-slate-200' : ''
                      }`}
                      style={
                        isCurrentWeek
                          ? { color: isDark ? token.textDark : token.textLight }
                          : undefined
                      }
                    >
                      {!isCurrentWeek && (
                        <span className="mr-0.5 text-[7.5px] font-semibold text-slate-500 dark:text-slate-300">
                          [非本周]
                        </span>
                      )}
                      {displayName}
                    </div>
                    {renderMobileSwitcher('dark')}
                  </div>

                  {card.location && (
                    <div
                      className={`${mobileTypo.locationSizeClass} leading-[1.14] text-slate-700 dark:text-slate-200/95 break-words [overflow-wrap:anywhere]`}
                    >
                      {card.location}
                    </div>
                  )}

                  {mobileTypo.showTeacher && card.teacher && (
                    <div className="text-[8px] leading-[1.1] text-slate-600 dark:text-slate-300/90 break-words [overflow-wrap:anywhere] line-clamp-1">
                      {card.teacher}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Grid Footer Hint, Weekend Toggle & Evening Slots Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 px-1 pt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span>点击查看详情 · 重叠点角标</span>
            <div className="flex items-center gap-2.5">
              {!hasWeekendItems && (
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({ hideEmptyWeekend: !hideEmptyWeekend })
                  }
                  className="text-blue-600 dark:text-blue-400 font-medium"
                >
                  {isCompact5Col ? '展开周末' : '隐藏空周末'}
                </button>
              )}
              {timeSlots.length > mobileMaxUsedRow && (
                <button
                  type="button"
                  onClick={() => setMobileShowAllSlots((v) => !v)}
                  className="text-blue-600 dark:text-blue-400 font-medium"
                >
                  {mobileShowAllSlots
                    ? '收起空白时段'
                    : `展开更多时段 (${mobileMaxUsedRow + 1}-${timeSlots.length})`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Day View Cards */}
      {mobileViewMode === 'day' && (
        <div className="md:hidden touch-pan-y space-y-2.5" {...weekSwipeHandlers}>
          {mobileDayExams.map(({ exam, task }) => {
            const itemColor = task ? memoColor : examColor;
            return (
              <button
                key={exam.id}
                type="button"
                onClick={() => openTimetableItem(exam, task)}
                style={{
                  borderLeftColor: itemColor.accent,
                  backgroundColor: isDark ? itemColor.bgDark : itemColor.bgLight,
                  borderColor: isDark ? itemColor.borderDark : itemColor.borderLight,
                }}
                className="w-full text-left glass-card rounded-2xl p-4 border border-l-4"
              >
                <div className="flex items-center justify-between">
                  <span
                    className="text-xs font-semibold tabular-nums"
                    style={{ color: isDark ? itemColor.textDark : itemColor.textLight }}
                  >
                    {task ? '备忘' : '考试'} · {exam.startTime}-{exam.endTime}
                  </span>
                  {exam.seatNumber && (
                    <span
                      className="text-xs px-2 py-0.5 rounded-full font-semibold text-white"
                      style={{ backgroundColor: itemColor.accent }}
                    >
                      座位：{exam.seatNumber}
                    </span>
                  )}
                </div>
                <div className="text-sm font-bold mt-1">{exam.title}</div>
                <div className="text-xs text-slate-600 dark:text-slate-300 mt-1">{exam.location}</div>
              </button>
            );
          })}

          {mobileDaySessions.length === 0 && mobileDayExams.length === 0 ? (
            <div className="glass-panel rounded-2xl py-12 text-center text-xs text-slate-500">
              当天暂无课程安排
            </div>
          ) : (
            mobileDaySessions.map((s) => {
              const token = resolveCourseColorToken(s.course.color, state.settings);
              return (
                <button
                  key={s.scheduleId}
                  type="button"
                  onClick={() => openEditSession(s.course, s.scheduleId)}
                  className="w-full text-left rounded-2xl p-4 border transition-all"
                  style={{
                    backgroundColor: isDark ? token.bgDark : token.bgLight,
                    borderColor: isDark ? token.borderDark : token.borderLight,
                  }}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span
                      className="font-semibold"
                      style={{
                        color: isDark ? token.textDark : token.textLight,
                      }}
                    >
                      {formatSlotRangeLabel(timeSlots, s.startSlot, s.endSlot)} ·{' '}
                      {s.startTime}-{s.endTime}
                    </span>
                    {s.isOverridden && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[0.6875rem] font-semibold">
                        已调课
                      </span>
                    )}
                  </div>
                  <div className="text-base font-bold mt-1">
                    {s.course.name}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300 mt-1.5">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" />
                      {s.location}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5" />
                      {s.teacher}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}

      <div className="hidden md:flex gap-2" aria-label="桌面课表显示方式">
        {([['week', '周网格'], ['list', '周列表']] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={mobileViewMode === value || (value === 'week' && mobileViewMode === 'day')}
            className="glass-pill rounded-xl px-3 py-1.5 text-sm font-medium aria-pressed:bg-blue-600 aria-pressed:text-white"
            onClick={() => setMobileViewMode(value)}>{label}</button>
        ))}
      </div>

      {mobileViewMode === 'list' && (
        <div className="touch-pan-y space-y-3" {...weekSwipeHandlers} aria-label="周课表列表">
          {days.map(day => {
            const entries = [
              ...sessions.filter((item) => item.dayOfWeek === day.dayOfWeek).map((item) => ({
                id: item.scheduleId,
                title: item.course.name,
                time:
                  item.startTime || item.endTime
                    ? `${item.startTime || '?'}-${item.endTime || '?'}`
                    : '未标时',
                sortTime: item.startTime || '99:99',
                location: item.location,
                seatNumber: '',
                kind: '课程',
                action: () => openEditSession(item.course, item.scheduleId),
              })),
              ...weekExams.filter((item) => item.dayOfWeek === day.dayOfWeek).map(({ exam, task }) => ({
                id: exam.id,
                title: exam.title,
                time: `${exam.startTime}-${exam.endTime}`,
                sortTime: exam.startTime,
                location: exam.location,
                seatNumber: exam.seatNumber || '',
                kind: task ? '备忘' : '考试',
                action: () => openTimetableItem(exam, task),
              })),
            ].sort((a, b) => a.sortTime.localeCompare(b.sortTime));
            return <section key={day.ymd} className="glass-panel rounded-2xl p-3">
              <h2 className="mb-2 text-sm font-semibold">{DAY_LABELS[day.dayOfWeek - 1]} · {day.date.getMonth() + 1}/{day.date.getDate()}</h2>
              {entries.length ? entries.map(entry => (
                <button key={entry.kind + entry.id} type="button" onClick={entry.action}
                  className="flex w-full items-center gap-2.5 border-t border-slate-400/20 py-2 text-left">
                  <span className="w-[82px] shrink-0 text-[11px] tabular-nums text-slate-600 dark:text-slate-300">{entry.time}</span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${entry.kind === '课程' ? 'bg-blue-500/15 text-blue-700 dark:text-blue-200' : ''}`}
                    style={
                      entry.kind === '考试'
                        ? {
                            backgroundColor: isDark ? examColor.bgDark : examColor.bgLight,
                            color: isDark ? examColor.textDark : examColor.textLight,
                          }
                        : entry.kind === '备忘'
                          ? {
                              backgroundColor: isDark ? memoColor.bgDark : memoColor.bgLight,
                              color: isDark ? memoColor.textDark : memoColor.textLight,
                            }
                          : undefined
                    }
                  >
                    {entry.kind}
                  </span>
                  <span className="min-w-0 flex-1 break-words text-sm">
                    <strong>{entry.title}</strong>
                    {entry.location && <small className="ml-2 text-slate-500 dark:text-slate-400">{entry.location}</small>}
                    {entry.seatNumber && (
                      <small
                        className="ml-2 px-1.5 py-0.5 rounded font-semibold"
                        style={{
                          backgroundColor: isDark ? examColor.bgDark : examColor.bgLight,
                          color: isDark ? examColor.textDark : examColor.textLight,
                        }}
                      >
                        座位 {entry.seatNumber}
                      </small>
                    )}
                  </span>
                </button>
              )) : <p className="text-xs text-slate-500 dark:text-slate-400">无安排</p>}
            </section>;
          })}
        </div>
      )}

      {/* Desktop Weekly Timetable Grid (desktop only; mobile uses single-screen grid above) */}
      <div className={`${mobileViewMode === 'list' ? 'hidden' : 'hidden md:block'} glass-panel rounded-[28px] p-3 sm:p-4 overflow-x-auto`}>
        <div className="min-w-[740px]">
          {/* Weekday Header Row */}
          <div
            className="grid gap-1.5 mb-2"
            style={{
              gridTemplateColumns: `76px repeat(${visibleDays.length}, minmax(0, 1fr))`,
            }}
          >
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-center">
              节次
            </div>
            {visibleDays.map((d) => {
              const isToday = d.ymd === todayYmd;
              const swap = swapsByDay[d.dayOfWeek];
              return (
                <div
                  key={d.dayOfWeek}
                  className={`rounded-2xl py-2 px-1 text-center transition-colors ${
                    isToday
                      ? 'bg-blue-500 text-white shadow-sm shadow-blue-500/30'
                      : 'bg-slate-100/90 dark:bg-white/5 border border-slate-300/60 dark:border-white/10 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <div className="text-sm font-bold">
                    {DAY_LABELS[d.dayOfWeek - 1]}
                  </div>
                  <div
                    className={`text-xs ${
                      isToday ? 'text-blue-100' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {d.date.getMonth() + 1}/{d.date.getDate()}
                    {swap ? ` · 按${DAY_LABELS[swap.useDayOfWeek - 1]}` : ''}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Grid Body */}
          <div
            className="grid gap-1.5 relative"
            style={{
              gridTemplateColumns: `76px repeat(${visibleDays.length}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${timeSlots.length}, minmax(${desktopRowMinPx}px, auto))`,
            }}
          >
            {/* Left Time Axis + Clickable Empty Slot Cells */}
            {timeSlots.map((slot, rowIdx) => {
              const visualRow = rowIdx + 1;
              return (
                <React.Fragment key={`${slot.index}-${rowIdx}`}>
                  <div
                    style={{ gridColumn: 1, gridRow: visualRow }}
                    className="flex flex-col items-center justify-center rounded-xl bg-slate-100/85 dark:bg-white/5 border border-slate-300/50 dark:border-white/10 text-center py-1 px-1 overflow-hidden"
                  >
                    <span
                      className={`${
                        slot.label?.trim() ? 'text-xs' : 'text-sm'
                      } font-bold text-slate-800 dark:text-slate-100 truncate max-w-full`}
                    >
                      {slot.label?.trim() || slot.index}
                    </span>
                    {slot.start && (
                      <span className="text-[0.6875rem] font-semibold tabular-nums text-slate-700 dark:text-slate-300 leading-tight">
                        {slot.start}
                      </span>
                    )}
                    {slot.end && (
                      <span className="text-[0.6875rem] tabular-nums text-slate-600 dark:text-slate-400 leading-tight">
                        {slot.end}
                      </span>
                    )}
                  </div>

                  {visibleDayNumbers.map((day) => (
                    <button
                      key={`${slot.index}-${rowIdx}-${day}`}
                      type="button"
                      aria-label={`在${DAY_LABELS[day - 1]}${formatSlotLabel(slot)}添加课程`}
                      onClick={() => openNewCourseAt(day, slot.index)}
                      style={{ gridColumn: dayToGridCol.get(day) ?? day + 1, gridRow: visualRow }}
                      className="rounded-xl border border-dashed border-slate-400/25 bg-white/45 dark:bg-transparent dark:border-white/[0.06] hover:border-blue-500/60 hover:bg-blue-500/[0.07] transition-colors"
                    />
                  ))}
                </React.Fragment>
              );
            })}

            {/* Unified Full-Width Desktop Grid Items with Overlap Switcher & Memo Percentage Overlay */}
            {desktopOverlapGroups.map((group) => {
              const total = group.items.length;
              const activeIdx = Math.min(total - 1, overlapSelections[group.groupKey] ?? 0);
              const activeItem = group.items[activeIdx];
              if (!activeItem) return null;
              const gridCol = dayToGridCol.get(activeItem.dayOfWeek);
              if (gridCol === undefined) return null;
              const groupTitle =
                total > 1
                  ? `该时段共 ${total} 项重叠，点击按钮切换：\n${group.items.map((it, idx) => `${idx + 1}. ${it.label}`).join('\n')}`
                  : undefined;

              const renderDesktopSwitcher = (tone: 'course' | 'exam' | 'memo') => {
                if (total <= 1) return null;
                const badgeStyle =
                  tone === 'exam'
                    ? { backgroundColor: examColor.accent, color: '#FFFFFF' }
                    : tone === 'memo'
                      ? { backgroundColor: memoColor.accent, color: '#FFFFFF' }
                      : undefined;
                const badgeClass =
                  tone === 'course'
                    ? 'bg-slate-900/75 dark:bg-white/85 text-white dark:text-slate-900'
                    : '';
                return (
                  <div
                    title={groupTitle}
                    onClick={(e) => e.stopPropagation()}
                    style={badgeStyle}
                    className={`shrink-0 inline-flex items-center rounded-full px-1 py-0.5 text-[10px] font-bold leading-none shadow-sm ${badgeClass}`}
                  >
                    <button
                      type="button"
                      aria-label="上一重叠项"
                      onClick={(e) => {
                        e.stopPropagation();
                        cycleOverlapGroup(group.groupKey, total, -1);
                      }}
                      className="p-0.5 hover:opacity-80"
                    >
                      <ChevronLeft className="w-2.5 h-2.5" />
                    </button>
                    <span className="px-0.5 tabular-nums">{activeIdx + 1}/{total}</span>
                    <button
                      type="button"
                      aria-label="下一重叠项"
                      onClick={(e) => {
                        e.stopPropagation();
                        cycleOverlapGroup(group.groupKey, total, 1);
                      }}
                      className="p-0.5 hover:opacity-80"
                    >
                      <ChevronRight className="w-2.5 h-2.5" />
                    </button>
                  </div>
                );
              };

              const spanRows = activeItem.endRow - activeItem.startRow + 1;
              const effectiveRows = spanRows * rowScale;

              if (activeItem.kind === 'memo') {
                const { task, startTime, endTime, location } = activeItem;
                const memoMetrics = getMemoCardLayoutMetrics({
                  spanRows,
                  rowHeightPx: desktopRowMinPx,
                  rowGapPx: 6,
                  heightPercent: activeItem.heightPercent,
                  isMobile: false,
                });
                const memoDesc = task.description?.trim() || '';
                const openMemo = () => openTimetableItem(
                  {
                    id: 'memo-' + task.id,
                    title: task.title,
                    date: days[activeItem.dayOfWeek - 1]?.ymd ?? todayYmd,
                    startTime,
                    endTime,
                    location,
                    autoReminderMinutes: [],
                  },
                  task
                );
                const memoTip = `备忘：${task.title}\n时间：${startTime} - ${endTime}${location ? `\n地点：${location}` : ''}${memoDesc ? `\n详情：${memoDesc}` : ''}`;
                const desktopMemoLayout =
                  memoMetrics.density === 'micro'
                    ? 'rounded-lg px-1.5 py-0.5 justify-center gap-0.5'
                    : memoMetrics.density === 'compact'
                      ? 'rounded-xl px-1.5 py-1 justify-start gap-[2px]'
                      : 'rounded-xl px-2 py-1.5 justify-start gap-0.5';
                return (
                  <div
                    key={`group-${group.groupKey}`}
                    style={{
                      gridColumn: gridCol,
                      gridRow: `${activeItem.startRow} / ${activeItem.endRow + 1}`,
                    }}
                    className="timetable-memo-wrap group/memo relative pointer-events-none z-[25]"
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      title={memoTip}
                      onClick={openMemo}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openMemo();
                        }
                      }}
                      style={
                        {
                          position: 'absolute',
                          left: '0px',
                          right: '0px',
                          top: `max(0px, min(${activeItem.topPercent}%, calc(100% - ${memoMetrics.minHeightPx}px)))`,
                          '--memo-h': `${activeItem.heightPercent}%`,
                          '--memo-min-h': `${memoMetrics.minHeightPx}px`,
                          '--memo-hover-bg': isDark ? memoColor.surfaceDark : memoColor.surfaceLight,
                          backgroundColor: isDark ? memoColor.bgDark : memoColor.bgLight,
                          borderColor: isDark ? memoColor.borderDark : memoColor.borderLight,
                          borderLeftColor: memoColor.accent,
                          color: isDark ? memoColor.textDark : memoColor.textLight,
                        } as React.CSSProperties
                      }
                      className={`timetable-memo-card pointer-events-auto ${desktopMemoLayout} text-left border border-l-[3px] backdrop-blur-md shadow-sm flex flex-col overflow-hidden cursor-pointer transition-[background-color,box-shadow] duration-150 ${
                        total > 1 ? 'ring-1 ring-black/10 dark:ring-white/20' : ''
                      }`}
                    >
                      {memoMetrics.density === 'micro' && (
                        <>
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="text-[10px] font-bold tabular-nums shrink-0 leading-none opacity-90">
                              {startTime}-{endTime}
                            </span>
                            <span className="text-[11.5px] font-bold leading-tight truncate flex-1 min-w-0 group-hover/memo:whitespace-normal group-hover/memo:overflow-visible group-focus-within/memo:whitespace-normal">
                              {task.title}
                            </span>
                            {renderDesktopSwitcher('memo')}
                          </div>
                          {location && (
                            <div className="hidden group-hover/memo:flex group-focus-within/memo:flex items-start gap-1 text-[11px] font-medium break-words leading-snug opacity-90">
                              <MapPin className="w-3 h-3 shrink-0 opacity-80 mt-0.5" />
                              <span>{location}</span>
                            </div>
                          )}
                          {memoDesc && (
                            <div className="hidden group-hover/memo:block group-focus-within/memo:block text-[11px] leading-snug line-clamp-2 break-words opacity-85">
                              {memoDesc}
                            </div>
                          )}
                        </>
                      )}

                      {memoMetrics.density === 'compact' && (
                        <>
                          <div className="flex items-center justify-between gap-1 min-w-0">
                            <div className="flex items-center gap-1 min-w-0">
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: memoColor.accent }}
                              />
                              <span className="text-[10px] font-bold leading-none tabular-nums truncate opacity-90">
                                {startTime}-{endTime}
                              </span>
                            </div>
                            {renderDesktopSwitcher('memo')}
                          </div>
                          <div
                            className={`text-xs font-bold leading-[1.2] break-words ${
                              memoMetrics.effectivePx >= 52 ? 'line-clamp-2' : 'line-clamp-1'
                            } group-hover/memo:line-clamp-none group-focus-within/memo:line-clamp-none`}
                          >
                            {task.title}
                          </div>
                          {location && (
                            <div className="hidden group-hover/memo:flex group-focus-within/memo:flex items-start gap-1 text-[11px] font-medium break-words leading-snug opacity-90">
                              <MapPin className="w-3 h-3 shrink-0 opacity-80 mt-0.5" />
                              <span>{location}</span>
                            </div>
                          )}
                          {memoDesc && (
                            <div className="hidden group-hover/memo:block group-focus-within/memo:block text-[11px] leading-snug line-clamp-2 break-words opacity-85">
                              {memoDesc}
                            </div>
                          )}
                        </>
                      )}

                      {memoMetrics.density === 'regular' && (
                        <>
                          <div className="flex items-center justify-between gap-1 min-w-0">
                            <div className="flex items-center gap-1 min-w-0">
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: memoColor.accent }}
                              />
                              <span className="text-[11px] font-bold leading-tight tabular-nums truncate opacity-90">
                                备忘 · {startTime}-{endTime}
                              </span>
                            </div>
                            {renderDesktopSwitcher('memo')}
                          </div>
                          <div
                            className={`text-xs sm:text-[0.8125rem] font-bold leading-snug break-words ${
                              memoMetrics.effectivePx >= 110 ? 'line-clamp-3' : 'line-clamp-2'
                            } group-hover/memo:line-clamp-none group-focus-within/memo:line-clamp-none`}
                          >
                            {task.title}
                          </div>
                          {location && (
                            <div className="flex items-start gap-1 text-[11px] sm:text-xs font-medium break-words leading-snug opacity-90">
                              <MapPin className="w-3 h-3 shrink-0 opacity-80 mt-0.5" />
                              <span>{location}</span>
                            </div>
                          )}
                          {memoDesc && (
                            <div className="hidden group-hover/memo:block group-focus-within/memo:block text-[11px] leading-snug line-clamp-2 break-words opacity-85">
                              {memoDesc}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              }

              if (activeItem.kind === 'exam') {
                const { exam } = activeItem;
                const examTip = `考试：${exam.title}\n时间：${exam.startTime} - ${exam.endTime}\n考场：${exam.location}${exam.seatNumber ? `\n座位号：${exam.seatNumber}` : ''}`;
                return (
                  <div
                    key={`group-${group.groupKey}`}
                    role="button"
                    tabIndex={0}
                    title={examTip}
                    onClick={() => openTimetableItem(exam, undefined)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openTimetableItem(exam, undefined);
                      }
                    }}
                    style={{
                      gridColumn: gridCol,
                      gridRow: `${activeItem.startRow} / ${activeItem.endRow + 1}`,
                      backgroundColor: isDark ? examColor.bgDark : examColor.bgLight,
                      borderColor: isDark ? examColor.borderDark : examColor.borderLight,
                      color: isDark ? examColor.textDark : examColor.textLight,
                    }}
                    className={`z-30 my-0.5 rounded-2xl p-2 text-left border-2 backdrop-blur-md shadow-md flex flex-col justify-start gap-1 overflow-hidden cursor-pointer ${
                      total > 1 ? 'ring-1 ring-black/10 dark:ring-white/20' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1 min-w-0">
                      <span
                        className="inline-block text-[0.6875rem] px-1.5 py-0.5 rounded-xl text-white font-semibold tabular-nums leading-tight whitespace-normal"
                        style={{ backgroundColor: examColor.accent }}
                      >
                        考试 {exam.startTime}-{exam.endTime}
                      </span>
                      {renderDesktopSwitcher('exam')}
                    </div>
                    <div className="text-[0.8125rem] font-bold leading-snug break-words">
                      {exam.title}
                    </div>
                    {exam.location && (
                      <div className="text-xs font-medium flex items-start gap-1 break-words leading-snug opacity-90">
                        <MapPin className="w-3 h-3 shrink-0 opacity-80 mt-0.5" />
                        <span>{exam.location}</span>
                      </div>
                    )}
                    {exam.seatNumber && (
                      <div
                        className="text-[0.6875rem] sm:text-xs font-bold text-white px-1.5 py-0.5 rounded-lg self-start break-words"
                        style={{ backgroundColor: examColor.accent }}
                      >
                        座位：{exam.seatNumber}
                      </div>
                    )}
                  </div>
                );
              }

              const card = activeItem.courseCard;
              const token = resolveCourseColorToken(card.course.color, state.settings);
              const { isCurrentWeek } = card;
              const desktopDisplayName = getCourseGridDisplayName(card.course);
              const slotLabelStr = formatSlotRangeLabel(
                timeSlots,
                card.startSlot,
                card.endSlot
              );
              const timeRangeStr =
                card.startTime || card.endTime
                  ? `${card.startTime || '?'} - ${card.endTime || '?'}`
                  : '未标时间';
              const fullTip = `${isCurrentWeek ? '' : '[非本周] '}${card.course.name}${card.course.shortName?.trim() ? `（简称：${card.course.shortName.trim()}）` : ''}\n周次：${card.weeksLabel}\n教师：${card.teacher}\n地点：${card.location}\n时间：${slotLabelStr} (${timeRangeStr})`;
              const showTimeBadge = Boolean(
                (card.startTime || card.endTime) && card.hasCustomTime
              );
              const titleClamp = effectiveRows >= 1.4 ? '' : 'line-clamp-3';
              const locClamp = effectiveRows >= 1.4 ? '' : 'line-clamp-2';
              const teacherClamp = effectiveRows >= 1.8 ? 'line-clamp-2' : 'line-clamp-1';

              return (
                <div
                  key={`group-${group.groupKey}`}
                  role="button"
                  tabIndex={0}
                  title={fullTip}
                  onClick={() => openEditSession(card.course, card.scheduleId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openEditSession(card.course, card.scheduleId);
                    }
                  }}
                  style={{
                    gridColumn: gridCol,
                    gridRow: `${activeItem.startRow} / ${activeItem.endRow + 1}`,
                    marginTop: '2px',
                    marginBottom: '2px',
                    ...(isCurrentWeek
                      ? {
                          backgroundColor: isDark ? token.bgDark : token.bgLight,
                          borderColor: isDark ? token.borderDark : token.borderLight,
                        }
                      : {}),
                  }}
                  className={`rounded-2xl p-1.5 sm:p-2 text-left backdrop-blur-md transition-colors flex flex-col justify-start gap-1 overflow-hidden relative cursor-pointer ${
                    isCurrentWeek
                      ? `z-20 border shadow-sm ${total > 1 ? 'ring-1 ring-blue-500/35' : ''}`
                      : `z-10 border border-dashed border-slate-400/65 dark:border-slate-500/45 bg-slate-100/92 dark:bg-slate-800/55 opacity-95 hover:opacity-100 shadow-sm ${total > 1 ? 'ring-1 ring-slate-400/35' : ''}`
                  }`}
                >
                  {isCurrentWeek && (
                    <span
                      className="absolute left-0 top-2 bottom-2 w-1.5 rounded-r-full"
                      style={{ backgroundColor: token.accent }}
                    />
                  )}
                  <div className={isCurrentWeek ? 'pl-2 min-w-0 space-y-0.5' : 'min-w-0 space-y-0.5'}>
                    <div className="flex items-start justify-between gap-1 min-w-0">
                      <div className="min-w-0 flex-1">
                        {!isCurrentWeek && (
                          <span className="inline-block mb-0.5 text-[0.6875rem] px-1.5 py-0.5 rounded-full bg-slate-200/90 dark:bg-slate-700/70 text-slate-700 dark:text-slate-200 font-semibold truncate max-w-full">
                            非本周 · {card.weeksLabel}
                          </span>
                        )}
                        <div
                          className={`text-xs sm:text-[0.8125rem] font-bold leading-snug break-words ${titleClamp} ${
                            !isCurrentWeek ? 'text-slate-800 dark:text-slate-200' : ''
                          }`}
                          style={
                            isCurrentWeek
                              ? { color: isDark ? token.textDark : token.textLight }
                              : undefined
                          }
                        >
                          {desktopDisplayName}
                        </div>
                      </div>
                      {renderDesktopSwitcher('course')}
                    </div>
                    {card.isOverridden && (
                      <span className="inline-block text-[0.6875rem] px-1.5 py-0.5 rounded-full bg-amber-500 text-white font-semibold">
                        本周调课
                      </span>
                    )}
                  </div>
                  <div className={`${isCurrentWeek ? 'pl-2' : ''} space-y-0.5 min-w-0`}>
                    <div className="text-[0.6875rem] sm:text-xs text-slate-800 dark:text-slate-200 font-medium flex items-start gap-1 leading-snug">
                      <MapPin className="w-3 h-3 shrink-0 opacity-80 self-start mt-0.5" />
                      <span className={`break-words ${locClamp}`}>{card.location}</span>
                    </div>
                    <div className="text-[0.6875rem] sm:text-xs text-slate-700 dark:text-slate-300 flex items-start gap-1 leading-snug">
                      <User className="w-3 h-3 shrink-0 opacity-80 self-start mt-0.5" />
                      <span className={`break-words ${teacherClamp}`}>{card.teacher}</span>
                    </div>
                    {showTimeBadge && (
                      <div className="text-[10px] tabular-nums text-sky-700 dark:text-sky-300 font-semibold truncate">
                        {card.startTime || '?'}-{card.endTime || '?'}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Modals */}
      {!examImportOpen && <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />}
      {examImportOpen && <ExamImportModal onClose={() => setExamImportOpen(false)} />}
      {editingTimetableTask && <TaskModal open editingTask={editingTimetableTask} onClose={() => setEditingTimetableTask(null)} />}
      <CourseModal
        open={courseModalOpen}
        onClose={() => {
          setCourseModalOpen(false);
          setEditingCourse(null);
          setFocusScheduleId(null);
        }}
        editingCourse={editingCourse}
        focusScheduleId={focusScheduleId}
        activeWeek={selectedWeek}
        initialDayOfWeek={presetDay}
        initialStartSlot={presetSlot}
      />
      <ExamModal
        open={examModalOpen && !examImportOpen}
        onClose={() => {
          setExamModalOpen(false);
          setEditingExam(null);
        }}
        editingExam={editingExam}
        onRecognize={() => { setImportOpen(false); setExamModalOpen(false); setEditingExam(null); setExamImportOpen(true); }}
      />
      <TimeSlotsModal
        open={timeSlotsOpen}
        onClose={() => setTimeSlotsOpen(false)}
      />
      <DaySwapModal
        open={daySwapOpen}
        onClose={() => setDaySwapOpen(false)}
      />
      <TimetableManagerModal
        open={managerOpen}
        onClose={() => setManagerOpen(false)}
      />
    </div>
  );
};
