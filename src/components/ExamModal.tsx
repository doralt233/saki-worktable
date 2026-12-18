import React, { useEffect, useState } from 'react';
import { AlertTriangle, Bell, Plus, ScanText, Trash2, X } from 'lucide-react';
import type { ExamItem } from '@/types/models';
import { GlassDialog } from '@/components/GlassDialog';
import { useApp } from '@/context/AppContext';
import { formatLeadMinutesLabel } from '@/services/reminderScheduler';
import {
  findSimilarExams,
  type ExamMatchCandidate,
} from '@/utils/duplicateDetection';
import { formatYMD } from '@/utils/scheduleResolver';

const EXAM_REMINDER_PRESETS = [
  { minutes: 4320, label: '提前 3 天' },
  { minutes: 1440, label: '提前 1 天' },
  { minutes: 120, label: '提前 2 小时' },
  { minutes: 60, label: '提前 1 小时' },
  { minutes: 30, label: '提前 30 分钟' },
];

interface ExamModalProps {
  open: boolean;
  onClose: () => void;
  onRecognize?: () => void;
  editingExam?: ExamItem | null;
}

interface PendingExamDuplicateConfirm {
  examPayload: Omit<ExamItem, 'id'>;
  candidates: ExamMatchCandidate[];
  selectedExamId: string;
}

