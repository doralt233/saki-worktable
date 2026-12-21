import React, { useMemo } from 'react';
import {
  Award,
  CalendarCheck,
  CheckCircle2,
  Flame,
  GraduationCap,
  Sparkles,
  Target,
  Trophy,
  Zap,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { calculateStreakDays } from '@/utils/celebration';
import { hasSampleData, isSampleTask } from '@/utils/sampleFilter';
import { formatYMD } from '@/utils/scheduleResolver';
import { MiniPianoBar, MoonlightCrest } from '@/components/SakikoMotifs';

function renderBadgeIcon(icon: string, unlocked: boolean) {
  const cls = `w-5 h-5 ${unlocked ? 'text-white' : 'text-slate-400'}`;
  switch (icon) {
    case 'zap':
      return <Zap className={cls} />;
    case 'target':
      return <Target className={cls} />;
    case 'flame':
      return <Flame className={cls} />;
    case 'trophy':
      return <Trophy className={cls} />;
    case 'calendar':
      return <CalendarCheck className={cls} />;
    case 'graduation':
      return <GraduationCap className={cls} />;
    case 'award':
      return <Award className={cls} />;
    default:
      return <Sparkles className={cls} />;
  }
}

export const StatsPage: React.FC = () => {
  const { state } = useApp();
  const streak = calculateStreakDays(state.dailyStats);
  const completedTasks = useMemo(
    () =>
      state.tasks
        .filter((t) => t.completed && !isSampleTask(t))
        .sort((a, b) =>
          (b.completedAt || '').localeCompare(a.completedAt || '')
        ),
    [state.tasks]
  );
  const containsSampleData = useMemo(() => hasSampleData(state), [state]);

  // Build 14-week (98 days) contribution heatmap
  const heatmapWeeks = useMemo(() => {
    const today = new Date();
    const totalDays = 98;
    const cells: Array<{ date: string; count: number }> = [];
    for (let i = totalDays - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = formatYMD(d);
      cells.push({
        date: key,
        count: state.dailyStats[key]?.completedCount ?? 0,
      });
    }
    const cols: Array<Array<{ date: string; count: number }>> = [];
    for (let i = 0; i < cells.length; i += 7) {
      cols.push(cells.slice(i, i + 7));
    }
    return cols;
  }, [state.dailyStats]);

  const unlockedCount = state.achievements.filter((a) => a.unlockedAt).length;

  return (
    <div className="space-y-5">
      {containsSampleData && (
        <div className="glass-panel rounded-[22px] px-4 py-3 text-xs sm:text-[0.8125rem] text-sky-900 dark:text-sky-200 bg-sky-500/10 border border-sky-500/25">
          当前包含示例数据，示例课程、考试与待办不会计入成就进度、经验值与打卡统计。
        </div>
      )}

      {/* Mobile Haruhikage Piano Bar */}
      <div className="md:hidden glass-panel rounded-[24px] p-3.5">
        <MiniPianoBar compact />
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glass-panel rounded-[24px] p-4">
          <div className="text-[0.8125rem] font-medium text-slate-600 dark:text-slate-400">
            连续学习打卡
          </div>
          <div className="text-2xl font-bold mt-1 flex items-center gap-2">
            <span>{streak} 天</span>
            <Flame className="w-5 h-5 text-orange-500" />
          </div>
        </div>
        <div className="glass-panel rounded-[24px] p-4">
          <div className="text-[0.8125rem] font-medium text-slate-600 dark:text-slate-400">
            累计完成任务
          </div>
          <div className="text-2xl font-bold mt-1 flex items-center gap-2">
            <span>{completedTasks.length} 项</span>
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
          </div>
        </div>
        <div className="glass-panel rounded-[24px] p-4">
          <div className="text-[0.8125rem] font-medium text-slate-600 dark:text-slate-400">
            累计经验值
          </div>
          <div className="text-2xl font-bold mt-1 text-blue-600 dark:text-blue-400">
            {state.totalXp} XP
          </div>
        </div>
        <div className="glass-panel rounded-[24px] p-4">
          <div className="text-[0.8125rem] font-medium text-slate-600 dark:text-slate-400">
            已解锁成就
          </div>
          <div className="text-2xl font-bold mt-1 text-amber-500">
            {unlockedCount} / {state.achievements.length}
          </div>
        </div>
      </div>

      {/* Heatmap */}
      <section className="glass-panel rounded-[28px] p-5 relative overflow-hidden">
        <MoonlightCrest className="w-36 h-24 absolute right-3 top-1 text-sky-500 dark:text-sky-300 opacity-50" />
        <div className="flex items-center justify-between mb-3 relative z-10">
          <div>
            <h2 className="text-base font-bold">学习完成热力图（近 14 周）</h2>
            <p className="text-[0.8125rem] text-slate-600 dark:text-slate-400">
              每一次勾选都会点亮当天的月光方格，见证你的日常积累
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
            <span>少</span>
            <span className="w-3 h-3 rounded bg-slate-900/8 dark:bg-white/10" />
            <span className="w-3 h-3 rounded bg-sky-200/90" />
            <span className="w-3 h-3 rounded bg-sky-400" />
            <span className="w-3 h-3 rounded bg-indigo-600" />
            <span>多</span>
          </div>
        </div>

        <div className="overflow-x-auto pb-1 relative z-10">
          <div className="inline-flex gap-1.5">
            {heatmapWeeks.map((weekCol, wIdx) => (
              <div key={wIdx} className="flex flex-col gap-1.5">
                {weekCol.map((cell) => {
                  const tone =
                    cell.count === 0
                      ? 'bg-slate-900/8 dark:bg-white/10'
                      : cell.count === 1
                        ? 'bg-sky-200/90 dark:bg-sky-800/75'
                        : cell.count <= 3
                          ? 'bg-sky-400 dark:bg-sky-500'
                          : 'bg-indigo-600 dark:bg-sky-300';
                  return (
                    <div
                      key={cell.date}
                      title={`${cell.date}：完成 ${cell.count} 项`}
                      className={`w-4 h-4 rounded-[5px] ${tone} transition-transform hover:scale-125`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Achievements */}
      <section className="glass-panel cv-section rounded-[28px] p-5">
        <h2 className="text-base font-semibold mb-3.5">荣誉成就徽章</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {state.achievements.map((ach) => {
            const unlocked = Boolean(ach.unlockedAt);
            const pct = Math.min(
              100,
              Math.round((ach.progress / Math.max(1, ach.target)) * 100)
            );
            return (
              <div
                key={ach.id}
                className={`glass-card rounded-2xl p-3.5 flex flex-col justify-between ${
                  unlocked
                    ? 'ring-1 ring-amber-400/50'
                    : 'opacity-75'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                      unlocked
                        ? 'bg-gradient-to-br from-amber-400 to-orange-500 shadow-md shadow-orange-500/25'
                        : 'bg-slate-900/8 dark:bg-white/10'
                    }`}
                  >
                    {renderBadgeIcon(ach.icon, unlocked)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[0.9375rem] font-bold truncate">
                      {ach.title}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                      {ach.description}
                    </p>
                  </div>
                </div>
                <div className="mt-3">
                  <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1">
                    <span>{unlocked ? '已解锁' : '进度'}</span>
                    <span>
                      {ach.progress} / {ach.target}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-900/8 dark:bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        unlocked ? 'bg-amber-500' : 'bg-blue-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Completed Wall */}
      <section className="glass-panel cv-section rounded-[28px] p-5">
        <h2 className="text-base font-semibold mb-3">已完成战绩墙</h2>
        {completedTasks.length === 0 ? (
          <div className="text-xs text-slate-400 py-8 text-center">
            去完成第一项任务，把它挂在你的战绩墙上吧！
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {completedTasks.slice(0, 12).map((t) => (
              <div
                key={t.id}
                className="p-3 rounded-2xl bg-white/50 dark:bg-white/5 border border-slate-900/5 dark:border-white/10 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[0.8125rem] font-semibold truncate text-slate-800 dark:text-slate-200">
                    ✓ {t.title}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    完成于{' '}
                    {t.completedAt
                      ? new Date(t.completedAt).toLocaleString('zh-CN', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '近期'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
