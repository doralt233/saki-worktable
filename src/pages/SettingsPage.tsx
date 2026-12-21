import { LanPanel } from '@/components/LanPanel';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Bot,
  Check,
  Clock,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Monitor,
  Moon,
  Palette,
  Plus,
  Power,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Type,
  Upload,
  Volume2,
  Wifi,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { ClientDownloadSection } from '@/components/ClientDownloadSection';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { SafeRangeSlider } from '@/components/SafeRangeSlider';
import {
  AI_PROVIDER_PRESETS,
  buildCustomColorToken,
  BUILTIN_FONT_PRESETS,
  DARK_TEXT_COLOR_PRESETS,
  DEFAULT_EXAM_COLOR_ID,
  DEFAULT_MEMO_COLOR_ID,
  getAllCardColors,
  getExamColorToken,
  getMemoColorToken,
  LIGHT_TEXT_COLOR_PRESETS,
  MAX_CUSTOM_CARD_COLORS,
  normalizeCustomCardColors,
  normalizeHexColor,
  resolveSpecialCardColors,
} from '@/data/sampleData';
import { testAiConnection } from '@/services/aiMemoService';
import {
  exportTextFile,
  getAndroidReminderPermissionStatus,
  openReminderSettings,
  testBackgroundReminder,
  getDesktopAutoLaunch,
  getRuntimeEnv,
  requestAndroidReminderPermissions,
  sendNativeNotification,
  setDesktopAutoLaunch,
  type AndroidReminderPermissionStatus,
} from '@/services/nativeBridge';
import type { AiApiConfig, AiProviderPreset, AppState, ThemeMode } from '@/types/models';
import { playCompletionSound, triggerConfetti } from '@/utils/celebration';
import { normalizeAiConfig, normalizeTypography } from '@/utils/timetableProfiles';
import { normalizeTimetableRowScale } from '@/utils/scheduleResolver';

