import type {
  AppState,
  Course,
  CourseSchedule,
  DaySwapOverride,
  ExamItem,
  ScheduleOverride,
  SemesterConfig,
  TaskItem,
  TimeSlot,
} from '@/types/models';

export interface ResolvedClassSession {
  scheduleId: string;
  course: Course;
  teacher: string;
  dayOfWeek: number;
  startSlot: number;
  endSlot: number;
  location: string;
  week: number;
  isOverridden: boolean;
  overrideNote?: string;
  startTime: string;
  endTime: string;
}

export function parseYMD(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function formatYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getAcademicWeek(
  semester: SemesterConfig,
  targetDate = new Date()
): number {
  const start = parseYMD(semester.startDate);
  const current = new Date(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate()
  );
  const diffDays = Math.floor(
    (current.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (diffDays < 0) return 1;
  const week = Math.floor(diffDays / 7) + 1;
  return Math.min(Math.max(1, week), semester.totalWeeks);
}

export function getWeekDateRange(
  semester: SemesterConfig,
  week: number
): { start: Date; end: Date; days: { dayOfWeek: number; date: Date; ymd: string }[] } {
  const week1Monday = parseYMD(semester.startDate);
  const monday = new Date(week1Monday);
  monday.setDate(week1Monday.getDate() + (week - 1) * 7);

  const days = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + idx);
    return {
      dayOfWeek: idx + 1,
      date: d,
      ymd: formatYMD(d),
    };
  });

  return {
    start: days[0].date,
    end: days[6].date,
    days,
  };
}

export function formatSlotLabel(slot: TimeSlot, compact = false): string {
  const custom = slot.label?.trim();
  if (custom) {
    return compact && custom.length > 3 ? custom.slice(0, 3) : custom;
  }
  return compact ? String(slot.index) : `第 ${slot.index} 节`;
}

export function formatSlotRangeLabel(
  timeSlots: TimeSlot[],
  startSlot: number,
  endSlot: number
): string {
  const startObj = timeSlots.find((s) => s.index === startSlot);
  const endObj = timeSlots.find((s) => s.index === endSlot);
  if (startSlot === endSlot) {
    return startObj ? formatSlotLabel(startObj) : `第 ${startSlot} 节`;
  }
  if (startObj?.label?.trim() || endObj?.label?.trim()) {
    const a = startObj ? formatSlotLabel(startObj) : `第 ${startSlot} 节`;
    const b = endObj ? formatSlotLabel(endObj) : `第 ${endSlot} 节`;
    return `${a} ~ ${b}`;
  }
  return `第 ${startSlot}-${endSlot} 节`;
}

export function getSlotVisualSpan(
  timeSlots: TimeSlot[],
  startSlot: number,
  endSlot: number
): { startRow: number; endRow: number } {
  const total = Math.max(1, timeSlots.length);
  const sIdx = timeSlots.findIndex((s) => s.index === startSlot);
  const eIdx = timeSlots.findIndex((s) => s.index === endSlot);

  const rowA = sIdx >= 0 ? sIdx + 1 : Math.min(total, Math.max(1, startSlot));
  const rowB = eIdx >= 0 ? eIdx + 1 : Math.min(total, Math.max(1, endSlot));
  return {
    startRow: Math.min(rowA, rowB),
    endRow: Math.max(rowA, rowB),
  };
}

export function getSlotTimes(
  timeSlots: TimeSlot[],
  startSlot: number,
  endSlot: number,
  customStartTime?: string,
  customEndTime?: string
): { startTime: string; endTime: string } {
  const first = timeSlots.find((s) => s.index === startSlot) ?? timeSlots[0];
  const last =
    timeSlots.find((s) => s.index === endSlot) ??
    timeSlots[timeSlots.length - 1];
  return {
    startTime: customStartTime?.trim() || (first ? first.start : '08:00'),
    endTime: customEndTime?.trim() || (last ? last.end : '09:40'),
  };
}

