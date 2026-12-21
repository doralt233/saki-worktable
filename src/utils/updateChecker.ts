import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { version as PACKAGE_VERSION } from '../../package.json';

export function normalizeVersion(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return /^v/i.test(trimmed) ? `v${trimmed.slice(1)}` : `v${trimmed}`;
}

export function formatDisplayVersion(raw: string): string {
  const normalized = normalizeVersion(raw);
  if (!normalized) return '';
  return normalized.replace(/^(v\d+\.\d+)\.0$/, '$1');
}

export const APP_VERSION = formatDisplayVersion(PACKAGE_VERSION) || 'v2.5.1';
export const GITHUB_REPO = 'doralt233/saki-worktable';
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`;
export const GITHUB_RAW_VERSION_URL = `https://raw.githubusercontent.com/${GITHUB_REPO}/main/version.json`;
export const GITHUB_FASTLY_CDN_VERSION_URL = `https://fastly.jsdelivr.net/gh/${GITHUB_REPO}@main/version.json`;
export const GITHUB_CDN_VERSION_URL = `https://cdn.jsdelivr.net/gh/${GITHUB_REPO}@main/version.json`;
export const GITHUB_LATEST_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

/**
 * 默认内置 GitHub Release 加速镜像前缀。
 * 远程 version.json 中的 apkMirrors / winMirrors 可随时热更新线路。
 */
export const DEFAULT_APK_MIRROR_PREFIXES = [
  'https://gh-proxy.org/',
  'https://edgeone.gh-proxy.org/',
  'https://ghproxy.vip/',
  'https://wget.la/',
] as const;

const SKIPPED_VERSION_KEY = 'saki_worktable_skipped_update_version_v1';
const LAST_AUTO_CHECK_KEY = 'saki_worktable_last_auto_update_check_v1';
const AUTO_CHECK_COOLDOWN_MS = 6 * 60 * 60 * 1000;

export interface ReleaseInfo {
  version: string;
  name: string;
  body: string;
  htmlUrl: string;
  apkUrl?: string;
  apkMirrors?: string[];
  apkSha256?: string;
  apkName?: string;
  apkSizeBytes?: number;
  winUrl?: string;
  winMirrors?: string[];
  winSha256?: string;
  winName?: string;
  winSizeBytes?: number;
  publishedAt?: string;
}

export type UpdateSource = 'fastly' | 'mirror' | 'cdn' | 'raw' | 'api';

export type UpdateCheckResult =
  | { status: 'update_available'; release: ReleaseInfo; source?: UpdateSource }
  | { status: 'up_to_date'; currentVersion: string; latestVersion: string; source?: UpdateSource }
  | { status: 'error'; message: string };

export function normalizeSha256(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(cleaned) ? cleaned : undefined;
}

function parseVersionParts(raw: string): number[] {
  const cleaned = raw.trim().replace(/^v/i, '').split(/[-+]/)[0] ?? '';
  return cleaned.split('.').map((part) => {
    const n = Number.parseInt(part, 10);
    return Number.isFinite(n) ? n : 0;
  });
}