const FONT_SCALE_PRESETS = [
  { label: '偏小 90%', value: 0.9 },
  { label: '标准 100%', value: 1 },
  { label: '清晰 110%', value: 1.1 },
  { label: '大字 120%', value: 1.2 },
  { label: '超大 130%', value: 1.3 },
];

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export const SettingsPage: React.FC = () => {
  const {
    state,
    timetables,
    isDark,
    updateSettings,
    updateTypography,
    resetTypography,
    importCustomFont,
    deleteCustomFont,
    replaceFullState,
    loadDemoData,
    clearAllData,
    showToast,
  } = useApp();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fontInputRef = useRef<HTMLInputElement | null>(null);
  const env = getRuntimeEnv();

  const [colorEditMode, setColorEditMode] = useState<'light' | 'dark'>(() =>
    isDark ? 'dark' : 'light'
  );
  const [fontImporting, setFontImporting] = useState(false);
  const [fontError, setFontError] = useState('');
  const [previewFontScalePct, setPreviewFontScalePct] = useState<number | null>(null);
  const [previewRowScale, setPreviewRowScale] = useState<number | null>(null);
  const [newCardColorHex, setNewCardColorHex] = useState('#0EA5E9');
  const [newCardColorName, setNewCardColorName] = useState('');
  const [backupError, setBackupError] = useState('');
  const [autoLaunchSupported, setAutoLaunchSupported] = useState(
    () => env === 'electron'
  );
  const [autoLaunchEnabled, setAutoLaunchEnabled] = useState(() =>
    Boolean(state.settings.autoLaunch)
  );
  const [autoLaunchSilent, setAutoLaunchSilent] = useState(
    () => state.settings.autoLaunchSilent ?? true
  );
  const [autoLaunchBusy, setAutoLaunchBusy] = useState(false);
  const [autoLaunchMsg, setAutoLaunchMsg] = useState('');
  const [androidPermStatus, setAndroidPermStatus] =
    useState<AndroidReminderPermissionStatus | null>(null);
  const [customClassLeadInput, setCustomClassLeadInput] = useState(() =>
    state.settings.classReminderMinutes > 0
      ? String(state.settings.classReminderMinutes)
      : '20'
  );
  const [showApiKey, setShowApiKey] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{
    ok: boolean;
    latencyMs?: number;
    error?: string;
  } | null>(null);
  const [confirmState, setConfirmState] = useState<
    | { type: 'clear_all' }
    | { type: 'load_demo' }
    | { type: 'reset_typography' }
    | { type: 'delete_font'; fontId: string; fontName: string }
    | { type: 'restore_backup'; backup: AppState; fileName: string }
    | null
  >(null);

  useEffect(() => {
    if (env === 'electron') {
      getDesktopAutoLaunch()
        .then((res) => {
          setAutoLaunchSupported(res.supported);
          setAutoLaunchEnabled(res.enabled);
          if (typeof res.silent === 'boolean') {
            setAutoLaunchSilent(res.silent);
          }
        })
        .catch(() => {});
    } else if (env === 'capacitor-android') {
      const refresh = () => {
        if (!document.hidden) {
          void getAndroidReminderPermissionStatus().then((next) => {
            setAndroidPermStatus((prev) =>
              prev && next && JSON.stringify(prev) === JSON.stringify(next)
                ? prev
                : next
            );
          });
        }
      };
      refresh();
      document.addEventListener('visibilitychange', refresh);
      return () => {
        document.removeEventListener('visibilitychange', refresh);
      };
    }
  }, [env]);

  useEffect(() => {
    if (state.settings.classReminderMinutes > 0) {
      setCustomClassLeadInput(String(state.settings.classReminderMinutes));
    }
  }, [state.settings.classReminderMinutes]);

  const handleToggleAutoLaunch = async (
    nextEnabled: boolean,
    nextSilent = autoLaunchSilent
  ) => {
    setAutoLaunchBusy(true);
    setAutoLaunchMsg('');
    try {
      const res = await setDesktopAutoLaunch(nextEnabled, nextSilent);
      if (res.ok) {
        const appliedSilent = res.silent ?? nextSilent;
        setAutoLaunchEnabled(res.enabled);
        setAutoLaunchSilent(appliedSilent);
        updateSettings({
          autoLaunch: res.enabled,
          autoLaunchSilent: appliedSilent,
        });
        if (!res.enabled) {
          setAutoLaunchMsg('已关闭开机自启动');
        } else {
          setAutoLaunchMsg(
            appliedSilent
              ? '已开启开机自启动（默认后台静默驻留托盘，不弹出窗口）'
              : '已开启开机自启动（开机自动打开主窗口）'
          );
        }
      } else if (res.error) {
        setAutoLaunchMsg(res.error);
      }
    } finally {
      setAutoLaunchBusy(false);
    }
  };

  const typography = normalizeTypography(state.settings.typography);
  const aiConfig = normalizeAiConfig(state.settings.ai);
  const activeAiPreset =
    AI_PROVIDER_PRESETS.find((p) => p.id === aiConfig.provider) ??
    AI_PROVIDER_PRESETS[0];

  const updateAiConfig = (patch: Partial<AiApiConfig>) => {
    setAiTestResult(null);
    updateSettings({
      ai: normalizeAiConfig({
        ...aiConfig,
        ...patch,
      }),
    });
  };

  const handleSelectAiProvider = (providerId: AiProviderPreset) => {
    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === providerId);
    if (!preset) return;
    setAiTestResult(null);
    updateSettings({
      ai: normalizeAiConfig({
        ...aiConfig,
        provider: providerId,
        baseUrl:
          providerId === 'custom'
            ? aiConfig.baseUrl
            : preset.baseUrl,
        model:
          providerId === 'custom'
            ? aiConfig.model
            : preset.defaultModel,
      }),
    });
  };

  const handleTestAiConnection = async () => {
    setAiTesting(true);
    setAiTestResult(null);
    try {
      const res = await testAiConnection(aiConfig);
      setAiTestResult(res);
    } finally {
      setAiTesting(false);
    }
  };
  const activeColorPresets =
    colorEditMode === 'dark' ? DARK_TEXT_COLOR_PRESETS : LIGHT_TEXT_COLOR_PRESETS;
  const activeColorValue =
    colorEditMode === 'dark'
      ? typography.textColorDark
      : typography.textColorLight;

  const setColorValue = (value: string) => {
    if (colorEditMode === 'dark') {
      updateTypography({ textColorDark: value });
    } else {
      updateTypography({ textColorLight: value });
    }
  };

  const handleFontFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFontError('');
    setFontImporting(true);
    try {
      const res = await importCustomFont(file);
      if (!res.ok && res.error) {
        setFontError(res.error);
      }
    } finally {
      setFontImporting(false);
    }
  };

  const handleExportBackup = async () => {
    const defaultName = `campusflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const res = await exportTextFile({
      defaultName,
      content: JSON.stringify(state, null, 2),
      mimeType: 'application/json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.ok) {
      showToast({
        message: `备份已导出至：${res.displayPath || res.filePath || defaultName}`,
      });
    } else if (!res.canceled) {
      showToast({
        message: `备份导出失败：${res.error || '请检查存储权限后重试'}`,
      });
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupError('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as AppState;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.courses)) {
        setConfirmState({
          type: 'restore_backup',
          backup: parsed,
          fileName: file.name,
        });
      } else {
        setBackupError('所选文件不是有效的 小祥工作表 JSON 备份');
      }
    } catch {
      setBackupError('解析 JSON 备份失败，请确认文件格式正确');
    } finally {
      e.target.value = '';
    }
  };

  const totalCoursesCount = useMemo(
    () => timetables.reduce((sum, tt) => sum + tt.courses.length, 0),
    [timetables]
  );
  const totalExamsCount = useMemo(
    () => timetables.reduce((sum, tt) => sum + tt.exams.length, 0),
    [timetables]
  );

  const cardColorModel = useMemo(() => {
    const allCardColors = getAllCardColors(state.settings);
    const customColors = normalizeCustomCardColors(
      state.settings.customCardColors
    );
    const { examColorId, memoColorId } = resolveSpecialCardColors(state.settings);
    const examToken = getExamColorToken(state.settings);
    const memoToken = getMemoColorToken(state.settings);
    return {
      allCardColors,
      customColors,
      examColorId,
      memoColorId,
      examToken,
      memoToken,
    };
  }, [
    state.settings.customCardColors,
    state.settings.examCardColor,
    state.settings.memoCardColor,
  ]);

  return (
    <div className="space-y-4 max-w-4xl">
      {/* Theme & Interaction */}
      <div className="glass-panel cv-item rounded-[28px] p-5 space-y-5">
        <div>
          <h1 className="text-lg font-bold">外观与互动反馈</h1>
          <p className="text-[0.8125rem] text-slate-600 dark:text-slate-400">
            运行环境：
            {env === 'electron'
              ? 'Electron 桌面客户端'
              : env === 'capacitor-android'
                ? 'Android 原生客户端'
                : 'Web 浏览器预览'}
          </p>
        </div>

        {/* Theme Mode */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2 border-b border-slate-900/5 dark:border-white/10">
          <div>
            <div className="text-[0.9375rem] font-semibold">界面主题模式</div>
            <div className="text-[0.8125rem] text-slate-600 dark:text-slate-400">
              Apple 柔光毛玻璃风格支持浅色、深色及跟随系统自动切换
            </div>
          </div>
          <div className="inline-flex p-1 rounded-2xl bg-slate-900/5 dark:bg-white/10">
            {([
              { id: 'light', label: '浅色', icon: Sun },
              { id: 'dark', label: '深色', icon: Moon },
              { id: 'system', label: '跟随系统', icon: Monitor },
            ] as Array<{
              id: ThemeMode;
              label: string;
              icon: React.FC<{ className?: string }>;
            }>).map((opt) => {
              const Icon = opt.icon;
              const active = state.settings.theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateSettings({ theme: opt.id })}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                    active
                      ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Timetable Row Height Scale */}
        <div className="space-y-2.5 py-2 border-b border-slate-900/5 dark:border-white/10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-[0.9375rem] font-semibold">
                周课表行高（拉长课表）
              </div>
              <div className="text-[0.8125rem] text-slate-600 dark:text-slate-400">
                如果课表格子空间不足导致地点或信息显示不全，可适当拉长每节行高
              </div>
            </div>
            <span className="self-start sm:self-center px-2.5 py-1 rounded-full text-xs font-bold bg-blue-500/12 text-blue-700 dark:text-blue-300 tabular-nums">
              {Math.round(
                normalizeTimetableRowScale(
                  previewRowScale ?? state.settings.timetableRowScale
                ) * 100
              )}%
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {([
              [0.9, '紧凑 90%'],
              [1.0, '标准 100%'],
              [1.25, '宽松 125%'],
              [1.5, '加长 150%'],
              [1.8, '超长 180%'],
              [2.1, '极长 210%'],
            ] as const).map(([val, label]) => {
              const active =
                Math.abs(
                  normalizeTimetableRowScale(state.settings.timetableRowScale) - val
                ) < 0.03;
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => updateSettings({ timetableRowScale: val })}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                    active
                      ? 'bg-blue-500 text-white shadow-sm'
                      : 'glass-pill text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <SafeRangeSlider
            min={0.9}
            max={2.2}
            step={0.05}
            value={normalizeTimetableRowScale(state.settings.timetableRowScale)}
            onPreviewChange={setPreviewRowScale}
            onChange={(next) =>
              updateSettings({
                timetableRowScale: normalizeTimetableRowScale(next),
              })
            }
            ariaLabel="周课表行高缩放比例"
            decreaseLabel="降低课表行高"
            increaseLabel="增加课表行高"
            commitTouchOnRelease
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-900/5 dark:border-white/5">
            <div>
              <div className="text-sm font-semibold">
                周末无课时自动隐藏周六日
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400">
                周六、周日均无课程、考试与备忘时自动切为 5 列宽网格（单列增宽约 40%）；周末有安排时自动恢复 7 列
              </div>
            </div>
            <label className="self-start sm:self-center inline-flex items-center gap-2 text-xs font-medium px-3 py-1.5 rounded-xl glass-pill cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={state.settings.hideEmptyWeekend ?? true}
                onChange={(e) =>
                  updateSettings({ hideEmptyWeekend: e.target.checked })
                }
              />
              {(state.settings.hideEmptyWeekend ?? true) ? '已开启' : '常显 7 天'}
            </label>
          </div>
        </div>

        {/* Dedicated Exam & Memo Card Colors */}
        {(() => {
          const {
            allCardColors,
            customColors,
            examColorId,
            memoColorId,
            examToken,
            memoToken,
          } = cardColorModel;
          const previewHex = normalizeHexColor(newCardColorHex) ?? '#0EA5E9';
          const previewToken = buildCustomColorToken({
            id: 'preview',
            name: newCardColorName.trim() || previewHex,
            accent: previewHex,
          });
          const handleAddCustomColor = () => {
            const hex = normalizeHexColor(newCardColorHex);
            if (!hex || customColors.length >= MAX_CUSTOM_CARD_COLORS) return;
            const newId = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
            updateSettings({
              customCardColors: [
                ...customColors,
                {
                  id: newId,
                  name: newCardColorName.trim() || hex,
                  accent: hex,
                },
              ],
            });
            setNewCardColorName('');
          };
          const handleRemoveCustomColor = (targetId: string) => {
            updateSettings({
              customCardColors: customColors.filter((c) => c.id !== targetId),
            });
          };
          const isDefault =
            examColorId === DEFAULT_EXAM_COLOR_ID &&
            memoColorId === DEFAULT_MEMO_COLOR_ID;
          return (
            <div className="space-y-3 py-2 border-b border-slate-900/5 dark:border-white/10">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-[0.9375rem] font-semibold">
                    课表专属配色（考试与备忘）
                  </div>
                  <div className="text-[0.8125rem] text-slate-600 dark:text-slate-400">
                    考试与备忘使用专属主题色，课程色板会自动排除这两个颜色；修改后若已有课程撞色会自动换色
                  </div>
                </div>
                {!isDefault && (
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({
                        examCardColor: DEFAULT_EXAM_COLOR_ID,
                        memoCardColor: DEFAULT_MEMO_COLOR_ID,
                      })
                    }
                    className="self-start sm:self-center inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium glass-pill text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-white/10"
                  >
                    <RotateCcw className="w-3 h-3" />
                    恢复默认
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-2xl p-3 bg-slate-900/[0.03] dark:bg-white/[0.04] border border-slate-900/5 dark:border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">考试卡片专属色</span>
                    <span
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold text-white"
                      style={{ backgroundColor: examToken.accent }}
                    >
                      {examToken.name}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {allCardColors.map((c) => {
                      const selected = examColorId === c.id;
                      const blocked = memoColorId === c.id;
                      return (
                        <button
                          key={`exam-${c.id}`}
                          type="button"
                          disabled={blocked}
                          aria-label={`考试颜色：${c.name}`}
                          title={blocked ? `${c.name}（已被备忘使用）` : c.name}
                          onClick={() => updateSettings({ examCardColor: c.id })}
                          className={`relative w-7 h-7 rounded-full flex items-center justify-center transition-transform ${
                            selected
                              ? 'scale-110 ring-2 ring-offset-2 ring-blue-500 dark:ring-offset-slate-900'
                              : blocked
                                ? 'opacity-35 cursor-not-allowed'
                                : 'opacity-85 hover:opacity-100 hover:scale-105'
                          }`}
                          style={{ backgroundColor: c.accent }}
                        >
                          {selected && <Check className="w-3.5 h-3.5 text-white drop-shadow" />}
                          {blocked && <Lock className="w-3 h-3 text-white drop-shadow" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-2xl p-3 bg-slate-900/[0.03] dark:bg-white/[0.04] border border-slate-900/5 dark:border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">备忘卡片专属色</span>
                    <span
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold text-white"
                      style={{ backgroundColor: memoToken.accent }}
                    >
                      {memoToken.name}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {allCardColors.map((c) => {
                      const selected = memoColorId === c.id;
                      const blocked = examColorId === c.id;
                      return (
                        <button
                          key={`memo-${c.id}`}
                          type="button"
                          disabled={blocked}
                          aria-label={`备忘颜色：${c.name}`}
                          title={blocked ? `${c.name}（已被考试使用）` : c.name}
                          onClick={() => updateSettings({ memoCardColor: c.id })}
                          className={`relative w-7 h-7 rounded-full flex items-center justify-center transition-transform ${
                            selected
                              ? 'scale-110 ring-2 ring-offset-2 ring-blue-500 dark:ring-offset-slate-900'
                              : blocked
                                ? 'opacity-35 cursor-not-allowed'
                                : 'opacity-85 hover:opacity-100 hover:scale-105'
                          }`}
                          style={{ backgroundColor: c.accent }}
                        >
                          {selected && <Check className="w-3.5 h-3.5 text-white drop-shadow" />}
                          {blocked && <Lock className="w-3 h-3 text-white drop-shadow" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl p-3 bg-slate-900/[0.03] dark:bg-white/[0.04] border border-slate-900/5 dark:border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">自添加卡片主题色</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    已添加 {customColors.length} / {MAX_CUSTOM_CARD_COLORS}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    value={previewHex}
                    onChange={(e) => setNewCardColorHex(e.target.value)}
                    aria-label="选择新主题色"
                    className="w-9 h-9 rounded-xl cursor-pointer bg-transparent border-0 p-0"
                  />
                  <input
                    type="text"
                    value={newCardColorName}
                    onChange={(e) => setNewCardColorName(e.target.value)}
                    placeholder="名称（如：樱花拿铁，可选）"
                    maxLength={12}
                    className="glass-input rounded-xl px-3 py-1.5 text-xs flex-1 min-w-[140px]"
                  />
                  <span
                    className="px-2.5 py-1 rounded-xl border text-xs font-semibold"
                    style={{
                      backgroundColor: isDark
                        ? previewToken.bgDark
                        : previewToken.bgLight,
                      borderColor: isDark
                        ? previewToken.borderDark
                        : previewToken.borderLight,
                      color: isDark
                        ? previewToken.textDark
                        : previewToken.textLight,
                    }}
                  >
                    预览：{newCardColorName.trim() || previewHex}
                  </span>
                  <button
                    type="button"
                    disabled={customColors.length >= MAX_CUSTOM_CARD_COLORS}
                    onClick={handleAddCustomColor}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-500 text-white text-xs font-semibold hover:bg-blue-600 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    添加主题色
                  </button>
                </div>
                {customColors.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    {customColors.map((c) => (
                      <div
                        key={c.id}
                        className="inline-flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-full glass-pill text-xs font-medium"
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/10 dark:border-white/20"
                          style={{ backgroundColor: c.accent }}
                        />
                        <span>{c.name}</span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {c.accent}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomColor(c.id)}
                          aria-label={`删除主题色：${c.name}`}
                          title="删除该自定义颜色（使用中的课程会自动换色）"
                          className="p-0.5 rounded-full text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                <div
                  className="rounded-xl px-2.5 py-1.5 border text-left flex items-center gap-2 text-xs font-semibold"
                  style={{
                    backgroundColor: examToken.bgLight,
                    borderColor: examToken.borderLight,
                    color: examToken.textLight,
                  }}
                >
                  <span
                    className="px-1.5 py-0.5 rounded-full text-[10px] font-bold text-white"
                    style={{ backgroundColor: examToken.accent }}
                  >
                    考试
                  </span>
                  <span className="dark:text-slate-100">高等数学期末 · 09:00</span>
                </div>
                <div
                  className="rounded-xl px-2.5 py-1.5 border border-l-[3px] text-left flex items-center gap-2 text-xs font-semibold"
                  style={{
                    backgroundColor: memoToken.bgLight,
                    borderColor: memoToken.borderLight,
                    borderLeftColor: memoToken.accent,
                    color: memoToken.textLight,
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: memoToken.accent }}
                  />
                  <span className="dark:text-slate-100">备忘 · 14:00-14:30 提交实验报告</span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  课程可选其余 {allCardColors.length - 2} 种主题色
                </span>
              </div>
            </div>
          );
        })()}

        {/* Sound & Confetti */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2 border-b border-slate-900/5 dark:border-white/10">
          <div>
            <div className="text-[0.9375rem] font-semibold">完成音效与礼花动效</div>
            <div className="text-[0.8125rem] text-slate-600 dark:text-slate-400">
              勾选完成待办时播放清脆提示音与局部粒子彩带效果
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-[0.8125rem] px-3 py-1.5 rounded-xl glass-pill cursor-pointer">
              <input
                type="checkbox"
                checked={state.settings.soundEnabled}
                onChange={(e) =>
                  updateSettings({ soundEnabled: e.target.checked })
                }
              />
              完成音效
            </label>
            <label className="inline-flex items-center gap-2 text-[0.8125rem] px-3 py-1.5 rounded-xl glass-pill cursor-pointer">
              <input
                type="checkbox"
                checked={state.settings.confettiEnabled}
                onChange={(e) =>
                  updateSettings({ confettiEnabled: e.target.checked })
                }
              />
              彩带庆祝
            </label>
            <button
              type="button"
              onClick={() => {
                playCompletionSound('achievement');
                triggerConfetti(undefined, 'high');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[0.8125rem] font-medium bg-blue-500/12 text-blue-700 dark:text-blue-300"
            >
              <Volume2 className="w-3.5 h-3.5" />
              试听试看
            </button>
          </div>
        </div>

        {/* Notifications & Class Lead Time */}
        <div className="space-y-4 py-2 border-b border-slate-900/5 dark:border-white/10">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-sm font-semibold flex items-center gap-1.5">
                <Bell className="w-4 h-4 text-blue-500" />
                课前自动提醒时间（支持自选任意分钟）
              </label>
              <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                {state.settings.classReminderMinutes > 0
                  ? `开课前 ${state.settings.classReminderMinutes} 分钟提醒`
                  : '已关闭课前提醒'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[0, 5, 10, 15, 25, 30].map((mins) => {
                const active = state.settings.classReminderMinutes === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => updateSettings({ classReminderMinutes: mins })}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-blue-500 text-white border-blue-500 shadow-sm'
                        : 'glass-pill border-transparent text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {mins === 0 ? '关闭' : `${mins} 分钟前`}
                  </button>
                );
              })}

              <div className="inline-flex items-center gap-1.5 ml-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  自选:
                </span>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={customClassLeadInput}
                  onChange={(e) => {
                    setCustomClassLeadInput(e.target.value);
                    const n = Math.round(Number(e.target.value));
                    if (!Number.isNaN(n) && n >= 1 && n <= 180) {
                      updateSettings({ classReminderMinutes: n });
                    }
                  }}
                  aria-label="自定义课前提醒分钟数"
                  className="glass-input w-20 rounded-xl px-2.5 py-1 text-xs tabular-nums"
                />
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  分钟
                </span>
              </div>
            </div>
          </div>

          {/* Daily Brief & Default JWXS URL */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-semibold flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-sky-500" />
                  每日日程简报提醒
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(state.settings.dailyBriefEnabled)}
                    onChange={(e) =>
                      updateSettings({ dailyBriefEnabled: e.target.checked })
                    }
                  />
                  启用每日提醒
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="time"
                  value={state.settings.dailyBriefTime || '07:45'}
                  onChange={(e) =>
                    updateSettings({ dailyBriefTime: e.target.value })
                  }
                  aria-label="每日日程简报时间"
                  className="glass-input min-w-0 rounded-2xl px-3.5 py-2 text-sm tabular-nums"
                />
                <span className="text-xs text-slate-600 dark:text-slate-400">
                  {state.settings.dailyBriefEnabled
                    ? '每天该时间汇总当日课表与待办'
                    : '开启后按所选时间自动提醒'}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold mb-1.5">
                默认教务系统网址
              </label>
              <input
                type="url"
                value={state.settings.jwxsUrl}
                onChange={(e) => updateSettings({ jwxsUrl: e.target.value })}
                className="glass-input w-full rounded-2xl px-3.5 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {env === 'electron' ? (
              <div className="flex flex-col gap-2 min-w-0 flex-1">
                {autoLaunchSupported && (
                  <div className="space-y-1.5">
                    <label className="inline-flex items-start gap-2 text-[0.8125rem] font-medium cursor-pointer leading-snug">
                      <input
                        type="checkbox"
                        disabled={autoLaunchBusy}
                        checked={autoLaunchEnabled}
                        onChange={(e) =>
                          handleToggleAutoLaunch(
                            e.target.checked,
                            autoLaunchSilent
                          )
                        }
                        className="mt-0.5 shrink-0"
                      />
                      <Power className="w-3.5 h-3.5 text-emerald-500 mt-0.5 shrink-0" />
                      <span className="min-w-0 break-words">
                        开机自启动小祥工作表
                      </span>
                    </label>
                    <label
                      className={`ml-6 flex items-start gap-2 text-xs leading-snug ${
                        autoLaunchEnabled
                          ? 'cursor-pointer text-slate-700 dark:text-slate-300'
                          : 'opacity-55 cursor-not-allowed text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={autoLaunchBusy || !autoLaunchEnabled}
                        checked={autoLaunchSilent}
                        onChange={(e) => {
                          const nextSilent = e.target.checked;
                          setAutoLaunchSilent(nextSilent);
                          updateSettings({ autoLaunchSilent: nextSilent });
                          if (autoLaunchEnabled) {
                            handleToggleAutoLaunch(true, nextSilent);
                          }
                        }}
                        className="mt-0.5 shrink-0"
                      />
                      <span className="min-w-0 break-words">
                        开机自启时后台静默启动（仅驻留系统托盘，不弹出主窗口）
                      </span>
                    </label>
                  </div>
                )}
                <label className="inline-flex items-start gap-2 text-[0.8125rem] cursor-pointer leading-snug">
                  <input
                    type="checkbox"
                    checked={state.settings.minimizeToTray}
                    onChange={(e) =>
                      updateSettings({ minimizeToTray: e.target.checked })
                    }
                    className="mt-0.5 shrink-0"
                  />
                  <span className="min-w-0 break-words">
                    关闭主窗口时最小化到系统托盘（保持后台准点弹窗提醒）
                  </span>
                </label>
              </div>
            ) : env === 'capacitor-android' ? (
              <div className="w-full p-3 rounded-2xl bg-sky-500/8 border border-sky-500/20 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
                    <ShieldCheck className="w-4 h-4 text-sky-500 shrink-0" />
                    <span>安卓后台准点提醒权限</span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = await requestAndroidReminderPermissions();
                      setAndroidPermStatus(next);
                    }}
                    className="px-3 py-1 rounded-xl font-semibold bg-blue-500 text-white shadow-sm"
                  >
                    检查 / 开启后台精确提醒
                  </button>
                </div>
                <div className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  通知权限：
                  <strong>
                    {androidPermStatus?.notificationsGranted ? '已开启' : '待授权'}
                  </strong>
                  {' · '}精确闹钟：
                  <strong>
                    {androidPermStatus?.exactAlarmState === 'granted'
                      ? '已开启'
                      : '待在系统设置允许'}
                  </strong>
                  <div>准点提醒通道 · {androidPermStatus?.channelEnabled == null ? '检查中' :
                    androidPermStatus.channelEnabled ? '已开启' : '未开启'}</div>
                  <div>后台运行 · {androidPermStatus?.restricted ? '系统已限制后台运行' :
                    androidPermStatus?.unrestricted == null ? '检查中' :
                    androidPermStatus.unrestricted ? '已允许忽略电池优化' : '仍受电池优化管理'}</div>
                  <div>下次计划 · {androidPermStatus?.next
                    ? new Date(androidPermStatus.next).toLocaleString('zh-CN', {hour12:false})
                    : '暂无待发送提醒'}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(['app', 'battery', 'channel'] as const).map((page, i) => (
                    <button type="button" key={page} className="glass-pill rounded-xl px-3 py-2"
                      onClick={() => openReminderSettings(page).catch(() =>
                        showToast({ message: '请从手机设置打开小祥工作表的应用信息' }))}>
                      {['应用信息', '电池优化', '通知通道'][i]}
                    </button>
                  ))}
                  <button type="button" className="rounded-xl px-3 py-2 bg-blue-500 text-white"
                    onClick={async () => {
                      try {
                        await testBackgroundReminder();
                        setAndroidPermStatus(await getAndroidReminderPermissionStatus());
                        showToast({ message: '请退到桌面并锁屏，约 1 分钟后检查通知。' });
                      } catch (e) {
                        showToast({ message: e instanceof Error ? e.message : '测试提醒设置失败' });
                      }
                    }}>
                    1 分钟后测试
                  </button>
                </div>
                <div className="leading-relaxed text-slate-600 dark:text-slate-300">
                  若锁屏后收不到通知，请在应用信息中允许后台运行，并将小祥工作表设为不优化。
                  vivo / iQOO 可在系统设置中搜索「自启动」和「后台耗电管理」，允许本应用运行。
                  若手动强行停止了应用，请重新打开一次。
                </div>
              </div>
            ) : (
              <span className="text-[0.8125rem] text-slate-600 dark:text-slate-400">
                在电脑端「设置同步」可开启开机后台自启动；安卓端设置提醒后会自动排程系统后台通知
              </span>
            )}

            <button
              type="button"
              onClick={() =>
                sendNativeNotification({
                  title: '小祥工作表 提醒测试',
                  body: '这是一条即时测试通知。',
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-[0.8125rem] font-medium glass-pill"
            >
              <Bell className="w-3.5 h-3.5 text-blue-500" />
              发送测试通知
            </button>
          </div>
          {autoLaunchMsg && (
            <div className="text-xs text-blue-700 dark:text-blue-300 bg-blue-500/10 rounded-xl px-3 py-1.5">
              {autoLaunchMsg}
            </div>
          )}
        </div>
      </div>

      {/* AI Memo Summary & API Configuration */}
      <div className="glass-panel cv-section-lg rounded-[28px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Bot className="w-4 h-4 text-blue-500" />
              AI 备忘总结与 API 配置
            </h2>
            <p className="text-[0.8125rem] text-slate-600 dark:text-slate-400">
              配置兼容 OpenAI 接口的模型与密钥后，可在「智能总结」和「新建备忘」中直接调用 AI 总结需求并自动提取时间、地点与待办
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold px-3 py-1.5 rounded-xl glass-pill cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={aiConfig.enabled}
              onChange={(e) => updateAiConfig({ enabled: e.target.checked })}
            />
            <span>启用 AI 总结</span>
          </label>
        </div>

        {/* Provider Presets */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            服务商快捷预设
          </div>
          <div className="flex flex-wrap gap-1.5">
            {AI_PROVIDER_PRESETS.map((preset) => {
              const active = aiConfig.provider === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectAiProvider(preset.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                    active
                      ? 'bg-blue-500 text-white border-blue-500 shadow-sm'
                      : 'glass-pill border-transparent text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {preset.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Endpoint, Key, Model Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              API 接口地址 (Base URL)
            </label>
            <input
              type="url"
              value={aiConfig.baseUrl}
              onChange={(e) => updateAiConfig({ baseUrl: e.target.value })}
              placeholder="例如：https://api.deepseek.com/v1"
              className="glass-input w-full rounded-2xl px-3.5 py-2 text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              API 密钥 (仅保存在本地设备)
            </label>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showApiKey ? 'text' : 'password'}
                  value={aiConfig.apiKey}
                  onChange={(e) => updateAiConfig({ apiKey: e.target.value })}
                  placeholder={activeAiPreset.placeholder}
                  autoComplete="off"
                  className="glass-input w-full min-w-0 rounded-2xl pl-8 pr-8 py-2 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  aria-label={showApiKey ? '隐藏密钥' : '显示密钥'}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 absolute right-2 top-1/2 -translate-y-1/2"
                >
                  {showApiKey ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              {aiConfig.apiKey && (
                <button
                  type="button"
                  onClick={() => updateAiConfig({ apiKey: '' })}
                  className="px-2.5 py-2 rounded-xl text-xs glass-pill text-slate-500 hover:text-rose-600 shrink-0"
                >
                  清空
                </button>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                模型名称 (Model，支持自定义输入)
              </label>
              {aiConfig.model.trim() &&
                !activeAiPreset.models.includes(aiConfig.model.trim()) && (
                  <span className="px-2 py-0.5 rounded-full text-[0.6875rem] font-medium bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25">
                    自定义模型
                  </span>
                )}
            </div>
            <input
              type="text"
              value={aiConfig.model}
              onChange={(e) => updateAiConfig({ model: e.target.value })}
              placeholder={
                activeAiPreset.defaultModel ||
                '例如：deepseek-flash / gpt-6-luna / 自定义模型名'
              }
              className="glass-input w-full rounded-2xl px-3.5 py-2 text-xs font-mono"
            />
          </div>
        </div>

        {activeAiPreset.models.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              最新主流模型：
            </span>
            {activeAiPreset.models.map((m) => {
              const active = aiConfig.model === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => updateAiConfig({ model: m })}
                  className={`px-2.5 py-1 rounded-xl font-mono text-[0.6875rem] border transition-all ${
                    active
                      ? 'bg-indigo-500/15 border-indigo-500/50 text-indigo-700 dark:text-indigo-300 font-semibold'
                      : 'glass-pill border-transparent text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span>未启用或离线时自动使用本地规则提取时间、地点与待办</span>
          </div>
          <button
            type="button"
            disabled={aiTesting}
            onClick={handleTestAiConnection}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-semibold bg-blue-500 text-white shadow-sm hover:bg-blue-600 disabled:opacity-60"
          >
            {aiTesting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wifi className="w-3.5 h-3.5" />
            )}
            {aiTesting ? '正在连接测试...' : '测试 API 连接'}
          </button>
        </div>

        {aiTestResult && (
          <div
            className={`text-xs rounded-2xl px-3.5 py-2 border ${
              aiTestResult.ok
                ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-500/12 border-rose-500/25 text-rose-700 dark:text-rose-300'
            }`}
          >
            {aiTestResult.ok
              ? `连接成功！模型「${aiConfig.model}」响应正常（耗时 ${aiTestResult.latencyMs} ms）`
              : `连接失败：${aiTestResult.error || '请检查地址、密钥与模型名称是否正确'}`}
          </div>
        )}
      </div>

      {/* Typography: Font Size, Text Color, Font Family & Custom Font Importer */}
      <div className="glass-panel cv-section-lg rounded-[28px] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Type className="w-4 h-4 text-blue-500" />
              字体、字号与字色设置
            </h2>
            <p className="text-[0.8125rem] text-slate-600 dark:text-slate-400">
              全局缩放字号、切换高对比字色，或直接导入本地 `.ttf / .otf / .woff2` 字体文件
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmState({ type: 'reset_typography' })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium glass-pill text-slate-700 dark:text-slate-200"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            一键恢复默认排版
          </button>
        </div>

        {/* Live Preview Card */}
        <div className="rounded-2xl p-4 border border-slate-900/10 dark:border-white/10 bg-white/65 dark:bg-slate-900/45 space-y-1.5">
          <div className="text-xs font-semibold text-blue-700 dark:text-blue-300">
            实时效果预览（{Math.round(typography.fontScale * 100)}% 字号）
          </div>
          <div className="text-base font-bold text-slate-900 dark:text-slate-100">
            数据结构与算法 · 第 1-2 节 (08:00-09:35)
          </div>
          <div className="text-sm text-slate-700 dark:text-slate-300">
            教师：张明远 · 地点：现代教育中心 B302 · 记住明晚前提交红黑树实验报告。
          </div>
        </div>

        {/* Font Size Slider + Presets */}
        <div className="space-y-2.5 py-2 border-b border-slate-900/5 dark:border-white/10">
          <div className="flex items-center justify-between">
            <label htmlFor="font-scale-range" className="text-[0.9375rem] font-semibold">
              全局字号比例
            </label>
            <span className="text-sm font-bold text-blue-600 dark:text-blue-400 tabular-nums">
              {previewFontScalePct ?? Math.round(typography.fontScale * 100)}%
            </span>
          </div>
          <SafeRangeSlider
            id="font-scale-range"
            min={85}
            max={135}
            step={5}
            value={Math.round(typography.fontScale * 100)}
            onPreviewChange={setPreviewFontScalePct}
            onChange={(nextPct) => updateTypography({ fontScale: nextPct / 100 })}
            ariaLabel="全局字号比例"
            decreaseLabel="缩小字号"
            increaseLabel="放大字号"
            commitTouchOnRelease
          />
          <p className="md:hidden text-[11px] text-slate-500 dark:text-slate-400">
            点 ± 按钮、下方档位或水平拖动圆点调节，上下滑屏不会误触
          </p>
          <div className="flex flex-wrap gap-2">
            {FONT_SCALE_PRESETS.map((preset) => {
              const active =
                Math.round(typography.fontScale * 100) ===
                Math.round(preset.value * 100);
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => updateTypography({ fontScale: preset.value })}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-blue-500 text-white border-blue-500 shadow-sm'
                      : 'glass-pill text-slate-700 dark:text-slate-200 border-transparent'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Text Color Picker */}
        <div className="space-y-3 py-2 border-b border-slate-900/5 dark:border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[0.9375rem] font-semibold flex items-center gap-1.5">
                <Palette className="w-4 h-4 text-sky-500" />
                全局文字颜色
              </div>
              <div className="text-[0.8125rem] text-slate-600 dark:text-slate-400">
                可分别为浅色模式与深色模式配置更醒目的文字主色
              </div>
            </div>
            <div className="inline-flex p-1 rounded-xl bg-slate-900/5 dark:bg-white/10 text-xs">
              <button
                type="button"
                onClick={() => setColorEditMode('light')}
                className={`px-3 py-1 rounded-lg font-medium ${
                  colorEditMode === 'light'
                    ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                浅色模式字色
              </button>
              <button
                type="button"
                onClick={() => setColorEditMode('dark')}
                className={`px-3 py-1 rounded-lg font-medium ${
                  colorEditMode === 'dark'
                    ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                深色模式字色
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeColorPresets.map((preset) => {
              const active = activeColorValue === preset.value;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setColorValue(preset.value)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                    active
                      ? 'border-blue-500 bg-blue-500/12 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'glass-pill border-transparent text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {preset.value && (
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-slate-400/50"
                      style={{ backgroundColor: preset.value }}
                    />
                  )}
                  {preset.label}
                </button>
              );
            })}

            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium glass-pill cursor-pointer">
              <span>自定义色值</span>
              <input
                type="color"
                value={
                  activeColorValue ||
                  (colorEditMode === 'dark' ? '#f1f5f9' : '#0f172a')
                }
                onChange={(e) => setColorValue(e.target.value)}
                aria-label="选择自定义文字颜色"
                className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
              />
            </label>

            {activeColorValue && (
              <button
                type="button"
                onClick={() => setColorValue('')}
                className="px-2.5 py-1.5 rounded-xl text-xs text-slate-600 dark:text-slate-300 hover:underline"
              >
                恢复默认字色
              </button>
            )}
          </div>
        </div>

        {/* Built-in & Custom Imported Fonts */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[0.9375rem] font-semibold">界面字体与本地字体导入</div>
              <div className="text-[0.8125rem] text-slate-600 dark:text-slate-400">
                导入后的字体保存在本地设备中，离线切换页面依然持久生效
              </div>
            </div>
            <div>
              <button
                type="button"
                disabled={fontImporting}
                onClick={() => fontInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-semibold bg-blue-500 hover:bg-blue-600 text-white shadow-sm disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                {fontImporting
                  ? '正在解析字体...'
                  : '导入本地字体 (.ttf / .otf / .woff2)'}
              </button>
              <input
                ref={fontInputRef}
                type="file"
                accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2,*/*"
                onChange={handleFontFileChange}
                className="hidden"
              />
            </div>
          </div>

          {fontError && (
            <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/12 border border-rose-500/25 rounded-xl px-3 py-2">
              {fontError}
            </div>
          )}

          {/* Built-in Font Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {BUILTIN_FONT_PRESETS.map((preset) => {
              const active = typography.fontFamilyId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => updateTypography({ fontFamilyId: preset.id })}
                  style={{ fontFamily: preset.stack }}
                  className={`p-3 rounded-2xl border text-left transition-all ${
                    active
                      ? 'border-blue-500 bg-blue-500/12 shadow-sm'
                      : 'border-slate-900/10 dark:border-white/10 bg-white/55 dark:bg-white/5 hover:bg-white/80 dark:hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {preset.name}
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-blue-500" />}
                  </div>
                  <div className="text-[0.6875rem] text-slate-600 dark:text-slate-400 mt-0.5 truncate">
                    {preset.description}
                  </div>
                </button>
              );
            })}
          </div>

          {/* User Imported Fonts List */}
          {typography.customFonts.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                已导入的自定义字体 ({typography.customFonts.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {typography.customFonts.map((font) => {
                  const active = typography.fontFamilyId === font.id;
                  return (
                    <div
                      key={font.id}
                      className={`flex items-center justify-between gap-2 p-3 rounded-2xl border transition-all ${
                        active
                          ? 'border-blue-500 bg-blue-500/12'
                          : 'border-slate-900/10 dark:border-white/10 bg-white/60 dark:bg-white/5'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => updateTypography({ fontFamilyId: font.id })}
                        style={{ fontFamily: `'${font.family}', sans-serif` }}
                        className="flex-1 text-left min-w-0"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {font.name}
                          </span>
                          {active && (
                            <span className="text-[0.6875rem] px-2 py-0.5 rounded-full bg-blue-500 text-white font-semibold shrink-0">
                              使用中
                            </span>
                          )}
                        </div>
                        <div className="text-[0.6875rem] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                          {font.fileName} · {formatFileSize(font.sizeBytes)}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            type: 'delete_font',
                            fontId: font.id,
                            fontName: font.name,
                          })
                        }
                        aria-label={`删除字体 ${font.name}`}
                        className="p-2 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-500/10 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      <LanPanel />
      {/* Cross-device Client Downloads */}
      <ClientDownloadSection />

      {/* Backup & Sync */}
      <div className="glass-panel cv-section rounded-[28px] p-5 space-y-3">
        <h2 className="text-base font-bold">数据备份与电脑 ↔ 安卓同步</h2>
        <p className="text-[0.8125rem] text-slate-600 dark:text-slate-400">
          所有课表、考试和备忘均安全存储在设备本地，不经过任何第三方服务器。
        </p>

        {backupError && (
          <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/12 border border-rose-500/25 rounded-xl px-3 py-2">
            {backupError}
          </div>
        )}

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-2xl text-[0.8125rem] font-semibold bg-blue-500 text-white shadow-sm"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">导出 JSON 备份</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-2xl text-[0.8125rem] font-medium glass-pill"
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">从 JSON 恢复</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportBackup}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => setConfirmState({ type: 'load_demo' })}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-2xl text-[0.8125rem] font-medium glass-pill"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">恢复示例数据</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmState({ type: 'clear_all' })}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-2xl text-[0.8125rem] font-medium bg-rose-500/12 text-rose-700 dark:text-rose-300"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">清空所有数据</span>
          </button>
        </div>
      </div>

      {/* Confirmation Dialogs for Sensitive Actions */}
      <ConfirmDialog
        open={confirmState?.type === 'clear_all'}
        onClose={() => setConfirmState(null)}
        onConfirm={clearAllData}
        tone="danger"
        title="确认清空所有本地数据？"
        description="此操作将彻底清空当前设备上的所有课表、课程、考试、待办任务与成就记录，且无法撤销！建议先点击「导出 JSON 备份」。"
        details={[
          `共 ${timetables.length} 份课表，${totalCoursesCount} 门课程`,
          `共 ${totalExamsCount} 场考试，${state.tasks.length} 项待办任务`,
          `累计经验值 ${state.totalXp} XP 与打卡统计将被重置`,
        ]}
        confirmText="确认清空全部数据"
      />

      <ConfirmDialog
        open={confirmState?.type === 'load_demo'}
        onClose={() => setConfirmState(null)}
        onConfirm={loadDemoData}
        tone="warning"
        title="确认恢复示例数据？"
        description="当前所有的课表、考试和待办记录将被替换为初始示例内容。示例数据不会计入你的成就进度与经验值。"
        details={[
          `当前共有 ${timetables.length} 份课表、${totalCoursesCount} 门课程、${state.tasks.length} 项待办`,
          '如果包含个人重要课程，建议先导出 JSON 备份再恢复示例',
        ]}
        confirmText="确认恢复示例数据"
      />

      <ConfirmDialog
        open={confirmState?.type === 'restore_backup'}
        onClose={() => setConfirmState(null)}
        onConfirm={() => {
          if (confirmState?.type === 'restore_backup') {
            replaceFullState(confirmState.backup);
          }
        }}
        tone="warning"
        title="确认从 JSON 备份恢复覆盖？"
        description={
          confirmState?.type === 'restore_backup'
            ? `即将用备份文件「${confirmState.fileName}」覆盖当前全部本地数据。`
            : ''
        }
        details={
          confirmState?.type === 'restore_backup'
            ? [
                `备份内含 ${(confirmState.backup.timetables?.length ?? 1)} 份课表，当前页 ${confirmState.backup.courses.length} 门课程`,
                `备份内含 ${confirmState.backup.tasks.length} 项待办任务，${confirmState.backup.exams.length} 场考试`,
              ]
            : undefined
        }
        confirmText="确认覆盖恢复"
      />

      <ConfirmDialog
        open={confirmState?.type === 'reset_typography'}
        onClose={() => setConfirmState(null)}
        onConfirm={resetTypography}
        tone="warning"
        title="确认恢复默认排版设置？"
        description="将把全局字号比例重置为 100%，清除浅色/深色自定义文字颜色并切回系统默认字体（已导入的字体文件仍会保留）。"
        confirmText="确认恢复默认"
      />

      <ConfirmDialog
        open={confirmState?.type === 'delete_font'}
        onClose={() => setConfirmState(null)}
        onConfirm={() => {
          if (confirmState?.type === 'delete_font') {
            deleteCustomFont(confirmState.fontId);
          }
        }}
        tone="danger"
        title="确认删除本地字体？"
        description={
          confirmState?.type === 'delete_font'
            ? `将从本地字体库移除「${confirmState.fontName}」；若当前正在使用该字体，界面会自动切回系统默认字体。`
            : ''
        }
        confirmText="确认删除字体"
      />
    </div>
  );
};
