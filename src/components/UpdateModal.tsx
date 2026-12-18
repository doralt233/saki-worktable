import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { GlassDialog } from '@/components/GlassDialog';
import { getRuntimeEnv, openExternalUrl } from '@/services/nativeBridge';
import {
  APP_VERSION,
  addApkDownloadProgressListener,
  addDesktopDownloadProgressListener,
  buildApkCandidateUrls,
  buildWinCandidateUrls,
  cancelApkDownload,
  cancelDesktopDownload,
  downloadAndInstallApk,
  downloadAndInstallDesktop,
  getDownloadSourceLabel,
  installDownloadedApk,
  installDownloadedDesktop,
  isNativeAndroidUpdaterAvailable,
  isNativeDesktopUpdaterAvailable,
  type ReleaseInfo,
  type UpdateDownloadProgress,
} from '@/utils/updateChecker';

interface UpdateModalProps {
  release: ReleaseInfo | null;
  wasPreviouslySkipped?: boolean;
  onSkipVersion: (version: string) => void;
  onDismiss: () => void;
}

type DownloadPhase =
  | 'idle'
  | 'downloading'
  | 'permission_required'
  | 'ready'
  | 'error';

function formatDate(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatSize(bytes?: number): string | null {
  if (!bytes || bytes <= 0) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function cleanMarkdownLines(body: string): string[] {
  return body
    .split(/\r?\n/)
    .map((line) =>
      line.replace(/^#{1,4}\s*/, '').replace(/\*\*(.*?)\*\*/g, '$1').trim()
    )
    .filter(Boolean);
}

export function UpdateModal({
  release,
  wasPreviouslySkipped = false,
  onSkipVersion,
  onDismiss,
}: UpdateModalProps) {
  const [phase, setPhase] = useState<DownloadPhase>('idle');
  const [progress, setProgress] = useState<UpdateDownloadProgress>({
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
  });
  const [downloadedFileName, setDownloadedFileName] = useState<string | null>(
    null
  );
  const [verifiedSha256, setVerifiedSha256] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const env = getRuntimeEnv();
  const isAndroidNative = isNativeAndroidUpdaterAvailable();
  const isDesktopNative = isNativeDesktopUpdaterAvailable();

  useEffect(() => {
    setPhase('idle');
    setProgress({ progress: 0, downloadedBytes: 0, totalBytes: 0 });
    setDownloadedFileName(null);
    setVerifiedSha256(false);
    setErrorMsg(null);
  }, [release?.version]);

  useEffect(() => {
    if (!release) return;
    if (isAndroidNative) {
      let active = true;
      let removeHandle: (() => Promise<void>) | null = null;
      void addApkDownloadProgressListener((evt) => {
        if (!active) return;
        setProgress(evt);
      }).then((handle) => {
        if (!active) {
          void handle.remove();
        } else {
          removeHandle = () => handle.remove();
        }
      });
      return () => {
        active = false;
        if (removeHandle) void removeHandle();
      };
    }

    if (isDesktopNative) {
      return addDesktopDownloadProgressListener((evt) => {
        setProgress(evt);
      });
    }
  }, [release, isAndroidNative, isDesktopNative]);

  if (!release) return null;

  const isDesktopEnv = env === 'electron';
  const rawPackageUrl = isDesktopEnv ? release.winUrl : release.apkUrl;
  const rawMirrors = isDesktopEnv ? release.winMirrors : release.apkMirrors;
  const expectedSha256 = isDesktopEnv ? release.winSha256 : release.apkSha256;
  const packageSizeBytes = isDesktopEnv
    ? release.winSizeBytes
    : release.apkSizeBytes;
  const targetFileName = isDesktopEnv
    ? release.winName ||
      `小祥工作表-Setup-${release.version.toUpperCase()}.exe`
    : release.apkName || `SakiWorktable-${release.version.toUpperCase()}.apk`;

  const candidateUrls = isDesktopEnv
    ? buildWinCandidateUrls(rawPackageUrl, rawMirrors)
    : buildApkCandidateUrls(rawPackageUrl, rawMirrors);
  const primaryDownloadUrl = candidateUrls[0] || rawPackageUrl;

  const dateText = formatDate(release.publishedAt);
  const sizeText = formatSize(packageSizeBytes);
  const lines = cleanMarkdownLines(release.body);

  const handleClose = () => {
    if (phase === 'downloading') {
      if (isAndroidNative) {
        void cancelApkDownload();
      } else if (isDesktopNative) {
        void cancelDesktopDownload();
      }
    }
    onDismiss();
  };

  const handleDirectDownload = async () => {
    if (!primaryDownloadUrl || candidateUrls.length === 0) return;

    if (!isAndroidNative && !isDesktopNative) {
      const a = document.createElement('a');
      a.href = primaryDownloadUrl;
      a.download = targetFileName;
      a.rel = 'noopener noreferrer';
      a.target = '_blank';
      a.click();
      return;
    }

    setPhase('downloading');
    setErrorMsg(null);
    setVerifiedSha256(false);
    setProgress({
      progress: 0,
      downloadedBytes: 0,
      totalBytes: packageSizeBytes ?? 0,
      sourceUrl: candidateUrls[0],
      attempt: 1,
      totalAttempts: candidateUrls.length,
      stage: 'connecting',
    });

    try {
      const res = isDesktopNative
        ? await downloadAndInstallDesktop(primaryDownloadUrl, targetFileName, {
            urls: candidateUrls,
            sha256: expectedSha256,
          })
        : await downloadAndInstallApk(primaryDownloadUrl, targetFileName, {
            urls: candidateUrls,
            sha256: expectedSha256,
          });
      setDownloadedFileName(res.fileName || targetFileName);
      setVerifiedSha256(Boolean(res.verifiedSha256));
      if (res.status === 'permission_required') {
        setPhase('permission_required');
      } else {
        setPhase('ready');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (msg.toLowerCase().includes('cancel')) {
        setPhase('idle');
        return;
      }
      setPhase('error');
      setErrorMsg(msg || '应用内下载失败，请检查网络后重试或改用浏览器下载');
    }
  };

  const handleInstallAgain = async () => {
    setErrorMsg(null);
    try {
      const res = isDesktopNative
        ? await installDownloadedDesktop(downloadedFileName || targetFileName)
        : await installDownloadedApk(downloadedFileName || targetFileName);
      if (res.status === 'permission_required') {
        setPhase('permission_required');
      } else {
        setPhase('ready');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      setPhase('error');
      setErrorMsg(msg || '无法调起安装程序，请重试下载');
    }
  };

  const handleCancelDownload = () => {
    if (isAndroidNative) {
      void cancelApkDownload();
    } else if (isDesktopNative) {
      void cancelDesktopDownload();
    }
    setPhase('idle');
  };

  const handleOpenInBrowser = async (targetUrl: string) => {
    const res = await openExternalUrl(targetUrl);
    if (!res.ok) {
      setErrorMsg(res.error || '无法打开系统浏览器，请手动复制链接前往下载');
    } else {
      handleClose();
    }
  };

  const downloadedMb = formatSize(progress.downloadedBytes);
  const totalMb = formatSize(progress.totalBytes || packageSizeBytes);
  const pctNum = progress.progress >= 0 ? Math.min(100, progress.progress) : null;
  const sourceLabel = getDownloadSourceLabel(progress.sourceUrl);
  const stageText =
    progress.stage === 'verifying'
      ? '正在校验安装包完整性 (SHA-256)…'
      : progress.stage === 'connecting'
        ? '正在连接下载线路…'
        : isDesktopEnv
          ? '正在应用内下载新版安装程序…'
          : '正在应用内下载新版 APK…';

  const footerContent = (
    <div className="space-y-2.5">
      {phase === 'downloading' ? (
        <div className="rounded-2xl p-3 bg-white/60 dark:bg-white/5 border border-blue-500/35 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium">
            <span className="inline-flex items-center gap-1.5 min-w-0 text-blue-700 dark:text-blue-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span className="truncate">{stageText}</span>
            </span>
            <span className="font-semibold shrink-0 ml-2 tabular-nums">
              {pctNum !== null ? `${pctNum}%` : downloadedMb || '连接中'}
            </span>
          </div>

          {progress.sourceUrl && (
            <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
              <span className="truncate">{sourceLabel}</span>
              {progress.attempt &&
                progress.totalAttempts &&
                progress.totalAttempts > 1 && (
                  <span className="shrink-0 ml-2 tabular-nums">
                    线路 {progress.attempt}/{progress.totalAttempts}
                  </span>
                )}
            </div>
          )}

          <div className="h-2 rounded-full overflow-hidden bg-slate-900/10 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-blue-500 transition-all duration-200"
              style={{ width: `${pctNum !== null ? pctNum : 25}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">
              {downloadedMb ? `已下载 ${downloadedMb}` : '正在建立连接'}
              {totalMb ? ` / ${totalMb}` : ''}
            </span>
            <button
              type="button"
              onClick={handleCancelDownload}
              className="font-medium text-rose-600 dark:text-rose-400 hover:underline"
            >
              取消下载
            </button>
          </div>
        </div>
      ) : phase === 'permission_required' ? (
        <div className="space-y-2">
          <div className="rounded-2xl p-3 text-xs space-y-1 bg-emerald-500/12 border border-emerald-500/30">
            <div className="font-semibold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                安装包已下载完成{verifiedSha256 ? '（已通过 SHA-256 校验）' : ''}
              </span>
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              请在系统设置中开启「允许安装未知应用」，返回后点击下方按钮即可直接安装。
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleInstallAgain()}
            className="w-full h-11 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 bg-emerald-600 text-white shadow-md shadow-emerald-600/25"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>已开启权限，立即安装</span>
          </button>
        </div>
      ) : phase === 'ready' ? (
        <div className="space-y-2">
          <div className="rounded-2xl p-3 text-xs flex items-center gap-2 bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              安装包已下载完成{verifiedSha256 ? '（SHA-256 校验通过）' : ''}并调起
              {isDesktopEnv ? '安装向导' : '系统安装界面'}。
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleInstallAgain()}
            className="w-full h-11 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 bg-emerald-600 text-white shadow-md shadow-emerald-600/25"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{isDesktopEnv ? '重新启动安装程序' : '重新调起安装'}</span>
          </button>
        </div>
      ) : (
        <>
          {phase === 'error' && errorMsg && (
            <div className="rounded-2xl p-2.5 text-xs flex items-start gap-2 bg-rose-500/12 border border-rose-500/25 text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{errorMsg}</span>
            </div>
          )}

          {rawPackageUrl ? (
            <button
              type="button"
              onClick={() => void handleDirectDownload()}
              className="w-full h-11 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 bg-blue-500 hover:bg-blue-600 text-white shadow-md shadow-blue-500/25 transition-colors"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>
                {phase === 'error'
                  ? '重试应用内下载'
                  : isDesktopEnv
                    ? `下载新版安装程序${sizeText ? ` (${sizeText})` : ''}`
                    : `下载新版 APK${sizeText ? ` (${sizeText})` : ''}`}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleOpenInBrowser(release.htmlUrl)}
              className="w-full h-11 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 bg-blue-500 hover:bg-blue-600 text-white shadow-md shadow-blue-500/25 transition-colors"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>前往 GitHub 发布页更新</span>
            </button>
          )}

          {primaryDownloadUrl && phase === 'error' && (
            <button
              type="button"
              onClick={() => void handleOpenInBrowser(primaryDownloadUrl)}
              className="w-full h-9 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 glass-pill text-blue-700 dark:text-blue-300"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span>改用系统浏览器下载</span>
            </button>
          )}
        </>
      )}

      {phase !== 'downloading' && (
        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => onSkipVersion(release.version)}
            className="h-9 rounded-xl text-xs font-medium glass-pill text-slate-600 dark:text-slate-300"
          >
            跳过此版本
          </button>
          <button
            type="button"
            onClick={handleClose}
            className="h-9 rounded-xl text-xs font-medium glass-pill text-slate-800 dark:text-slate-100"
          >
            稍后再说
          </button>
        </div>
      )}
    </div>
  );

  return (
    <GlassDialog
      open={Boolean(release)}
      onClose={handleClose}
      title="发现新版本"
      subtitle="支持多镜像加速自动切换与 SHA-256 完整性校验"
      maxWidthClass="w-[min(95vw,480px)]"
      preventEscapeClose={phase === 'downloading'}
      footer={footerContent}
    >
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-900/5 dark:bg-white/10 text-slate-700 dark:text-slate-300">
            <Sparkles className="w-3.5 h-3.5 text-blue-500" />
            {APP_VERSION}
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-500/15 text-blue-700 dark:text-blue-300">
            {release.version}
          </span>
          {dateText && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              · {dateText}
            </span>
          )}
          {wasPreviouslySkipped && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300">
              此前已跳过
            </span>
          )}
        </div>

        <div className="rounded-2xl p-3.5 bg-white/50 dark:bg-white/5 border border-slate-900/5 dark:border-white/10 space-y-2 max-h-56 overflow-y-auto overscroll-contain">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {release.name}
          </div>
          <div className="space-y-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {lines.map((line, i) => (
              <p key={i} className="whitespace-pre-line">
                {line}
              </p>
            ))}
          </div>
        </div>

        {expectedSha256 && (
          <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>已配置 SHA-256 签名指纹，下载后自动校验包体完整性</span>
          </div>
        )}
      </div>
    </GlassDialog>
  );
}
