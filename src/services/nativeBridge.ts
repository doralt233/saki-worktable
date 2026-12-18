import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { AppState } from '@/types/models';
import type { ExtractedPayload } from '@/utils/scheduleParser';
import type { ScheduledReminderEvent } from '@/services/reminderScheduler';

export type RuntimeEnv = 'electron' | 'capacitor-android' | 'web';

export interface NotificationPayload {
  id?: string;
  title: string;
  body: string;
  tag?: string;
}

export interface DiagnosticSnapshot {
  pageUrl: string;
  title: string;
  framesCount: number;
  sanitizedTablesHtml: string[];
  sanitizedApiJson?: string;
}

export interface NativeOcrWord {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NativeOcrLine {
  text: string;
  words: NativeOcrWord[];
}

export interface NativeOcrResult {
  ok: boolean;
  engine?: 'winrt' | 'mlkit' | 'none';
  lines: NativeOcrLine[];
  error?: string;
}

export interface AiProxyResponse {
  ok: boolean;
  status: number;
  body: string;
  error?: string;
}

export interface VoiceInputResult {
  ok: boolean;
  text?: string;
  canceled?: boolean;
  unsupported?: boolean;
  error?: string;
}

type AndroidImporterResult =
  | ExtractedPayload
  | {
      resultType: 'diagnostic';
      diagnostic: DiagnosticSnapshot;
    };

interface JwxsImporterPluginInterface {
  openImporter(options: { url: string; exam?: boolean }): Promise<AndroidImporterResult>;
  recognizeImage(options: { imageBase64: string }): Promise<NativeOcrResult>;
  startVoiceInput(options: { prompt?: string }): Promise<VoiceInputResult>;
  aiChatCompletions(options: {
    url: string;
    apiKey: string;
    body: Record<string, unknown>;
  }): Promise<AiProxyResponse>;
  saveTextFile(options: {
    defaultName: string;
    content: string;
    mimeType?: string;
  }): Promise<{
    ok: boolean;
    canceled?: boolean;
    filePath?: string;
    displayPath?: string;
    error?: string;
  }>;
  shareTextFile(options: {
    defaultName: string;
    content: string;
    mimeType?: string;
  }): Promise<{
    ok: boolean;
    filePath?: string;
    error?: string;
  }>;
  openDownload(options: { url: string }): Promise<void>;
}

const JwxsImporterPlugin =
  registerPlugin<JwxsImporterPluginInterface>('JwxsImporter');

const androidDiagnosticListeners = new Set<
  (snapshot: DiagnosticSnapshot) => void
>();

declare global {
  interface Window {
    campusAPI?: {
      loadState: () => Promise<AppState | null>;
      saveState: (state: AppState) => Promise<{ ok: boolean; error?: string }>;
      openJwxsImporter: (url: string, exam?: boolean) => Promise<{ ok: boolean }>;
      onJwxsExtracted: (cb: (payload: ExtractedPayload) => void) => () => void;
      onJwxsDiagnostic: (cb: (snapshot: DiagnosticSnapshot) => void) => () => void;
      sendNotification: (payload: NotificationPayload) => Promise<void>;
      exportTextFile: (options: {
        defaultName: string;
        content: string;
        filters?: Array<{ name: string; extensions: string[] }>;
      }) => Promise<{
        ok: boolean;
        canceled?: boolean;
        filePath?: string;
        displayPath?: string;
        error?: string;
      }>;
      setMinimizeToTray: (enabled: boolean) => Promise<void>;
      getAutoLaunch: () =>
        Promise<{ supported: boolean; enabled: boolean; silent?: boolean }>;
      setAutoLaunch: (
        payload: boolean | { enabled: boolean; silent?: boolean }
      ) => Promise<{
        ok: boolean;
        enabled: boolean;
        silent?: boolean;
        error?: string;
      }>;
      getAppVersion: () => Promise<string>;
      openExternalUrl: (url: string) => Promise<{ ok: boolean; error?: string }>;
      downloadAndInstallUpdate?: (options: {
        url: string;
        urls?: string[];
        fileName?: string;
        sha256?: string;
      }) => Promise<{
        status: 'installing' | 'permission_required';
        fileName: string;
        verifiedSha256?: boolean;
        usedUrl?: string;
      }>;
      installDownloadedUpdate?: (options: {
        fileName?: string;
      }) => Promise<{ status: 'installing' | 'permission_required' }>;
      cancelUpdateDownload?: () => Promise<void>;
      onUpdateDownloadProgress?: (
        cb: (event: {
          progress: number;
          downloadedBytes: number;
          totalBytes: number;
          sourceUrl?: string;
          attempt?: number;
          totalAttempts?: number;
          stage?: 'connecting' | 'downloading' | 'verifying';
        }) => void
      ) => () => void;
      recognizeImageOcr?: (pngBase64: string) => Promise<NativeOcrResult>;
      aiChatCompletions?: (payload: {
        url: string;
        apiKey: string;
        body: Record<string, unknown>;
      }) => Promise<AiProxyResponse>;
    };
  }
}

const LOCAL_STORAGE_KEY = 'campus_flow_app_state_v1';

export function getRuntimeEnv(): RuntimeEnv {
  if (typeof window !== 'undefined' && window.campusAPI) {
    return 'electron';
  }
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    return 'capacitor-android';
  }
  return 'web';
}

