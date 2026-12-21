import React, { useState } from 'react';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  MapPin,
  Trash2,
} from 'lucide-react';
import type { Course, TaskItem, TaskSort } from '@/types/models';
import { taskSortTime, TASK_SORT_OPTIONS, type EvaluatedTask } from '@/utils/taskPriority';
import { resolveTaskTimetableRange } from '@/utils/scheduleResolver';
import {
  getMemoColorToken,
  resolveCourseColorToken,
} from '@/data/sampleData';
import { useApp } from '@/context/AppContext';

interface TaskCardProps {
  evaluated: EvaluatedTask;
  sortMode?: TaskSort;
  course?: Course;
  onEdit: (task: TaskItem) => void;
  compact?: boolean;
}

const IMPORTANCE_BADGE: Record<
  1 | 2 | 3,
  { label: string; className: string }
> = {
  3: {
    label: '高重要',
    className:
      'bg-rose-500/14 text-rose-600 dark:text-rose-300 border-rose-500/25',
  },
  2: {
    label: '中重要',
    className:
      'bg-amber-500/14 text-amber-700 dark:text-amber-300 border-amber-500/25',
  },
  1: {
    label: '低重要',
    className:
      'bg-slate-500/12 text-slate-600 dark:text-slate-300 border-slate-500/20',
  },
};

