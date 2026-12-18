import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { UpdateModal } from '@/components/UpdateModal';
import {
  APP_VERSION,
  checkGithubUpdate,
  compareVersions,
  getSkippedVersion,
  markAutoCheckDone,
  setSkippedVersion,
  shouldPromptUpdate,
  type ReleaseInfo,
} from '@/utils/updateChecker';

interface UpdateContextValue {
  checking: boolean;
  lastCheckMessage: string;
  lastCheckTone: 'idle' | 'success' | 'error' | 'info';
  checkForUpdatesManual: () => Promise<void>;
}

const UpdateContext = createContext<UpdateContextValue | null>(null);

export const UpdateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { showToast } = useApp();
  const [checking, setChecking] = useState(false);
  const [activeRelease, setActiveRelease] = useState<ReleaseInfo | null>(null);
  const [wasPreviouslySkipped, setWasPreviouslySkipped] = useState(false);
  const [lastCheckMessage, setLastCheckMessage] = useState('');
  const [lastCheckTone, setLastCheckTone] = useState<'idle' | 'success' | 'error' | 'info'>('idle');
  const autoCheckedRef = useRef(false);

  useEffect(() => {
    if (autoCheckedRef.current) return;
    autoCheckedRef.current = true;

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const result = await checkGithubUpdate();
          markAutoCheckDone();
          if (
            result.status === 'update_available' &&
            shouldPromptUpdate(
              result.release.version,
              APP_VERSION,
              getSkippedVersion(),
              'auto'
            )
          ) {
            setWasPreviouslySkipped(false);
            setActiveRelease(result.release);
          }
        } catch {
          // Silent failure on cold-start auto check
        }
      })();
    }, 1500);

    return () => window.clearTimeout(timer);
  }, []);

  const checkForUpdatesManual = useCallback(async () => {
    if (checking) return;
    setChecking(true);
    setLastCheckTone('info');
    setLastCheckMessage('正在检查更新…');
    try {
      const result = await checkGithubUpdate();
      if (result.status === 'up_to_date') {
        const msg = `当前已是最新版本（${result.currentVersion}）`;
        setLastCheckTone('success');
        setLastCheckMessage(msg);
        showToast({ message: msg });
        return;
      }
      if (result.status === 'error') {
        setLastCheckTone('error');
        setLastCheckMessage(result.message);
        showToast({ message: result.message });
        return;
      }

      const skipped = getSkippedVersion();
      const previouslySkipped = Boolean(
        skipped && compareVersions(result.release.version, skipped) <= 0
      );
      setWasPreviouslySkipped(previouslySkipped);
      setActiveRelease(result.release);
      setLastCheckTone('info');
      setLastCheckMessage(`发现新版本 ${result.release.version}`);
    } finally {
      setChecking(false);
    }
  }, [checking, showToast]);

  const handleSkipVersion = useCallback(
    (version: string) => {
      setSkippedVersion(version);
      setActiveRelease(null);
      showToast({ message: `已跳过 ${version}，后续更高版本发布时会自动提醒` });
    },
    [showToast]
  );

  const handleDismiss = useCallback(() => {
    setActiveRelease(null);
  }, []);

  return (
    <UpdateContext.Provider
      value={{
        checking,
        lastCheckMessage,
        lastCheckTone,
        checkForUpdatesManual,
      }}
    >
      {children}
      <UpdateModal
        release={activeRelease}
        wasPreviouslySkipped={wasPreviouslySkipped}
        onSkipVersion={handleSkipVersion}
        onDismiss={handleDismiss}
      />
    </UpdateContext.Provider>
  );
};

export function useAppUpdater(): UpdateContextValue {
  const ctx = useContext(UpdateContext);
  if (!ctx) {
    throw new Error('useAppUpdater must be used inside UpdateProvider');
  }
  return ctx;
}