export function resolveWeekSessions(
  state: AppState,
  week: number
): {
  sessions: ResolvedClassSession[];
  swapsByDay: Record<number, DaySwapOverride>;
} {
  const { semester, courses, schedules, overrides, daySwaps } = state;
  const courseMap = new Map(courses.map((c) => [c.id, c]));
  const { days } = getWeekDateRange(semester, week);

  const swapsByDay: Record<number, DaySwapOverride> = {};
  for (const dayInfo of days) {
    const swap = daySwaps.find((sw) => sw.targetDate === dayInfo.ymd);
    if (swap) {
      swapsByDay[dayInfo.dayOfWeek] = swap;
    }
  }

  const overrideMap = new Map<string, ScheduleOverride>();
  for (const ov of overrides) {
    if (ov.week === week) {
      overrideMap.set(ov.scheduleId, ov);
    }
  }

  const sessions: ResolvedClassSession[] = [];

  for (const dayInfo of days) {
    const swap = swapsByDay[dayInfo.dayOfWeek];
    const effectiveSourceDay = swap ? swap.useDayOfWeek : dayInfo.dayOfWeek;

    for (const sched of schedules) {
      if (!sched.weeks.includes(week)) continue;
      const course = courseMap.get(sched.courseId);
      if (!course) continue;

      const ov = overrideMap.get(sched.id);
      if (ov?.type === 'cancel') {
        continue;
      }

      const schedDay = ov?.type === 'modify' && ov.newDayOfWeek
        ? ov.newDayOfWeek
        : sched.dayOfWeek;

      if (schedDay !== effectiveSourceDay) continue;

      const startSlot =
        ov?.type === 'modify' && ov.newStartSlot
          ? ov.newStartSlot
          : sched.startSlot;
      const endSlot =
        ov?.type === 'modify' && ov.newEndSlot ? ov.newEndSlot : sched.endSlot;
      const location =
        ov?.type === 'modify' && ov.newLocation !== undefined
          ? ov.newLocation
          : sched.location;

      const { startTime, endTime } = getSlotTimes(
        semester.timeSlots,
        startSlot,
        endSlot,
        sched.customStartTime,
        sched.customEndTime
      );

      sessions.push({
        scheduleId: sched.id,
        course,
        teacher: sched.teacher || course.teacher,
        dayOfWeek: dayInfo.dayOfWeek,
        startSlot,
        endSlot,
        location,
        week,
        isOverridden: Boolean(ov || swap),
        overrideNote: ov?.note ?? swap?.label,
        startTime,
        endTime,
      });
    }
  }

  sessions.sort((a, b) => {
    if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
    return a.startSlot - b.startSlot;
  });

  return { sessions, swapsByDay };
}

export function resolveExamsForWeek(
  state: AppState,
  week: number
): Array<{ exam: ExamItem; dayOfWeek: number; startSlot: number; endSlot: number }> {
  const { days } = getWeekDateRange(state.semester, week);
  const dayByYmd = new Map(days.map((d) => [d.ymd, d.dayOfWeek]));

  const results: Array<{
    exam: ExamItem;
    dayOfWeek: number;
    startSlot: number;
    endSlot: number;
  }> = [];

  for (const exam of state.exams) {
    const dayOfWeek = dayByYmd.get(exam.date);
    if (!dayOfWeek) continue;
    const { startSlot, endSlot } = mapTimeRangeToSlots(
      state.semester.timeSlots,
      exam.startTime,
      exam.endTime
    );
    results.push({ exam, dayOfWeek, startSlot, endSlot });
  }

  return results;
}

export function mapTimeRangeToSlots(
  timeSlots: TimeSlot[],
  startTime: string,
  endTime: string
): { startSlot: number; endSlot: number } {
  const toMinutes = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const sMin = toMinutes(startTime);
  const eMin = toMinutes(endTime);

  let startSlot = 1;
  let endSlot = 2;

  const overlapping = timeSlots.filter((slot) => {
    const ss = toMinutes(slot.start);
    const se = toMinutes(slot.end);
    return se > sMin && ss < eMin;
  });

  if (overlapping.length > 0) {
    startSlot = overlapping[0].index;
    endSlot = overlapping[overlapping.length - 1].index;
  } else if (timeSlots.length > 0) {
    // Pick nearest slot by start time
    let best = timeSlots[0];
    let bestDiff = Infinity;
    for (const slot of timeSlots) {
      const diff = Math.abs(toMinutes(slot.start) - sMin);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = slot;
      }
    }
    startSlot = best.index;
    endSlot = Math.min(timeSlots[timeSlots.length - 1].index, best.index + 1);
  }

  return { startSlot, endSlot };
}

