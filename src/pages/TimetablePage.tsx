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
  Repeat,
  Settings,
  User,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { getCourseColorToken } from '@/data/sampleData';
import {
  assignOverlapColumns,
  exportToICS,
  formatSlotLabel,
  formatSlotRangeLabel,
  formatWeeksSummary,
  formatYMD,
  getAcademicWeek,
  getSlotTimes,
  getSlotVisualSpan,
  getWeekDateRange,
  resolveExamsForWeek,
  mapTimeRangeToSlots,
  resolveWeekSessions,
} from '@/utils/scheduleResolver';
import type { Course, ExamItem, TaskItem } from '@/types/models';
import { exportTextFile } from '@/services/nativeBridge';
import { pushBackHandler } from '@/utils/backNavigation';
import { CourseModal } from '@/components/CourseModal';
import { TaskModal } from '@/components/TaskModal';
import { ExamImportModal } from '@/components/ExamImportModal';
import { ExamModal } from '@/components/ExamModal';
import { GlassDialog } from '@/components/GlassDialog';
import { ImportModal } from '@/components/ImportModal';
import { TimetableManagerModal } from '@/components/TimetableManagerModal';
import {
  DaySwapModal,
  TimeSlotsModal,
} from '@/components/TimetableToolsModals';

const DAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const SHORT_DAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

