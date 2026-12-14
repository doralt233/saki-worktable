import type { AppState } from '@/types/models';
import { sendNativeNotification } from '@/services/nativeBridge';
import { formatYMD, parseYMD, resolveWeekSessions } from '@/utils/scheduleResolver';

export interface InAppAlert {
  id: string;
  kind: 'task' | 'class' | 'exam' | 'brief';
  title: string;
  body: string;
  taskId?: string;
  createdAt: number;
}

export interface ScheduledReminderEvent {
  id: string;
  kind: 'task' | 'class' | 'exam' | 'brief';
  title: string;
  body: string;
  triggerAt: Date;
  taskId?: string;
}

const FIRED_STORAGE_KEY = 'campus_flow_fired_alerts_v1';

function loadFiredKeys(): Record<string, number> {
  try {
    const raw = localStorage.getItem(FIRED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    const cutoff = Date.now() - 3 * 24 * 3600 * 1000;
    const pruned: Record<string, number> = {};
    for (const [k, ts] of Object.entries(parsed)) {
      if (ts > cutoff) pruned[k] = ts;
    }
    return pruned;
  } catch {
    return {};
  }
}

function saveFiredKey(key: string): void {
  try {
    const current = loadFiredKeys();
    current[key] = Date.now();
    localStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage failures
  }
}

function parseTimeOnDate(ymd: string, hhmm: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
}

export function formatLeadMinutesLabel(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe === 0) return '截止当刻';
  if (safe % 1440 === 0) return `${safe / 1440} 天`;
  if (safe >= 1440) {
    const days = Math.floor(safe / 1440);
    const remHours = Math.round((safe % 1440) / 60);
    return remHours > 0 ? `${days} 天 ${remHours} 小时` : `${days} 天`;
  }
  if (safe % 60 === 0) return `${safe / 60} 小时`;
  if (safe >= 60) {
    const hours = Math.floor(safe / 60);
    const remMins = safe % 60;
    return remMins > 0 ? `${hours} 小时 ${remMins} 分钟` : `${hours} 小时`;
  }
  return `${safe} 分钟`;
}