export function getDaySessionsForDate(
  state: AppState,
  targetDate = new Date()
): ResolvedClassSession[] {
  const week = getAcademicWeek(state.semester, targetDate);
  const jsDay = targetDate.getDay();
  const dayOfWeek = jsDay === 0 ? 7 : jsDay;
  const { sessions } = resolveWeekSessions(state, week);
  return sessions.filter((s) => s.dayOfWeek === dayOfWeek);
}

export function formatWeeksSummary(weeks: number[]): string {
  if (weeks.length === 0) return '未设置周次';
  const sorted = [...new Set(weeks)].sort((a, b) => a - b);

  // Check if pure odd or even range
  const allOdd = sorted.length > 1 && sorted.every((w) => w % 2 === 1);
  const allEven = sorted.length > 1 && sorted.every((w) => w % 2 === 0);
  if (allOdd) {
    let contiguousStep = true;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] - sorted[i - 1] !== 2) contiguousStep = false;
    }
    if (contiguousStep) {
      return `${sorted[0]}-${sorted[sorted.length - 1]}周 (单)`;
    }
  }
  if (allEven) {
    let contiguousStep = true;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] - sorted[i - 1] !== 2) contiguousStep = false;
    }
    if (contiguousStep) {
      return `${sorted[0]}-${sorted[sorted.length - 1]}周 (双)`;
    }
  }

  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return `${ranges.join(',')}周`;
}

