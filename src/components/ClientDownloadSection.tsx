import { useState } from 'react';
import { Download, ExternalLink } from 'lucide-react';
import { getRuntimeEnv, openExternalUrl } from '@/services/nativeBridge';

export const DOWNLOAD_URL = 'https://github.com/doralt233/xiaoxiang-worktable/releases';

export function ClientDownloadSection() {
  const [failed, setFailed] = useState(false);
  return (
    <section className="glass-panel rounded-[28px] p-5 space-y-3">
      <h2 className="text-base font-bold flex items-center gap-2">
        <Download className="w-5 h-5 text-emerald-600 dark:text-emerald-300" />
        客户端下载
      </h2>
      <a href={DOWNLOAD_URL} target="_blank" rel="noopener noreferrer"
        className="flex items-center gap-3 rounded-2xl bg-emerald-500/10 p-4 hover:bg-emerald-500/15"
        onClick={async event => {
          if (getRuntimeEnv() === 'web') return;
          event.preventDefault();
          try {
            setFailed(!(await openExternalUrl(DOWNLOAD_URL)).ok);
          } catch {
            setFailed(true);
          }
        }}>
        <span className="flex-1">
          <span className="block font-semibold">前往 GitHub 发布页下载</span>
          <span className="block mt-1 text-xs text-slate-600 dark:text-slate-300">
            Windows 电脑版（.exe）、Android 手机版（.apk）与完整源码压缩包
          </span>
        </span>
        <ExternalLink className="h-5 w-5 shrink-0" />
      </a>
      {failed && <p role="alert" className="text-xs break-all select-text">
        无法打开下载页，请复制链接到浏览器打开。{DOWNLOAD_URL}
      </p>}
    </section>
  );
}