function formatDateTimeShort(date: Date): string {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${m}月${d}日 ${hh}:${mm}`;
}

// Resolve a week once, without repeating week 1/last week outside the semester.
function reminderCalendar(state: AppState) {
  const first = parseYMD(state.semester.startDate);
  const cache = new Map<number, ReturnType<typeof resolveWeekSessions>['sessions']>();
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
  return (date: Date) => {
    const offset = day(date) - day(first);
    const week = Math.floor(offset / 7) + 1;
    if (!Number.isFinite(week) || week < 1 || week > state.semester.totalWeeks) return [];
    if (!cache.has(week)) cache.set(week, resolveWeekSessions(state, week).sessions);
    return cache.get(week)!.filter(session => session.dayOfWeek === offset % 7 + 1);
  };
}

export function checkDueReminders(
  state: AppState,
  now = new Date()
): InAppAlert[] {
  const fired = loadFiredKeys();
  const alerts: InAppAlert[] = [];
  const nowMs = now.getTime();
  const todayYmd = formatYMD(now);

  // 1. Task reminders (custom remindAt, snoozedUntil, and optional DDL offsets)
  for (const task of state.tasks) {
    if (task.completed) continue;

    if (task.snoozedUntil) {
      const snoozeMs = new Date(task.snoozedUntil).getTime();
      if (
        !Number.isNaN(snoozeMs) &&
        nowMs >= snoozeMs &&
        nowMs - snoozeMs <= 10 * 60 * 1000
      ) {
        const snoozeKey = `task-snooze:${task.id}:${task.snoozedUntil}`;
        if (!fired[snoozeKey]) {
          saveFiredKey(snoozeKey);
          alerts.push({
            id: snoozeKey,
            kind: 'task',
            title: `稍后提醒 · ${task.title}`,
            body: '设定的再提醒时间到了，现在开始处理吗？',
            taskId: task.id,
            createdAt: nowMs,
          });
        }
      }
    }

    if (task.remindAt) {
      const remindDate = new Date(task.remindAt);
      const remindMs = remindDate.getTime();
      if (
        !Number.isNaN(remindMs) &&
        nowMs >= remindMs &&
        nowMs - remindMs <= 10 * 60 * 1000
      ) {
        const atKey = `task-at:${task.id}:${task.remindAt}`;
        if (!fired[atKey]) {
          saveFiredKey(atKey);
          alerts.push({
            id: atKey,
            kind: 'task',
            title: `待办提醒 · ${task.title}`,
            body: `${
              task.description?.trim()
                ? task.description.trim()
                : `已到达你设定的提醒时间（${formatDateTimeShort(remindDate)}）`
            }${task.importance === 3 ? '（高重要度）' : ''}`,
            taskId: task.id,
            createdAt: nowMs,
          });
        }
      }
    }

    if (task.dueAt && task.reminders.length > 0) {
      const dueMs = new Date(task.dueAt).getTime();
      if (Number.isNaN(dueMs)) continue;

      for (const offsetMin of task.reminders) {
        const triggerMs = dueMs - offsetMin * 60 * 1000;
        const diffFromTrigger = nowMs - triggerMs;
        if (diffFromTrigger >= 0 && diffFromTrigger <= 10 * 60 * 1000) {
          const key = `task:${task.id}:${offsetMin}:${task.dueAt}`;
          if (fired[key]) continue;
          saveFiredKey(key);

          const timeText =
            offsetMin <= 0
              ? '任务已到达截止时间'
              : `距截止还有 ${formatLeadMinutesLabel(offsetMin)}`;

          alerts.push({
            id: key,
            kind: 'task',
            title: `DDL 提醒 · ${task.title}`,
            body: `${timeText}${task.importance === 3 ? '（高重要度任务）' : ''}`,
            taskId: task.id,
            createdAt: nowMs,
          });
        }
      }
    }
  }

  // 2. Daily schedule brief reminder
  if (
    state.settings.dailyBriefEnabled &&
    /^\d{1,2}:\d{2}$/.test(state.settings.dailyBriefTime || '')
  ) {
    const briefDate = parseTimeOnDate(todayYmd, state.settings.dailyBriefTime);
    const diff = nowMs - briefDate.getTime();
    if (diff >= 0 && diff <= 10 * 60 * 1000) {
      const briefKey = `brief:${todayYmd}:${state.settings.dailyBriefTime}`;
      if (!fired[briefKey]) {
        saveFiredKey(briefKey);
        const todayClasses = reminderCalendar(state)(now);
        const pendingCount = state.tasks.filter((t) => !t.completed).length;
        alerts.push({
          id: briefKey,
          kind: 'brief',
          title: '今日日程简报',
          body: `今天共有 ${todayClasses.length} 节课程安排，${pendingCount} 项待办事项等待推进。`,
          createdAt: nowMs,
        });
      }
    }
  }

  // 3. Upcoming class reminder
  const leadMinutes = state.settings.classReminderMinutes;
  if (leadMinutes > 0) {
    const todayClasses = reminderCalendar(state)(now);
    for (const session of todayClasses) {
      const startDate = parseTimeOnDate(todayYmd, session.startTime);
      const triggerMs = startDate.getTime() - leadMinutes * 60 * 1000;
      const diff = nowMs - triggerMs;
      if (diff >= 0 && diff <= 5 * 60 * 1000) {
        const key = `class:${todayYmd}:${session.scheduleId}:${leadMinutes}`;
        if (fired[key]) continue;
        saveFiredKey(key);

        alerts.push({
          id: key,
          kind: 'class',
          title: `上课提醒 · ${session.course.name}`,
          body: `${formatLeadMinutesLabel(leadMinutes)}后（${session.startTime}）在「${session.location}」上课`,
          createdAt: nowMs,
        });
      }
    }
  }

  // 4. Exam reminders
  for (const exam of state.exams) {
    if (!exam.autoReminderMinutes || exam.autoReminderMinutes.length === 0) {
      continue;
    }
    const examStart = parseTimeOnDate(exam.date, exam.startTime).getTime();
    if (Number.isNaN(examStart)) continue;
    for (const offsetMin of exam.autoReminderMinutes) {
      const triggerMs = examStart - offsetMin * 60 * 1000;
      const diff = nowMs - triggerMs;
      if (diff >= 0 && diff <= 10 * 60 * 1000) {
        const key = `exam:${exam.id}:${offsetMin}:${exam.date}`;
        if (fired[key]) continue;
        saveFiredKey(key);

        const timeLabel =
          offsetMin <= 0
            ? `即将开考（${exam.startTime}）`
            : offsetMin === 1440
              ? `明天 ${exam.startTime}`
              : `${formatLeadMinutesLabel(offsetMin)}后（${exam.startTime}）`;
        alerts.push({
          id: key,
          kind: 'exam',
          title: `考试提醒 · ${exam.title}`,
          body: `${timeLabel} · 地点：${exam.location}${exam.seatNumber ? `（座位 ${exam.seatNumber}）` : ''}`,
          createdAt: nowMs,
        });
      }
    }
  }

  return alerts;
}

/**
 * Collects all upcoming reminder events in (now, now + horizonHours] so Android
 * the system alarm receiver can fire them when the WebView is closed.
 */
export function collectUpcomingReminderEvents(
  state: AppState,
  now = new Date(),
  horizonHours = 72
): ScheduledReminderEvent[] {
  const events: ScheduledReminderEvent[] = [];
  const nowMs = now.getTime();
  const maxMs = nowMs + horizonHours * 3600 * 1000;

  const pushIfInWindow = (ev: ScheduledReminderEvent) => {
    const ts = ev.triggerAt.getTime();
    if (!Number.isNaN(ts) && ts > nowMs && ts <= maxMs) {
      events.push(ev);
    }
  };

  // 1. Task reminders
  for (const task of state.tasks) {
    if (task.completed) continue;

    if (task.snoozedUntil) {
      const triggerAt = new Date(task.snoozedUntil);
      pushIfInWindow({
        id: `task-snooze:${task.id}:${task.snoozedUntil}`,
        kind: 'task',
        title: `稍后提醒 · ${task.title}`,
        body: '设定的再提醒时间到了，现在开始处理吗？',
        triggerAt,
        taskId: task.id,
      });
    }

    if (task.remindAt) {
      const triggerAt = new Date(task.remindAt);
      pushIfInWindow({
        id: `task-at:${task.id}:${task.remindAt}`,
        kind: 'task',
        title: `待办提醒 · ${task.title}`,
        body: task.description?.trim()
          ? task.description.trim()
          : `设定的待办提醒时间到了（${formatDateTimeShort(triggerAt)}）`,
        triggerAt,
        taskId: task.id,
      });
    }

    if (task.dueAt && task.reminders.length > 0) {
      const dueMs = new Date(task.dueAt).getTime();
      if (!Number.isNaN(dueMs)) {
        for (const offsetMin of task.reminders) {
          const triggerAt = new Date(dueMs - offsetMin * 60 * 1000);
          const timeText =
            offsetMin <= 0
              ? '任务已到达截止时间'
              : `距截止还有 ${formatLeadMinutesLabel(offsetMin)}`;
          pushIfInWindow({
            id: `task:${task.id}:${offsetMin}:${task.dueAt}`,
            kind: 'task',
            title: `DDL 提醒 · ${task.title}`,
            body: `${timeText}${task.importance === 3 ? '（高重要度任务）' : ''}`,
            triggerAt,
            taskId: task.id,
          });
        }
      }
    }
  }

  // 2. Daily brief & class reminders across upcoming days
  const leadMinutes = state.settings.classReminderMinutes;
  const daysToScan = Math.ceil((horizonHours + Math.max(0, leadMinutes) / 60) / 24) + 1;
  const sessionsOn = reminderCalendar(state);
  const pendingCount = state.tasks.filter(t => !t.completed).length;

  for (let offset = 0; offset < daysToScan; offset++) {
    const targetDay = new Date(now);
    targetDay.setDate(now.getDate() + offset);
    const dayYmd = formatYMD(targetDay);
    const dayClasses = sessionsOn(targetDay);

    if (
      state.settings.dailyBriefEnabled &&
      /^\d{1,2}:\d{2}$/.test(state.settings.dailyBriefTime || '')
    ) {
      const briefAt = parseTimeOnDate(dayYmd, state.settings.dailyBriefTime);
      pushIfInWindow({
        id: `brief:${dayYmd}:${state.settings.dailyBriefTime}`,
        kind: 'brief',
        title: '今日日程简报',
        body: `今天共有 ${dayClasses.length} 节课程安排，当前 ${pendingCount} 项待办等待处理。`,
        triggerAt: briefAt,
      });
    }

    if (leadMinutes > 0) {
      for (const session of dayClasses) {
        const startAt = parseTimeOnDate(dayYmd, session.startTime);
        const triggerAt = new Date(startAt.getTime() - leadMinutes * 60 * 1000);
        pushIfInWindow({
          id: `class:${dayYmd}:${session.scheduleId}:${leadMinutes}`,
          kind: 'class',
          title: `上课提醒 · ${session.course.name}`,
          body: `${formatLeadMinutesLabel(leadMinutes)}后（${session.startTime}）在「${session.location}」上课`,
          triggerAt,
        });
      }
    }
  }

  // 3. Exam reminders
  for (const exam of state.exams) {
    if (!exam.autoReminderMinutes || exam.autoReminderMinutes.length === 0) {
      continue;
    }
    const examStart = parseTimeOnDate(exam.date, exam.startTime).getTime();
    if (Number.isNaN(examStart)) continue;
    for (const offsetMin of exam.autoReminderMinutes) {
      const triggerAt = new Date(examStart - offsetMin * 60 * 1000);
      const timeLabel =
        offsetMin <= 0
          ? `即将开考（${exam.startTime}）`
          : offsetMin === 1440
            ? `明天 ${exam.startTime}`
            : `${formatLeadMinutesLabel(offsetMin)}后（${exam.startTime}）`;
      pushIfInWindow({
        id: `exam:${exam.id}:${offsetMin}:${exam.date}`,
        kind: 'exam',
        title: `考试提醒 · ${exam.title}`,
        body: `${timeLabel} · 地点：${exam.location}${exam.seatNumber ? `（座位 ${exam.seatNumber}）` : ''}`,
        triggerAt,
      });
    }
  }

  events.sort((a, b) => a.triggerAt.getTime() - b.triggerAt.getTime());
  return events;
}

export async function dispatchAlerts(alerts: InAppAlert[]): Promise<void> {
  for (const alert of alerts) {
    await sendNativeNotification({
      id: alert.id,
      title: alert.title,
      body: alert.body,
    });
  }
}
