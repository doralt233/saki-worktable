import React, { useMemo } from 'react';
import {
  Award,
  CalendarDays,
  CheckSquare,
  Flame,
  Moon,
  Music,
  Settings,
  Square,
  Sun,
} from 'lucide-react';
import { useApp, type NavTab } from '@/context/AppContext';
import { calculateStreakDays } from '@/utils/celebration';
import { MiniPianoBar } from '@/components/SakikoMotifs';
import { stopHaruhikage, useHaruhikagePlaying } from '@/utils/haruhikagePlayer';

const MobileHaruhikagePill: React.FC<{ activeTab: NavTab }> = ({ activeTab }) => {
  const isHaruhikagePlaying = useHaruhikagePlaying();
  if (!isHaruhikagePlaying || activeTab === 'stats') return null;
  return (
    <div className="md:hidden fixed right-3 bottom-[calc(5.1rem+env(safe-area-inset-bottom))] z-40">
      <button
        type="button"
        onClick={stopHaruhikage}
        aria-label="停止《春日影》演奏"
        className="glass-panel mobile-bottom-nav rounded-full px-3 py-1.5 flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300 border border-sky-500/35 shadow-lg"
      >
        <Music className="w-3.5 h-3.5 animate-pulse" />
        <span>春日影演奏中</span>
        <span className="inline-flex items-center gap-0.5 ml-0.5 px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300">
          <Square className="w-2.5 h-2.5 fill-current" />
          停止
        </span>
      </button>
    </div>
  );
};

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'today', label: '今日专注', shortLabel: '今日', icon: Sun },
  { id: 'timetable', label: '我的课表', shortLabel: '课表', icon: CalendarDays },
  { id: 'memo', label: '智能备忘', shortLabel: '备忘', icon: CheckSquare },
  { id: 'stats', label: '成就复盘', shortLabel: '成就', icon: Award },
  { id: 'settings', label: '设置同步', shortLabel: '设置', icon: Settings },
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activeTab,
    setActiveTab,
    state,
    timetables,
    activeTimetable,
    switchTimetable,
    isDark,
    updateSettings,
  } = useApp();
  const streak = useMemo(
    () => calculateStreakDays(state.dailyStats),
    [state.dailyStats]
  );
  const pendingCount = useMemo(
    () => state.tasks.filter((t) => !t.completed).length,
    [state.tasks]
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row relative">
      <div className="ambient-mesh" aria-hidden="true" />

      {/* Desktop Glass Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-64 lg:w-72 shrink-0 p-4 pr-2 sticky top-0 h-screen">
        <div className="glass-panel rounded-[28px] flex flex-col h-full p-4">
          {/* Brand */}
          <div className="flex items-center gap-3 px-2 pt-1 pb-5">
            <img
              src="./app-icon.png"
              alt="小祥工作表"
              className="w-11 h-11 object-contain drop-shadow-sm shrink-0"
            />
            <div>
              <div className="font-bold text-[1.0625rem] tracking-tight">
                小祥工作表
              </div>
              <div className="text-xs font-medium text-sky-800/90 dark:text-sky-300/85">
                月光奏鸣 · 课表与备忘
              </div>
            </div>
          </div>

          {/* Navigation */}
          <nav className="flex-1 space-y-1.5" aria-label="主导航">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-[0.9375rem] font-medium transition-all duration-200 ${
                    active
                      ? 'bg-blue-500 text-white shadow-md shadow-blue-500/25'
                      : 'text-slate-800 dark:text-slate-200 hover:bg-white/75 dark:hover:bg-white/10'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-[18px] h-[18px]" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'memo' && pendingCount > 0 && (
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                        active
                          ? 'bg-white/25 text-white'
                          : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                      }`}
                    >
                      {pendingCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Bottom Gamification + Sakiko Mini Piano Card */}
          <div className="mt-4 p-3.5 rounded-2xl bg-gradient-to-br from-sky-500/14 via-indigo-500/10 to-amber-500/10 border border-slate-300/50 dark:border-white/10">
            <div className="flex items-center justify-between">
              <span className="text-[0.8125rem] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-amber-500" />
                连续推进 {streak} 天
              </span>
              <span className="text-[0.8125rem] font-bold text-sky-700 dark:text-sky-300">
                {state.totalXp} XP
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full rounded-full bg-slate-900/10 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-400 via-blue-500 to-indigo-500 transition-all duration-500"
                style={{ width: `${Math.min(100, (state.totalXp % 100) || 12)}%` }}
              />
            </div>
            <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 truncate">
              {state.semester.name}
            </div>
            {timetables.length > 1 ? (
              <select
                value={activeTimetable.id}
                onChange={(e) => switchTimetable(e.target.value)}
                aria-label="快捷切换课表"
                className="mt-1.5 w-full glass-input rounded-xl px-2.5 py-1 text-xs font-medium"
              >
                {timetables.map((tt) => (
                  <option
                    key={tt.id}
                    value={tt.id}
                    className="bg-white dark:bg-slate-900"
                  >
                    课表：{tt.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="mt-0.5 text-xs font-medium text-sky-700 dark:text-sky-300 truncate">
                当前课表：{activeTimetable.name}
              </div>
            )}
            <MiniPianoBar />
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 px-2 sm:px-3 pt-safe pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:p-5 md:pl-3 md:pb-6">
        {/* Mobile Compact Brand Header (hidden on Timetable tab to maximize single-screen grid space) */}
        {activeTab !== 'timetable' && (
          <div className="md:hidden glass-panel rounded-[22px] px-3.5 py-2.5 mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="./app-icon.png"
              alt="小祥工作表"
              className="w-9 h-9 object-contain shrink-0"
            />
            <div className="min-w-0">
              <div className="text-[0.9375rem] font-bold tracking-tight truncate">
                小祥工作表
              </div>
              <div className="text-xs text-sky-800/85 dark:text-sky-300/85 truncate">
                {activeTimetable.name} · {state.semester.name}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full glass-pill text-xs font-semibold text-amber-700 dark:text-amber-300">
              <Flame className="w-3.5 h-3.5" />
              {streak}天
            </span>
            <button
              type="button"
              onClick={() =>
                updateSettings({ theme: isDark ? 'light' : 'dark' })
              }
              aria-label="切换深浅色主题"
              className="w-9 h-9 rounded-full glass-pill flex items-center justify-center text-slate-700 dark:text-sky-300"
            >
              {isDark ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
          </div>
          </div>
        )}

        <div className="max-w-7xl mx-auto">{children}</div>
      </main>

      {/* Mobile Persistent Playback Indicator */}
      <MobileHaruhikagePill activeTab={activeTab} />

      {/* Mobile Floating Glass Bottom Tab Bar */}
      <nav
        aria-label="移动端底部导航"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 px-3 pb-safe pointer-events-none"
      >
        <div className="glass-panel mobile-bottom-nav rounded-[26px] px-2 py-1.5 flex items-center justify-around pointer-events-auto shadow-xl">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative min-h-[48px] min-w-[58px] flex flex-col items-center justify-center gap-0.5 rounded-2xl px-2.5 py-1 transition-all ${
                  active
                    ? 'bg-blue-500/15 text-blue-700 dark:text-blue-400 font-semibold'
                    : 'text-slate-700 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[0.6875rem] font-medium leading-tight">
                  {item.shortLabel}
                </span>
                {item.id === 'memo' && pendingCount > 0 && (
                  <span className="absolute top-1 right-2 w-2 h-2 rounded-full bg-rose-500" />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
