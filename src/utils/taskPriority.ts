import type { ImportanceLevel, QuadrantId, TaskItem, TaskSort } from '@/types/models';

export interface EvaluatedTask {
  task: TaskItem;
  dynamicUrgency: ImportanceLevel;
  quadrant: QuadrantId;
  priorityScore: number;
  hoursLeft: number | null;
  isOverdue: boolean;
  urgencyLabel: string;
}

export function computeDynamicUrgency(
  task: TaskItem,
  now = new Date()
): {
  urgency: ImportanceLevel;
  hoursLeft: number | null;
  isOverdue: boolean;
  urgencyLabel: string;
} {
  if (!task.dueAt) {
    const manual = task.manualUrgency ?? 1;
    return {
      urgency: manual,
      hoursLeft: null,
      isOverdue: false,
      urgencyLabel: manual === 3 ? '主动加急' : manual === 2 ? '适时推进' : '从容安排',
    };
  }

  const dueMs = new Date(task.dueAt).getTime();
  if (Number.isNaN(dueMs)) {
    return {
      urgency: task.manualUrgency ?? 1,
      hoursLeft: null,
      isOverdue: false,
      urgencyLabel: '无有效截止时间',
    };
  }

  const diffHours = (dueMs - now.getTime()) / (1000 * 60 * 60);
  if (diffHours <= 0) {
    const overdueHours = Math.abs(diffHours);
    const label =
      overdueHours < 1
        ? '刚刚逾期'
        : overdueHours < 24
          ? `已逾期 ${Math.floor(overdueHours)} 小时`
          : `已逾期 ${Math.floor(overdueHours / 24)} 天`;
    return {
      urgency: 3,
      hoursLeft: diffHours,
      isOverdue: true,
      urgencyLabel: label,
    };
  }

  if (diffHours <= 24) {
    const label =
      diffHours < 1
        ? `仅剩 ${Math.max(1, Math.round(diffHours * 60))} 分钟`
        : `剩 ${Math.ceil(diffHours)} 小时`;
    return {
      urgency: 3,
      hoursLeft: diffHours,
      isOverdue: false,
      urgencyLabel: label,
    };
  }

  if (diffHours <= 72) {
    const days = Math.floor(diffHours / 24);
    const remHours = Math.round(diffHours % 24);
    const baseUrgency: ImportanceLevel =
      task.manualUrgency === 3 ? 3 : 2;
    return {
      urgency: baseUrgency,
      hoursLeft: diffHours,
      isOverdue: false,
      urgencyLabel: remHours > 0 ? `剩 ${days} 天 ${remHours} 小时` : `剩 ${days} 天`,
    };
  }

  const daysLeft = Math.ceil(diffHours / 24);
  const effectiveUrgency: ImportanceLevel = task.manualUrgency ?? 1;
  return {
    urgency: effectiveUrgency,
    hoursLeft: diffHours,
    isOverdue: false,
    urgencyLabel: `剩 ${daysLeft} 天`,
  };
}

export function classifyQuadrant(
  task: TaskItem,
  now = new Date()
): QuadrantId {
  const { urgency } = computeDynamicUrgency(task, now);
  const isImportant = task.importance >= 2;
  const isUrgent = urgency >= 2;

  // High importance + (high or rising urgency) or medium-high combo
  if (isImportant && isUrgent) return 'do_first';
  if (isImportant && !isUrgent) return 'schedule';
  if (!isImportant && isUrgent) return 'delegate';
  return 'eliminate';
}

export function computePriorityScore(
  task: TaskItem,
  now = new Date()
): number {
  if (task.completed) {
    return -10000;
  }

  const { urgency, hoursLeft, isOverdue } = computeDynamicUrgency(task, now);
  let score = task.importance * 30 + urgency * 24;

  // Smoothly boost score as deadline approaches so critical tasks rise automatically
  if (isOverdue) {
    score += 120;
  } else if (hoursLeft !== null) {
    if (hoursLeft <= 6) score += 95;
    else if (hoursLeft <= 24) score += 65 + (24 - hoursLeft) * 1.2;
    else if (hoursLeft <= 72) score += 25 + (72 - hoursLeft) * 0.5;
    else if (hoursLeft <= 168) score += Math.max(0, (168 - hoursLeft) * 0.15);
  }

  // Slight tie-breaker for earlier creation or partial subtask progress
  if (task.subtasks.length > 0) {
    const doneRatio =
      task.subtasks.filter((s) => s.done).length / task.subtasks.length;
    score += doneRatio * 4;
  }

  return Math.round(score * 10) / 10;
}