/**
 * 语义化版本号比较：
 * 返回 1 表示 a > b，-1 表示 a < b，0 表示相等
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export function getSkippedVersion(): string | null {
  try {
    const val = localStorage.getItem(SKIPPED_VERSION_KEY);
    return val ? normalizeVersion(val) : null;
  } catch {
    return null;
  }
}

export function setSkippedVersion(version: string): void {
  try {
    localStorage.setItem(SKIPPED_VERSION_KEY, normalizeVersion(version));
  } catch {
    // ignore storage errors
  }
}

export function clearSkippedVersion(): void {
  try {
    localStorage.removeItem(SKIPPED_VERSION_KEY);
  } catch {
    // ignore storage errors
  }
}

export function isAutoCheckDue(now = Date.now()): boolean {
  try {
    const raw = localStorage.getItem(LAST_AUTO_CHECK_KEY);
    const last = raw ? Number(raw) : 0;
    if (!Number.isFinite(last) || last <= 0) return true;
    return now - last >= AUTO_CHECK_COOLDOWN_MS;
  } catch {
    return true;
  }
}

export function markAutoCheckDone(now = Date.now()): void {
  try {
    localStorage.setItem(LAST_AUTO_CHECK_KEY, String(now));
  } catch {
    // ignore storage errors
  }
}

export function shouldPromptUpdate(
  latestVersion: string,
  currentVersion: string,
  skippedVersion: string | null,
  mode: 'auto' | 'manual'
): boolean {
  if (compareVersions(latestVersion, currentVersion) <= 0) {
    return false;
  }
  if (mode === 'auto' && skippedVersion && compareVersions(latestVersion, skippedVersion) <= 0) {
    return false;
  }
  return true;
}

interface StaticManifestPayload {
  version?: string;
  name?: string;
  body?: string;
  htmlUrl?: string;
  apkUrl?: string;
  apkMirrors?: unknown;
  apkSha256?: string;
  apkName?: string;
  apkSizeBytes?: number;
  winUrl?: string;
  winMirrors?: unknown;
  winSha256?: string;
  winName?: string;
  winSizeBytes?: number;
  publishedAt?: string;
}

function parseMirrorsList(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const filtered = raw
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => /^https?:\/\//i.test(item));
  return filtered.length > 0 ? Array.from(new Set(filtered)) : undefined;
}

export function parseStaticManifest(data: unknown): ReleaseInfo | null {
  if (!data || typeof data !== 'object') return null;
  const payload = data as StaticManifestPayload;
  const rawVer = payload.version?.trim();
  if (!rawVer) return null;
  const version = formatDisplayVersion(rawVer);
  const apkMirrors = parseMirrorsList(payload.apkMirrors);
  const winMirrors = parseMirrorsList(payload.winMirrors) ?? apkMirrors;

  return {
    version,
    name: payload.name?.trim() || `小祥工作表 ${version.toUpperCase()}`,
    body: payload.body?.trim() || '本次更新包含体验优化与问题修复，请前往发布页查看详情。',
    htmlUrl: payload.htmlUrl?.trim() || `${GITHUB_RELEASES_URL}/tag/${version}`,
    apkUrl: payload.apkUrl?.trim() || undefined,
    apkMirrors,
    apkSha256: normalizeSha256(payload.apkSha256),
    apkName: payload.apkName?.trim() || undefined,
    apkSizeBytes:
      typeof payload.apkSizeBytes === 'number' && payload.apkSizeBytes > 0
        ? payload.apkSizeBytes
        : undefined,
    winUrl: payload.winUrl?.trim() || undefined,
    winMirrors,
    winSha256: normalizeSha256(payload.winSha256),
    winName: payload.winName?.trim() || undefined,
    winSizeBytes:
      typeof payload.winSizeBytes === 'number' && payload.winSizeBytes > 0
        ? payload.winSizeBytes
        : undefined,
    publishedAt: payload.publishedAt?.trim() || undefined,
  };
}

function isGithubDownloadUrl(url: string): boolean {
  return /^https:\/\/(github\.com|objects\.githubusercontent\.com|raw\.githubusercontent\.com)\//i.test(
    url
  );
}

function buildAssetCandidateUrls(
  assetUrl?: string,
  customMirrors?: string[],
  directAssetPattern: RegExp = /\.(apk|exe|zip)(\?.*)?$/i
): string[] {
  const cleanOrigin = assetUrl?.trim();
  const candidates: string[] = [];

  const pushUnique = (u: string) => {
    const trimmed = u.trim();
    if (!trimmed || !/^https?:\/\//i.test(trimmed)) return;
    if (!candidates.includes(trimmed)) {
      candidates.push(trimmed);
    }
  };

  const resolveMirrorEntry = (entry: string): string => {
    if (!cleanOrigin) return entry;
    if (directAssetPattern.test(entry) || entry.includes(cleanOrigin)) {
      return entry;
    }
    const prefix = entry.endsWith('/') ? entry : `${entry}/`;
    return `${prefix}${cleanOrigin}`;
  };

  if (customMirrors && customMirrors.length > 0) {
    for (const m of customMirrors) {
      pushUnique(resolveMirrorEntry(m));
    }
  } else if (cleanOrigin && isGithubDownloadUrl(cleanOrigin)) {
    for (const prefix of DEFAULT_APK_MIRROR_PREFIXES) {
      pushUnique(`${prefix}${cleanOrigin}`);
    }
  }

  if (cleanOrigin) {
    pushUnique(cleanOrigin);
  }

  return candidates;
}

export function buildApkCandidateUrls(apkUrl?: string, customMirrors?: string[]): string[] {
  return buildAssetCandidateUrls(apkUrl, customMirrors, /\.apk(\?.*)?$/i);
}

export function buildWinCandidateUrls(winUrl?: string, customMirrors?: string[]): string[] {
  return buildAssetCandidateUrls(winUrl, customMirrors, /\.(exe|zip)(\?.*)?$/i);
}

export function getDownloadSourceLabel(url?: string): string {
  if (!url) return '默认线路';
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === 'gh-proxy.org') return '加速线路 (gh-proxy)';
    if (host === 'edgeone.gh-proxy.org') return '加速线路 (EdgeOne)';
    if (host === 'ghproxy.vip') return '加速线路 (ghproxy.vip)';
    if (host === 'wget.la') return '加速线路 (wget.la)';
    if (host === 'github.com' || host.endsWith('.githubusercontent.com')) {
      return 'GitHub 官方直连';
    }
    return `镜像线路 (${host})`;
  } catch {
    return '默认线路';
  }
}

interface GithubAssetResponse {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface GithubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GithubAssetResponse[];
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
  headers?: Record<string, string>
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; aborted: boolean }> {
  if (isNativeAndroidUpdaterAvailable() && typeof nativeAppUpdater.fetchText === 'function') {
    try {
      const nativeRes = await nativeAppUpdater.fetchText({
        url,
        timeoutMs,
        accept: headers?.Accept ?? 'application/json, text/plain, */*',
      });
      if (nativeRes.status >= 200 && nativeRes.status < 300 && nativeRes.body) {
        try {
          return { ok: true, data: JSON.parse(nativeRes.body) };
        } catch {
          return { ok: false, status: nativeRes.status, aborted: false };
        }
      }
      const aborted = Boolean(nativeRes.error && /timeout|timed out/i.test(nativeRes.error));
      return { ok: false, status: nativeRes.status || 0, aborted };
    } catch {
      // Older Android shell without fetchText; fall back to WebView fetch
    }
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, status: res.status, aborted: false };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err) {
    const aborted = err instanceof DOMException && err.name === 'AbortError';
    return { ok: false, status: 0, aborted };
  } finally {
    window.clearTimeout(timer);
  }
}