export const ExamModal: React.FC<ExamModalProps> = ({
  open,
  onClose,
  editingExam,
  onRecognize,
}) => {
  const { state, saveExam, deleteExam } = useApp();
  const [title, setTitle] = useState('');
  const [courseId, setCourseId] = useState('');
  const [date, setDate] = useState(formatYMD(new Date()));
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('11:00');
  const [location, setLocation] = useState('');
  const [seatNumber, setSeatNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [autoReminderMinutes, setAutoReminderMinutes] = useState<number[]>([
    1440, 60,
  ]);
  const [customMinutesInput, setCustomMinutesInput] = useState('45');
  const [createReviewTask, setCreateReviewTask] = useState(true);
  const [confirmDeleteExam, setConfirmDeleteExam] = useState(false);
  const [duplicateConfirm, setDuplicateConfirm] =
    useState<PendingExamDuplicateConfirm | null>(null);

  useEffect(() => {
    if (!open) return;
    setConfirmDeleteExam(false);
    setDuplicateConfirm(null);
    if (editingExam) {
      setTitle(editingExam.title);
      setCourseId(editingExam.courseId || '');
      setDate(editingExam.date);
      setStartTime(editingExam.startTime);
      setEndTime(editingExam.endTime);
      setLocation(editingExam.location);
      setSeatNumber(editingExam.seatNumber || '');
      setNotes(editingExam.notes || '');
      setAutoReminderMinutes(
        editingExam.autoReminderMinutes?.length > 0
          ? editingExam.autoReminderMinutes
          : []
      );
      setCreateReviewTask(false);
    } else {
      setTitle('');
      setCourseId('');
      setDate(formatYMD(new Date()));
      setStartTime('09:00');
      setEndTime('11:00');
      setLocation('');
      setSeatNumber('');
      setNotes('');
      setAutoReminderMinutes([1440, 60]);
      setCreateReviewTask(true);
    }
    setCustomMinutesInput('45');
  }, [open, editingExam]);

  const toggleExamReminder = (minutes: number) => {
    setAutoReminderMinutes((prev) =>
      prev.includes(minutes)
        ? prev.filter((m) => m !== minutes)
        : [...prev, minutes].sort((a, b) => b - a)
    );
  };

  const addCustomExamReminder = () => {
    const val = Math.max(1, Math.min(10080, Math.round(Number(customMinutesInput))));
    if (Number.isNaN(val)) return;
    if (!autoReminderMinutes.includes(val)) {
      setAutoReminderMinutes((prev) => [...prev, val].sort((a, b) => b - a));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const examPayload: Omit<ExamItem, 'id'> = {
      title: title.trim(),
      courseId: courseId || undefined,
      date,
      startTime,
      endTime,
      location: location.trim() || '考场待定',
      seatNumber: seatNumber.trim() || undefined,
      notes: notes.trim() || undefined,
      autoReminderMinutes,
    };

    if (!editingExam) {
      const candidates = findSimilarExams(examPayload, state.exams);
      if (candidates.length > 0) {
        setDuplicateConfirm({
          examPayload,
          candidates,
          selectedExamId: candidates[0].exam.id,
        });
        return;
      }
    }

    saveExam(
      {
        id: editingExam?.id,
        ...examPayload,
      },
      createReviewTask
    );
    onClose();
  };

  return (
    <GlassDialog
      open={open}
      onClose={onClose}
      title={editingExam ? '编辑考试安排' : '添加考试 / 测验'}
      subtitle="考试会在课表对应时段醒目展示，并在今日专注顶部开启倒计时"
    >
      {duplicateConfirm ? (
        <div className="space-y-4">
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1 text-xs leading-relaxed">
              <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                检测到 {duplicateConfirm.candidates.length} 场大致相同的已有考试
              </div>
              <p className="text-slate-700 dark:text-slate-300">
                新考试：「{duplicateConfirm.examPayload.title}」（
                {duplicateConfirm.examPayload.date}{' '}
                {duplicateConfirm.examPayload.startTime}–
                {duplicateConfirm.examPayload.endTime} ·{' '}
                {duplicateConfirm.examPayload.location}）。可直接替换已有考试完成更新，或保留两者作为新记录。
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
              选择要替换的已有考试：
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {duplicateConfirm.candidates.map((item) => {
                const selected = duplicateConfirm.selectedExamId === item.exam.id;
                return (
                  <label
                    key={item.exam.id}
                    className={`block p-3 rounded-2xl border cursor-pointer transition-all ${
                      selected
                        ? 'bg-blue-500/12 border-blue-500/50 ring-1 ring-blue-500/30'
                        : 'bg-white/45 dark:bg-white/5 border-slate-900/10 dark:border-white/10 hover:bg-white/65 dark:hover:bg-white/10'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="radio"
                        name="duplicate-exam-choice"
                        checked={selected}
                        onChange={() =>
                          setDuplicateConfirm((prev) =>
                            prev ? { ...prev, selectedExamId: item.exam.id } : prev
                          )
                        }
                        className="mt-1 text-blue-500 focus:ring-blue-500"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {item.exam.title}
                          </span>
                          {item.exam.isSample && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300">
                              示例考试
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          {item.exam.date} {item.exam.startTime}–{item.exam.endTime} ·{' '}
                          {item.exam.location}
                          {item.exam.seatNumber ? ` · 座位 ${item.exam.seatNumber}` : ''}
                        </div>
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
                  saveExam(duplicateConfirm.examPayload, createReviewTask);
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
                  saveExam(
                    {
                      ...duplicateConfirm.examPayload,
                      id: duplicateConfirm.selectedExamId,
                    },
                    false
                  );
                  setDuplicateConfirm(null);
                  onClose();
                }}
                className="px-4 py-2 rounded-2xl text-xs font-semibold bg-blue-500 text-white shadow-md shadow-blue-500/25"
              >
                替换已有考试
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {!editingExam && onRecognize && (
            <button type="button" onClick={onRecognize}
              className="mb-4 inline-flex items-center gap-2 rounded-xl bg-blue-500/15 px-3 py-2 text-sm font-semibold text-blue-700 dark:text-blue-200">
              <ScanText className="h-4 w-4" aria-hidden="true" /> 识别考试
            </button>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">考试名称 *</label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：数据结构期末考试"
              className="glass-input w-full rounded-2xl px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">关联课程</label>
            <select
              value={courseId}
              onChange={(e) => {
                setCourseId(e.target.value);
                const c = state.courses.find((x) => x.id === e.target.value);
                if (c && !title) setTitle(`${c.name} · 期末考试`);
              }}
              className="glass-input w-full rounded-2xl px-3 py-2 text-sm"
            >
              <option value="">不关联课程</option>
              {state.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <label className="block text-xs font-medium mb-1">考试日期</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="glass-input w-full min-w-0 rounded-2xl px-3 py-2 text-sm"
            />
          </div>
          <div className="min-w-0">
            <label className="block text-xs font-medium mb-1">开始时间</label>
            <input
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="glass-input w-full min-w-0 rounded-2xl px-3 py-2 text-sm"
            />
          </div>
          <div className="min-w-0">
            <label className="block text-xs font-medium mb-1">结束时间</label>
            <input
              type="time"
              required
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="glass-input w-full min-w-0 rounded-2xl px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">考场教室</label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="例如：现代教育中心 B201"
              className="glass-input w-full rounded-2xl px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">座位号（可选）</label>
            <input
              type="text"
              value={seatNumber}
              onChange={(e) => setSeatNumber(e.target.value)}
              placeholder="例如：4排12座"
              className="glass-input w-full rounded-2xl px-3.5 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">考前注意（携带证件/计算器等）</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="闭卷 / 需带学生证与2B铅笔"
            className="glass-input w-full rounded-2xl px-3.5 py-2 text-sm"
          />
        </div>

        <div className="p-3 rounded-2xl bg-rose-500/6 border border-rose-500/20 space-y-2">
          <div className="text-xs font-semibold flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
            <Bell className="w-3.5 h-3.5 text-rose-500" />
            考前提醒时间（可自选）
          </div>
          <div className="flex flex-wrap gap-1.5">
            {EXAM_REMINDER_PRESETS.map((preset) => {
              const active = autoReminderMinutes.includes(preset.minutes);
              return (
                <button
                  key={preset.minutes}
                  type="button"
                  onClick={() => toggleExamReminder(preset.minutes)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-all ${
                    active
                      ? 'bg-rose-500 text-white border-rose-500 shadow-sm'
                      : 'bg-white/60 dark:bg-white/5 border-slate-900/10 dark:border-white/10 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
            {autoReminderMinutes
              .filter((m) => !EXAM_REMINDER_PRESETS.some((p) => p.minutes === m))
              .map((customMin) => (
                <button
                  key={`exam-custom-${customMin}`}
                  type="button"
                  onClick={() => toggleExamReminder(customMin)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-500 text-white shadow-sm"
                >
                  <span>提前 {formatLeadMinutesLabel(customMin)}</span>
                  <X className="w-3 h-3" />
                </button>
              ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={10080}
              value={customMinutesInput}
              onChange={(e) => setCustomMinutesInput(e.target.value)}
              className="glass-input w-24 rounded-xl px-2.5 py-1 text-xs tabular-nums"
              aria-label="自定义考前提前分钟数"
            />
            <span className="text-xs text-slate-600 dark:text-slate-300">
              分钟前
            </span>
            <button
              type="button"
              onClick={addCustomExamReminder}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300"
            >
              <Plus className="w-3.5 h-3.5" />
              添加
            </button>
          </div>
        </div>

        {!editingExam && (
          <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={createReviewTask}
              onChange={(e) => setCreateReviewTask(e.target.checked)}
              className="rounded border-slate-300 text-blue-500 focus:ring-blue-500"
            />
            同时在备忘录自动生成一条高优「考前复习」拆解任务
          </label>
        )}

        <div className="flex items-center justify-between pt-2">
          {editingExam ? (
            confirmDeleteExam ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    deleteExam(editingExam.id);
                    setConfirmDeleteExam(false);
                    onClose();
                  }}
                  className="px-3.5 py-2 rounded-2xl text-xs font-semibold bg-rose-500 text-white shadow-sm"
                >
                  确认删除考试
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteExam(false)}
                  className="px-3 py-2 rounded-2xl text-xs bg-slate-900/5 dark:bg-white/10"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteExam(true)}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-2xl text-xs font-medium bg-rose-500/12 text-rose-600 dark:text-rose-300"
              >
                <Trash2 className="w-3.5 h-3.5" />
                删除考试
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
              保存考试
            </button>
          </div>
        </div>
      </form>
        </>
      )}
    </GlassDialog>
  );
};
