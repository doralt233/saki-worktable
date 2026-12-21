import React, { useEffect, useRef, useState } from 'react';
import { Bell, Loader2, MapPin, Mic, MicOff, Plus, Sparkles, Trash2, X } from 'lucide-react';
import type { ImportanceLevel, TaskItem, TaskSubItem } from '@/types/models';
import { GlassDialog } from '@/components/GlassDialog';
import { useApp } from '@/context/AppContext';
import { useVoiceInput } from '@/hooks/useVoiceInput';
import { summarizeMemoWithAi } from '@/services/aiMemoService';
import { formatLeadMinutesLabel } from '@/services/reminderScheduler';
import { parseNoticesText, type ParsedNoticeDraft } from '@/utils/noticeParser';
import { normalizeAiConfig } from '@/utils/timetableProfiles';
import { addMinutesToClock } from '@/utils/scheduleResolver';

interface TaskModalProps {
  open: boolean;
  onClose: () => void;
  editingTask?: TaskItem | null;
  defaultCourseId?: string;
}

const REMINDER_PRESETS = [
  { minutes: 4320, label: '提前 3 天' },
  { minutes: 1440, label: '提前 1 天' },
  { minutes: 120, label: '提前 2 小时' },
  { minutes: 30, label: '提前 30 分钟' },
  { minutes: 15, label: '提前 15 分钟' },
  { minutes: 0, label: '截止当刻' },
];

function toLocalDateTimeInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export const TaskModal: React.FC<TaskModalProps> = ({
  open,
  onClose,
  editingTask,
  defaultCourseId,
}) => {
  const { state, addTask, updateTask } = useApp();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [importance, setImportance] = useState<ImportanceLevel>(2);
  const [manualUrgency, setManualUrgency] = useState<ImportanceLevel>(1);
  const [showOnTimetable, setShowOnTimetable] = useState(false);
  const [timetableEndTime, setTimetableEndTime] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [remindAt, setRemindAt] = useState('');
  const [courseId, setCourseId] = useState('');
  const [reminders, setReminders] = useState<number[]>([1440, 120]);
  const [customOffsetVal, setCustomOffsetVal] = useState('45');
  const [customOffsetUnit, setCustomOffsetUnit] = useState<
    'min' | 'hour' | 'day'
  >('min');
  const [subtasks, setSubtasks] = useState<TaskSubItem[]>([]);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [quickPrompt, setQuickPrompt] = useState('');
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickError, setQuickError] = useState('');

  const aiConfig = normalizeAiConfig(state.settings.ai);
  const isAiReady =
    aiConfig.enabled &&
    Boolean(aiConfig.baseUrl) &&
    Boolean(aiConfig.model) &&
    (Boolean(aiConfig.apiKey) || aiConfig.provider === 'custom');
  const quickPromptRef = useRef(quickPrompt);
  quickPromptRef.current = quickPrompt;

  const applyParsedDraftToForm = (draft: ParsedNoticeDraft) => {
    setTitle(draft.title);
    setDescription(draft.description);
    if (draft.location) setLocation(draft.location);
    setImportance(draft.importance);
    if (draft.dueAt) setDueAt(draft.dueAt);
    if (draft.remindAt) setRemindAt(draft.remindAt);
    if (draft.courseId) setCourseId(draft.courseId);
    if (draft.reminders.length > 0) setReminders(draft.reminders);
    if (draft.tags.length > 0) setTagsText(draft.tags.join(', '));
    if (draft.subtasks.length > 0) {
      const stamp = Date.now().toString(36);
      setSubtasks(
        draft.subtasks.map((s, idx) => ({
          id: `st-${stamp}-${idx}`,
          title: s,
          done: false,
        }))
      );
    }
  };

  const handleQuickFill = async (overrideText?: string) => {
    const raw = (overrideText ?? quickPromptRef.current).trim();
    if (!raw) {
      setQuickError('请先输入或口述一段备忘需求');
      return;
    }
    setQuickError('');
    if (isAiReady) {
      setQuickLoading(true);
      try {
        const res = await summarizeMemoWithAi(raw, {
          aiConfig,
          now: new Date(),
          semester: state.semester,
          courses: state.courses,
        });
        if (res.drafts[0]) {
          applyParsedDraftToForm(res.drafts[0]);
          return;
        }
      } catch (err) {
        setQuickError(
          `AI 填表失败（已自动改用本地提取）：${err instanceof Error ? err.message : '请求异常'}`
        );
      } finally {
        setQuickLoading(false);
      }
    }
    const local = parseNoticesText(raw, {
      now: new Date(),
      semester: state.semester,
      courses: state.courses,
    });
    if (local[0]) {
      applyParsedDraftToForm(local[0]);
    }
  };

  const quickVoice = useVoiceInput({
    prompt: '请说出待办时间、地点和事项',
    onFinalText: (spoken) => {
      const prev = quickPromptRef.current.trim();
      const merged = prev ? `${prev} ${spoken}` : spoken;
      setQuickPrompt(merged);
      void handleQuickFill(merged);
    },
  });

  useEffect(() => {
    if (!open) {
      quickVoice.stopVoice();
      return;
    }
    setShowOnTimetable(editingTask?.showOnTimetable === true);
    setTimetableEndTime(editingTask?.timetableEndTime || '');
    if (editingTask) {
      setTitle(editingTask.title);
      setDescription(editingTask.description || '');
      setLocation(editingTask.location || '');
      setImportance(editingTask.importance);
      setManualUrgency(editingTask.manualUrgency ?? 1);
      setDueAt(editingTask.dueAt ? editingTask.dueAt.slice(0, 16) : '');
      setRemindAt(editingTask.remindAt ? editingTask.remindAt.slice(0, 16) : '');
      setCourseId(editingTask.courseId || '');
      setReminders(editingTask.reminders);
      setSubtasks(editingTask.subtasks);
      setTagsText(editingTask.tags.join(', '));
    } else {
      setTitle('');
      setDescription('');
      setLocation('');
      setImportance(2);
      setManualUrgency(1);
      setDueAt('');
      setRemindAt('');
      setCourseId(defaultCourseId || '');
      setReminders([1440, 120]);
      setSubtasks([]);
      setTagsText('');
    }
    setQuickPrompt('');
    setQuickError('');
    setCustomOffsetVal('45');
    setCustomOffsetUnit('min');
    setNewSubtaskTitle('');
  }, [open, editingTask, defaultCourseId, quickVoice.stopVoice]);

  const toggleReminder = (minutes: number) => {
    setReminders((prev) =>
      prev.includes(minutes)
        ? prev.filter((m) => m !== minutes)
        : [...prev, minutes].sort((a, b) => b - a)
    );
  };

  const addCustomReminderOffset = () => {
    const num = Math.max(0, Math.round(Number(customOffsetVal)));
    if (Number.isNaN(num)) return;
    const multiplier =
      customOffsetUnit === 'day'
        ? 1440
        : customOffsetUnit === 'hour'
          ? 60
          : 1;
    const totalMinutes = Math.min(43200, num * multiplier);
    if (!reminders.includes(totalMinutes)) {
      setReminders((prev) => [...prev, totalMinutes].sort((a, b) => b - a));
    }
  };

  const applyQuickRemindAt = (
    preset: '30m' | '1h' | 'tonight' | 'tomorrow_morning'
  ) => {
    const now = new Date();
    const target = new Date(now);
    if (preset === '30m') {
      target.setMinutes(target.getMinutes() + 30);
    } else if (preset === '1h') {
      target.setHours(target.getHours() + 1);
    } else if (preset === 'tonight') {
      target.setHours(20, 0, 0, 0);
      if (target.getTime() <= now.getTime()) {
        target.setDate(target.getDate() + 1);
      }
    } else {
      target.setDate(target.getDate() + 1);
      target.setHours(9, 0, 0, 0);
    }
    setRemindAt(toLocalDateTimeInput(target));
  };

  const handleAddSubtask = () => {
    const trimmed = newSubtaskTitle.trim();
    if (!trimmed) return;
    setSubtasks((prev) => [
      ...prev,
      { id: `st-${Date.now().toString(36)}`, title: trimmed, done: false },
    ]);
    setNewSubtaskTitle('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    const tags = tagsText
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      title: cleanTitle,
      description: description.trim() || undefined,
      location: location.trim() || undefined,
      importance,
      manualUrgency: dueAt ? undefined : manualUrgency,
      dueAt: dueAt || undefined,
      timetableEndTime:
        showOnTimetable && timetableEndTime.trim()
          ? timetableEndTime.trim()
          : undefined,
      showOnTimetable,
      remindAt: remindAt || undefined,
      courseId: courseId || undefined,
      tags,
      subtasks,
      reminders,
    };

    if (editingTask) {
      updateTask(editingTask.id, payload);
    } else {
      addTask(payload);
    }
    onClose();
  };

  return (
    <GlassDialog
      open={open}
      onClose={() => {
        quickVoice.stopVoice();
        onClose();
      }}
      title={editingTask ? '编辑备忘任务' : '新建学习备忘'}
      subtitle="支持语音 / AI 一句话智能填表，重要度与截止时间将共同决定排序与提醒"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-xl bg-blue-500/10 p-3 space-y-2.5">
          <label className="flex flex-wrap items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={showOnTimetable}
              onChange={(event) => {
                const next = event.target.checked;
                setShowOnTimetable(next);
                if (next && !timetableEndTime && dueAt && dueAt.length >= 16) {
                  setTimetableEndTime(addMinutesToClock(dueAt.slice(11, 16), 30));
                }
              }}
            />
            <span className="font-medium">添加到课表</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              按起止时间百分比占用课表网格
            </span>
          </label>
          {showOnTimetable && (
            <div className="space-y-2 pt-1.5 border-t border-blue-500/15 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-slate-600 dark:text-slate-300 shrink-0">
                  开始时间取自下方时间，课表结束时间：
                </span>
                <input
                  type="time"
                  value={timetableEndTime}
                  onChange={(e) => setTimetableEndTime(e.target.value)}
                  aria-label="课表结束时间"
                  className="glass-input rounded-xl px-2.5 py-1 text-xs"
                />
                {timetableEndTime && (
                  <button
                    type="button"
                    onClick={() => setTimetableEndTime('')}
                    className="text-slate-500 hover:text-rose-500"
                  >
                    重置默认30分
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 dark:text-slate-400">快捷时长：</span>
                {([
                  [15, '+15分'],
                  [30, '+30分'],
                  [45, '+45分'],
                  [60, '+1小时'],
                  [120, '+2小时'],
                ] as const).map(([mins, label]) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      let baseClock = dueAt && dueAt.length >= 16 ? dueAt.slice(11, 16) : '';
                      if (!baseClock) {
                        const now = new Date();
                        now.setMinutes(0, 0, 0);
                        const local = toLocalDateTimeInput(now);
                        setDueAt(local);
                        baseClock = local.slice(11, 16);
                      }
                      setTimetableEndTime(addMinutesToClock(baseClock, mins));
                    }}
                    className="px-2 py-0.5 rounded-lg bg-white/70 dark:bg-white/10 hover:bg-blue-500 hover:text-white border border-blue-500/20 text-[11px] font-medium transition-colors"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {!editingTask && (
          <div className="p-3 rounded-2xl bg-indigo-500/8 dark:bg-indigo-500/12 border border-indigo-500/20 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                一句话智能填表（自动填标题、时间、地点与子待办）
              </span>
              <span className="text-[0.6875rem] opacity-80">
                {isAiReady ? `AI: ${aiConfig.model}` : '本地识别'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={quickPrompt}
                onChange={(e) => setQuickPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleQuickFill();
                  }
                }}
                placeholder="例如：明天下午3点半在图书馆研讨室开会，记得带电脑"
                className="glass-input flex-1 min-w-[160px] rounded-xl px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => void quickVoice.startVoice()}
                aria-label={quickVoice.isListening ? '停止语音' : '语音输入'}
                className={`p-2 rounded-xl text-xs font-semibold transition-all ${
                  quickVoice.isListening
                    ? 'bg-rose-500 text-white animate-pulse'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                }`}
              >
                {quickVoice.isListening ? (
                  <MicOff className="w-3.5 h-3.5" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                disabled={quickLoading}
                onClick={() => void handleQuickFill()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-500 text-white hover:bg-indigo-600 disabled:opacity-60"
              >
                {quickLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                智能填表
              </button>
            </div>
            {(quickVoice.voiceError || quickError) && (
              <div className="text-[0.6875rem] text-amber-800 dark:text-amber-200">
                {quickVoice.voiceError || quickError}
              </div>
            )}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
            任务标题 *
          </label>
          <input
            type="text"
            required
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：提交高数第三章作业 / 复习操作系统期中"
            className="glass-input w-full rounded-2xl px-3.5 py-2.5 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
            地点（可选）
          </label>
          <div className="relative">
            <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="例如：图书馆三楼研讨室 / 仙葫校区 1-204 / 腾讯会议"
              className="glass-input w-full rounded-2xl pl-9 pr-3.5 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              重要程度
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                { val: 1, label: '低' },
                { val: 2, label: '中' },
                { val: 3, label: '高' },
              ] as const).map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setImportance(opt.val)}
                  className={`py-2 rounded-xl text-xs font-semibold transition-all border ${
                    importance === opt.val
                      ? opt.val === 3
                        ? 'bg-rose-500 text-white border-rose-500 shadow-sm'
                        : opt.val === 2
                          ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                          : 'bg-blue-500 text-white border-blue-500 shadow-sm'
                      : 'bg-white/50 dark:bg-white/5 border-slate-900/10 dark:border-white/10 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              关联课程（可选）
            </label>
            <select
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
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


        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="min-w-0">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              {showOnTimetable
                ? '开始 / 截止时间（课表显示起点）'
                : '截止时间 DDL（自动计算紧急度）'}
            </label>
            <input
              type="datetime-local"
              required={showOnTimetable}
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="glass-input w-full min-w-0 rounded-2xl px-3 py-2 text-sm"
            />
          </div>

          {!dueAt ? (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                无 DDL 时的手动紧急度
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  { val: 1, label: '从容' },
                  { val: 2, label: '推进' },
                  { val: 3, label: '加急' },
                ] as const).map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setManualUrgency(opt.val)}
                    className={`py-2 rounded-xl text-xs font-medium border transition-all ${
                      manualUrgency === opt.val
                        ? 'bg-blue-500 text-white border-blue-500'
                        : 'bg-white/50 dark:bg-white/5 border-slate-900/10 dark:border-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                标签（逗号分隔）
              </label>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="实验, 论文, 考试"
                className="glass-input w-full rounded-2xl px-3 py-2 text-sm"
              />
            </div>
          )}
        </div>

        {!dueAt && (
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              标签（逗号分隔）
            </label>
            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="实验, 论文, 生活"
              className="glass-input w-full rounded-2xl px-3 py-2 text-sm"
            />
          </div>
        )}

        {/* Standalone Task Reminder Picker (always available, even without DDL) */}
        <div className="p-3.5 rounded-2xl bg-blue-500/8 dark:bg-sky-500/10 border border-blue-500/20 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-blue-500" />
              待办提醒时间（到点推送通知）
            </label>
            {remindAt && (
              <button
                type="button"
                onClick={() => setRemindAt('')}
                className="text-xs text-slate-500 hover:text-rose-500"
              >
                清除提醒
              </button>
            )}
          </div>

          <input
            type="datetime-local"
            value={remindAt}
            onChange={(e) => setRemindAt(e.target.value)}
            className="glass-input w-full min-w-0 rounded-xl px-3 py-2 text-sm"
          />

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: '30m', label: '30 分钟后' },
                { id: '1h', label: '1 小时后' },
                { id: 'tonight', label: '今晚 20:00' },
                { id: 'tomorrow_morning', label: '明早 09:00' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => applyQuickRemindAt(btn.id)}
                className="px-2.5 py-1 rounded-xl text-xs font-medium bg-white/75 dark:bg-white/10 hover:bg-blue-500/15 text-slate-700 dark:text-slate-200 border border-slate-900/10 dark:border-white/10"
              >
                {btn.label}
              </button>
            ))}
          </div>

          {dueAt && (
            <div className="pt-2 border-t border-blue-500/15 space-y-2">
              <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                截止前自动提醒节点（可选多个，支持自定义时间）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {REMINDER_PRESETS.map((preset) => {
                  const active = reminders.includes(preset.minutes);
                  return (
                    <button
                      key={preset.minutes}
                      type="button"
                      onClick={() => toggleReminder(preset.minutes)}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-all ${
                        active
                          ? 'bg-blue-500 text-white border-blue-500 shadow-sm'
                          : 'bg-white/60 dark:bg-white/5 border-slate-900/10 dark:border-white/10 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
                {reminders
                  .filter((m) => !REMINDER_PRESETS.some((p) => p.minutes === m))
                  .map((customMin) => (
                    <button
                      key={`custom-${customMin}`}
                      type="button"
                      onClick={() => toggleReminder(customMin)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-500 text-white shadow-sm"
                    >
                      <span>提前 {formatLeadMinutesLabel(customMin)}</span>
                      <X className="w-3 h-3" />
                    </button>
                  ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={customOffsetVal}
                  onChange={(e) => setCustomOffsetVal(e.target.value)}
                  className="glass-input w-20 rounded-xl px-2.5 py-1.5 text-xs tabular-nums"
                  aria-label="自定义提前时间数值"
                />
                <select
                  value={customOffsetUnit}
                  onChange={(e) =>
                    setCustomOffsetUnit(
                      e.target.value as 'min' | 'hour' | 'day'
                    )
                  }
                  className="glass-input rounded-xl px-2.5 py-1.5 text-xs"
                  aria-label="自定义提前时间单位"
                >
                  <option value="min">分钟前</option>
                  <option value="hour">小时前</option>
                  <option value="day">天前</option>
                </select>
                <button
                  type="button"
                  onClick={addCustomReminderOffset}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-500/15 text-blue-700 dark:text-blue-300 hover:bg-blue-500/25"
                >
                  <Plus className="w-3.5 h-3.5" />
                  添加提醒节点
                </button>
              </div>
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
            补充备注
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="提交平台、评分要求或复习页码..."
            className="glass-input w-full rounded-2xl px-3.5 py-2 text-sm resize-none"
          />
        </div>

        {/* Subtasks */}
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
            拆分子步骤（适合大作业/课程论文）
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={newSubtaskTitle}
              onChange={(e) => setNewSubtaskTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddSubtask();
                }
              }}
              placeholder="输入子步骤后点击添加..."
              className="glass-input flex-1 rounded-2xl px-3.5 py-2 text-sm"
            />
            <button
              type="button"
              onClick={handleAddSubtask}
              className="px-3.5 py-2 rounded-2xl bg-slate-900/8 dark:bg-white/10 hover:bg-slate-900/15 text-xs font-medium flex items-center gap-1"
            >
              <Plus className="w-4 h-4" />
              添加
            </button>
          </div>
          {subtasks.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {subtasks.map((sub) => (
                <li
                  key={sub.id}
                  className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-white/50 dark:bg-white/5 text-xs"
                >
                  <span>{sub.title}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setSubtasks((prev) => prev.filter((s) => s.id !== sub.id))
                    }
                    className="text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-2xl text-sm font-medium bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10"
          >
            取消
          </button>
          <button
            type="submit"
            className="px-5 py-2 rounded-2xl text-sm font-semibold bg-blue-500 text-white hover:bg-blue-600 shadow-md shadow-blue-500/25"
          >
            {editingTask ? '保存修改' : '添加任务'}
          </button>
        </div>
      </form>
    </GlassDialog>
  );
};