export function isNativeImporterAvailable(): boolean {
  const env = getRuntimeEnv();
  return env === 'electron' || env === 'capacitor-android';
}

export async function loadAppState(): Promise<AppState | null> {
  const env = getRuntimeEnv();
  if (env === 'electron' && window.campusAPI) {
    try {
      const data = await window.campusAPI.loadState();
      if (data) return data;
    } catch {
      // Fallback to localStorage below
    }
  }
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AppState;
  } catch {
    return null;
  }
}

export async function saveAppState(state: AppState): Promise<void> {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted webviews
  }

  const env = getRuntimeEnv();
  if (env === 'electron' && window.campusAPI) {
    await window.campusAPI.saveState(state);
    await window.campusAPI.setMinimizeToTray(state.settings.minimizeToTray);
  }
}

export async function openJwxsImporter(
  url: string, exam = false
): Promise<ExtractedPayload | null> {
  const env = getRuntimeEnv();
  if (env === 'electron' && window.campusAPI) {
    await window.campusAPI.openJwxsImporter(url, exam);
    return null; // Result arrives asynchronously via onJwxsExtracted event
  }
  if (env === 'capacitor-android') {
    try {
      const res = await JwxsImporterPlugin.openImporter({ url, exam });
      if (
        res &&
        typeof res === 'object' &&
        'resultType' in res &&
        res.resultType === 'diagnostic' &&
        res.diagnostic
      ) {
        for (const listener of androidDiagnosticListeners) {
          try {
            listener(res.diagnostic);
          } catch {
            // Ignore listener errors
          }
        }
        return null;
      }
      return res as ExtractedPayload;
    } catch {
      return null;
    }
  }
  return null;
}

export function subscribeJwxsExtracted(
  cb: (payload: ExtractedPayload) => void
): () => void {
  if (typeof window !== 'undefined' && window.campusAPI?.onJwxsExtracted) {
    return window.campusAPI.onJwxsExtracted(cb);
  }
  return () => {};
}

export function subscribeJwxsDiagnostic(
  cb: (snapshot: DiagnosticSnapshot) => void
): () => void {
  if (typeof window !== 'undefined' && window.campusAPI?.onJwxsDiagnostic) {
    return window.campusAPI.onJwxsDiagnostic(cb);
  }
  androidDiagnosticListeners.add(cb);
  return () => {
    androidDiagnosticListeners.delete(cb);
  };
}

export async function sendNativeNotification(
  payload: NotificationPayload
): Promise<void> {
  const env = getRuntimeEnv();
  if (env === 'electron' && window.campusAPI) {
    await window.campusAPI.sendNotification(payload);
    return;
  }

  if (env === 'capacitor-android') {
    try {
      let perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') {
        perm = await LocalNotifications.requestPermissions();
      }
      if (perm.display !== 'granted') return;
      await ensureAndroidReminderChannel();
      await LocalNotifications.schedule({
        notifications: [
          {
            id: Math.floor(Math.random() * 100000) + 1,
            title: payload.title,
            body: payload.body,
            channelId: ANDROID_REMINDER_CHANNEL_ID,
            smallIcon: 'ic_stat_reminder',
            schedule: { at: new Date(Date.now() + 400), allowWhileIdle: true },
          },
        ],
      });
      return;
    } catch {
      // Ignore if permission denied
    }
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'granted') {
      new Notification(payload.title, { body: payload.body });
    } else if (Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        new Notification(payload.title, { body: payload.body });
      }
    }
  }
}