function formatMobileCourseTitle(name: string): string {
  const cleaned = name.replace(/[_\-]\d{1,3}$/, '').trim();
  return cleaned || name;
}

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
  const [mobileSlotPicker, setMobileSlotPicker] = useState<{
    dayOfWeek: number;
    startSlot: number;
    endSlot: number;
    cards: GridCourseCard[];
  } | null>(null);

  const { start: weekStart, end: weekEnd, days } = useMemo(
    () => getWeekDateRange(state.semester, selectedWeek),
    [state.semester, selectedWeek]
  );

  const { sessions, swapsByDay } = useMemo(
    () => resolveWeekSessions(state, selectedWeek),
    [state, selectedWeek]
  );

  const weekExams = useMemo(() => {
    const exams = resolveExamsForWeek(state, selectedWeek).map(item => ({ ...item, task: undefined as TaskItem | undefined }));
    for (const task of state.tasks) {
      if (!task.showOnTimetable || !task.dueAt) continue;
      const day = days.find(item => item.ymd === task.dueAt?.slice(0, 10));
      const time = task.dueAt.slice(11, 16);
      if (!day || !/^\d{2}:\d{2}$/.test(time)) continue;
      const { startSlot } = mapTimeRangeToSlots(state.semester.timeSlots, time, time);
      exams.push({
        exam: {
          id: 'memo-' + task.id, title: task.title, date: day.ymd,
          startTime: time, endTime: time, location: task.location ?? '', autoReminderMinutes: [],
        },
        task, dayOfWeek: day.dayOfWeek, startSlot, endSlot: startSlot,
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
    colIndex: number;
    colCount: number;
  }

  const gridCourseCards = useMemo(() => {
    const courseMap = new Map(state.courses.map((c) => [c.id, c]));
    const scheduleById = new Map(state.schedules.map((s) => [s.id, s]));
    const activeIds = new Set(sessions.map((s) => s.scheduleId));

    const rawCards: Array<Omit<GridCourseCard, 'colIndex' | 'colCount'>> = [];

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

    const laidOut: GridCourseCard[] = [];
    for (let day = 1; day <= 7; day++) {
      const dayCards = rawCards.filter((c) => c.dayOfWeek === day);
      if (dayCards.length === 0) continue;
      const layoutMap = assignOverlapColumns(
        dayCards.map((c) => {
          const span = getSlotVisualSpan(
            state.semester.timeSlots,
            c.startSlot,
            c.endSlot
          );
          return {
            id: c.id,
            startSlot: span.startRow,
            endSlot: span.endRow,
            priority: c.isCurrentWeek ? 0 : 1,
          };
        })
      );
      for (const c of dayCards) {
        const pos = layoutMap.get(c.id) ?? { colIndex: 0, colCount: 1 };
        laidOut.push({
          ...c,
          colIndex: pos.colIndex,
          colCount: pos.colCount,
        });
      }
    }

    return laidOut;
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

  interface MobileGridCell {
    primary: GridCourseCard;
    extraCards: GridCourseCard[];
    startRow: number;
    endRow: number;
    startSlot: number;
    endSlot: number;
  }

  const mobileGridCells = useMemo(() => {
    const maxVisible = mobileVisibleSlots.length || 8;
    const cells: MobileGridCell[] = [];

    for (let day = 1; day <= 7; day++) {
      const dayCards = gridCourseCards
        .filter((c) => {
          const span = getSlotVisualSpan(
            mobileVisibleSlots,
            c.startSlot,
            c.endSlot
          );
          const fullSpan = getSlotVisualSpan(timeSlots, c.startSlot, c.endSlot);
          return c.dayOfWeek === day && fullSpan.startRow <= maxVisible && span.startRow >= 1;
        })
        .sort((a, b) => {
          if (a.isCurrentWeek !== b.isCurrentWeek) {
            return a.isCurrentWeek ? -1 : 1;
          }
          const sa = getSlotVisualSpan(timeSlots, a.startSlot, a.endSlot);
          const sb = getSlotVisualSpan(timeSlots, b.startSlot, b.endSlot);
          if (sa.startRow !== sb.startRow) return sa.startRow - sb.startRow;
          return sa.endRow - sb.endRow;
        });

      const dayCells: MobileGridCell[] = [];
      for (const card of dayCards) {
        const span = getSlotVisualSpan(timeSlots, card.startSlot, card.endSlot);
        const clampedEnd = Math.min(span.endRow, maxVisible);
        const overlapping = dayCells.find(
          (cell) =>
            cell.startRow <= clampedEnd && cell.endRow >= span.startRow
        );
        if (!overlapping) {
          dayCells.push({
            primary: card,
            extraCards: [],
            startRow: span.startRow,
            endRow: clampedEnd,
            startSlot: card.startSlot,
            endSlot: card.endSlot,
          });
        } else {
          overlapping.extraCards.push(card);
        }
      }
      cells.push(...dayCells);
    }
    return cells;
  }, [gridCourseCards, mobileVisibleSlots, timeSlots]);

  const eventSpans = weekExams.map(item => ({
    id: 'event-' + item.exam.id, dayOfWeek: item.dayOfWeek,
    ...getSlotVisualSpan(timeSlots, item.startSlot, item.endSlot),
  }));
  function layoutWithEvents(cards: typeof eventSpans) {
    const positions = new Map<string, { colIndex: number; colCount: number }>();
    for (let day = 1; day <= 7; day++) {
      const spans = [...cards, ...eventSpans].filter(item => item.dayOfWeek === day);
      assignOverlapColumns(spans.map(item => ({
        id: item.id, startSlot: item.startRow, endSlot: item.endRow,
        priority: item.id.startsWith('event-') ? 0 : 1,
      }))).forEach((pos, id) => positions.set(id, pos));
    }
    return positions;
  }
  const desktopPositions = layoutWithEvents(gridCourseCards.map(card => ({
    id: card.id, dayOfWeek: card.dayOfWeek,
    ...getSlotVisualSpan(timeSlots, card.startSlot, card.endSlot),
  })));
  const mobilePositions = layoutWithEvents(mobileGridCells.map(cell => ({
    id: cell.primary.id, dayOfWeek: cell.primary.dayOfWeek, startRow: cell.startRow, endRow: cell.endRow,
  })));
  function cardSlice(positions: typeof desktopPositions, id: string): React.CSSProperties {
    const { colIndex, colCount } = positions.get(id) ?? { colIndex: 0, colCount: 1 };
    return { justifySelf: 'start', minWidth: 0, width: `calc(${100 / colCount}% - 2px)`, marginLeft: `calc(${100 * colIndex / colCount}% + 1px)` };
  }

  const mobileMonthNumber = (days[3]?.date ?? weekStart).getMonth() + 1;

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

      {/* Mobile Single-Screen 7-Day Weekly Grid */}
      {mobileViewMode === 'week' && (
        <div className="md:hidden touch-pan-y glass-panel rounded-[20px] px-1.5 py-2 space-y-1.5" {...weekSwipeHandlers}>
          {/* Month + Weekday Header (8 cols fitting 100% width, zero horizontal scroll) */}
          <div className="grid grid-cols-[34px_repeat(7,minmax(0,1fr))] gap-[2px] items-center">
            <div className="text-center leading-tight text-[10px] font-semibold text-slate-600 dark:text-slate-300">
              <div>{mobileMonthNumber}</div>
              <div>月</div>
            </div>
            {days.map((d) => {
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
            className="grid grid-cols-[34px_repeat(7,minmax(0,1fr))] gap-[2px] relative"
            style={{
              gridTemplateRows: `repeat(${mobileVisibleSlots.length}, ${
                mobileVisibleSlots.length <= 8
                  ? 'minmax(48px, auto)'
                  : 'minmax(43px, auto)'
              })`,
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

                  {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                    <button
                      key={`m-empty-${slot.index}-${rowIdx}-${day}`}
                      type="button"
                      aria-label={`在${DAY_LABELS[day - 1]}${formatSlotLabel(slot)}添加课程`}
                      onClick={() => openNewCourseAt(day, slot.index)}
                      style={{ gridColumn: day + 1, gridRow: visualRow }}
                      className="rounded-md border border-slate-900/[0.05] dark:border-white/[0.05] active:bg-blue-500/15"
                    />
                  ))}
                </React.Fragment>
              );
            })}

            {/* Crisp Full-Width Course Cells (never split narrow columns in half) */}
            {mobileGridCells.map((cell) => {
              const card = cell.primary;
              const token = getCourseColorToken(card.course.color);
              const isCurrentWeek = card.isCurrentWeek;
              const dayInfo = days[card.dayOfWeek - 1];
              const isTodayCol = dayInfo?.ymd === todayYmd;
              const allCards = [card, ...cell.extraCards];
              const cleanName = formatMobileCourseTitle(card.course.name);

              return (
                <button
                  key={`m-${card.id}`}
                  type="button"
                  onClick={() => {
                    if (cell.extraCards.length === 0) {
                      openEditSession(card.course, card.scheduleId);
                    } else {
                      setMobileSlotPicker({
                        dayOfWeek: card.dayOfWeek,
                        startSlot: cell.startSlot,
                        endSlot: cell.endSlot,
                        cards: allCards,
                      });
                    }
                  }}
                  style={{
                    gridColumn: card.dayOfWeek + 1,
                    gridRow: `${cell.startRow} / ${cell.endRow + 1}`,
                    ...cardSlice(mobilePositions, card.id),
                    ...(isCurrentWeek
                      ? {
                          backgroundColor: isDark
                            ? token.bgDark
                            : token.bgLight,
                          borderColor: isDark
                            ? token.borderDark
                            : token.borderLight,
                        }
                      : {}),
                  }}
                  className={`mobile-timetable-card rounded-lg p-[3px] text-left flex flex-col justify-between overflow-hidden relative transition-transform active:scale-[0.97] ${
                    isCurrentWeek
                      ? `z-20 border ${
                          isTodayCol ? 'ring-1 ring-blue-500/50' : ''
                        }`
                      : 'z-10 border border-dashed border-slate-400/55 dark:border-slate-500/45 bg-slate-200/80 dark:bg-slate-800/80 opacity-85'
                  }`}
                >
                  <div className="min-w-0">
                    {!isCurrentWeek && (
                      <div className="text-[8px] font-semibold text-slate-600 dark:text-slate-300 leading-none mb-0.5 truncate">
                        非本周
                      </div>
                    )}
                    <div
                      className={`text-[10.5px] font-bold leading-[1.18] break-all line-clamp-4 ${
                        !isCurrentWeek
                          ? 'text-slate-700 dark:text-slate-200'
                          : ''
                      }`}
                      style={
                        isCurrentWeek
                          ? { color: isDark ? token.textDark : token.textLight }
                          : undefined
                      }
                    >
                      {cleanName}
                    </div>
                  </div>

                  {card.location && (
                    <div className="text-[9px] leading-[1.15] text-slate-700 dark:text-slate-200/90 break-all line-clamp-2 mt-0.5">
                      {card.location}
                    </div>
                  )}

                  {cell.extraCards.length > 0 && (
                    <span className="absolute right-0.5 bottom-0.5 px-1 rounded bg-slate-900/75 dark:bg-white/85 text-white dark:text-slate-900 text-[8px] font-bold leading-tight">
                      +{cell.extraCards.length}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Mobile Exams Overlay */}
            {weekExams
              .filter(
                (ex) =>
                  getSlotVisualSpan(timeSlots, ex.startSlot, ex.endSlot)
                    .startRow <= mobileVisibleSlots.length
              )
              .map(({ exam, task, dayOfWeek, startSlot, endSlot }) => {
                const examSpan = getSlotVisualSpan(timeSlots, startSlot, endSlot);
                return (
                  <button
                    key={`m-exam-${exam.id}`}
                    type="button"
                    onClick={() => openTimetableItem(exam, task)}
                    style={{
                      gridColumn: dayOfWeek + 1,
                      ...cardSlice(mobilePositions, 'event-' + exam.id),
                      gridRow: `${examSpan.startRow} / ${
                        Math.min(examSpan.endRow, mobileVisibleSlots.length) + 1
                      }`,
                    }}
                    className="mobile-timetable-card z-30 rounded-lg p-[3px] text-left border border-rose-500 bg-rose-500/20 dark:bg-rose-500/30 flex flex-col justify-between overflow-hidden"
                  >
                    <div className="min-w-0">
                      <span className="inline-block px-1 rounded bg-rose-500 text-white text-[8px] font-bold leading-tight">
                        {task ? '备忘' : '考'} {exam.startTime}
                      </span>
                      <div className="text-[10px] font-bold text-rose-800 dark:text-rose-100 leading-[1.15] break-all line-clamp-3 mt-0.5">
                        {exam.title}
                      </div>
                    </div>
                    <div className="text-[8.5px] text-rose-700 dark:text-rose-200 break-all line-clamp-2">
                      {exam.location}
                    </div>
                  </button>
                );
              })}
          </div>

          {/* Grid Footer Hint & Evening Slots Toggle */}
          <div className="flex items-center justify-between px-1 pt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span>点击课程查看教师与详情</span>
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
      )}

      {/* Mobile Day View Cards */}
      {mobileViewMode === 'day' && (
        <div className="md:hidden touch-pan-y space-y-2.5" {...weekSwipeHandlers}>
          {mobileDayExams.map(({ exam, task }) => (
            <button
              key={exam.id}
              type="button"
              onClick={() => openTimetableItem(exam, task)}
              className="w-full text-left glass-card rounded-2xl p-4 border-l-4 border-l-rose-500"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-rose-500">
                  {task ? '备忘' : '考试'} · {exam.startTime}{!task && '-' + exam.endTime}
                </span>
                {exam.seatNumber && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-rose-500/12 text-rose-700 dark:text-rose-300 font-medium">
                    {exam.seatNumber}
                  </span>
                )}
              </div>
              <div className="text-sm font-bold mt-1">{exam.title}</div>
              <div className="text-xs text-slate-500 mt-1">{exam.location}</div>
            </button>
          ))}

          {mobileDaySessions.length === 0 && mobileDayExams.length === 0 ? (
            <div className="glass-panel rounded-2xl py-12 text-center text-xs text-slate-500">
              当天暂无课程安排
            </div>
          ) : (
            mobileDaySessions.map((s) => {
              const token = getCourseColorToken(s.course.color);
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
              ...sessions.filter(item => item.dayOfWeek === day.dayOfWeek).map(item => ({
                id: item.scheduleId, title: item.course.name, time: item.startTime, location: item.location,
                kind: '课程', action: () => openEditSession(item.course, item.scheduleId),
              })),
              ...weekExams.filter(item => item.dayOfWeek === day.dayOfWeek).map(({exam, task}) => ({
                id: exam.id, title: exam.title, time: exam.startTime, location: exam.location,
                kind: task ? '备忘' : '考试', action: () => openTimetableItem(exam, task),
              })),
            ].sort((a, b) => a.time.localeCompare(b.time));
            return <section key={day.ymd} className="glass-panel rounded-2xl p-3">
              <h2 className="mb-2 text-sm font-semibold">{DAY_LABELS[day.dayOfWeek - 1]} · {day.date.getMonth() + 1}/{day.date.getDate()}</h2>
              {entries.length ? entries.map(entry => (
                <button key={entry.kind + entry.id} type="button" onClick={entry.action}
                  className="flex w-full items-center gap-3 border-t border-slate-400/20 py-2 text-left">
                  <span className="w-12 shrink-0 text-xs tabular-nums">{entry.time || '未标时'}</span>
                  <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs ${entry.kind === '考试' ? 'bg-rose-500/20' : entry.kind === '备忘' ? 'bg-amber-500/20' : 'bg-blue-500/15'}`}>{entry.kind}</span>
                  <span className="min-w-0 flex-1 break-words text-sm"><strong>{entry.title}</strong>{entry.location && <small className="ml-2 text-slate-500 dark:text-slate-400">{entry.location}</small>}</span>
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
          <div className="grid grid-cols-[76px_repeat(7,minmax(0,1fr))] gap-1.5 mb-2">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-center">
              节次
            </div>
            {days.map((d) => {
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
            className="grid grid-cols-[76px_repeat(7,minmax(0,1fr))] gap-1.5 relative"
            style={{
              gridTemplateRows: `repeat(${timeSlots.length}, minmax(66px, auto))`,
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

                  {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                    <button
                      key={`${slot.index}-${rowIdx}-${day}`}
                      type="button"
                      aria-label={`在${DAY_LABELS[day - 1]}${formatSlotLabel(slot)}添加课程`}
                      onClick={() => openNewCourseAt(day, slot.index)}
                      style={{ gridColumn: day + 1, gridRow: visualRow }}
                      className="rounded-xl border border-dashed border-slate-400/25 bg-white/45 dark:bg-transparent dark:border-white/[0.06] hover:border-blue-500/60 hover:bg-blue-500/[0.07] transition-colors"
                    />
                  ))}
                </React.Fragment>
              );
            })}

            {/* Unified Side-by-Side Course Slices (active + non-current-week) */}
            {gridCourseCards.map((card) => {
              const token = getCourseColorToken(card.course.color);
              const { isCurrentWeek } = card;
              const colCount = desktopPositions.get(card.id)?.colCount ?? 1;
              const visualSpan = getSlotVisualSpan(
                timeSlots,
                card.startSlot,
                card.endSlot
              );
              const slotLabelStr = formatSlotRangeLabel(
                timeSlots,
                card.startSlot,
                card.endSlot
              );
              const timeRangeStr =
                card.startTime || card.endTime
                  ? `${card.startTime || '?'} - ${card.endTime || '?'}`
                  : '未标时间';
              const fullTip = `${isCurrentWeek ? '' : '[非本周] '}${card.course.name}\n周次：${card.weeksLabel}\n教师：${card.teacher}\n地点：${card.location}\n时间：${slotLabelStr} (${timeRangeStr})`;
              const showTimeBadge = Boolean(
                (card.startTime || card.endTime) &&
                  (card.hasCustomTime || colCount > 1)
              );

              return (
                <button
                  key={card.id}
                  type="button"
                  title={fullTip}
                  onClick={() => openEditSession(card.course, card.scheduleId)}
                  style={{
                    gridColumn: card.dayOfWeek + 1,
                    gridRow: `${visualSpan.startRow} / ${visualSpan.endRow + 1}`,
                    justifySelf: 'start',
                    alignSelf: 'stretch',
                    ...cardSlice(desktopPositions, card.id),
                    marginTop: '2px',
                    marginBottom: '2px',
                    ...(isCurrentWeek
                      ? {
                          backgroundColor: isDark
                            ? token.bgDark
                            : token.bgLight,
                          borderColor: isDark
                            ? token.borderDark
                            : token.borderLight,
                        }
                      : {}),
                  }}
                  className={`rounded-2xl p-1.5 sm:p-2 text-left backdrop-blur-md transition-colors flex flex-col justify-between overflow-hidden relative ${
                    isCurrentWeek
                      ? 'z-20 border shadow-sm'
                      : 'z-10 border border-dashed border-slate-400/65 dark:border-slate-500/45 bg-slate-100/92 dark:bg-slate-800/55 opacity-95 hover:opacity-100 shadow-sm'
                  }`}
                >
                  {isCurrentWeek && (
                    <span
                      className="absolute left-0 top-2 bottom-2 w-1.5 rounded-r-full"
                      style={{ backgroundColor: token.accent }}
                    />
                  )}
                  <div className={isCurrentWeek ? 'pl-2 min-w-0' : 'min-w-0'}>
                    {!isCurrentWeek && (
                      <span className="inline-block mb-0.5 text-[0.6875rem] px-1.5 py-0.5 rounded-full bg-slate-200/90 dark:bg-slate-700/70 text-slate-700 dark:text-slate-200 font-semibold truncate max-w-full">
                        非本周 · {card.weeksLabel}
                      </span>
                    )}
                    <div
                      className={`text-xs sm:text-[0.8125rem] font-bold leading-snug line-clamp-2 ${
                        !isCurrentWeek
                          ? 'text-slate-800 dark:text-slate-200'
                          : ''
                      }`}
                      style={
                        isCurrentWeek
                          ? { color: isDark ? token.textDark : token.textLight }
                          : undefined
                      }
                    >
                      {card.course.name}
                    </div>
                    {card.isOverridden && (
                      <span className="inline-block mt-0.5 text-[0.6875rem] px-1.5 py-0.5 rounded-full bg-amber-500 text-white font-semibold">
                        本周调课
                      </span>
                    )}
                  </div>
                  <div
                    className={`${
                      isCurrentWeek ? 'pl-2' : ''
                    } space-y-0.5 mt-1 min-w-0`}
                  >
                    <div className="text-[0.6875rem] sm:text-xs text-slate-800 dark:text-slate-200 truncate font-medium flex items-center gap-1">
                      <MapPin className="w-3 h-3 shrink-0 opacity-80" />
                      <span className="truncate">{card.location}</span>
                    </div>
                    <div className="text-[0.6875rem] sm:text-xs text-slate-700 dark:text-slate-300 truncate flex items-center gap-1">
                      <User className="w-3 h-3 shrink-0 opacity-80" />
                      <span className="truncate">{card.teacher}</span>
                    </div>
                    {showTimeBadge && (
                      <div className="text-[10px] tabular-nums text-sky-700 dark:text-sky-300 font-semibold truncate">
                        {card.startTime || '?'}-{card.endTime || '?'}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}

            {/* Exams Overlay */}
            {weekExams.map(({ exam, task, dayOfWeek, startSlot, endSlot }) => {
              const examSpan = getSlotVisualSpan(timeSlots, startSlot, endSlot);
              return (
                <button
                  key={`exam-${exam.id}`}
                  type="button"
                  onClick={() => openTimetableItem(exam, task)}
                  style={{
                    gridColumn: dayOfWeek + 1,
                    ...cardSlice(desktopPositions, 'event-' + exam.id),
                    gridRow: `${examSpan.startRow} / ${examSpan.endRow + 1}`,
                  }}
                  className="z-30 my-0.5 rounded-2xl p-2 text-left border-2 border-rose-500/70 bg-rose-500/18 dark:bg-rose-500/25 backdrop-blur-md shadow-md flex flex-col justify-between overflow-hidden"
                >
                  <div>
                    <span className="inline-block text-[0.6875rem] px-1.5 py-0.5 rounded-full bg-rose-500 text-white font-semibold">
                      {task ? '备忘' : '考试'} {exam.startTime}
                    </span>
                    <div className="text-[0.8125rem] font-bold text-rose-700 dark:text-rose-200 mt-0.5 line-clamp-2">
                      {exam.title}
                    </div>
                  </div>
                  <div className="text-xs text-rose-800 dark:text-rose-200 truncate font-medium">
                    {exam.location}
                    {exam.seatNumber ? ` · ${exam.seatNumber}` : ''}
                  </div>
                </button>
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
      <GlassDialog
        open={Boolean(mobileSlotPicker)}
        onClose={() => setMobileSlotPicker(null)}
        title={
          mobileSlotPicker
            ? `${DAY_LABELS[mobileSlotPicker.dayOfWeek - 1]} ${formatSlotRangeLabel(
                timeSlots,
                mobileSlotPicker.startSlot,
                mobileSlotPicker.endSlot
              )}`
            : ''
        }
        subtitle="该时段共有多条排课，点击任意课程可查看或修改详情"
      >
        {mobileSlotPicker && (
          <div className="space-y-2.5">
            {mobileSlotPicker.cards.map((c) => {
              const token = getCourseColorToken(c.course.color);
              return (
                <button
                  key={`pick-${c.id}`}
                  type="button"
                  onClick={() => {
                    setMobileSlotPicker(null);
                    openEditSession(c.course, c.scheduleId);
                  }}
                  style={{
                    backgroundColor: isDark ? token.bgDark : token.bgLight,
                    borderColor: isDark ? token.borderDark : token.borderLight,
                  }}
                  className="w-full text-left rounded-2xl p-3.5 border transition-all"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-sm font-bold"
                      style={{
                        color: isDark ? token.textDark : token.textLight,
                      }}
                    >
                      {c.course.name}
                    </span>
                    <span
                      className={`text-[0.6875rem] px-2 py-0.5 rounded-full font-semibold shrink-0 ${
                        c.isCurrentWeek
                          ? 'bg-blue-500 text-white'
                          : 'bg-slate-900/10 dark:bg-white/15 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {c.isCurrentWeek ? '本周上课' : `非本周 · ${c.weeksLabel}`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700 dark:text-slate-300 mt-1.5">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" />
                      {c.location}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5" />
                      {c.teacher}
                    </span>
                    {(c.startTime || c.endTime) && (
                      <span>{c.startTime || '?'}-{c.endTime || '?'}</span>
                    )}
                    <span>{c.weeksLabel}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </GlassDialog>
    </div>
  );
};