function parseGithubRelease(data: unknown): ReleaseInfo | null {
  if (!data || typeof data !== 'object') return null;
  const payload = data as GithubReleaseResponse;
  const rawTag = payload.tag_name?.trim();
  if (!rawTag) return null;
  const latestVersion = formatDisplayVersion(rawTag);
  const assets = Array.isArray(payload.assets) ? payload.assets : [];
  const apkAsset = assets.find(
    (a) =>
      typeof a.name === 'string' &&
      a.name.toLowerCase().endsWith('.apk') &&
      a.browser_download_url
  );
  const winAsset = assets.find(
    (a) =>
      typeof a.name === 'string' &&
      a.name.toLowerCase().endsWith('.exe') &&
      a.browser_download_url
  );
  return {
    version: latestVersion,
    name: payload.name?.trim() || `小祥工作表 ${latestVersion.toUpperCase()}`,
    body: payload.body?.trim() || '本次更新包含体验优化与问题修复，请前往发布页查看详情。',
    htmlUrl: payload.html_url?.trim() || GITHUB_RELEASES_URL,
    apkUrl: apkAsset?.browser_download_url,
    apkName: apkAsset?.name,
    apkSizeBytes: apkAsset?.size,
    winUrl: winAsset?.browser_download_url,
    winName: winAsset?.name,
    winSizeBytes: winAsset?.size,
    publishedAt: payload.published_at,
  };
}

interface CandidateReleaseHit {
  release: ReleaseInfo;
  source: UpdateSource;
}

function pickHighestRelease(hits: CandidateReleaseHit[]): CandidateReleaseHit | null {
  let best: CandidateReleaseHit | null = null;
  for (const hit of hits) {
    if (!best || compareVersions(hit.release.version, best.release.version) > 0) {
      best = hit;
    }
  }
  return best;
}