export function evaluateTask(task: TaskItem, now = new Date()): EvaluatedTask {
  const { urgency, hoursLeft, isOverdue, urgencyLabel } = computeDynamicUrgency(
    task,
    now
  );
  const quadrant = classifyQuadrant(task, now);
  const priorityScore = computePriorityScore(task, now);
  return {
    task,
    dynamicUrgency: urgency,
    quadrant,
    priorityScore,
    hoursLeft,
    isOverdue,
    urgencyLabel,
  };
}

export const TASK_SORT_OPTIONS = {
  smart: '智能排序',
  'dueAt-asc': '截止时间 · 早到晚',
  'dueAt-desc': '截止时间 · 晚到早',
  'remindAt-asc': '指定提醒 · 早到晚',
  'remindAt-desc': '指定提醒 · 晚到早',
  'createdAt-desc': '创建时间 · 晚到早',
  'createdAt-asc': '创建时间 · 早到晚',
} satisfies Record<TaskSort, string>;

export function taskSortTime(task: TaskItem, mode: TaskSort = 'smart') {
  if (mode === 'smart' || !Object.prototype.hasOwnProperty.call(TASK_SORT_OPTIONS, mode)) return;
  const field = mode.split('-')[0] as 'dueAt' | 'remindAt' | 'createdAt';
  const time = Date.parse(task[field] ?? '');
  return Number.isFinite(time) ? time : undefined;
}

export function sortTasksByPriority(
  tasks: TaskItem[],
  now = new Date(),
  mode: TaskSort = 'smart'
): EvaluatedTask[] {
  return tasks
    .map((t) => evaluateTask(t, now))
    .sort((a, b) => {
      if (a.task.completed !== b.task.completed) {
        return a.task.completed ? 1 : -1;
      }
      if (mode !== 'smart') {
        const left = taskSortTime(a.task, mode);
        const right = taskSortTime(b.task, mode);
        if (left !== right) {
          if (left === undefined) return 1;
          if (right === undefined) return -1;
          return mode.endsWith('-asc') ? left - right : right - left;
        }
      }
      if (a.task.completed && b.task.completed) {
        const aTime = a.task.completedAt ? new Date(a.task.completedAt).getTime() : 0;
        const bTime = b.task.completedAt ? new Date(b.task.completedAt).getTime() : 0;
        return bTime - aTime;
      }
      if (b.priorityScore !== a.priorityScore) {
        return b.priorityScore - a.priorityScore;
      }
      return (
        new Date(a.task.createdAt).getTime() - new Date(b.task.createdAt).getTime()
      );
    });
}

export const QUADRANT_META: Record<
  QuadrantId,
  {
    title: string;
    subtitle: string;
    badge: string;
    accentColor: string;
  }
> = {
  do_first: {
    title: '重要且紧急',
    subtitle: '立即优先处理，避免临期暴雷',
    badge: 'Q1 · 立刻推进',
    accentColor: '#FF3B30',
  },
  schedule: {
    title: '重要不紧急',
    subtitle: '核心积累区，拆分计划稳步推进',
    badge: 'Q2 · 计划执行',
    accentColor: '#007AFF',
  },
  delegate: {
    title: '紧急不重要',
    subtitle: '琐碎事务，集中时间快速清理',
    badge: 'Q3 · 速战速决',
    accentColor: '#FF9500',
  },
  eliminate: {
    title: '不重要不紧急',
    subtitle: '弹性清单，空闲时顺手处理',
    badge: 'Q4 · 闲暇整理',
    accentColor: '#8E8E93',
  },
};