const TaskCardInner: React.FC<TaskCardProps> = ({
  evaluated,
  sortMode = 'smart',
  course,
  onEdit,
  compact = false,
}) => {
  const { state, toggleTaskComplete, toggleSubtask, deleteTask, isDark } = useApp();
  const sortTime = taskSortTime(evaluated.task, sortMode);
  const { task, dynamicUrgency, urgencyLabel, isOverdue } = evaluated;
  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [justBounced, setJustBounced] = useState(false);

  const colorToken = course ? resolveCourseColorToken(course.color, state.settings) : null;
  const memoColorToken = getMemoColorToken(state.settings);
  const impMeta = IMPORTANCE_BADGE[task.importance];
  const doneSubtasks = task.subtasks.filter((s) => s.done).length;
  const timetableRange =
    task.showOnTimetable && task.dueAt ? resolveTaskTimetableRange(task) : null;

  const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setJustBounced(true);
    setTimeout(() => setJustBounced(false), 420);
    toggleTaskComplete(task.id, {
      x: (rect.left + rect.width / 2) / window.innerWidth,
      y: (rect.top + rect.height / 2) / window.innerHeight,
    });
  };

  return (
    <div
      className={`glass-card cv-item rounded-2xl p-3.5 transition-opacity ${
        task.completed ? 'opacity-65' : ''
      }`}
    >
      <div className="flex items-start gap-3">
        {/* Spring Animated Checkbox */}
        <button
          type="button"
          onClick={handleToggle}
          aria-label={task.completed ? '取消完成任务' : '标记完成任务'}
          className={`mt-0.5 w-6 h-6 min-w-[24px] rounded-full border-2 flex items-center justify-center transition-colors ${
            justBounced ? 'animate-check-bounce' : ''
          } ${
            task.completed
              ? 'bg-emerald-500 border-emerald-500 text-white shadow-sm shadow-emerald-500/30'
              : dynamicUrgency === 3
                ? 'border-rose-400 hover:border-rose-500 hover:bg-rose-500/10'
                : 'border-slate-300 dark:border-slate-600 hover:border-blue-500 hover:bg-blue-500/10'
          }`}
        >
          {task.completed && <Check className="w-3.5 h-3.5 stroke-[3]" />}
        </button>

        {/* Body */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <span
              className={`text-[0.9375rem] font-semibold leading-snug break-words ${
                task.completed
                  ? 'task-strike text-slate-400 dark:text-slate-500'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {task.title}
              {sortTime !== undefined && (
                <span className="block text-xs font-normal opacity-80 mt-1">
                  {TASK_SORT_OPTIONS[sortMode].split(' · ')[0]} {new Date(sortTime).toLocaleString('zh-CN', {
                    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
                  })}
                </span>
              )}
            </span>

            {!compact && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onEdit(task)}
                  aria-label="编辑任务"
                  className="p-1.5 rounded-xl text-slate-400 hover:text-blue-500 hover:bg-blue-500/10 transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                {confirmDelete ? (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDelete(false);
                        deleteTask(task.id);
                      }}
                      className="px-2 py-1 rounded-lg text-[0.6875rem] font-semibold bg-rose-500 text-white"
                    >
                      确认
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-1.5 py-1 rounded-lg text-[0.6875rem] glass-pill"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    aria-label="删除任务"
                    className="p-1.5 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {!compact && task.description && (
            <p className="text-[0.8125rem] text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
              {task.description}
            </p>
          )}

          {/* Meta Badges */}
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            <span
              className={`text-xs px-2.5 py-0.5 rounded-full border font-semibold ${impMeta.className}`}
            >
              {impMeta.label}
            </span>

            {!task.completed && (
              <span
                className={`inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full font-semibold ${
                  isOverdue
                    ? 'bg-rose-500 text-white'
                    : dynamicUrgency === 3
                      ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300'
                      : dynamicUrgency === 2
                        ? 'bg-blue-500/12 text-blue-700 dark:text-blue-300'
                        : 'bg-slate-500/12 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                {urgencyLabel}
              </span>
            )}

            {timetableRange && (
              <span
                className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full border font-semibold tabular-nums"
                style={{
                  backgroundColor: isDark ? memoColorToken.bgDark : memoColorToken.bgLight,
                  borderColor: isDark ? memoColorToken.borderDark : memoColorToken.borderLight,
                  color: isDark ? memoColorToken.textDark : memoColorToken.textLight,
                }}
              >
                <Clock className="w-3 h-3 shrink-0" />
                课表 {timetableRange.startTime}-{timetableRange.endTime}
              </span>
            )}

            {task.location && (
              <span className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-medium">
                <MapPin className="w-3 h-3 shrink-0" />
                {task.location}
              </span>
            )}

            {course && colorToken && (
              <span
                className="text-xs px-2.5 py-0.5 rounded-full font-semibold"
                style={{
                  backgroundColor: isDark
                    ? colorToken.bgDark
                    : colorToken.bgLight,
                  color: isDark ? colorToken.textDark : colorToken.textLight,
                }}
              >
                {course.name}
              </span>
            )}

            {!task.completed && (task.remindAt || (task.dueAt && task.reminders.length > 0)) && (
              <span
                title={
                  task.remindAt
                    ? `将在 ${task.remindAt.replace('T', ' ')} 提醒`
                    : '已开启截止前自动提醒'
                }
                className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 font-medium"
              >
                <Bell className="w-3 h-3" />
                {task.remindAt
                  ? task.remindAt.slice(5, 16).replace('T', ' ')
                  : '截止提醒'}
              </span>
            )}

            {task.subtasks.length > 0 && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="inline-flex items-center gap-0.5 text-xs px-2.5 py-0.5 rounded-full bg-slate-900/6 dark:bg-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-900/12 font-medium"
              >
                {expanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                子任务 {doneSubtasks}/{task.subtasks.length}
              </button>
            )}
          </div>

          {/* Subtasks Expansion */}
          {expanded && task.subtasks.length > 0 && (
            <div className="mt-2.5 pt-2.5 border-t border-slate-900/5 dark:border-white/10 space-y-1.5">
              {task.subtasks.map((sub) => (
                <label
                  key={sub.id}
                  className="flex items-center gap-2 text-[0.8125rem] text-slate-700 dark:text-slate-300 cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={sub.done}
                    onChange={() => toggleSubtask(task.id, sub.id)}
                    className="rounded border-slate-300 text-blue-500 focus:ring-blue-500"
                  />
                  <span
                    className={
                      sub.done ? 'line-through text-slate-400' : undefined
                    }
                  >
                    {sub.title}
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const TaskCard = React.memo(TaskCardInner);