async function probeStaticWave(
  sources: Array<{ url: string; source: UpdateSource }>,
  timeoutMs: number
): Promise<CandidateReleaseHit | null> {
  const results = await Promise.all(
    sources.map(async (item): Promise<CandidateReleaseHit | null> => {
      const res = await fetchJsonWithTimeout(item.url, timeoutMs);
      if (!res.ok) return null;
      const release = parseStaticManifest(res.data);
      if (!release) return null;
      return { release, source: item.source };
    })
  );
  return pickHighestRelease(
    results.filter((hit): hit is CandidateReleaseHit => hit !== null)
  );
}

/**
 * 检查最新版本（两轮并发竞速）：
 * Wave 1 并发请求低缓存 TTL 实时源（gh-proxy / EdgeOne / wget.la / [Android 原生] ghproxy.vip / raw.githubusercontent），
 * 汇总后取语义化版本号最高者，避免单个边缘节点缓存旧版 version.json 导致误报“已是最新”；
 * 仅当 Wave 1 全部失败时，Wave 2 再并发回退至 jsDelivr CDN 与 GitHub Releases REST API。
 */
export async function checkGithubUpdate(options?: {
  timeoutMs?: number;
  currentVersion?: string;
}): Promise<UpdateCheckResult> {
  const timeoutMs = options?.timeoutMs ?? 5000;
  const currentVersion = formatDisplayVersion(options?.currentVersion ?? APP_VERSION);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'error', message: '当前处于离线状态，无法连接更新服务' };
  }

  const cacheBust = `?t=${Date.now()}`;
  const isNativeAndroid = isNativeAndroidUpdaterAvailable();
  const wave1Sources: Array<{ url: string; source: UpdateSource }> = [
    { url: `https://gh-proxy.org/${GITHUB_RAW_VERSION_URL}${cacheBust}`, source: 'mirror' },
    { url: `https://edgeone.gh-proxy.org/${GITHUB_RAW_VERSION_URL}${cacheBust}`, source: 'mirror' },
    { url: `https://wget.la/${GITHUB_RAW_VERSION_URL}${cacheBust}`, source: 'mirror' },
    ...(isNativeAndroid
      ? [{ url: `https://ghproxy.vip/${GITHUB_RAW_VERSION_URL}${cacheBust}`, source: 'mirror' as const }]
      : []),
    { url: `${GITHUB_RAW_VERSION_URL}${cacheBust}`, source: 'raw' },
  ];

  const wave1Best = await probeStaticWave(wave1Sources, timeoutMs);
  if (wave1Best) {
    if (compareVersions(wave1Best.release.version, currentVersion) > 0) {
      return {
        status: 'update_available',
        release: wave1Best.release,
        source: wave1Best.source,
      };
    }
    return {
      status: 'up_to_date',
      currentVersion,
      latestVersion: wave1Best.release.version,
      source: wave1Best.source,
    };
  }

  const wave2Sources: Array<{ url: string; source: UpdateSource }> = [
    { url: `${GITHUB_FASTLY_CDN_VERSION_URL}${cacheBust}`, source: 'fastly' },
    { url: `${GITHUB_CDN_VERSION_URL}${cacheBust}`, source: 'cdn' },
  ];

  const [wave2StaticBest, apiRes] = await Promise.all([
    probeStaticWave(wave2Sources, timeoutMs),
    fetchJsonWithTimeout(GITHUB_LATEST_API_URL, timeoutMs, {
      Accept: 'application/vnd.github+json',
    }),
  ]);

  const wave2Hits: CandidateReleaseHit[] = [];
  if (wave2StaticBest) wave2Hits.push(wave2StaticBest);
  let apiHadInvalidPayload = false;
  if (apiRes.ok) {
    const apiRelease = parseGithubRelease(apiRes.data);
    if (apiRelease) {
      wave2Hits.push({ release: apiRelease, source: 'api' });
    } else {
      apiHadInvalidPayload = true;
    }
  }

  const wave2Best = pickHighestRelease(wave2Hits);
  if (wave2Best) {
    if (compareVersions(wave2Best.release.version, currentVersion) > 0) {
      return {
        status: 'update_available',
        release: wave2Best.release,
        source: wave2Best.source,
      };
    }
    return {
      status: 'up_to_date',
      currentVersion,
      latestVersion: wave2Best.release.version,
      source: wave2Best.source,
    };
  }

  if (apiHadInvalidPayload) {
    return { status: 'error', message: '未读取到有效的版本信息' };
  }
  if (!apiRes.ok && (apiRes.status === 403 || apiRes.status === 429)) {
    return {
      status: 'error',
      message: '当前出口网络访问 GitHub 受限，请稍后再试或直接打开发布页',
    };
  }
  if (!apiRes.ok && apiRes.aborted) {
    return { status: 'error', message: '连接更新源超时，请稍后再试或直接打开发布页' };
  }
  return { status: 'error', message: '无法连接更新源，请检查网络或直接打开 GitHub 发布页' };
}

