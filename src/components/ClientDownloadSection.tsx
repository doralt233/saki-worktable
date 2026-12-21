import { useState } from 'react';
import { Download, ExternalLink, RefreshCw } from 'lucide-react';
import { useAppUpdater } from '@/context/UpdateContext';
import { getRuntimeEnv, openExternalUrl } from '@/services/nativeBridge';
import { APP_VERSION, GITHUB_RELEASES_URL } from '@/utils/updateChecker';

export const DOWNLOAD_URL = GITHUB_RELEASES_URL;

export function ClientDownloadSection() {
  const [failed, setFailed] = useState(false);
  const { checking, lastCheckMessage, lastCheckTone, checkForUpdatesManual } =
    useAppUpdater();

  return (
    <section className="glass-panel cv-section rounded-[28px] p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Download className="w-5 h-5 text-emerald-600 dark:text-emerald-300" />
          <h2 className="text-base font-bold">应用更新与客户端下载</h2>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-900/5 dark:bg-white/10 text-slate-600 dark:text-slate-300">
            当前版本：{APP_VERSION}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void checkForUpdatesManual()}
          disabled={checking}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-semibold bg-blue-500 text-white shadow-sm hover:bg-blue-600 disabled:opacity-60 transition-colors"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 shrink-0 ${checking ? 'animate-spin' : ''}`}
          />
          <span>{checking ? '正在检查…' : '检查更新'}</span>
        </button>
      </div>

      {lastCheckMessage && (
        <div
          role="status"
          className={`text-xs rounded-xl px-3 py-2 border ${
            lastCheckTone === 'error'
              ? 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
              : lastCheckTone === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                : 'bg-blue-500/10 border-blue-500/25 text-blue-700 dark:text-blue-300'
          }`}
        >
          {lastCheckMessage}
        </div>
      )}

      <a
        href={DOWNLOAD_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-3 rounded-2xl bg-emerald-500/10 p-4 hover:bg-emerald-500/15 transition-colors"
        onClick={async (event) => {
          if (getRuntimeEnv() === 'web') return;
          event.preventDefault();
          try {
            setFailed(!(await openExternalUrl(DOWNLOAD_URL)).ok);
          } catch {
            setFailed(true);
          }
        }}
      >
        <span className="flex-1">
          <span className="block font-semibold">前往 GitHub 发布页下载</span>
          <span className="block mt-1 text-xs text-slate-600 dark:text-slate-300">
            Windows 电脑版（.exe / 完整应用压缩包）和 Android 手机版（.apk）
          </span>
        </span>
        <ExternalLink className="h-5 w-5 shrink-0" />
      </a>
      {failed && (
        <p role="alert" className="text-xs break-all select-text">
          无法打开下载页，请复制链接到浏览器打开。{DOWNLOAD_URL}
        </p>
      )}
    </section>
  );
}