function escapeICS(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function toICSDateTime(ymd: string, hhmm: string): string {
  const cleanDate = ymd.replace(/-/g, '');
  const cleanTime = hhmm.replace(/:/g, '').padEnd(4, '0') + '00';
  return `${cleanDate}T${cleanTime}`;
}

export function exportToICS(state: AppState): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CampusFlow//Timetable Exporter//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeICS(state.semester.name)}`,
    'X-WR-TIMEZONE:Asia/Shanghai',
    `X-CAMPUSFLOW-SEMESTER-START:${state.semester.startDate}`,
    `X-CAMPUSFLOW-TIMESLOTS:${escapeICS(JSON.stringify(state.semester.timeSlots))}`,
  ];

  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');

  for (let w = 1; w <= state.semester.totalWeeks; w++) {
    const { days } = getWeekDateRange(state.semester, w);
    const { sessions } = resolveWeekSessions(state, w);
    const dayDateMap = new Map(days.map((d) => [d.dayOfWeek, d.ymd]));

    for (const session of sessions) {
      const ymd = dayDateMap.get(session.dayOfWeek);
      if (!ymd) continue;
      const uid = `cf-class-${session.scheduleId}-w${w}@campusflow.local`;
      const fallbackStart = session.startSlot <= 0 ? '07:30' : '08:00';
      const fallbackEnd = session.startSlot <= 0 ? '08:00' : '08:45';
      const icsStart = session.startTime?.trim() || fallbackStart;
      const icsEnd = session.endTime?.trim() || fallbackEnd;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${stamp}`,
        `DTSTART;TZID=Asia/Shanghai:${toICSDateTime(ymd, icsStart)}`,
        `DTEND;TZID=Asia/Shanghai:${toICSDateTime(ymd, icsEnd)}`,
        `SUMMARY:${escapeICS(session.course.name)}`,
        `LOCATION:${escapeICS(session.location || '待定')}`,
        `DESCRIPTION:${escapeICS(
          `教师: ${session.teacher || '未知'} | 第${w}周 ${formatSlotRangeLabel(
            state.semester.timeSlots,
            session.startSlot,
            session.endSlot
          )}${session.overrideNote ? ` (${session.overrideNote})` : ''}`
        )}`,
        `X-CAMPUSFLOW-SLOTS:${session.startSlot},${session.endSlot}`,
        `X-CAMPUSFLOW-WEEK:${w}`,
        `X-CAMPUSFLOW-TEACHER:${escapeICS(session.teacher || '')}`,
        'END:VEVENT'
      );
    }
  }

  for (const exam of state.exams) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:cf-exam-${exam.id}@campusflow.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=Asia/Shanghai:${toICSDateTime(exam.date, exam.startTime)}`,
      `DTEND;TZID=Asia/Shanghai:${toICSDateTime(exam.date, exam.endTime)}`,
      `SUMMARY:${escapeICS(`[考试] ${exam.title}`)}`,
      `LOCATION:${escapeICS(
        exam.seatNumber ? `${exam.location} (${exam.seatNumber})` : exam.location
      )}`,
      `DESCRIPTION:${escapeICS(exam.notes || '祝考试顺利！')}`,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function findScheduleConflicts(
  schedules: CourseSchedule[],
  candidate: Omit<CourseSchedule, 'id'>,
  excludeScheduleId?: string
): CourseSchedule[] {
  return schedules.filter((existing) => {
    if (excludeScheduleId && existing.id === excludeScheduleId) return false;
    if (existing.dayOfWeek !== candidate.dayOfWeek) return false;
    const slotOverlap =
      existing.startSlot <= candidate.endSlot &&
      existing.endSlot >= candidate.startSlot;
    if (!slotOverlap) return false;
    return existing.weeks.some((w) => candidate.weeks.includes(w));
  });
}

export interface OverlapSliceInput {
  id: string;
  startSlot: number;
  endSlot: number;
  priority: number; // smaller value stays on the left (e.g., 0 = active, 1 = ghost)
}

export interface OverlapSliceLayout {
  id: string;
  colIndex: number;
  colCount: number;
}

/**
 * Partition single-day schedule cards into connected time-overlap clusters and
 * assign side-by-side column slices (colIndex, colCount) so cards never stack on top of each other.
 */
export function assignOverlapColumns(
  items: OverlapSliceInput[]
): Map<string, OverlapSliceLayout> {
  const result = new Map<string, OverlapSliceLayout>();
  if (items.length === 0) return result;

  const overlaps = (a: OverlapSliceInput, b: OverlapSliceInput) =>
    a.startSlot <= b.endSlot && a.endSlot >= b.startSlot;

  // 1. Build connected overlap clusters via BFS
  const visited = new Set<number>();
  const clusters: OverlapSliceInput[][] = [];

  for (let i = 0; i < items.length; i++) {
    if (visited.has(i)) continue;
    const queue = [i];
    visited.add(i);
    const cluster: OverlapSliceInput[] = [];

    while (queue.length > 0) {
      const idx = queue.shift()!;
      const cur = items[idx];
      cluster.push(cur);

      for (let j = 0; j < items.length; j++) {
        if (!visited.has(j) && overlaps(cur, items[j])) {
          visited.add(j);
          queue.push(j);
        }
      }
    }
    clusters.push(cluster);
  }

  // 2. Greedily pack columns within each cluster
  for (const cluster of clusters) {
    const sorted = [...cluster].sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.startSlot !== b.startSlot) return a.startSlot - b.startSlot;
      return b.endSlot - a.endSlot;
    });

    const colEndSlots: number[] = [];
    const assigned: Array<{ id: string; colIndex: number }> = [];

    for (const item of sorted) {
      let placedCol = -1;
      for (let c = 0; c < colEndSlots.length; c++) {
        if (colEndSlots[c] < item.startSlot) {
          placedCol = c;
          colEndSlots[c] = item.endSlot;
          break;
        }
      }
      if (placedCol === -1) {
        placedCol = colEndSlots.length;
        colEndSlots.push(item.endSlot);
      }
      assigned.push({ id: item.id, colIndex: placedCol });
    }

    const colCount = Math.max(1, colEndSlots.length);
    for (const entry of assigned) {
      result.set(entry.id, {
        id: entry.id,
        colIndex: entry.colIndex,
        colCount,
      });
    }
  }

  return result;
}

export function normalizeTimetableRowScale(val?: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 1;
  return Math.round(Math.min(2.2, Math.max(0.9, val)) * 100) / 100;
}