export interface UpdateDownloadProgress {
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  sourceUrl?: string;
  attempt?: number;
  totalAttempts?: number;
  stage?: 'connecting' | 'downloading' | 'verifying';
}

export interface UpdateDownloadResult {
  status: 'installing' | 'permission_required';
  fileName: string;
  verifiedSha256?: boolean;
  usedUrl?: string;
}

interface AppUpdaterPluginInterface {
  fetchText?(options: {
    url: string;
    timeoutMs?: number;
    accept?: string;
  }): Promise<{ status: number; body: string; error?: string }>;
  downloadAndInstall(options: {
    url: string;
    urls?: string[];
    fileName?: string;
    sha256?: string;
  }): Promise<UpdateDownloadResult>;
  installDownloaded(options: {
    fileName?: string;
  }): Promise<{ status: 'installing' | 'permission_required' }>;
  cancelDownload(): Promise<void>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (event: UpdateDownloadProgress) => void
  ): Promise<PluginListenerHandle>;
}

const nativeAppUpdater = registerPlugin<AppUpdaterPluginInterface>('AppUpdater');

export function isNativeAndroidUpdaterAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function downloadAndInstallApk(
  url: string,
  fileName?: string,
  options?: { urls?: string[]; sha256?: string }
): Promise<UpdateDownloadResult> {
  const urls = options?.urls && options.urls.length > 0 ? options.urls : [url];
  return nativeAppUpdater.downloadAndInstall({
    url: urls[0] ?? url,
    urls,
    fileName,
    sha256: normalizeSha256(options?.sha256),
  });
}

export function installDownloadedApk(fileName?: string) {
  return nativeAppUpdater.installDownloaded({ fileName });
}

export function cancelApkDownload() {
  return nativeAppUpdater.cancelDownload();
}

export function addApkDownloadProgressListener(
  listener: (event: UpdateDownloadProgress) => void
): Promise<PluginListenerHandle> {
  return nativeAppUpdater.addListener('downloadProgress', listener);
}

export function isNativeDesktopUpdaterAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.campusAPI?.downloadAndInstallUpdate)
  );
}

export function downloadAndInstallDesktop(
  url: string,
  fileName?: string,
  options?: { urls?: string[]; sha256?: string }
): Promise<UpdateDownloadResult> {
  const urls = options?.urls && options.urls.length > 0 ? options.urls : [url];
  if (!window.campusAPI?.downloadAndInstallUpdate) {
    return Promise.reject(new Error('当前桌面端版本不支持应用内下载更新'));
  }
  return window.campusAPI.downloadAndInstallUpdate({
    url: urls[0] ?? url,
    urls,
    fileName,
    sha256: normalizeSha256(options?.sha256),
  });
}

export function installDownloadedDesktop(fileName?: string) {
  if (!window.campusAPI?.installDownloadedUpdate) {
    return Promise.reject(new Error('当前桌面端版本不支持直接调起安装包'));
  }
  return window.campusAPI.installDownloadedUpdate({ fileName });
}

export function cancelDesktopDownload() {
  if (!window.campusAPI?.cancelUpdateDownload) {
    return Promise.resolve();
  }
  return window.campusAPI.cancelUpdateDownload();
}

export function addDesktopDownloadProgressListener(
  listener: (event: UpdateDownloadProgress) => void
): () => void {
  if (typeof window !== 'undefined' && window.campusAPI?.onUpdateDownloadProgress) {
    return window.campusAPI.onUpdateDownloadProgress(listener);
  }
  return () => {};
}
