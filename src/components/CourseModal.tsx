import React, { useEffect, useState } from 'react';
import { AlertTriangle, CalendarOff, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { Course, CourseSchedule } from '@/types/models';
import {
  buildCustomColorToken,
  getAvailableCourseColors,
  MAX_CUSTOM_CARD_COLORS,
  normalizeCustomCardColors,
  normalizeHexColor,
  pickNextCourseColor,
  resolveCourseColorToken,
} from '@/data/sampleData';
import { GlassDialog } from '@/components/GlassDialog';
import { useApp } from '@/context/AppContext';
import {
  findSimilarCourses,
  type CourseMatchCandidate,
} from '@/utils/duplicateDetection';
import { parseWeekExpression } from '@/utils/scheduleParser';
import {
  formatSlotLabel,
  formatSlotRangeLabel,
  formatWeeksSummary,
} from '@/utils/scheduleResolver';

interface CourseModalProps {
  open: boolean;
  onClose: () => void;
  editingCourse?: Course | null;
  focusScheduleId?: string | null;
  activeWeek?: number;
  initialDayOfWeek?: number;
  initialStartSlot?: number;
}

interface DraftSchedule {
  id?: string;
  dayOfWeek: number;
  startSlot: number;
  endSlot: number;
  location: string;
  teacher: string;
  weekExpr: string;
  customStartTime: string;
  customEndTime: string;
}

interface PendingCourseDuplicateConfirm {
  coursePayload: Omit<Course, 'id'>;
  formattedSchedules: Array<Omit<CourseSchedule, 'id' | 'courseId'> & { id?: string }>;
  candidates: CourseMatchCandidate[];
  selectedCourseId: string;
}

const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export const CourseModal: React.FC<CourseModalProps> = ({
  open,
  onClose,
  editingCourse,
  focusScheduleId,
  activeWeek = 1,
  initialDayOfWeek = 1,
  initialStartSlot = 1,
}) => {
  const {
    state,
    saveCourseWithSchedules,
    deleteCourse,
    upsertOverride,
    deleteOverride,
    updateSettings,
  } = useApp();

  const [mode, setMode] = useState<'global' | 'single_week'>('global');
  const [createScope, setCreateScope] = useState<'semester' | 'single_week'>('semester');
  const [savedSemesterWeekExprs, setSavedSemesterWeekExprs] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [teacher, setTeacher] = useState('');
  const [color, setColor] = useState('sky');
  const [customColorOpen, setCustomColorOpen] = useState(false);
  const [customColorHex, setCustomColorHex] = useState('#0EA5E9');
  const [customColorName, setCustomColorName] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmDeleteCourse, setConfirmDeleteCourse] = useState(false);
  const [draftSchedules, setDraftSchedules] = useState<DraftSchedule[]>([]);
  const [duplicateConfirm, setDuplicateConfirm] =
    useState<PendingCourseDuplicateConfirm | null>(null);

  // Single-week override fields
  const [ovDay, setOvDay] = useState(1);
  const [ovStart, setOvStart] = useState(1);
  const [ovEnd, setOvEnd] = useState(2);
  const [ovLocation, setOvLocation] = useState('');
  const [ovNote, setOvNote] = useState('');

  const targetSchedule: CourseSchedule | undefined = focusScheduleId
    ? state.schedules.find((s) => s.id === focusScheduleId)
    : undefined;
  const existingOverride = targetSchedule
    ? state.overrides.find(
        (o) => o.scheduleId === targetSchedule.id && o.week === activeWeek
      )
    : undefined;

  useEffect(() => {
    if (!open) return;
    setConfirmDeleteCourse(false);
    setDuplicateConfirm(null);
    setCustomColorOpen(false);
    setCreateScope('semester');
    setSavedSemesterWeekExprs([]);
    setMode(focusScheduleId ? 'single_week' : 'global');

    if (editingCourse) {
      setName(editingCourse.name);
      setShortName(editingCourse.shortName || '');
      setTeacher(editingCourse.teacher);
      setColor(
        resolveCourseColorToken(editingCourse.color, state.settings).id
      );
      setNotes(editingCourse.notes || '');
      const related = state.schedules.filter(
        (s) => s.courseId === editingCourse.id
      );
      setDraftSchedules(
        related.map((s) => ({
          id: s.id,
          dayOfWeek: s.dayOfWeek,
          startSlot: s.startSlot,
          endSlot: s.endSlot,
          location: s.location,
          teacher: s.teacher || '',
          weekExpr: formatWeeksSummary(s.weeks).replace(/周/g, ''),
          customStartTime: s.customStartTime || '',
          customEndTime: s.customEndTime || '',
        }))
      );
    } else {
      setName('');
      setShortName('');
      setTeacher('');
      setColor(pickNextCourseColor(state.courses.length, state.settings).id);
      setNotes('');
      const slotsList = state.semester.timeSlots;
      const startIdx = slotsList.findIndex((s) => s.index === initialStartSlot);
      const nextSlotObj =
        startIdx >= 0
          ? slotsList[Math.min(slotsList.length - 1, startIdx + 1)]
          : slotsList[slotsList.length - 1];
      setDraftSchedules([
        {
          dayOfWeek: initialDayOfWeek,
          startSlot: initialStartSlot,
          endSlot: nextSlotObj?.index ?? initialStartSlot,
          location: '',
          teacher: '',
          weekExpr: '1-16',
          customStartTime: '',
          customEndTime: '',
        },
      ]);
    }

    if (targetSchedule) {
      setOvDay(existingOverride?.newDayOfWeek ?? targetSchedule.dayOfWeek);
      setOvStart(existingOverride?.newStartSlot ?? targetSchedule.startSlot);
      setOvEnd(existingOverride?.newEndSlot ?? targetSchedule.endSlot);
      setOvLocation(existingOverride?.newLocation ?? targetSchedule.location);
      setOvNote(existingOverride?.note ?? '');
    }
  }, [
    open,
    editingCourse,
    focusScheduleId,
    initialDayOfWeek,
    initialStartSlot,
    state.courses.length,
    state.schedules,
    state.semester.timeSlots.length,
    targetSchedule,
    existingOverride,
  ]);

  const availableSlots = state.semester.timeSlots;
  const resolveOrderedPair = (slotA: number, slotB: number) => {
    const idxA = availableSlots.findIndex((s) => s.index === slotA);
    const idxB = availableSlots.findIndex((s) => s.index === slotB);
    if (idxA >= 0 && idxB >= 0) {
      return idxA <= idxB ? [slotA, slotB] : [slotB, slotA];
    }
    return slotA <= slotB ? [slotA, slotB] : [slotB, slotA];
  };

  const handleSaveGlobal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const formatted = draftSchedules.map((d) => {
      const [orderedStart, orderedEnd] = resolveOrderedPair(d.startSlot, d.endSlot);
      return {
        id: d.id,
        dayOfWeek: d.dayOfWeek,
        startSlot: orderedStart,
        endSlot: orderedEnd,
        location: d.location.trim() || '待定教室',
        teacher: d.teacher.trim() || undefined,
        weeks:
          !editingCourse && createScope === 'single_week'
            ? [activeWeek]
            : parseWeekExpression(d.weekExpr, state.semester.totalWeeks),
        customStartTime: d.customStartTime.trim() || undefined,
        customEndTime: d.customEndTime.trim() || undefined,
      };
    });

    const coursePayload: Omit<Course, 'id'> = {
      name: name.trim(),
      shortName: shortName.trim() || undefined,
      teacher: teacher.trim() || '自主/未知',
      color,
      notes: notes.trim() || undefined,
      source: editingCourse?.source ?? 'custom',
    };

    if (!editingCourse) {
      const candidates = findSimilarCourses(
        {
          name: coursePayload.name,
          teacher: coursePayload.teacher,
          schedules: formatted,
        },
        state.courses,
        state.schedules,
        { timeSlots: availableSlots }
      );
      if (candidates.length > 0) {
        setDuplicateConfirm({
          coursePayload,
          formattedSchedules: formatted,
          candidates,
          selectedCourseId: candidates[0].course.id,
        });
        return;
      }
    }

    saveCourseWithSchedules(
      {
        id: editingCourse?.id,
        ...coursePayload,
      },
      formatted
    );
    onClose();
  };

  const handleSaveSingleWeek = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetSchedule) return;
    const [orderedStart, orderedEnd] = resolveOrderedPair(ovStart, ovEnd);
    upsertOverride({
      scheduleId: targetSchedule.id,
      week: activeWeek,
      type: 'modify',
      newDayOfWeek: ovDay,
      newStartSlot: orderedStart,
      newEndSlot: orderedEnd,
      newLocation: ovLocation.trim() || targetSchedule.location,
      note: ovNote.trim() || `第 ${activeWeek} 周临时调整`,
    });
    onClose();
  };

  return (
    <GlassDialog
      open={open}
      onClose={onClose}
      title={editingCourse ? `课程设置 · ${editingCourse.name}` : '添加自定义课程'}
      subtitle="支持修改整学期课程属性，或仅针对当前教学周临时调课/停课"
      maxWidthClass="w-[min(95vw,640px)]"
    >
      {editingCourse && targetSchedule && (
        <div className="flex p-1 rounded-2xl bg-slate-900/5 dark:bg-white/10 mb-4">
          <button
            type="button"
            onClick={() => setMode('single_week')}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-all ${
              mode === 'single_week'
                ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            仅调整第 {activeWeek} 周（临时调课）
          </button>
          <button
            type="button"
            onClick={() => setMode('global')}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-all ${
              mode === 'global'
                ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            修改整学期课程与周次
          </button>
        </div>
      )}

      {duplicateConfirm ? (
        <div className="space-y-4">
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1 text-xs leading-relaxed">
              <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                检测到 {duplicateConfirm.candidates.length} 门大致相同的已有课程
              </div>
              <p className="text-slate-700 dark:text-slate-300">
                即将添加「{duplicateConfirm.coursePayload.name}」（教师：
                {duplicateConfirm.coursePayload.teacher}，共{' '}
                {duplicateConfirm.formattedSchedules.length} 个时段）。你可以直接替换已有课程以完成更新，或保留两者作为新课程添加。
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
              选择要替换的已有课程：
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {duplicateConfirm.candidates.map((item) => {
                const selected = duplicateConfirm.selectedCourseId === item.course.id;
                const scheduleSummary = item.schedules
                  .slice(0, 2)
                  .map(
                    (s) =>
                      `${WEEKDAY_NAMES[s.dayOfWeek] || `周${s.dayOfWeek}`} ${formatSlotRangeLabel(
                        availableSlots,
                        s.startSlot,
                        s.endSlot
                      )} · ${s.location}`
                  )
                  .join('；');
                const extraCount =
                  item.schedules.length > 2
                    ? ` 等共 ${item.schedules.length} 个时段`
                    : '';
                return (
                  <label
                    key={item.course.id}
                    className={`block p-3 rounded-2xl border cursor-pointer transition-all ${
                      selected
                        ? 'bg-blue-500/12 border-blue-500/50 ring-1 ring-blue-500/30'
                        : 'bg-white/45 dark:bg-white/5 border-slate-900/10 dark:border-white/10 hover:bg-white/65 dark:hover:bg-white/10'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="radio"
                        name="duplicate-course-choice"
                        checked={selected}
                        onChange={() =>
                          setDuplicateConfirm((prev) =>
                            prev ? { ...prev, selectedCourseId: item.course.id } : prev
                          )
                        }
                        className="mt-1 text-blue-500 focus:ring-blue-500"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {item.course.name}
                          </span>
                          {item.course.isSample && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300">
                              示例课程
                            </span>
                          )}
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            教师：{item.course.teacher}
                          </span>
                        </div>
                        {scheduleSummary && (
                          <div className="text-xs text-slate-600 dark:text-slate-300">
                            {scheduleSummary}
                            {extraCount}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {item.reasons.map((reason) => (
                            <span
                              key={reason}
                              className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-500/12 text-blue-700 dark:text-blue-300"
                            >
                              {reason}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDuplicateConfirm(null)}
              className="px-4 py-2 rounded-2xl text-xs font-medium bg-slate-900/5 dark:bg-white/10"
            >
              返回修改
            </button>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  saveCourseWithSchedules(
                    duplicateConfirm.coursePayload,
                    duplicateConfirm.formattedSchedules
                  );
                  setDuplicateConfirm(null);
                  onClose();
                }}
                className="px-4 py-2 rounded-2xl text-xs font-semibold glass-pill text-slate-800 dark:text-slate-100"
              >
                保留两者（新增）
              </button>
              <button
                type="button"
                onClick={() => {
                  saveCourseWithSchedules(
                    {
                      ...duplicateConfirm.coursePayload,
                      id: duplicateConfirm.selectedCourseId,
                    },
                    duplicateConfirm.formattedSchedules
                  );
                  setDuplicateConfirm(null);
                  onClose();
                }}
                className="px-4 py-2 rounded-2xl text-xs font-semibold bg-blue-500 text-white shadow-md shadow-blue-500/25"
              >
                替换已有课程
              </button>
            </div>
          </div>
        </div>
      ) : mode === 'single_week' && targetSchedule ? (
        <form onSubmit={handleSaveSingleWeek} className="space-y-4">
          <div className="p-3 rounded-2xl bg-blue-500/10 text-xs text-blue-700 dark:text-blue-300">
            此操作仅影响<strong>第 {activeWeek} 周</strong>，不会破坏其他周的原始课表结构。
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-medium mb-1">星期</label>
              <select
                value={ovDay}
                onChange={(e) => setOvDay(Number(e.target.value))}
                className="glass-input w-full min-w-0 rounded-2xl px-2.5 sm:px-3 py-2 text-sm"
              >
                {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                  <option key={d} value={d}>
                    {WEEKDAY_NAMES[d]}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-medium mb-1">开始节次</label>
              <select
                value={ovStart}
                onChange={(e) => setOvStart(Number(e.target.value))}
                className="glass-input w-full min-w-0 rounded-2xl px-2.5 sm:px-3 py-2 text-sm"
              >
                {availableSlots.map((slot) => (
                  <option key={slot.index} value={slot.index}>
                    {formatSlotLabel(slot)}{slot.start ? ` (${slot.start})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-medium mb-1">结束节次</label>
              <select
                value={ovEnd}
                onChange={(e) => setOvEnd(Number(e.target.value))}
                className="glass-input w-full rounded-2xl px-3 py-2 text-sm"
              >
                {availableSlots.map((slot) => (
                  <option key={slot.index} value={slot.index}>
                    {formatSlotLabel(slot)}{slot.end ? ` (${slot.end})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">临时地点/教室</label>
            <input
              type="text"
              value={ovLocation}
              onChange={(e) => setOvLocation(e.target.value)}
              className="glass-input w-full rounded-2xl px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">调课备注</label>
            <input
              type="text"
              value={ovNote}
              onChange={(e) => setOvNote(e.target.value)}
              placeholder="例如：老师出差顺延至周四晚"
              className="glass-input w-full rounded-2xl px-3.5 py-2 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  upsertOverride({
                    scheduleId: targetSchedule.id,
                    week: activeWeek,
                    type: 'cancel',
                    note: `第 ${activeWeek} 周停课`,
                  });
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-medium bg-rose-500/12 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20"
              >
                <CalendarOff className="w-3.5 h-3.5" />
                本周停课
              </button>
              {existingOverride && (
                <button
                  type="button"
                  onClick={() => {
                    deleteOverride(targetSchedule.id, activeWeek);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-medium bg-slate-900/5 dark:bg-white/10"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  恢复原安排
                </button>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-2xl text-sm bg-slate-900/5 dark:bg-white/10"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-2xl text-sm font-semibold bg-blue-500 text-white shadow-md shadow-blue-500/25"
              >
                应用到第 {activeWeek} 周
              </button>
            </div>
          </div>
        </form>
      ) : (
        <form onSubmit={handleSaveGlobal} className="space-y-4">
          {!editingCourse && (
            <div className="space-y-2">
              <div className="flex p-1 rounded-2xl bg-slate-900/5 dark:bg-white/10">
                <button
                  type="button"
                  onClick={() => {
                    if (createScope === 'semester') return;
                    setCreateScope('semester');
                    setDraftSchedules((prev) =>
                      prev.map((row, idx) =>
                        row.weekExpr === String(activeWeek)
                          ? { ...row, weekExpr: savedSemesterWeekExprs[idx] || '1-16' }
                          : row
                      )
                    );
                  }}
                  className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-all ${
                    createScope === 'semester'
                      ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  整学期排课
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (createScope === 'single_week') return;
                    setSavedSemesterWeekExprs(draftSchedules.map((d) => d.weekExpr));
                    setCreateScope('single_week');
                    setDraftSchedules((prev) =>
                      prev.map((row) => ({ ...row, weekExpr: String(activeWeek) }))
                    );
                  }}
                  className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-all ${
                    createScope === 'single_week'
                      ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  仅第 {activeWeek} 周（临时新增）
                </button>
              </div>
              {createScope === 'single_week' && (
                <div className="p-2.5 rounded-2xl bg-blue-500/10 text-xs text-blue-700 dark:text-blue-300">
                  仅在<strong>第 {activeWeek} 周</strong>生效，不会影响其他周的课表安排。
                </div>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">课程名称 *</label>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：线性代数 / 晚间自习"
                className="glass-input w-full rounded-2xl px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                课表简称（可选）
              </label>
              <input
                type="text"
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
                maxLength={16}
                placeholder="如：建环概论（留空显示全称）"
                className="glass-input w-full rounded-2xl px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">授课教师 / 标记</label>
            <input
              type="text"
              value={teacher}
              onChange={(e) => setTeacher(e.target.value)}
              placeholder="老师姓名或自主规划"
              className="glass-input w-full rounded-2xl px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-medium">卡片主题色</label>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                已自动排除考试与备忘专属色
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {getAvailableCourseColors(state.settings).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setColor(c.id)}
                  title={c.name}
                  className={`w-7 h-7 rounded-full transition-transform ${
                    color === c.id
                      ? 'scale-110 ring-2 ring-offset-2 ring-blue-500 dark:ring-offset-slate-900'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: c.accent }}
                />
              ))}
              {normalizeCustomCardColors(state.settings.customCardColors).length <
                MAX_CUSTOM_CARD_COLORS && (
                <button
                  type="button"
                  onClick={() => setCustomColorOpen((v) => !v)}
                  aria-label="添加自定义主题色"
                  title="自添加卡片主题色"
                  className="w-7 h-7 rounded-full border border-dashed border-slate-400 dark:border-slate-500 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {customColorOpen && (() => {
              const previewHex = normalizeHexColor(customColorHex) ?? '#0EA5E9';
              const previewToken = buildCustomColorToken({
                id: 'preview',
                name: customColorName.trim() || previewHex,
                accent: previewHex,
              });
              const handleAddCustomColor = () => {
                const hex = normalizeHexColor(customColorHex);
                if (!hex) return;
                const available = getAvailableCourseColors(state.settings);
                const existingMatch = available.find(
                  (c) => c.accent.toUpperCase() === hex
                );
                if (existingMatch) {
                  setColor(existingMatch.id);
                  setCustomColorOpen(false);
                  setCustomColorName('');
                  return;
                }
                const current = normalizeCustomCardColors(
                  state.settings.customCardColors
                );
                if (current.length >= MAX_CUSTOM_CARD_COLORS) return;
                const newId = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
                const nextItem = {
                  id: newId,
                  name: customColorName.trim() || hex,
                  accent: hex,
                };
                updateSettings({ customCardColors: [...current, nextItem] });
                setColor(newId);
                setCustomColorOpen(false);
                setCustomColorName('');
              };
              return (
                <div className="mt-2 p-2.5 rounded-2xl bg-slate-900/[0.04] dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/10 flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    value={previewHex}
                    onChange={(e) => setCustomColorHex(e.target.value)}
                    aria-label="选择自定义主题色"
                    className="w-8 h-8 rounded-lg cursor-pointer bg-transparent border-0 p-0"
                  />
                  <input
                    type="text"
                    value={customColorName}
                    onChange={(e) => setCustomColorName(e.target.value)}
                    placeholder="颜色名（可选）"
                    maxLength={12}
                    className="glass-input rounded-xl px-2.5 py-1.5 text-xs flex-1 min-w-[100px]"
                  />
                  <span
                    className="px-2 py-1 rounded-lg text-[11px] font-semibold border"
                    style={{
                      backgroundColor: previewToken.bgLight,
                      borderColor: previewToken.borderLight,
                      color: previewToken.textLight,
                    }}
                  >
                    {customColorName.trim() || previewHex}
                  </span>
                  <button
                    type="button"
                    onClick={handleAddCustomColor}
                    className="px-2.5 py-1.5 rounded-xl bg-blue-500 text-white text-xs font-semibold hover:bg-blue-600 transition-colors"
                  >
                    添加并选用
                  </button>
                </div>
              );
            })()}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium">上课时间段</label>
              <button
                type="button"
                onClick={() =>
                  setDraftSchedules((prev) => [
                    ...prev,
                    {
                      dayOfWeek: 1,
                      startSlot: availableSlots[0]?.index ?? 1,
                      endSlot:
                        availableSlots[Math.min(1, Math.max(0, availableSlots.length - 1))]
                          ?.index ?? 2,
                      location: '',
                      teacher: '',
                      weekExpr:
                        !editingCourse && createScope === 'single_week'
                          ? String(activeWeek)
                          : '1-16',
                      customStartTime: '',
                      customEndTime: '',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400"
              >
                <Plus className="w-3.5 h-3.5" />
                新增上课时段
              </button>
            </div>

            <div className="space-y-2.5">
              {draftSchedules.map((item, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-2xl bg-white/45 dark:bg-white/5 border border-slate-900/5 dark:border-white/10 space-y-2"
                >
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    <select
                      value={item.dayOfWeek}
                      onChange={(e) =>
                        setDraftSchedules((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, dayOfWeek: Number(e.target.value) }
                              : row
                          )
                        )
                      }
                      className="glass-input w-full min-w-0 rounded-xl px-2 sm:px-2.5 py-1.5 text-xs"
                    >
                      {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                        <option key={d} value={d}>
                          {WEEKDAY_NAMES[d]}
                        </option>
                      ))}
                    </select>
                    <select
                      value={item.startSlot}
                      onChange={(e) =>
                        setDraftSchedules((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, startSlot: Number(e.target.value) }
                              : row
                          )
                        )
                      }
                      className="glass-input w-full min-w-0 rounded-xl px-2 sm:px-2.5 py-1.5 text-xs"
                    >
                      {availableSlots.map((slot) => (
                        <option key={slot.index} value={slot.index}>
                          起:{formatSlotLabel(slot)}{slot.start ? ` (${slot.start})` : ''}
                        </option>
                      ))}
                    </select>
                    <select
                      value={item.endSlot}
                      onChange={(e) =>
                        setDraftSchedules((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, endSlot: Number(e.target.value) }
                              : row
                          )
                        )
                      }
                      className="glass-input w-full min-w-0 rounded-xl px-2 sm:px-2.5 py-1.5 text-xs"
                    >
                      {availableSlots.map((slot) => (
                        <option key={slot.index} value={slot.index}>
                          止:{formatSlotLabel(slot)}{slot.end ? ` (${slot.end})` : ''}
                        </option>
                      ))}
                    </select>
                    {draftSchedules.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftSchedules((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        className="justify-self-end px-2 text-rose-500 hover:bg-rose-500/10 rounded-xl"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={item.location}
                      onChange={(e) =>
                        setDraftSchedules((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, location: e.target.value }
                              : row
                          )
                        )
                      }
                      placeholder="教室，如：现代教育中心 B302"
                      className="glass-input w-full min-w-0 rounded-xl px-3 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={item.teacher}
                      onChange={(e) =>
                        setDraftSchedules((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, teacher: e.target.value }
                              : row
                          )
                        )
                      }
                      placeholder="本时段教师（可选，默认继承全局）"
                      className="glass-input w-full min-w-0 rounded-xl px-3 py-1.5 text-xs"
                    />
                    {!editingCourse && createScope === 'single_week' ? (
                      <div className="glass-input w-full min-w-0 rounded-xl px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-500/10 flex items-center">
                        仅第 {activeWeek} 周
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={item.weekExpr}
                        onChange={(e) =>
                          setDraftSchedules((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, weekExpr: e.target.value }
                                : row
                            )
                          )
                        }
                        placeholder="周次：如 1-16 或 1-8(单),10-14"
                        className="glass-input w-full min-w-0 rounded-xl px-3 py-1.5 text-xs"
                      />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    <span className="shrink-0">具体时间(选填，留空按节次):</span>
                    <input
                      type="time"
                      value={item.customStartTime}
                      onChange={(e) =>
                        setDraftSchedules((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, customStartTime: e.target.value }
                              : row
                          )
                        )
                      }
                      aria-label="自定义开始时间"
                      className="glass-input rounded-xl px-2 py-1 text-xs"
                    />
                    <span>~</span>
                    <input
                      type="time"
                      value={item.customEndTime}
                      onChange={(e) =>
                        setDraftSchedules((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, customEndTime: e.target.value }
                              : row
                          )
                        )
                      }
                      aria-label="自定义结束时间"
                      className="glass-input rounded-xl px-2 py-1 text-xs"
                    />
                    {(item.customStartTime || item.customEndTime) && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftSchedules((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, customStartTime: '', customEndTime: '' }
                                : row
                            )
                          )
                        }
                        className="text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        恢复按节次
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">课程备注</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="教材版本、考核方式等..."
              className="glass-input w-full rounded-2xl px-3.5 py-2 text-sm"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            {editingCourse ? (
              confirmDeleteCourse ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      deleteCourse(editingCourse.id);
                      setConfirmDeleteCourse(false);
                      onClose();
                    }}
                    className="px-3.5 py-2 rounded-2xl text-xs font-semibold bg-rose-500 text-white shadow-sm"
                  >
                    确认删除课程
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteCourse(false)}
                    className="px-3 py-2 rounded-2xl text-xs bg-slate-900/5 dark:bg-white/10"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteCourse(true)}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-2xl text-xs font-medium bg-rose-500/12 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  删除课程
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-2xl text-sm bg-slate-900/5 dark:bg-white/10"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-2xl text-sm font-semibold bg-blue-500 text-white shadow-md shadow-blue-500/25"
              >
                {!editingCourse && createScope === 'single_week'
                  ? `添加到第 ${activeWeek} 周`
                  : '保存课程'}
              </button>
            </div>
          </div>
        </form>
      )}
    </GlassDialog>
  );
};
