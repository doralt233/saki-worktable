import { describe, expect, it } from 'vitest';
import type { Course, CourseSchedule, ExamItem } from '@/types/models';
import {
  computeNameSimilarity,
  extractExamCategory,
  findSimilarCourses,
  findSimilarExams,
  normalizeCompareText,
  normalizeExamCoreTitle,
} from '@/utils/duplicateDetection';

const sampleCourses: Course[] = [
  {
    id: 'c-ds',
    name: '数据结构与算法',
    teacher: '陈老师',
    color: 'sky',
    source: 'tcu_import',
  },
  {
    id: 'c-math',
    name: '高等数学 A',
    teacher: '王老师',
    color: 'indigo',
    source: 'custom',
  },
  {
    id: 'c-eng',
    name: '大学英语',
    teacher: '李老师',
    color: 'emerald',
    source: 'custom',
  },
];

const sampleSchedules: CourseSchedule[] = [
  {
    id: 's-ds-1',
    courseId: 'c-ds',
    dayOfWeek: 1,
    startSlot: 3,
    endSlot: 4,
    location: '明德楼 302',
    weeks: [1, 2, 3, 4, 5, 6, 7, 8],
  },
  {
    id: 's-math-1',
    courseId: 'c-math',
    dayOfWeek: 2,
    startSlot: 1,
    endSlot: 2,
    location: '笃行楼 105',
    weeks: [1, 2, 3, 4, 5, 6],
  },
  {
    id: 's-eng-1',
    courseId: 'c-eng',
    dayOfWeek: 4,
    startSlot: 5,
    endSlot: 6,
    location: '外语楼 201',
    weeks: [1, 2, 3, 4],
  },
];

const sampleExams: ExamItem[] = [
  {
    id: 'ex-ds',
    title: '数据结构与算法 · 期末考试',
    courseId: 'c-ds',
    date: '2026-12-28',
    startTime: '09:00',
    endTime: '11:00',
    location: '现代教育中心 B201',
    autoReminderMinutes: [1440, 60],
  },
  {
    id: 'ex-math-mid',
    title: '高等数学 期中考试',
    courseId: 'c-math',
    date: '2026-11-12',
    startTime: '14:00',
    endTime: '16:00',
    location: '教学楼 102',
    autoReminderMinutes: [1440, 60],
  },
];

describe('duplicateDetection', () => {
  it('规范化文本与考试核心标题提取正常', () => {
    expect(normalizeCompareText('(0102) 数据结构·与算法 ')).toBe('数据结构与算法');
    expect(normalizeExamCoreTitle('数据结构与算法 · 期末考试')).toBe('数据结构与算法');
    expect(normalizeExamCoreTitle('数据结构（A卷）')).toBe('数据结构');
    expect(extractExamCategory('高等数学 期中考试')).toBe('midterm');
    expect(extractExamCategory('高等数学 期末考试')).toBe('final');
    expect(extractExamCategory('数据结构 补考')).toBe('makeup');
    expect(computeNameSimilarity('数据结构', '数据结构与算法')).toBeGreaterThanOrEqual(0.8);
  });

  it('课程检测能命中重名、模糊名与同时间同师地，且排除无关课程与自身', () => {
    // 1. 精确重名（即使改了上课时间）
    const exactHits = findSimilarCourses(
      {
        name: '数据结构与算法',
        teacher: '陈老师',
        schedules: [{ dayOfWeek: 5, startSlot: 1, endSlot: 2, location: '新教室', weeks: [9, 10] }],
      },
      sampleCourses,
      sampleSchedules
    );
    expect(exactHits[0]?.course.id).toBe('c-ds');
    expect(exactHits[0]?.reasons).toContain('课程名称相同');

    // 2. 模糊相近名
    const fuzzyHits = findSimilarCourses(
      {
        name: '数据结构',
        teacher: '自主/未知',
        schedules: [{ dayOfWeek: 6, startSlot: 1, endSlot: 2, weeks: [1] }],
      },
      sampleCourses,
      sampleSchedules
    );
    expect(fuzzyHits[0]?.course.id).toBe('c-ds');
    expect(fuzzyHits[0]?.reasons).toContain('课程名称相近');

    // 3. 同一时间不同名但同教师且同教室也能识别
    const slotOverlapHits = findSimilarCourses(
      {
        name: '算法设计与实践',
        teacher: '陈老师',
        schedules: [{ dayOfWeek: 1, startSlot: 3, endSlot: 4, location: '明德楼 302', weeks: [3] }],
      },
      sampleCourses,
      sampleSchedules
    );
    expect(slotOverlapHits[0]?.course.id).toBe('c-ds');
    expect(slotOverlapHits[0]?.reasons.some((r) => r.startsWith('上课时间重叠'))).toBe(true);

    // 4. 仅时间重叠但完全不同名/不同老师/不同教室（例如并排双课）不误报
    const parallelOther = findSimilarCourses(
      {
        name: '体育排球',
        teacher: '赵老师',
        schedules: [{ dayOfWeek: 1, startSlot: 3, endSlot: 4, location: '南区操场', weeks: [3] }],
      },
      sampleCourses,
      sampleSchedules
    );
    expect(parallelOther).toHaveLength(0);

    // 5. excludeCourseId 生效
    const excluded = findSimilarCourses(
      {
        name: '数据结构与算法',
        teacher: '陈老师',
        schedules: [],
      },
      sampleCourses,
      sampleSchedules,
      { excludeCourseId: 'c-ds' }
    );
    expect(excluded).toHaveLength(0);
  });

  it('考试检测能识别重名/剥离后缀/关联课程并避开期中期末互斥', () => {
    // 1. 剥离「期末考试」后缀及更改考场时间仍匹配更新
    const suffixHits = findSimilarExams(
      {
        title: '数据结构与算法',
        date: '2026-12-30',
        startTime: '14:30',
        endTime: '16:30',
        location: '教三 405',
      },
      sampleExams
    );
    expect(suffixHits[0]?.exam.id).toBe('ex-ds');
    expect(suffixHits[0]?.reasons).toContain('考试科目相同');

    // 2. 关联同一门课程且日期接近
    const linkedHits = findSimilarExams(
      {
        title: 'CS101 结业考核',
        courseId: 'c-ds',
        date: '2026-12-28',
        startTime: '09:00',
        endTime: '11:00',
        location: '待定',
      },
      sampleExams
    );
    expect(linkedHits[0]?.exam.id).toBe('ex-ds');

    // 3. 期中考试与期末考试不互相误判为重复考试
    const categoryConflict = findSimilarExams(
      {
        title: '高等数学 期末考试',
        courseId: 'c-math',
        date: '2027-01-10',
        startTime: '09:00',
        endTime: '11:00',
        location: '教学楼 102',
      },
      sampleExams
    );
    expect(categoryConflict).toHaveLength(0);

    // 4. excludeExamId 生效
    const excluded = findSimilarExams(
      {
        title: '数据结构与算法 · 期末考试',
        courseId: 'c-ds',
        date: '2026-12-28',
        startTime: '09:00',
        endTime: '11:00',
        location: '现代教育中心 B201',
      },
      sampleExams,
      { excludeExamId: 'ex-ds' }
    );
    expect(excluded).toHaveLength(0);
  });
});
