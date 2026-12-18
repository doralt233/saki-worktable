import React, { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { AppProvider, useApp } from '@/context/AppContext';
import { UpdateProvider } from '@/context/UpdateContext';
import { Layout } from '@/components/Layout';
import { NotificationCenter } from '@/components/NotificationCenter';
import { TodayPage } from '@/pages/TodayPage';
import { TimetablePage } from '@/pages/TimetablePage';
import { MemoPage } from '@/pages/MemoPage';
import { StatsPage } from '@/pages/StatsPage';
import { SettingsPage } from '@/pages/SettingsPage';

const AppShell: React.FC = () => {
  const { activeTab, isDark } = useApp();

  useEffect(() => {
    const preventFileDropNavigation = (e: DragEvent) => {
      e.preventDefault();
    };
    window.addEventListener('dragover', preventFileDropNavigation);
    window.addEventListener('drop', preventFileDropNavigation);
    return () => {
      window.removeEventListener('dragover', preventFileDropNavigation);
      window.removeEventListener('drop', preventFileDropNavigation);
    };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    StatusBar.setStyle({
      style: isDark ? Style.Dark : Style.Light,
    }).catch(() => {});
    StatusBar.setBackgroundColor({
      color: isDark ? '#090E1A' : '#F2F7FF',
    }).catch(() => {});
  }, [isDark]);

  return (
    <UpdateProvider>
      <Layout>
        {activeTab === 'today' && <TodayPage />}
        {activeTab === 'timetable' && <TimetablePage />}
        {activeTab === 'memo' && <MemoPage />}
        {activeTab === 'stats' && <StatsPage />}
        {activeTab === 'settings' && <SettingsPage />}
        <NotificationCenter />
      </Layout>
    </UpdateProvider>
  );
};

export const App: React.FC = () => {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
};

export default App;
