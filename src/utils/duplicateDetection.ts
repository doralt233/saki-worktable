import type { Course, CourseSchedule, ExamItem, TimeSlot } from '@/types/models';
import { formatSlotRangeLabel } from '@/utils/scheduleResolver';

export type ExamCategory = 'midterm' | 'final' | 'makeup' | 'quiz';

export interface DraftScheduleForMatch {
  dayOfWeek: number;
  startSlot: number;
  endSlot: number;
  location?: string;
  teacher?: string;
  weeks?: number[];
}

export interface CourseDraftForMatch {
  name: string;
  teacher?: string;
  schedules: DraftScheduleForMatch[];
}

export interface CourseMatchCandidate {
  course: Course;
  schedules: CourseSchedule[];
  score: number;
  reasons: string[];
}

export interface ExamDraftForMatch {
  title: string;
  courseId?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  location?: string;
}

export interface ExamMatchCandidate {
  exam: ExamItem;
  score: number;
  reasons: string[];
}

const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const EXAM_SUFFIX_RE =
  /(?:期末考试|期中考试|随堂测验|随堂小测|随堂考试|实验考核|重修考试|结课考试|阶段测验|补考|重修|期中|期末|随堂考|笔试|机考|考试|测验|考查|考核|[ab]卷)$/;

export function normalizeCompareText(raw: string): string {
  const nfkc = (raw || '').normalize('NFKC').trim();
  if (!nfkc) return '';
  const withoutPrefixTags = nfkc.replace(
    /^(?:[\[(【（]\s*[a-z0-9\u4e00-\u9fa5_-]{1,16}\s*[\])】）]\s*)+/i,
    ''
  );
  return withoutPrefixTags
    .toLowerCase()
    .replace(/[\s·•\-_—/:：,，、.。()（）\[\]【】《》'"`~!！?？;；]+/g, '');
}

export function normalizeCourseCoreTitle(raw: string): string {
  return normalizeCompareText(raw);
}

export function extractExamCategory(raw: string): ExamCategory | null {
  const text = (raw || '').normalize('NFKC').toLowerCase();
  if (!text) return null;
  if (/(?:补考|重修|缓考)/.test(text)) return 'makeup';
  if (/期中/.test(text)) return 'midterm';
  if (/期末/.test(text)) return 'final';
  if (/(?:随堂|小测|单元测验)/.test(text)) return 'quiz';
  return null;
}

export function normalizeExamCoreTitle(raw: string): string {
  let current = normalizeCompareText(raw);
  if (!current) return '';
  while (EXAM_SUFFIX_RE.test(current)) {
    const next = current.replace(EXAM_SUFFIX_RE, '');
    if (next.length < 2) break;
    current = next;
  }
  return current;
}

export function computeNameSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;

  const shortStr = a.length <= b.length ? a : b;
  const longStr = a.length <= b.length ? b : a;
  if (shortStr.length >= 2 && longStr.includes(shortStr)) {
    return Math.max(0.82, shortStr.length / longStr.length);
  }

  if (a.length < 2 || b.length < 2) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const gram = a.slice(i, i + 2);
    bigramsA.set(gram, (bigramsA.get(gram) ?? 0) + 1);
  }

  let intersection = 0;
  const totalA = a.length - 1;
  const totalB = b.length - 1;
  for (let i = 0; i < b.length - 1; i++) {
    const gram = b.slice(i, i + 2);
    const count = bigramsA.get(gram) ?? 0;
    if (count > 0) {
      intersection += 1;
      bigramsA.set(gram, count - 1);
    }
  }

  return (2 * intersection) / (totalA + totalB);
}

function normalizeTeacherName(raw?: string): string {
  const cleaned = normalizeCompareText(raw || '');
  if (!cleaned || cleaned === '自主未知' || cleaned === '未知' || cleaned === '待定') {
    return '';
  }
  return cleaned;
}

function normalizeLocationName(raw?: string): string {
  const cleaned = normalizeCompareText(raw || '');
  if (!cleaned || cleaned === '待定教室' || cleaned === '考场待定' || cleaned === '待定') {
    return '';
  }
  return cleaned;
}

function weeksOverlap(a?: number[], b?: number[]): boolean {
  if (!a || a.length === 0 || !b || b.length === 0) return true;
  const setB = new Set(b);
  return a.some((w) => setB.has(w));
}

function slotsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  const minA = Math.min(aStart, aEnd);
  const maxA = Math.max(aStart, aEnd);
  const minB = Math.min(bStart, bEnd);
  const maxB = Math.max(bStart, bEnd);
  return Math.max(minA, minB) <= Math.min(maxA, maxB);
}

function parseClockMinutes(clock?: string): number | null {
  if (!clock) return null;
  const m = clock.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function findSimilarCourses(
  draft: CourseDraftForMatch,
  existingCourses: Course[],
  existingSchedules: CourseSchedule[],
  options?: { excludeCourseId?: string; timeSlots?: TimeSlot[] }
): CourseMatchCandidate[] {
  const coreDraft = normalizeCourseCoreTitle(draft.name);
  if (!coreDraft) return [];

  const draftTeachers = new Set<string>();
  const globalDraftTeacher = normalizeTeacherName(draft.teacher);
  if (globalDraftTeacher) draftTeachers.add(globalDraftTeacher);
  const draftLocations = new Set<string>();
  for (const s of draft.schedules) {
    const t = normalizeTeacherName(s.teacher);
    if (t) draftTeachers.add(t);
    const l = normalizeLocationName(s.location);
    if (l) draftLocations.add(l);
  }

  const results: CourseMatchCandidate[] = [];

  for (const course of existingCourses) {
    if (options?.excludeCourseId && course.id === options.excludeCourseId) {
      continue;
    }

    const coreExisting = normalizeCourseCoreTitle(course.name);
    if (!coreExisting) continue;

    const courseSchedules = existingSchedules.filter((s) => s.courseId === course.id);
    const minCoreLen = Math.min(coreDraft.length, coreExisting.length);
    const nameExact = coreDraft === coreExisting;
    const nameSim = nameExact ? 1 : computeNameSimilarity(coreDraft, coreExisting);

    let overlapLabel = '';
    for (const ns of draft.schedules) {
      for (const es of courseSchedules) {
        if (
          ns.dayOfWeek === es.dayOfWeek &&
          slotsOverlap(ns.startSlot, ns.endSlot, es.startSlot, es.endSlot) &&
          weeksOverlap(ns.weeks, es.weeks)
        ) {
          const dayLabel = WEEKDAY_NAMES[es.dayOfWeek] || `周${es.dayOfWeek}`;
          const overlapStart = Math.max(
            Math.min(ns.startSlot, ns.endSlot),
            Math.min(es.startSlot, es.endSlot)
          );
          const overlapEnd = Math.min(
            Math.max(ns.startSlot, ns.endSlot),
            Math.max(es.startSlot, es.endSlot)
          );
          overlapLabel = `${dayLabel} ${formatSlotRangeLabel(
            options?.timeSlots ?? [],
            overlapStart,
            overlapEnd
          )}`;
          break;
        }
      }
      if (overlapLabel) break;
    }
    const hasTimeOverlap = Boolean(overlapLabel);

    const existingTeachers = new Set<string>();
    const globalExistingTeacher = normalizeTeacherName(course.teacher);
    if (globalExistingTeacher) existingTeachers.add(globalExistingTeacher);
    const existingLocations = new Set<string>();
    for (const es of courseSchedules) {
      const t = normalizeTeacherName(es.teacher);
      if (t) existingTeachers.add(t);
      const l = normalizeLocationName(es.location);
      if (l) existingLocations.add(l);
    }

    const sameTeacher = Array.from(draftTeachers).some((t) => existingTeachers.has(t));
    const sameLocation = Array.from(draftLocations).some((l) => existingLocations.has(l));

    const matched =
      nameExact ||
      (nameSim >= 0.72 && minCoreLen >= 2) ||
      (hasTimeOverlap && (nameSim >= 0.45 || (sameTeacher && sameLocation)));

    if (!matched) continue;

    let score = 0;
    const reasons: string[] = [];

    if (nameExact) {
      score += 70;
      reasons.push('课程名称相同');
    } else if (nameSim >= 0.72 && minCoreLen >= 2) {
      score += 50;
      reasons.push('课程名称相近');
    } else if (nameSim >= 0.45) {
      score += 20;
    }

    if (hasTimeOverlap) {
      score += 35;
      reasons.push(`上课时间重叠（${overlapLabel}）`);
    }

    if (sameTeacher) {
      score += 15;
      reasons.push('授课教师相同');
    }

    if (sameLocation) {
      score += 10;
      reasons.push('上课教室相同');
    }

    results.push({
      course,
      schedules: courseSchedules,
      score,
      reasons,
    });
  }

  return results.sort((a, b) => b.score - a.score);
}

export function findSimilarExams(
  draft: ExamDraftForMatch,
  existingExams: ExamItem[],
  options?: { excludeExamId?: string }
): ExamMatchCandidate[] {
  const fullDraft = normalizeCompareText(draft.title);
  const coreDraft = normalizeExamCoreTitle(draft.title);
  if (!fullDraft && !coreDraft) return [];

  const catDraft = extractExamCategory(draft.title);
  const draftLoc = normalizeLocationName(draft.location);
  const draftStart = parseClockMinutes(draft.startTime);
  const draftEnd = parseClockMinutes(draft.endTime);

  const results: ExamMatchCandidate[] = [];

  for (const exam of existingExams) {
    if (options?.excludeExamId && exam.id === options.excludeExamId) {
      continue;
    }

    const fullExisting = normalizeCompareText(exam.title);
    const coreExisting = normalizeExamCoreTitle(exam.title);
    const catExisting = extractExamCategory(exam.title);

    const fullNameExact = Boolean(fullDraft && fullDraft === fullExisting);
    const coreExact = Boolean(coreDraft && coreDraft === coreExisting);
    const minCoreLen = Math.min(coreDraft.length, coreExisting.length);
    const nameSim = coreExact ? 1 : computeNameSimilarity(coreDraft, coreExisting);
    const conflictingCategory = Boolean(catDraft && catExisting && catDraft !== catExisting);

    const sameCourseId = Boolean(draft.courseId && exam.courseId && draft.courseId === exam.courseId);
    const sameDate = Boolean(draft.date && exam.date && draft.date === exam.date);

    let timeOverlap = false;
    let timeNear = false;
    if (sameDate) {
      const exStart = parseClockMinutes(exam.startTime);
      const exEnd = parseClockMinutes(exam.endTime);
      if (draftStart !== null && exStart !== null) {
        if (Math.abs(draftStart - exStart) <= 60) {
          timeNear = true;
        }
        if (draftEnd !== null && exEnd !== null && draftStart < exEnd && exStart < draftEnd) {
          timeOverlap = true;
          timeNear = true;
        }
      }
    }

    const exLoc = normalizeLocationName(exam.location);
    const sameLocation = Boolean(
      draftLoc &&
        exLoc &&
        (draftLoc === exLoc ||
          (Math.min(draftLoc.length, exLoc.length) >= 3 &&
            (draftLoc.includes(exLoc) || exLoc.includes(draftLoc))))
    );

    const matched =
      (!conflictingCategory || timeOverlap) &&
      (fullNameExact ||
        (coreExact && minCoreLen >= 2 && !conflictingCategory) ||
        (nameSim >= 0.72 && minCoreLen >= 2 && !conflictingCategory) ||
        (sameCourseId && !conflictingCategory && (sameDate || nameSim >= 0.4)) ||
        (sameDate && timeOverlap && (nameSim >= 0.4 || sameLocation)));

    if (!matched) continue;

    let score = 0;
    const reasons: string[] = [];

    if (fullNameExact) {
      score += 70;
      reasons.push('考试名称相同');
    } else if (coreExact && minCoreLen >= 2 && !conflictingCategory) {
      score += 60;
      reasons.push('考试科目相同');
    } else if (nameSim >= 0.72 && minCoreLen >= 2 && !conflictingCategory) {
      score += 48;
      reasons.push('考试名称相近');
    }

    if (sameCourseId) {
      score += 45;
      reasons.push('关联同一门课程');
    }

    if (sameDate && timeNear) {
      score += 30;
      reasons.push('考试时间相近/重叠');
    } else if (sameDate) {
      score += 15;
      reasons.push('同一天考试');
    }

    if (sameLocation) {
      score += 10;
      reasons.push('考场相同');
    }

    if (conflictingCategory && !timeOverlap) {
      score -= 40;
    }

    if (reasons.length === 0) {
      reasons.push('安排高度相似');
    }

    results.push({ exam, score, reasons });
  }

  return results.sort((a, b) => b.score - a.score);
}