export async function exportTextFile(options: {
  defaultName: string;
  content: string;
  mimeType?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}): Promise<{
  ok: boolean;
  canceled?: boolean;
  filePath?: string;
  displayPath?: string;
  error?: string;
}> {
  const env = getRuntimeEnv();
  if (env === 'electron' && window.campusAPI) {
    return await window.campusAPI.exportTextFile({
      defaultName: options.defaultName,
      content: options.content,
      filters: options.filters,
    });
  }

  if (env === 'capacitor-android') {
    try {
      return await JwxsImporterPlugin.saveTextFile({
        defaultName: options.defaultName,
        content: options.content,
        mimeType: options.mimeType || 'application/json',
      });
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // Browser WebView download fallback
  const blob = new Blob([options.content], {
    type: options.mimeType || 'text/plain;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = options.defaultName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { ok: true, displayPath: options.defaultName };
}

export async function shareTextFile(options: {
  defaultName: string;
  content: string;
  mimeType?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const env = getRuntimeEnv();
  if (env === 'capacitor-android') {
    try {
      return await JwxsImporterPlugin.shareTextFile({
        defaultName: options.defaultName,
        content: options.content,
        mimeType: options.mimeType || 'application/json',
      });
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
  return await exportTextFile(options);
}

export async function openExternalUrl(
  url: string
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return { ok: false, error: '请输入以 http:// 或 https:// 开头的有效地址' };
  }
  if (getRuntimeEnv() === 'capacitor-android') {
    await JwxsImporterPlugin.openDownload({ url: trimmed });
    return { ok: true };
  }
  if (typeof window !== 'undefined' && window.campusAPI?.openExternalUrl) {
    return await window.campusAPI.openExternalUrl(trimmed);
  }
  if (typeof window !== 'undefined') {
    window.open(trimmed, '_blank', 'noopener,noreferrer');
    return { ok: true };
  }
  return { ok: false, error: '无法打开外部链接' };
}

export async function getDesktopAutoLaunch(): Promise<{
  supported: boolean;
  enabled: boolean;
  silent?: boolean;
}> {
  if (typeof window !== 'undefined' && window.campusAPI?.getAutoLaunch) {
    try {
      return await window.campusAPI.getAutoLaunch();
    } catch {
      return { supported: false, enabled: false, silent: true };
    }
  }
  return { supported: false, enabled: false, silent: true };
}

export async function setDesktopAutoLaunch(
  enabled: boolean,
  silent = true
): Promise<{
  ok: boolean;
  enabled: boolean;
  silent?: boolean;
  error?: string;
}> {
  if (typeof window !== 'undefined' && window.campusAPI?.setAutoLaunch) {
    try {
      return await window.campusAPI.setAutoLaunch({ enabled, silent });
    } catch (err) {
      return { ok: false, enabled: false, silent, error: String(err) };
    }
  }
  return {
    ok: false,
    enabled: false,
    silent,
    error: '仅 Windows / macOS 桌面客户端支持开机自启动',
  };
}

export const ANDROID_REMINDER_CHANNEL_ID = 'campus_flow_reminders_v2';

let channelEnsured = false;

async function ensureAndroidReminderChannel(): Promise<void> {
  if (channelEnsured || getRuntimeEnv() !== 'capacitor-android') return;
  try {
    await LocalNotifications.createChannel({
      id: ANDROID_REMINDER_CHANNEL_ID,
      name: '小祥工作表 准点提醒',
      description: '上课前提醒、待办事项定时通知与考试倒计时',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
    });
    channelEnsured = true;
  } catch {
    // Fallback to native channel created in MainActivity
  }
}

interface ReminderHealth {
  next: number;
  channelEnabled: boolean;
  restricted: boolean;
  unrestricted: boolean;
}

const reminderPlan = registerPlugin<{
  sync(options: { events?: { id: string; at: number; title: string; body: string }[]; test?: boolean }): Promise<{ next: number }>;
  status(): Promise<ReminderHealth>;
  settings(options: { page: 'app' | 'channel' | 'battery' }): Promise<void>;
}>('ReminderPlan');

export const openReminderSettings = (page: 'app' | 'channel' | 'battery') => reminderPlan.settings({ page });
export async function testBackgroundReminder() {
  const status = await getAndroidReminderPermissionStatus();
  if (!status.notificationsGranted || !status.channelEnabled) throw Error('请先打开通知权限和准点提醒通道');
  await reminderPlan.sync({ test: true });
}

export interface AndroidReminderPermissionStatus extends Partial<ReminderHealth> {
  notificationsGranted: boolean;
  exactAlarmState: 'granted' | 'denied' | 'prompt' | 'unknown';
}

export async function getAndroidReminderPermissionStatus(): Promise<AndroidReminderPermissionStatus> {
  if (getRuntimeEnv() !== 'capacitor-android') {
    return { notificationsGranted: true, exactAlarmState: 'granted' };
  }
  try {
    const perm = await LocalNotifications.checkPermissions();
    let exactAlarmState: 'granted' | 'denied' | 'prompt' | 'unknown' = 'unknown';
    try {
      const exact = await LocalNotifications.checkExactNotificationSetting();
      exactAlarmState =
        exact.exact_alarm === 'granted'
          ? 'granted'
          : exact.exact_alarm === 'denied'
            ? 'denied'
            : 'prompt';
    } catch {
      exactAlarmState = 'unknown';
    }
    const health = await reminderPlan.status().catch(() => ({}));
    return {
      ...health,
      notificationsGranted: perm.display === 'granted',
      exactAlarmState,
    };
  } catch {
    return { notificationsGranted: false, exactAlarmState: 'unknown' };
  }
}

export async function requestAndroidReminderPermissions(): Promise<AndroidReminderPermissionStatus> {
  if (getRuntimeEnv() !== 'capacitor-android') {
    return { notificationsGranted: true, exactAlarmState: 'granted' };
  }
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') {
      await LocalNotifications.requestPermissions();
    }
    try {
      const exact = await LocalNotifications.checkExactNotificationSetting();
      if (exact.exact_alarm !== 'granted') {
        await LocalNotifications.changeExactNotificationSetting();
      }
    } catch {
      // Exact alarm API not needed on Android < 12
    }
  } catch {
    // Ignore denied permissions
  }
  return await getAndroidReminderPermissionStatus();
}

let migrated = false;
let permissionPrompted = false;

export async function syncScheduledAndroidReminders(events: ScheduledReminderEvent[]): Promise<void> {
  if (getRuntimeEnv() !== 'capacitor-android') return;
  // Send one ordered snapshot immediately, before any asynchronous permission UI.
  await reminderPlan.sync({ events: events.map(ev => ({
    id: ev.id, title: ev.title, body: ev.body, at: ev.triggerAt.getTime(),
  })) });
  if (!migrated) {
    const pending = await LocalNotifications.getPending();
    const legacy = pending.notifications.filter(n => n.id >= 100000);
    if (legacy.length) await LocalNotifications.cancel({ notifications: legacy.map(({id}) => ({id})) });
    migrated = true;
  }
  if (!permissionPrompted && events.length && !document.hidden) {
    permissionPrompted = true;
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display.startsWith('prompt')) await LocalNotifications.requestPermissions();
  }
}

export function isNativeOcrAvailable(): boolean {
  const env = getRuntimeEnv();
  if (env === 'electron') {
    return Boolean(window.campusAPI?.recognizeImageOcr);
  }
  return env === 'capacitor-android';
}

export async function recognizeImageOcr(
  pngBase64: string
): Promise<NativeOcrResult> {
  const env = getRuntimeEnv();
  if (env === 'electron' && window.campusAPI?.recognizeImageOcr) {
    try {
      return await window.campusAPI.recognizeImageOcr(pngBase64);
    } catch (err) {
      return {
        ok: false,
        engine: 'winrt',
        lines: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
  if (env === 'capacitor-android') {
    try {
      return await JwxsImporterPlugin.recognizeImage({ imageBase64: pngBase64 });
    } catch (err) {
      return {
        ok: false,
        engine: 'mlkit',
        lines: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
  return {
    ok: false,
    engine: 'none',
    lines: [],
    error: '当前网页预览环境不支持本地离线 OCR，请在 Windows 桌面端或 Android 手机端使用',
  };
}

export async function callAiChatCompletions(options: {
  url: string;
  apiKey: string;
  body: Record<string, unknown>;
}): Promise<AiProxyResponse> {
  const env = getRuntimeEnv();
  if (env === 'electron' && window.campusAPI?.aiChatCompletions) {
    try {
      return await window.campusAPI.aiChatCompletions(options);
    } catch (err) {
      return {
        ok: false,
        status: 0,
        body: '',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
  if (env === 'capacitor-android') {
    try {
      return await JwxsImporterPlugin.aiChatCompletions(options);
    } catch (err) {
      return {
        ok: false,
        status: 0,
        body: '',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const controller =
    typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 35000) : null;
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (options.apiKey.trim()) {
      headers.Authorization = `Bearer ${options.apiKey.trim()}`;
    }
    const resp = await fetch(options.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(options.body),
      signal: controller ? controller.signal : undefined,
    });
    const text = await resp.text();
    return {
      ok: resp.ok,
      status: resp.status,
      body: text,
      error: resp.ok ? undefined : `HTTP ${resp.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      body: '',
      error:
        err instanceof Error && err.name === 'AbortError'
          ? '请求超时（35 秒）'
          : err instanceof Error
            ? err.message
            : String(err),
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function startNativeVoiceInput(
  prompt = '请说出你的备忘需求'
): Promise<VoiceInputResult> {
  if (getRuntimeEnv() === 'capacitor-android') {
    try {
      return await JwxsImporterPlugin.startVoiceInput({ prompt });
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
  return { ok: false, unsupported: true };
}
