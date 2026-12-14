import type { AppState, Course, ExamItem, TaskItem } from '@/types/models';

export const SAMPLE_COURSE_IDS = new Set([
  'c-ds',
  'c-math',
  'c-eng',
  'c-arch',
  'c-pe',
  'c-self',
]);

export const SAMPLE_EXAM_IDS = new Set(['ex-1', 'ex-2']);

export const SAMPLE_TASK_IDS = new Set([
  't-1',
  't-2',
  't-3',
  't-4',
  't-5',
  't-6',
]);

export function isSampleCourse(course: Pick<Course, 'id' | 'isSample'>): boolean {
  if (course.isSample === false) return false;
  if (course.isSample === true) return true;
  return SAMPLE_COURSE_IDS.has(course.id);
}

export function isSampleExam(exam: Pick<ExamItem, 'id' | 'isSample'>): boolean {
  if (exam.isSample === false) return false;
  if (exam.isSample === true) return true;
  return SAMPLE_EXAM_IDS.has(exam.id);
}

export function isSampleTask(task: Pick<TaskItem, 'id' | 'isSample'>): boolean {
  if (task.isSample === false) return false;
  if (task.isSample === true) return true;
  return SAMPLE_TASK_IDS.has(task.id);
}

export function collectRealCourses(state: AppState): Course[] {
  const byId = new Map<string, Course>();
  for (const tt of state.timetables ?? []) {
    for (const c of tt.courses ?? []) {
      if (!isSampleCourse(c)) {
        byId.set(c.id, c);
      }
    }
  }
  for (const c of state.courses ?? []) {
    if (!isSampleCourse(c)) {
      byId.set(c.id, c);
    }
  }
  return Array.from(byId.values());
}

export function collectRealExams(state: AppState): ExamItem[] {
  const byId = new Map<string, ExamItem>();
  for (const tt of state.timetables ?? []) {
    for (const ex of tt.exams ?? []) {
      if (!isSampleExam(ex)) {
        byId.set(ex.id, ex);
      }
    }
  }
  for (const ex of state.exams ?? []) {
    if (!isSampleExam(ex)) {
      byId.set(ex.id, ex);
    }
  }
  return Array.from(byId.values());
}

export function hasSampleData(state: AppState): boolean {
  if (state.courses.some(isSampleCourse)) return true;
  if (state.exams.some(isSampleExam)) return true;
  if (state.tasks.some(isSampleTask)) return true;
  return (state.timetables ?? []).some(
    (tt) => tt.courses.some(isSampleCourse) || tt.exams.some(isSampleExam)
  );
}
