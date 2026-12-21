import React, { useCallback, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  ClipboardPaste,
  Clock,
  GraduationCap,
  MapPin,
  Plus,
  Sparkles,
  User,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  getExamColorToken,
  resolveCourseColorToken,
} from '@/data/sampleData';
import {
  formatSlotRangeLabel,
  formatYMD,
  getAcademicWeek,
  getDaySessionsForDate,
} from '@/utils/scheduleResolver';
import { sortTasksByPriority } from '@/utils/taskPriority';
import type { ImportanceLevel, TaskItem } from '@/types/models';
import { NoticeImportModal } from '@/components/NoticeImportModal';
import { TaskSortSelect } from '@/components/TaskSortSelect';
import { TaskCard } from '@/components/TaskCard';
import { TaskModal } from '@/components/TaskModal';
import { MoonlightCrest, SakikoQuotePill } from '@/components/SakikoMotifs';

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export const TodayPage: React.FC = () => {
  const {
    state,
    timetables,
    activeTimetable,
    switchTimetable,
    isDark,
    updateSettings,
    addTask,
    setActiveTab,
  } = useApp();
  const [now] = useState(() => new Date());
  const [quickTitle, setQuickTitle] = useState('');
  const [quickImp, setQuickImp] = useState<ImportanceLevel>(2);
  const [quickDue, setQuickDue] = useState('');
  const [quickRemindAt, setQuickRemindAt] = useState('');
  const [quickCourse, setQuickCourse] = useState('');
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [noticeImportOpen, setNoticeImportOpen] = useState(false);

  const currentWeek = getAcademicWeek(state.semester, now);
  const todaySessions = useMemo(
    () => getDaySessionsForDate(state, now),
    [state, now]
  );

  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const todayYmd = useMemo(() => formatYMD(now), [now]);
  const sortedTasks = useMemo(
    () => sortTasksByPriority(state.tasks, now, state.settings.todaySort),
    [state.tasks, now, state.settings.todaySort]
  );
  const pendingTasks = useMemo(
    () => sortedTasks.filter((t) => !t.task.completed),
    [sortedTasks]
  );
  const completedToday = useMemo(
    () =>
      state.tasks.filter(
        (t) =>
          t.completed &&
          t.completedAt &&
          formatYMD(new Date(t.completedAt)) === todayYmd
      ).length,
    [state.tasks, todayYmd]
  );

  const handleEditTask = useCallback((task: TaskItem) => {
    setEditingTask(task);
    setTaskModalOpen(true);
  }, []);

  const upcomingExams = useMemo(() => {
    const todayYmd = formatYMD(now);
    return state.exams
      .filter((e) => e.date >= todayYmd)
      .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`))
      .slice(0, 3)
      .map((exam) => {
        const diffDays = Math.ceil(
          (new Date(`${exam.date}T00:00:00`).getTime() -
            new Date(`${todayYmd}T00:00:00`).getTime()) /
            (1000 * 3600 * 24)
        );
        return { exam, diffDays };
      });
  }, [state.exams, now]);

  const courseMap = useMemo(
    () => new Map(state.courses.map((c) => [c.id, c])),
    [state.courses]
  );

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title) return;
    addTask({
      title,
      importance: quickImp,
      dueAt: quickDue || undefined,
      remindAt: quickRemindAt || undefined,
      courseId: quickCourse || undefined,
      tags: [],
      subtasks: [],
      reminders: quickDue ? [1440, 120] : [],
    });
    setQuickTitle('');
    setQuickDue('');
    setQuickRemindAt('');
  };

  const weekdayLabel = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][
    now.getDay()
  ];
  const greeting =
    now.getHours() < 11
      ? '早安'
      : now.getHours() < 14
        ? '午安'
        : now.getHours() < 18
          ? '下午好'
          : '晚上好';

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <header className="glass-panel sakiko-gold-ring rounded-[28px] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 relative overflow-hidden">
        <MoonlightCrest className="w-44 h-28 absolute right-2 -top-2 text-sky-500 dark:text-sky-300 opacity-70" />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[0.8125rem] font-semibold glass-pill text-sky-800 dark:text-sky-300">
              <Calendar className="w-3.5 h-3.5" />
              第 {currentWeek} 教学周 · {now.getMonth() + 1}月{now.getDate()}日{' '}
              {weekdayLabel}
            </div>
            {timetables.length > 1 ? (
              <select
                value={activeTimetable.id}
                onChange={(e) => switchTimetable(e.target.value)}
                aria-label="切换课表"
                className="glass-pill rounded-full px-3 py-1 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none"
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
              <span className="px-2.5 py-1 rounded-full text-xs font-medium glass-pill text-slate-700 dark:text-slate-300">
                当前：{activeTimetable.name}
              </span>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            {greeting}，今日共 {todaySessions.length} 节课 · {pendingTasks.length} 项待办
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            今日已攻克 <span className="font-semibold text-sky-700 dark:text-sky-400">{completedToday}</span> 项任务
          </p>
          <SakikoQuotePill />
        </div>

        {/* Upcoming Exams Countdown */}
        {upcomingExams.length > 0 && (() => {
          const examColor = getExamColorToken(state.settings);
          return (
            <div className="flex flex-wrap gap-2.5">
              {upcomingExams.map(({ exam, diffDays }) => (
                <button
                  key={exam.id}
                  type="button"
                  onClick={() => setActiveTab('timetable')}
                  className="glass-card rounded-2xl px-3.5 py-2.5 text-left flex items-center gap-3 hover:scale-[1.01]"
                >
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: isDark ? examColor.bgDark : examColor.bgLight,
                      color: isDark ? examColor.textDark : examColor.textLight,
                    }}
                  >
                    <GraduationCap className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-[0.8125rem] font-semibold line-clamp-1 max-w-[190px]">
                      {exam.title}
                    </div>
                    <div
                      className="text-xs font-semibold"
                      style={{ color: isDark ? examColor.textDark : examColor.textLight }}
                    >
                      {diffDays === 0 ? '今天开考' : `倒计时 ${diffDays} 天`} ·{' '}
                      {exam.startTime}
                    </div>
                    {(exam.location || exam.seatNumber) && (
                      <div className="text-[0.6875rem] text-slate-600 dark:text-slate-300 line-clamp-1 max-w-[190px] mt-0.5">
                        {exam.location}
                        {exam.seatNumber ? ` · 座位 ${exam.seatNumber}` : ''}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          );
        })()}
      </header>

      {/* Main 2-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Today's Class Timeline */}
        <section className="lg:col-span-5 glass-panel cv-item rounded-[28px] p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold flex items-center gap-2">
              <Clock className="w-4 h-4 text-blue-500" />
              今日课表时间轴
            </h2>
            <button
              type="button"
              onClick={() => setActiveTab('timetable')}
              className="text-[0.8125rem] font-semibold text-blue-700 dark:text-blue-400 inline-flex items-center gap-1 hover:underline"
            >
              完整周课表
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {todaySessions.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-12 text-center">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center mb-3">
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="text-sm font-medium">今天没有排课哦</div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                正是整块推进重要不紧急大作业、或去图书馆自习充电的好时间！
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {todaySessions.map((session) => {
                const hasClockRange = Boolean(session.startTime && session.endTime);
                const startMin = hasClockRange ? timeToMinutes(session.startTime) : 0;
                const endMin = hasClockRange ? timeToMinutes(session.endTime) : 0;
                const isOngoing =
                  hasClockRange && nowMinutes >= startMin && nowMinutes <= endMin;
                const isPast = hasClockRange && nowMinutes > endMin;
                const progress = isOngoing
                  ? Math.round(
                      ((nowMinutes - startMin) /
                        Math.max(1, endMin - startMin)) *
                        100
                    )
                  : 0;
                const token = resolveCourseColorToken(session.course.color, state.settings);

                return (
                  <div
                    key={session.scheduleId}
                    className={`rounded-2xl p-3.5 border transition-colors ${
                      isOngoing ? 'ring-2 ring-blue-500/60 shadow-md' : ''
                    } ${isPast ? 'opacity-60' : ''}`}
                    style={{
                      backgroundColor: isDark ? token.bgDark : token.bgLight,
                      borderColor: isDark
                        ? token.borderDark
                        : token.borderLight,
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className="text-[0.8125rem] font-semibold tabular-nums"
                            style={{
                              color: isDark ? token.textDark : token.textLight,
                            }}
                          >
                            {session.startTime || session.endTime
                              ? `${session.startTime || '?'} - ${session.endTime || '?'}`
                              : '未标时间'}
                          </span>
                          <span className="text-xs px-2 py-0.5 rounded-full bg-white/75 dark:bg-black/25 font-medium">
                            {formatSlotRangeLabel(
                              state.semester.timeSlots,
                              session.startSlot,
                              session.endSlot
                            )}
                          </span>
                          {isOngoing && (
                            <span className="text-[0.6875rem] px-2 py-0.5 rounded-full bg-blue-500 text-white font-semibold">
                              上课中
                            </span>
                          )}
                        </div>
                        <div className="text-[0.9375rem] font-bold mt-1 text-slate-900 dark:text-slate-100">
                          {session.course.name}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 mt-2 text-[0.8125rem] text-slate-700 dark:text-slate-300 font-medium">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        {session.location}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <User className="w-3.5 h-3.5" />
                        {session.teacher}
                      </span>
                    </div>

                    {isOngoing && (
                      <div className="mt-2.5 h-1.5 rounded-full bg-white/50 dark:bg-black/30 overflow-hidden">
                        <div
                          className="h-full bg-blue-500 rounded-full transition-all"
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Quick Add + Smart Priority Queue */}
        <section className="lg:col-span-7 glass-panel cv-item rounded-[28px] p-4 sm:p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-bold">
              待办清单
            </h2>
            <TaskSortSelect value={state.settings.todaySort} onChange={(todaySort) => updateSettings({ todaySort })} />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setNoticeImportOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold bg-blue-500/12 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                通知导入
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('memo')}
                className="text-[0.8125rem] font-semibold text-blue-700 dark:text-blue-400 inline-flex items-center gap-1 hover:underline"
              >
                四象限看板
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Quick Add Bar */}
          <form
            onSubmit={handleQuickAdd}
            className="p-3 rounded-2xl bg-white/55 dark:bg-white/5 border border-slate-900/5 dark:border-white/10 space-y-2.5 mb-4"
          >
            <div className="flex gap-2">
              <input
                type="text"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="快速记一条备忘或作业 DDL..."
                className="glass-input flex-1 min-w-0 rounded-xl px-3.5 py-2 text-sm"
              />
              <button
                type="submit"
                className="shrink-0 px-3.5 sm:px-4 py-2 rounded-xl bg-blue-500 hover:bg-blue-600 text-white text-[0.8125rem] font-semibold inline-flex items-center gap-1 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                添加
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[0.8125rem]">
              <span className="text-slate-600 dark:text-slate-300 font-medium">重要度:</span>
              {([1, 2, 3] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setQuickImp(level)}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                    quickImp === level
                      ? 'bg-blue-500 text-white'
                      : 'bg-slate-900/5 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {level === 3 ? '高' : level === 2 ? '中' : '低'}
                </button>
              ))}
              <select
                value={quickCourse}
                onChange={(e) => setQuickCourse(e.target.value)}
                aria-label="关联课程"
                className="glass-input rounded-lg px-2 py-1 text-xs min-w-0 max-w-full sm:max-w-[160px]"
              >
                <option value="">关联课程</option>
                {state.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label className="min-w-0 flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="shrink-0">截止:</span>
                <input
                  type="datetime-local"
                  value={quickDue}
                  onChange={(e) => setQuickDue(e.target.value)}
                  aria-label="截止时间"
                  title="截止时间 DDL"
                  className="glass-input flex-1 min-w-0 rounded-lg px-2 py-1 text-xs"
                />
              </label>
              <label className="min-w-0 flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="shrink-0">提醒:</span>
                <input
                  type="datetime-local"
                  value={quickRemindAt}
                  onChange={(e) => setQuickRemindAt(e.target.value)}
                  aria-label="自选提醒时间"
                  className="glass-input flex-1 min-w-0 rounded-lg px-2 py-1 text-xs"
                />
              </label>
            </div>
          </form>

          {/* Priority Queue */}
          <div className="space-y-2.5">
            {pendingTasks.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                太棒了！当前所有待办已全部清空 🎉
              </div>
            ) : (
              pendingTasks.slice(0, 6).map((item) => (
                <TaskCard
                  key={item.task.id}
                  evaluated={item} sortMode={state.settings.todaySort}
                  course={
                    item.task.courseId
                      ? courseMap.get(item.task.courseId)
                      : undefined
                  }
                  onEdit={handleEditTask}
                />
              ))
            )}
          </div>
        </section>
      </div>

      <TaskModal
        open={taskModalOpen}
        onClose={() => {
          setTaskModalOpen(false);
          setEditingTask(null);
        }}
        editingTask={editingTask}
      />
      <NoticeImportModal
        open={noticeImportOpen}
        onClose={() => setNoticeImportOpen(false)}
      />
    </div>
  );
};