function parseClockToMinutes(hhmm?: string): number | null {
  if (!hhmm) return null;
  const m = hhmm.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function formatMinutesToClock(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function addMinutesToClock(hhmm: string, deltaMinutes: number): string {
  const base = parseClockToMinutes(hhmm);
  if (base === null) return hhmm;
  return formatMinutesToClock(base + deltaMinutes);
}

export function resolveTaskTimetableRange(
  task: Pick<TaskItem, 'dueAt' | 'timetableEndTime'>
): { date: string; startTime: string; endTime: string } | null {
  if (!task.dueAt) return null;
  const match = task.dueAt.trim().match(/^(\d{4}-\d{2}-\d{2})[T\s]([01]?\d|2[0-3]):([0-5]\d)/);
  if (!match) return null;
  const date = match[1];
  const startTime = `${match[2].padStart(2, '0')}:${match[3]}`;
  const startMin = parseClockToMinutes(startTime)!;

  const customEndMin = parseClockToMinutes(task.timetableEndTime);
  if (customEndMin !== null && customEndMin > startMin) {
    return {
      date,
      startTime,
      endTime: formatMinutesToClock(customEndMin),
    };
  }

  return {
    date,
    startTime,
    endTime: addMinutesToClock(startTime, 30),
  };
}

export interface TimeRangeGridFractions {
  startRow: number;
  endRow: number;
  topPercent: number;
  heightPercent: number;
  startFraction: number;
  endFraction: number;
}

export function computeTimeRangeGridFractions(
  timeSlots: TimeSlot[],
  startTime: string,
  endTime: string
): TimeRangeGridFractions {
  const N = Math.max(1, timeSlots.length);
  const startMin = parseClockToMinutes(startTime) ?? 8 * 60;
  const rawEndMin = parseClockToMinutes(endTime);
  const endMin = rawEndMin !== null && rawEndMin >= startMin ? rawEndMin : startMin;

  if (timeSlots.length === 0) {
    return {
      startRow: 1,
      endRow: 1,
      topPercent: 0,
      heightPercent: 36,
      startFraction: 0,
      endFraction: 0.36,
    };
  }

  const slotRanges: Array<{ s: number; e: number }> = [];
  let fallbackCursor = 8 * 60;
  for (let i = 0; i < timeSlots.length; i++) {
    const slot = timeSlots[i];
    let s = parseClockToMinutes(slot.start);
    let e = parseClockToMinutes(slot.end);
    if (s === null) s = fallbackCursor;
    if (e === null || e <= s) e = s + 45;
    slotRanges.push({ s, e });
    fallbackCursor = e + 10;
  }

  const timeToFraction = (minutes: number): number => {
    if (minutes <= slotRanges[0].s) return 0;
    if (minutes >= slotRanges[N - 1].e) return N;
    for (let i = 0; i < N; i++) {
      const { s, e } = slotRanges[i];
      if (minutes >= s && minutes <= e) {
        return i + (minutes - s) / Math.max(1, e - s);
      }
      if (i < N - 1) {
        const nextS = slotRanges[i + 1].s;
        if (minutes > e && minutes < nextS) {
          return i + 1;
        }
      }
    }
    // Fallback for overlapping/non-monotonic custom slot times
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < N; i++) {
      const mid = (slotRanges[i].s + slotRanges[i].e) / 2;
      const diff = Math.abs(minutes - mid);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    const { s, e } = slotRanges[bestIdx];
    const ratio = Math.max(0, Math.min(1, (minutes - s) / Math.max(1, e - s)));
    return bestIdx + ratio;
  };

  const rawStart = timeToFraction(startMin);
  const rawEnd = Math.max(rawStart, timeToFraction(endMin));
  const minSpan = Math.min(0.36, N);

  let startFrac = rawStart;
  let endFrac = rawEnd;
  if (endFrac - startFrac < minSpan) {
    if (rawStart + minSpan <= N) {
      startFrac = rawStart;
      endFrac = rawStart + minSpan;
    } else {
      endFrac = N;
      startFrac = Math.max(0, N - minSpan);
    }
  }

  const startRow = Math.min(N, Math.max(1, Math.floor(startFrac) + 1));
  const endRow = Math.min(N, Math.max(startRow, Math.ceil(endFrac)));
  const rowCount = endRow - startRow + 1;
  const topPercent = Math.max(
    0,
    Math.min(100, ((startFrac - (startRow - 1)) / rowCount) * 100)
  );
  const heightPercent = Math.max(
    12,
    Math.min(100 - topPercent, ((endFrac - startFrac) / rowCount) * 100)
  );

  return {
    startRow,
    endRow,
    topPercent,
    heightPercent,
    startFraction: startFrac,
    endFraction: endFrac,
  };
}

export function groupOverlappingTimetableItems<
  T extends { id: string; startFraction: number; endFraction: number; priority: number }
>(items: T[]): Array<{ groupKey: string; items: T[] }> {
  if (items.length === 0) return [];
  const EPS = 1e-6;
  const overlaps = (a: T, b: T) =>
    a.startFraction < b.endFraction - EPS && b.startFraction < a.endFraction - EPS;

  const visited = new Set<number>();
  const groups: Array<{ groupKey: string; items: T[] }> = [];

  for (let i = 0; i < items.length; i++) {
    if (visited.has(i)) continue;
    const queue = [i];
    visited.add(i);
    const cluster: T[] = [];

    while (queue.length > 0) {
      const idx = queue.shift()!;
      const cur = items[idx];
      cluster.push(cur);
      for (let j = 0; j < items.length; j++) {
        if (!visited.has(j) && overlaps(cur, items[j])) {
          visited.add(j);
          queue.push(j);
        }
      }
    }

    cluster.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (Math.abs(a.startFraction - b.startFraction) > EPS) {
        return a.startFraction - b.startFraction;
      }
      return a.id.localeCompare(b.id);
    });

    groups.push({
      groupKey: cluster.map((item) => item.id).join('||'),
      items: cluster,
    });
  }

  return groups;
}

