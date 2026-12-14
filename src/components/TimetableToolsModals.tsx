import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { GlassDialog } from '@/components/GlassDialog';
import { useApp } from '@/context/AppContext';
import {
  SUMMER_TIME_SLOTS,
  TCU_TIME_SLOTS,
  WINTER_TIME_SLOTS,
} from '@/data/sampleData';
import type { PeriodKind, TimeSlot } from '@/types/models';
import { formatYMD } from '@/utils/scheduleResolver';

function inferPeriodFromStart(
  start: string,
  fallbackPeriod: PeriodKind = 'morning',
  label = ''
): PeriodKind {
  if (!start || !start.trim()) {
    if (/晚|夜/.test(label)) return 'evening';
    if (/午/.test(label)) return 'afternoon';
    if (/早/.test(label)) return 'morning';
    return fallbackPeriod;
  }
  const hour = Number(start.split(':')[0]);
  if (Number.isNaN(hour)) return fallbackPeriod;
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

function addMinutesToHHMM(hhmm: string, deltaMinutes: number): string {
  const [h, m] = (hhmm || '08:00').split(':').map(Number);
  const total = Math.min(23 * 60 + 55, Math.max(0, (h || 0) * 60 + (m || 0) + deltaMinutes));
  const nh = Math.floor(total / 60);
  const nm = total % 60;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
}

export const TimeSlotsModal: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const { state, updateSemester } = useApp();
  const [name, setName] = useState(state.semester.name);
  const [startDate, setStartDate] = useState(state.semester.startDate);
  const [totalWeeks, setTotalWeeks] = useState(state.semester.totalWeeks);
  const [slots, setSlots] = useState<TimeSlot[]>(state.semester.timeSlots);
  const [season, setSeason] = useState(state.semester.seasonPreset);

  useEffect(() => {
    if (!open) return;
    setName(state.semester.name);
    setStartDate(state.semester.startDate);
    setTotalWeeks(state.semester.totalWeeks);
    setSlots(state.semester.timeSlots.map((s) => ({ ...s })));
    setSeason(state.semester.seasonPreset);
  }, [open, state.semester]);

  const applyPreset = (kind: 'tcu' | 'winter' | 'summer') => {
    setSeason(kind);
    const source =
      kind === 'tcu'
        ? TCU_TIME_SLOTS
        : kind === 'summer'
          ? SUMMER_TIME_SLOTS
          : WINTER_TIME_SLOTS;
    setSlots(source.map((s) => ({ ...s })));
  };

  const MAX_CUSTOM_SLOTS = 24;

  const nextPositiveIndex = (list: TimeSlot[]) =>
    Math.max(0, ...list.filter((s) => s.index > 0).map((s) => s.index)) + 1;

  const nextPreMorningIndex = (list: TimeSlot[]) => {
    const nonPos = list.filter((s) => s.index <= 0).map((s) => s.index);
    return nonPos.length === 0 ? 0 : Math.min(...nonPos) - 1;
  };

  const handleAddRegularSlot = () => {
    setSeason('custom');
    setSlots((prev) => {
      if (prev.length >= MAX_CUSTOM_SLOTS) return prev;
      const lastTimed = [...prev].reverse().find((s) => Boolean(s.end));
      const start = lastTimed ? addMinutesToHHMM(lastTimed.end, 10) : '08:00';
      const end = addMinutesToHHMM(start, 45);
      return [
        ...prev,
        {
          index: nextPositiveIndex(prev),
          start,
          end,
          period: inferPeriodFromStart(start),
        },
      ];
    });
  };

  const handleAddPresetNamedSlot = (kind: 'morning_read' | 'evening_read' | 'custom_block') => {
    setSeason('custom');
    setSlots((prev) => {
      if (prev.length >= MAX_CUSTOM_SLOTS) return prev;
      if (kind === 'morning_read') {
        return [
          {
            index: nextPreMorningIndex(prev),
            start: '',
            end: '',
            period: 'morning',
            label: '早读',
          },
          ...prev,
        ];
      }
      if (kind === 'evening_read') {
        return [
          ...prev,
          {
            index: nextPositiveIndex(prev),
            start: '',
            end: '',
            period: 'evening',
            label: '晚读',
          },
        ];
      }
      return [
        ...prev,
        {
          index: nextPositiveIndex(prev),
          start: '',
          end: '',
          period: 'afternoon',
          label: '自习',
        },
      ];
    });
  };

  const moveSlotToIndex = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= slots.length ||
      toIdx >= slots.length
    ) {
      return;
    }
    setSeason('custom');
    setSlots((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const moveSlot = (idx: number, delta: -1 | 1) => {
    moveSlotToIndex(idx, idx + delta);
  };

  const removeSlot = (idx: number) => {
    if (slots.length <= 1) return;
    setSeason('custom');
    setSlots((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedSlots = slots.map((s) => ({
      ...s,
      start: (s.start || '').trim(),
      end: (s.end || '').trim(),
      label: s.label?.trim() ? s.label.trim() : undefined,
      period: inferPeriodFromStart(s.start, s.period, s.label || ''),
    }));
    updateSemester({
      name: name.trim() || state.semester.name,
      startDate,
      totalWeeks: Math.min(25, Math.max(10, totalWeeks)),
      timeSlots: cleanedSlots,
      seasonPreset: season,
    });
    onClose();
  };

  return (
    <GlassDialog
      open={open}
      onClose={onClose}
      title="学期与作息时间设置"
      subtitle="支持增减节数（最多 24 个时段）、早读/晚读与同时间自定义时段规划"
      maxWidthClass="w-[min(96vw,760px)]"
    >
      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-1">
            <label className="block text-xs font-medium mb-1">学期名称</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="glass-input w-full rounded-2xl px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              第一周周一日期
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="glass-input w-full rounded-2xl px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">总教学周数</label>
            <input
              type="number"
              min={10}
              max={25}
              value={totalWeeks}
              onChange={(e) => setTotalWeeks(Number(e.target.value))}
              className="glass-input w-full rounded-2xl px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            作息时间预设
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset('tcu')}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                season === 'tcu'
                  ? 'bg-blue-500 text-white border-blue-500'
                  : 'bg-white/50 dark:bg-white/5 border-slate-900/10 dark:border-white/10'
              }`}
            >
              天津城建作息（08:00 / 14:00）
            </button>
            <button
              type="button"
              onClick={() => applyPreset('winter')}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                season === 'winter'
                  ? 'bg-blue-500 text-white border-blue-500'
                  : 'bg-white/50 dark:bg-white/5 border-slate-900/10 dark:border-white/10'
              }`}
            >
              冬令时（13:30 下午课）
            </button>
            <button
              type="button"
              onClick={() => applyPreset('summer')}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                season === 'summer'
                  ? 'bg-blue-500 text-white border-blue-500'
                  : 'bg-white/50 dark:bg-white/5 border-slate-900/10 dark:border-white/10'
              }`}
            >
              夏令时（14:00 下午课）
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-900/5 dark:border-white/10">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            自定义节次（当前 {slots.length}/{MAX_CUSTOM_SLOTS}，允许重叠时间段）
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => handleAddPresetNamedSlot('morning_read')}
              disabled={slots.length >= MAX_CUSTOM_SLOTS}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"
            >
              <Plus className="w-3 h-3" />
              早读
            </button>
            <button
              type="button"
              onClick={() => handleAddPresetNamedSlot('evening_read')}
              disabled={slots.length >= MAX_CUSTOM_SLOTS}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-40"
            >
              <Plus className="w-3 h-3" />
              晚读
            </button>
            <button
              type="button"
              onClick={() => handleAddPresetNamedSlot('custom_block')}
              disabled={slots.length >= MAX_CUSTOM_SLOTS}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium bg-amber-500/12 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 disabled:opacity-40"
            >
              <Plus className="w-3 h-3" />
              自定义时段
            </button>
            <button
              type="button"
              onClick={handleAddRegularSlot}
              disabled={slots.length >= MAX_CUSTOM_SLOTS}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold bg-blue-500/15 text-blue-700 dark:text-blue-300 hover:bg-blue-500/25 disabled:opacity-40"
            >
              <Plus className="w-3 h-3" />
              新增一节
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {slots.map((slot, idx) => (
            <div
              key={`${slot.index}-${idx}`}
              className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2 p-2 rounded-2xl bg-white/45 dark:bg-white/5 border border-slate-900/5 dark:border-white/10"
            >
              <select
                value={idx}
                onChange={(e) => moveSlotToIndex(idx, Number(e.target.value))}
                aria-label={`调整时段 ${idx + 1} 位置`}
                title="选择显示位置（直接重排课表行顺序）"
                className="glass-input w-16 rounded-xl px-1.5 py-1 text-[11px] font-medium shrink-0"
              >
                {slots.map((_, posIdx) => (
                  <option key={posIdx} value={posIdx}>
                    第{posIdx + 1}位
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={slot.label ?? ''}
                onChange={(e) => {
                  setSeason('custom');
                  const val = e.target.value;
                  setSlots((prev) =>
                    prev.map((s, i) =>
                      i === idx
                        ? {
                            ...s,
                            label: val,
                            period: inferPeriodFromStart(s.start, s.period, val),
                          }
                        : s
                    )
                  );
                }}
                placeholder={`第 ${slot.index} 节`}
                aria-label={`时段 ${idx + 1} 名称`}
                className="glass-input w-20 sm:w-24 rounded-xl px-2 py-1 text-xs font-semibold text-center"
              />
              <input
                type="time"
                value={slot.start}
                onChange={(e) => {
                  setSeason('custom');
                  setSlots((prev) =>
                    prev.map((s, i) =>
                      i === idx
                        ? {
                            ...s,
                            start: e.target.value,
                            period: inferPeriodFromStart(
                              e.target.value,
                              s.period,
                              s.label || ''
                            ),
                          }
                        : s
                    )
                  );
                }}
                placeholder="未标"
                className="glass-input min-w-0 rounded-xl px-2 py-1 text-xs flex-1"
              />
              <span className="text-xs text-slate-400">~</span>
              <input
                type="time"
                value={slot.end}
                onChange={(e) => {
                  setSeason('custom');
                  setSlots((prev) =>
                    prev.map((s, i) =>
                      i === idx ? { ...s, end: e.target.value } : s
                    )
                  );
                }}
                placeholder="未标"
                className="glass-input min-w-0 rounded-xl px-2 py-1 text-xs flex-1"
              />
              {(slot.start || slot.end) && (
                <button
                  type="button"
                  onClick={() => {
                    setSeason('custom');
                    setSlots((prev) =>
                      prev.map((s, i) =>
                        i === idx ? { ...s, start: '', end: '' } : s
                      )
                    );
                  }}
                  title="清空时间（仅显示时段名，稍后可自行填写）"
                  aria-label="清空该时段起止时间"
                  className="p-1 rounded-lg hover:bg-slate-900/8 dark:hover:bg-white/10 text-slate-400 hover:text-slate-600 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => moveSlot(idx, -1)}
                  disabled={idx === 0}
                  aria-label="上移时段"
                  className="p-1 rounded-lg hover:bg-slate-900/8 dark:hover:bg-white/10 text-slate-500 disabled:opacity-30"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveSlot(idx, 1)}
                  disabled={idx === slots.length - 1}
                  aria-label="下移时段"
                  className="p-1 rounded-lg hover:bg-slate-900/8 dark:hover:bg-white/10 text-slate-500 disabled:opacity-30"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeSlot(idx)}
                  disabled={slots.length <= 1}
                  aria-label="删除时段"
                  className="p-1 rounded-lg hover:bg-rose-500/12 text-rose-500 disabled:opacity-30"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex justify-end gap-2 pt-2">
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
            保存设置
          </button>
        </div>
      </form>
    </GlassDialog>
  );
};

const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export const DaySwapModal: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const { state, addDaySwap, deleteDaySwap } = useApp();
  const [targetDate, setTargetDate] = useState(formatYMD(new Date()));
  const [useDayOfWeek, setUseDayOfWeek] = useState(5);
  const [label, setLabel] = useState('调休补课');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    addDaySwap({
      targetDate,
      useDayOfWeek,
      label: label.trim() || `按${WEEKDAY_NAMES[useDayOfWeek]}课表`,
    });
  };

  return (
    <GlassDialog
      open={open}
      onClose={onClose}
      title="节假日调休换课"
      subtitle="例如设置“国庆后周六按周三课表上课”，课表当天自动切换展示"
    >
      <div className="space-y-4">
        <form onSubmit={handleAdd} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-medium mb-1">调休日期</label>
              <input
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="glass-input w-full rounded-2xl px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">执行课表</label>
              <select
                value={useDayOfWeek}
                onChange={(e) => setUseDayOfWeek(Number(e.target.value))}
                className="glass-input w-full rounded-2xl px-3 py-2 text-sm"
              >
                {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                  <option key={d} value={d}>
                    按{WEEKDAY_NAMES[d]}上课
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">说明标签</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="glass-input w-full rounded-2xl px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 rounded-2xl text-xs font-semibold bg-blue-500 text-white shadow-sm"
            >
              添加调休规则
            </button>
          </div>
        </form>

        <div className="border-t border-slate-900/5 dark:border-white/10 pt-3">
          <div className="text-xs font-medium text-slate-500 mb-2">
            已配置的调休规则
          </div>
          {state.daySwaps.length === 0 ? (
            <div className="text-xs text-slate-400 py-4 text-center">
              暂无调休换课记录
            </div>
          ) : (
            <ul className="space-y-2">
              {state.daySwaps.map((sw) => (
                <li
                  key={sw.id}
                  className="flex items-center justify-between px-3.5 py-2 rounded-2xl bg-white/50 dark:bg-white/5 text-xs"
                >
                  <div>
                    <span className="font-semibold">{sw.targetDate}</span>
                    <span className="mx-2 text-slate-400">→</span>
                    <span className="text-blue-600 dark:text-blue-400 font-medium">
                      按{WEEKDAY_NAMES[sw.useDayOfWeek]}课表
                    </span>
                    <span className="ml-2 text-slate-500">({sw.label})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteDaySwap(sw.id)}
                    className="text-slate-400 hover:text-rose-500 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </GlassDialog>
  );
};
