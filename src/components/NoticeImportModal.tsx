import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bot,
  CheckCircle2,
  ClipboardPaste,
  Cpu,
  ListTodo,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  Plus,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { GlassDialog } from '@/components/GlassDialog';
import { useApp } from '@/context/AppContext';
import { useVoiceInput } from '@/hooks/useVoiceInput';
import { summarizeMemoWithAi } from '@/services/aiMemoService';
import type { ImportanceLevel } from '@/types/models';
import {
  parseNoticesText,
  type ParsedNoticeDraft,
} from '@/utils/noticeParser';
import { normalizeAiConfig } from '@/utils/timetableProfiles';

interface NoticeImportModalProps {
  open: boolean;
  onClose: () => void;
}

const SAMPLE_NOTICES = `明天下午三点半在图书馆三楼研讨室开小组会，记得带电脑、打印实验报告，顺便交高数作业

通知：能源与安全工程学院第二十届红豆杉杯演讲比赛即将开始，地点在学术报告厅A102，比赛时间为2026年12月11日18:30-20:00。请提前15分钟到场签到并填写报名表@所有人`;

export const NoticeImportModal: React.FC<NoticeImportModalProps> = ({
  open,
  onClose,
}) => {
  const { state, addTask, setActiveTab } = useApp();
  const aiConfig = normalizeAiConfig(state.settings.ai);
  const isAiReady =
    aiConfig.enabled &&
    Boolean(aiConfig.baseUrl) &&
    Boolean(aiConfig.model) &&
    (Boolean(aiConfig.apiKey) || aiConfig.provider === 'custom');

  const [rawInput, setRawInput] = useState('');
  const [showOnTimetable, setShowOnTimetable] = useState(false);
  const [drafts, setDrafts] = useState<ParsedNoticeDraft[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [engineMode, setEngineMode] = useState<'ai' | 'local'>(() =>
    isAiReady ? 'ai' : 'local'
  );
  const [aiLoading, setAiLoading] = useState(false);
  const [aiFailedOfferFallback, setAiFailedOfferFallback] = useState(false);
  const [autoRunAfterVoice, setAutoRunAfterVoice] = useState(true);
  const [newSubtaskInputs, setNewSubtaskInputs] = useState<Record<string, string>>({});

  const rawInputRef = useRef(rawInput);
  rawInputRef.current = rawInput;
  const engineModeRef = useRef(engineMode);
  engineModeRef.current = engineMode;
  const autoRunRef = useRef(autoRunAfterVoice);
  autoRunRef.current = autoRunAfterVoice;

  useEffect(() => {
    if (open) {
      setEngineMode(isAiReady ? 'ai' : 'local');
      setErrorMsg('');
      setAiFailedOfferFallback(false);
    }
  }, [open, isAiReady]);

  const runLocalParse = (input: string) => {
    const clean = input.trim();
    if (!clean) {
      setErrorMsg('请先输入或说出你的备忘需求、群通知或活动安排');
      setDrafts([]);
      return;
    }
    const parsed = parseNoticesText(clean, {
      now: new Date(),
      semester: state.semester,
      courses: state.courses,
    });
    if (parsed.length === 0) {
      setErrorMsg('未能识别出有效的备忘文本，请检查输入内容');
      setDrafts([]);
      return;
    }
    setErrorMsg('');
    setAiFailedOfferFallback(false);
    setDrafts(parsed);
  };

  const runSummarize = async (
    input: string,
    modeOverride?: 'ai' | 'local'
  ) => {
    const clean = input.trim();
    if (!clean) {
      setErrorMsg('请先输入或说出你的备忘需求、群通知或活动安排');
      setDrafts([]);
      return;
    }

    const activeMode = modeOverride ?? engineModeRef.current;
    if (activeMode === 'ai') {
      if (!isAiReady) {
        setErrorMsg('尚未完成 AI 接口启用或密钥配置，可先前往设置配置或切换为本地离线识别');
        setAiFailedOfferFallback(true);
        return;
      }
      setAiLoading(true);
      setErrorMsg('');
      setAiFailedOfferFallback(false);
      try {
        const res = await summarizeMemoWithAi(clean, {
          aiConfig,
          now: new Date(),
          semester: state.semester,
          courses: state.courses,
        });
        setDrafts(res.drafts);
      } catch (err) {
        setErrorMsg(
          `AI 总结失败：${err instanceof Error ? err.message : '请求异常'}`
        );
        setAiFailedOfferFallback(true);
      } finally {
        setAiLoading(false);
      }
      return;
    }

    runLocalParse(clean);
  };

  const voice = useVoiceInput({
    prompt: '请说出需要记录的备忘（含时间、地点与待办事项）',
    onFinalText: (spoken) => {
      const prev = rawInputRef.current.trim();
      const merged = prev ? `${prev}\n${spoken}` : spoken;
      setRawInput(merged);
      if (autoRunRef.current) {
        void runSummarize(merged);
      }
    },
  });

  useEffect(() => {
    if (!open) {
      voice.stopVoice();
    }
  }, [open, voice.stopVoice]);

  const handlePasteFromClipboard = async () => {
    setErrorMsg('');
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        setErrorMsg('剪贴板为空，请先复制需要整理的文本后再试');
        return;
      }
      setRawInput(clipText);
      await runSummarize(clipText);
    } catch {
      setErrorMsg('无法直接读取剪贴板，请长按下方输入框手动粘贴');
    }
  };

  const updateDraft = (
    uid: string,
    patch: Partial<ParsedNoticeDraft>
  ) => {
    setDrafts((prev) =>
      prev.map((item) => (item.uid === uid ? { ...item, ...patch } : item))
    );
  };

  const updateDraftSubtask = (uid: string, idx: number, value: string) => {
    setDrafts((prev) =>
      prev.map((item) => {
        if (item.uid !== uid) return item;
        const next = [...item.subtasks];
        next[idx] = value;
        return { ...item, subtasks: next };
      })
    );
  };

  const removeDraftSubtask = (uid: string, idx: number) => {
    setDrafts((prev) =>
      prev.map((item) => {
        if (item.uid !== uid) return item;
        return {
          ...item,
          subtasks: item.subtasks.filter((_, i) => i !== idx),
        };
      })
    );
  };

  const addDraftSubtask = (uid: string) => {
    const val = (newSubtaskInputs[uid] || '').trim();
    if (!val) return;
    setDrafts((prev) =>
      prev.map((item) =>
        item.uid === uid
          ? { ...item, subtasks: [...item.subtasks, val] }
          : item
      )
    );
    setNewSubtaskInputs((prev) => ({ ...prev, [uid]: '' }));
  };

  const removeDraft = (uid: string) => {
    setDrafts((prev) => prev.filter((item) => item.uid !== uid));
  };

  const handleImportAll = () => {
    const valid = drafts.filter((d) => d.title.trim().length > 0);
    if (valid.length === 0) {
      setErrorMsg('请至少保留一条标题不为空的备忘');
      return;
    }

    const baseStamp = Date.now().toString(36);
    valid.forEach((draft, dIdx) => {
      const cleanSubtasks = draft.subtasks
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s, sIdx) => ({
          id: `st-${baseStamp}-${dIdx}-${sIdx}`,
          title: s,
          done: false,
        }));

      addTask({
        title: draft.title.trim(),
        description: draft.description.trim() || undefined,
        location: draft.location?.trim() || undefined,
        importance: draft.importance,
        manualUrgency: draft.dueAt ? undefined : draft.importance,
        dueAt: draft.dueAt || undefined,
        showOnTimetable: showOnTimetable && Boolean(draft.dueAt),
        remindAt: draft.remindAt || undefined,
        courseId: draft.courseId || undefined,
        tags: draft.tags,
        subtasks: cleanSubtasks,
        reminders: draft.dueAt ? draft.reminders : [],
      });
    });

    voice.stopVoice();
    setRawInput('');
    setDrafts([]);
    setErrorMsg('');
    setNewSubtaskInputs({});
    onClose();
  };

  return (
    <GlassDialog
      open={open}
      onClose={() => {
        voice.stopVoice();
        onClose();
      }}
      title="备忘智能识别总结"
      subtitle="支持语音口述或输入文字需求，自动总结并提取时间、地点与待办事项"
      maxWidthClass="w-[min(96vw,780px)]"
      footer={
        drafts.length > 0 ? (
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                voice.stopVoice();
                onClose();
              }}
              className="px-4 py-2 rounded-2xl text-xs bg-slate-900/5 dark:bg-white/10"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleImportAll}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-2xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white shadow-md shadow-emerald-500/25"
            >
              <Plus className="w-4 h-4" />
              一键写入 {drafts.length} 条备忘
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {/* Engine Switch */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-2xl bg-slate-900/[0.04] dark:bg-white/[0.05] border border-slate-900/10 dark:border-white/10">
          <div className="inline-flex p-0.5 rounded-xl bg-white/70 dark:bg-slate-800/80 text-xs">
            <button
              type="button"
              onClick={() => {
                setEngineMode('ai');
                setErrorMsg('');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all ${
                engineMode === 'ai'
                  ? 'bg-indigo-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              AI 智能总结
            </button>
            <button
              type="button"
              onClick={() => {
                setEngineMode('local');
                setErrorMsg('');
                setAiFailedOfferFallback(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all ${
                engineMode === 'local'
                  ? 'bg-blue-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              本地离线识别
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {isAiReady ? (
              <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                已就绪：{aiConfig.model}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  voice.stopVoice();
                  onClose();
                  setActiveTab('settings');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-200 font-semibold hover:bg-amber-500/25"
              >
                <Settings className="w-3.5 h-3.5" />
                去设置配置 AI 密钥
              </button>
            )}
          </div>
        </div>

        {/* Input & Voice Controls */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              输入需求 / 口述语音 / 粘贴通知
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void voice.startVoice()}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  voice.isListening
                    ? 'bg-rose-500 text-white animate-pulse shadow-sm shadow-rose-500/30'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                }`}
              >
                {voice.isListening ? (
                  <MicOff className="w-3.5 h-3.5" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
                {voice.isListening ? '停止语音输入' : '语音输入'}
              </button>

              <button
                type="button"
                onClick={() => void handlePasteFromClipboard()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-500/15 text-blue-700 dark:text-blue-300 hover:bg-blue-500/25"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                粘贴并识别
              </button>
              <button
                type="button"
                onClick={() => {
                  setRawInput(SAMPLE_NOTICES);
                  void runSummarize(SAMPLE_NOTICES);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20"
              >
                <Sparkles className="w-3.5 h-3.5" />
                填入示例需求
              </button>
            </div>
          </div>

          <textarea
            rows={4}
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="例如：明天下午三点半在图书馆三楼研讨室开小组会，记得带电脑、打印实验报告，顺便交高数作业（多条事件可用空行隔开）"
            className="glass-input w-full rounded-2xl p-3 text-xs leading-relaxed"
          />

          {voice.interimText && (
            <div className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 rounded-xl px-3 py-1.5 flex items-center gap-1.5">
              <Mic className="w-3.5 h-3.5 shrink-0 animate-pulse" />
              <span>正在识别：{voice.interimText}</span>
            </div>
          )}

          {voice.voiceError && (
            <div className="text-xs text-amber-800 dark:text-amber-200 bg-amber-500/12 border border-amber-500/25 rounded-xl px-3 py-2">
              {voice.voiceError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoRunAfterVoice}
                onChange={(e) => setAutoRunAfterVoice(e.target.checked)}
              />
              <span>语音输入后自动提取总结</span>
            </label>

            <button
              type="button"
              disabled={aiLoading}
              onClick={() => void runSummarize(rawInput)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-semibold bg-blue-500 hover:bg-blue-600 text-white shadow-sm disabled:opacity-60"
            >
              {aiLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {aiLoading
                ? 'AI 正在总结...'
                : engineMode === 'ai'
                  ? 'AI 总结生成备忘'
                  : '智能提取备忘'}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/12 border border-rose-500/25 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              {errorMsg}
            </span>
            {aiFailedOfferFallback && (
              <button
                type="button"
                onClick={() => {
                  setEngineMode('local');
                  runLocalParse(rawInput);
                }}
                className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-800 text-blue-700 dark:text-blue-300 font-semibold"
              >
                改用本地离线识别
              </button>
            )}
          </div>
        )}

        {drafts.length > 0 && (
          <label className="flex items-center gap-2 rounded-xl bg-blue-500/10 p-3 text-sm">
            <input type="checkbox" checked={showOnTimetable} onChange={event => setShowOnTimetable(event.target.checked)} />
            将有截止时间的备忘添加到课表
          </label>
        )}
        {drafts.length > 0 && (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>已总结 {drafts.length} 条备忘，导入前可自由修改时间、地点与待办清单：</span>
              </div>
            </div>

            <div className="space-y-3">
              {drafts.map((item, idx) => (
                <div
                  key={item.uid}
                  className="rounded-2xl p-3.5 border border-slate-900/10 dark:border-white/10 bg-white/65 dark:bg-white/5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="shrink-0 w-5 h-5 rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300 text-xs font-bold flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={item.title}
                        onChange={(e) =>
                          updateDraft(item.uid, { title: e.target.value })
                        }
                        aria-label={`备忘 ${idx + 1} 标题`}
                        className="glass-input flex-1 min-w-0 rounded-xl px-2.5 py-1.5 text-sm font-semibold"
                      />
                      <span
                        className={`shrink-0 text-[0.6875rem] px-2 py-0.5 rounded-full font-semibold ${
                          item.source === 'ai'
                            ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                            : 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
                        }`}
                      >
                        {item.source === 'ai' ? 'AI总结' : '本地识别'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeDraft(item.uid)}
                      aria-label="删除此条识别结果"
                      className="p-1.5 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="text-[0.6875rem] text-sky-700 dark:text-sky-300 flex items-center gap-1">
                    <Bell className="w-3 h-3 shrink-0" />
                    <span>{item.summaryHint}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="min-w-0">
                      <label className="block text-[0.6875rem] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        地点（自动提取，可选）
                      </label>
                      <div className="relative">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={item.location || ''}
                          onChange={(e) =>
                            updateDraft(item.uid, { location: e.target.value })
                          }
                          placeholder="如 图书馆3楼 / 腾讯会议"
                          className="glass-input w-full min-w-0 rounded-xl pl-7 pr-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[0.6875rem] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        截止 / 活动时间
                      </label>
                      <input
                        type="datetime-local"
                        value={item.dueAt || ''}
                        onChange={(e) =>
                          updateDraft(item.uid, { dueAt: e.target.value })
                        }
                        className="glass-input w-full min-w-0 rounded-xl px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[0.6875rem] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        推荐提醒时间（到点推送通知）
                      </label>
                      <input
                        type="datetime-local"
                        value={item.remindAt || ''}
                        onChange={(e) =>
                          updateDraft(item.uid, { remindAt: e.target.value })
                        }
                        className="glass-input w-full min-w-0 rounded-xl px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="min-w-0">
                      <label className="block text-[0.6875rem] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        重要程度
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {([1, 2, 3] as ImportanceLevel[]).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() =>
                              updateDraft(item.uid, { importance: lvl })
                            }
                            className={`py-1 rounded-xl text-xs font-semibold border transition-all ${
                              item.importance === lvl
                                ? lvl === 3
                                  ? 'bg-rose-500 text-white border-rose-500'
                                  : lvl === 2
                                    ? 'bg-amber-500 text-white border-amber-500'
                                    : 'bg-blue-500 text-white border-blue-500'
                                : 'bg-white/50 dark:bg-white/5 border-slate-900/10 dark:border-white/10'
                            }`}
                          >
                            {lvl === 3 ? '高' : lvl === 2 ? '中' : '低'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="min-w-0">
                      <label className="block text-[0.6875rem] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        关联课程（已自动匹配）
                      </label>
                      <select
                        value={item.courseId || ''}
                        onChange={(e) =>
                          updateDraft(item.uid, { courseId: e.target.value })
                        }
                        className="glass-input w-full min-w-0 rounded-xl px-2.5 py-1.5 text-xs"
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

                  {/* Extracted Actionable Subtasks */}
                  <div className="space-y-1.5">
                    <label className="text-[0.6875rem] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1">
                      <ListTodo className="w-3.5 h-3.5 text-indigo-500" />
                      提取的待办事项（导入后生成子任务清单）
                    </label>
                    {item.subtasks.length > 0 && (
                      <div className="space-y-1">
                        {item.subtasks.map((st, sIdx) => (
                          <div key={sIdx} className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={st}
                              onChange={(e) =>
                                updateDraftSubtask(item.uid, sIdx, e.target.value)
                              }
                              className="glass-input flex-1 min-w-0 rounded-lg px-2.5 py-1 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => removeDraftSubtask(item.uid, sIdx)}
                              aria-label="删除子待办"
                              className="p-1 rounded-lg text-slate-400 hover:text-rose-500"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newSubtaskInputs[item.uid] || ''}
                        onChange={(e) =>
                          setNewSubtaskInputs((prev) => ({
                            ...prev,
                            [item.uid]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addDraftSubtask(item.uid);
                          }
                        }}
                        placeholder="补充一条待办事项..."
                        className="glass-input flex-1 min-w-0 rounded-lg px-2.5 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => addDraftSubtask(item.uid)}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium glass-pill hover:bg-blue-500/15"
                      >
                        添加
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[0.6875rem] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      备注摘要（保留关键细节方便核对）
                    </label>
                    <textarea
                      rows={2}
                      value={item.description}
                      onChange={(e) =>
                        updateDraft(item.uid, { description: e.target.value })
                      }
                      className="glass-input w-full min-w-0 rounded-xl p-2 text-xs leading-relaxed resize-none"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </GlassDialog>
  );
};