export type MemoCardDensity = 'micro' | 'compact' | 'regular';

export interface MemoCardLayoutMetrics {
  estimatedPx: number;
  minHeightPx: number;
  effectivePx: number;
  density: MemoCardDensity;
}

export function getMemoCardLayoutMetrics(options: {
  spanRows: number;
  rowHeightPx: number;
  rowGapPx: number;
  heightPercent: number;
  isMobile?: boolean;
}): MemoCardLayoutMetrics {
  const trackPx =
    Math.max(1, options.spanRows) * options.rowHeightPx +
    Math.max(0, options.spanRows - 1) * options.rowGapPx;
  const estimatedPx = Math.round((trackPx * options.heightPercent) / 100);
  const minHeightPx = options.isMobile ? 42 : 32;
  const effectivePx = Math.max(estimatedPx, minHeightPx);
  const density: MemoCardDensity = options.isMobile
    ? effectivePx <= 56
      ? 'compact'
      : 'regular'
    : effectivePx <= 38
      ? 'micro'
      : effectivePx <= 64
        ? 'compact'
        : 'regular';

  return {
    estimatedPx,
    minHeightPx,
    effectivePx,
    density,
  };
}

export function getCourseGridDisplayName(
  course: Pick<Course, 'name' | 'shortName'>
): string {
  const short = course.shortName?.trim();
  if (short) return short;
  const cleaned = course.name.replace(/[_\-]\d{1,3}$/, '').trim();
  return cleaned || course.name;
}

export function computeVisibleWeekdays(options: {
  hideEmptyWeekend?: boolean;
  items: Array<{ dayOfWeek: number }>;
}): number[] {
  const allDays = [1, 2, 3, 4, 5, 6, 7];
  if (!options.hideEmptyWeekend) return allDays;
  const hasWeekendItem = options.items.some(
    (item) => item.dayOfWeek === 6 || item.dayOfWeek === 7
  );
  return hasWeekendItem ? allDays : [1, 2, 3, 4, 5];
}

export interface MobileCourseTypography {
  titleSizeClass: string;
  locationSizeClass: string;
  showTeacher: boolean;
}

export function getMobileCourseTypography(options: {
  displayName: string;
  location?: string;
  effectiveRows: number;
  isCompact5Col?: boolean;
}): MobileCourseTypography {
  const nameLen = options.displayName.trim().length;
  const locLen = (options.location || '').trim().length;

  const titleSizeClass = options.isCompact5Col
    ? nameLen > 14
      ? 'text-[9.5px]'
      : nameLen > 10
        ? 'text-[10px]'
        : 'text-[11px]'
    : nameLen > 12
      ? 'text-[8.5px]'
      : nameLen > 8
        ? 'text-[9.5px]'
        : 'text-[10.5px]';

  const locationSizeClass = options.isCompact5Col
    ? 'text-[9px]'
    : 'text-[8.5px]';

  const showTeacher =
    options.effectiveRows >= 2.5 ||
    (options.effectiveRows >= 1.9 && nameLen <= 8 && locLen <= 12);

  return {
    titleSizeClass,
    locationSizeClass,
    showTeacher,
  };
}
