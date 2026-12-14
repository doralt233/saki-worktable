import { describe, expect, it, vi } from 'vitest';
import {
  parseExtractedPayload,
  parseScheduleHtml,
  parseScheduleText,
  parseSlotExpression,
  parseWeekExpression,
} from '@/utils/scheduleParser';
import { reconstructScheduleFromPdfPages } from '@/utils/pdfScheduleParser';
import {
  classifyQuadrant,
  sortTasksByPriority,
} from '@/utils/taskPriority';
import {
  assignOverlapColumns,
  exportToICS,
  getWeekDateRange,
  resolveWeekSessions,
} from '@/utils/scheduleResolver';
import {
  AI_PROVIDER_PRESETS,
  createEmptyState,
  createSampleState,
} from '@/data/sampleData';
import type { Course, CourseSchedule, TaskItem } from '@/types/models';
import {
  clearAllBackHandlers,
  popAndRunBackHandler,
  pushBackHandler,
} from '@/utils/backNavigation';
import {
  evaluateAchievements,
  reconcileAchievementsAndStats,
  stopAllPianoNotes,
  triggerConfetti,
} from '@/utils/celebration';
import {
  HARUHIKAGE_PIANO_SCORE,
  HARUHIKAGE_TOTAL_MS,
  noteToFrequency,
  noteToPianoKeyLabel,
} from '@/utils/haruhikage';
import {
  checkDueReminders,
  collectUpcomingReminderEvents,
} from '@/services/reminderScheduler';
import {
  extractActionSubtasks,
  extractLocation,
  parseNoticeBlock,
  parseNoticesText,
} from '@/utils/noticeParser';
import {
  extractJsonObjectFromAiText,
  requestAiJsonCompletion,
  resolveChatCompletionsUrl,
  summarizeMemoWithAi,
} from '@/services/aiMemoService';
import {
  compactScheduleSourceForAi,
  parseExtractedPayloadWithAi,
  parseScheduleTextWithAi,
} from '@/services/aiScheduleService';
import {
  applyImportToState,
  clampFontScale,
  createTimetableInState,
  deleteTimetableInState,
  normalizeAppState,
  normalizeTypography,
  renameTimetableInState,
  switchTimetableInState,
} from '@/utils/timetableProfiles';

describe('scheduleParser', () => {
  it('parses contiguous, odd/even, and mixed week expressions', () => {
    expect(parseWeekExpression('1-4(周)')).toEqual([1, 2, 3, 4]);
    expect(parseWeekExpression('1-8,10-12周(单)')).toEqual([1, 3, 5, 7, 11]);
    expect(parseWeekExpression('2-8(双)')).toEqual([2, 4, 6, 8]);
    expect(parseWeekExpression('第3,5,7周')).toEqual([3, 5, 7]);
  });

  it('parses slot ranges cleanly', () => {
    expect(parseSlotExpression('[01-02节]')).toEqual({
      startSlot: 1,
      endSlot: 2,
    });
    expect(parseSlotExpression('第5-6节')).toEqual({
      startSlot: 5,
      endSlot: 6,
    });
  });

  it('parses Qiangzhi (#kbtable) schedule HTML accurately', () => {
    const html = `
      <table id="kbtable">
        <tr>
          <th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th>
        </tr>
        <tr>
          <td>第一二节</td>
          <td>
            <div class="kbcontent">
              数据结构<br>
              <font title="老师">张老师</font><br>
              <font title="周次(节次)">1-8(周)[01-02节]</font><br>
              <font title="教室">现代教育中心 B302</font>
              ---------------------
              算法实训<br>
              <font title="老师">李老师</font><br>
              <font title="周次(节次)">9-16(双)[01-02节]</font><br>
              <font title="教室">实验楼 501</font>
            </div>
          </td>
          <td></td><td></td><td></td><td></td>
        </tr>
      </table>
    `;
    const res = parseScheduleHtml(html);
    expect(res.strategyUsed).toBe('qiangzhi');
    expect(res.courses).toHaveLength(2);
    expect(res.schedules[0]).toMatchObject({
      dayOfWeek: 1,
      startSlot: 1,
      endSlot: 2,
      location: '现代教育中心 B302',
      weeks: [1, 2, 3, 4, 5, 6, 7, 8],
    });
    expect(res.schedules[1].weeks).toEqual([10, 12, 14, 16]);
  });

  it('parses Zhengfang (#kbgrid_table_0) schedule HTML', () => {
    const html = `
      <table id="kbgrid_table_0">
        <tr>
          <th>时间</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th>
        </tr>
        <tr>
          <td>1-2节</td>
          <td></td>
          <td>
            <div class="timetable_con">
              <p>大学物理</p>
              <p>1-16周 第1-2节</p>
              <p>东配楼 301</p>
              <p>王教授</p>
            </div>
          </td>
          <td></td><td></td><td></td>
        </tr>
      </table>
    `;
    const res = parseScheduleHtml(html);
    expect(res.strategyUsed).toBe('zhengfang');
    expect(res.courses[0].name).toBe('大学物理');
    expect(res.schedules[0].dayOfWeek).toBe(2);
    expect(res.schedules[0].location).toBe('东配楼 301');
  });

  it('parses TCU screenshot-style colspan side-by-side courses, multi-line teachers, locations, and time slots', () => {
    const tcuHtml = `
      <table>
        <tr>
          <th>节次/时间</th>
          <th>星期一</th>
          <th colspan="2">星期二</th>
          <th colspan="2">星期三</th>
          <th colspan="2">星期四</th>
          <th>星期五</th>
        </tr>
        <tr>
          <td rowspan="4">上午</td>
          <td>第一节(08:00-08:45)</td>
          <td rowspan="2"></td>
          <td rowspan="2" colspan="2">体育 (1) _06<br>杨斌*<br>4-17 周<br>1-2节<br>校本部操场风雨操场-羽毛球场</td>
          <td rowspan="2" colspan="2">思想道德与法治_01<br>张宏瑾*<br>4-13周<br>1-2节<br>校本部东配506</td>
          <td rowspan="2">建筑环境与能源应用专业导<br>论_01<br>王宇* 李艳菊 曹为学 李军<br>（燃）<br>16-17周<br>1-2节<br>校本部西配403</td>
          <td rowspan="2">机械图学B (1) _03<br>童磊*<br>6-15周<br>1-2节<br>校本部东配204</td>
          <td rowspan="2">思想道德与法治_01<br>张宏瑾*<br>4-13周<br>1-2节<br>校本部东配506</td>
        </tr>
        <tr><td>第二节(08:50-09:35)</td></tr>
        <tr>
          <td>第三节(10:05-10:50)</td>
          <td rowspan="2">高等数学A (1) _16<br>尚为民*<br>4-15周<br>3-4节<br>校本部东配206</td>
          <td rowspan="2">建筑环境与能源应用专业导论_01<br>王宇* 李艳菊 曹为学 李军<br>（燃）<br>16-17周<br>3-4节<br>校本部西配403</td>
          <td rowspan="2">机械图学B (1) _03<br>童磊*<br>6-14周<br>3-4节<br>校本部东配204</td>
          <td rowspan="2" colspan="2">高等数学A (1) _16<br>尚为民*<br>4-15周<br>3-4节<br>校本部东配206</td>
          <td rowspan="2">工程化学_04<br>陈培丽*<br>8-11,14-15周<br>3-4节<br>校本部东配504</td>
          <td rowspan="2">工程化学_04<br>陈培丽*<br>12-13周<br>3-4节<br>校本部虚拟教室102</td>
          <td rowspan="2">高等数学A (1) _16<br>尚为民*<br>4-15周<br>3-4节<br>校本部东配206</td>
        </tr>
        <tr><td>第四节(10:55-11:40)</td></tr>
        <tr>
          <td rowspan="4">下午</td>
          <td>第五节(14:00-14:45)</td>
          <td rowspan="2">大学英语 (1) _42<br>张晓杰*<br>4-15 周<br>5-6节<br>校本部行知楼901</td>
          <td rowspan="2">工程化学_04<br>陈培丽*<br>8-11,14-15周<br>5-6节<br>校本部东配504</td>
          <td rowspan="2">工程化学_04<br>陈培丽*<br>12-13周<br>5-6节<br>校本部虚拟教室102</td>
          <td rowspan="2">大学英语 (1) _42<br>张晓杰*<br>4-5,7,9,11,13,15 周<br>5-6节<br>校本部行知楼901</td>
          <td rowspan="2">大学英语 (1) _42<br>张晓杰*<br>5-14周双周<br>5-6节<br>校本部文法楼301</td>
          <td rowspan="2">机械图学B (1) _03<br>童磊*<br>第15周<br>5-6节<br>校本部东配204</td>
          <td rowspan="2">健康教育_13<br>曹跃*<br>9-10周<br>5-6节<br>校本部现代教育中心B301</td>
          <td rowspan="2">心理健康教育_08<br>沙翠霞*<br>6-13周<br>5-6节<br>校本部西配103</td>
        </tr>
        <tr><td>第六节(14:50-15:35)</td></tr>
        <tr>
          <td>第七节(16:00-16:45)</td>
          <td rowspan="2">劳动教育理论_11<br>尹航*<br>第11周<br>7-8节<br>校本部西配203</td>
          <td rowspan="2" colspan="2"></td>
          <td rowspan="2" colspan="2"></td>
          <td rowspan="2" colspan="2"></td>
          <td></td>
        </tr>
        <tr><td>第八节(16:50-17:35)</td><td></td></tr>
      </table>
    `;

    const res = parseScheduleHtml(tcuHtml);

    // 1. All 8 time slots auto-detected accurately
    expect(res.extractedTimeSlots).toHaveLength(8);
    expect(res.extractedTimeSlots?.[0]).toEqual({
      index: 1,
      start: '08:00',
      end: '08:45',
      period: 'morning',
    });
    expect(res.extractedTimeSlots?.[7]).toEqual({
      index: 8,
      start: '16:50',
      end: '17:35',
      period: 'afternoon',
    });

    // 2. Both side-by-side courses in Thursday 1-2 & 3-4, Wed 5-6, Tue 5-6 are captured
    const thu12 = res.entries.filter(
      (e) => e.dayOfWeek === 4 && e.startSlot === 1 && e.endSlot === 2
    );
    expect(thu12).toHaveLength(2);
    expect(thu12[0].name).toBe('建筑环境与能源应用专业导论_01');
    expect(thu12[0].teacher).toBe('王宇* 李艳菊 曹为学 李军 （燃）');
    expect(thu12[0].weeks).toEqual([16, 17]);
    expect(thu12[0].location).toBe('校本部西配403');
    expect(thu12[1].name).toBe('机械图学B (1) _03');
    expect(thu12[1].weeks).toEqual([6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

    const wed56 = res.entries.filter(
      (e) => e.dayOfWeek === 3 && e.startSlot === 5
    );
    expect(wed56).toHaveLength(2);
    expect(wed56.find((e) => e.location === '校本部行知楼901')?.weeks).toEqual([
      4, 5, 7, 9, 11, 13, 15,
    ]);
    expect(wed56.find((e) => e.location === '校本部文法楼301')?.weeks).toEqual([
      6, 8, 10, 12, 14,
    ]);

    const thu34 = res.entries.filter(
      (e) => e.dayOfWeek === 4 && e.startSlot === 3
    );
    expect(thu34).toHaveLength(2);
    expect(thu34[0].weeks).toEqual([8, 9, 10, 11, 14, 15]);
    expect(thu34[1].weeks).toEqual([12, 13]);
    expect(thu34[1].location).toBe('校本部虚拟教室102');

    // 3. Single week & long location
    expect(
      res.entries.find((e) => e.name.includes('体育'))?.location
    ).toBe('校本部操场风雨操场-羽毛球场');
    expect(
      res.entries.find((e) => e.name.includes('劳动教育理论'))?.weeks
    ).toEqual([11]);
  });

  it('parses multiple courses stacked as child divs inside a single td', () => {
    const stackedHtml = `
      <table>
        <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th></tr>
        <tr>
          <td>1-2节</td>
          <td>
            <div>工程化学_04<br>陈培丽*<br>8-11,14-15周<br>1-2节<br>校本部东配504</div>
            <div>工程化学_04<br>陈培丽*<br>12-13周<br>1-2节<br>校本部虚拟教室102</div>
          </td>
          <td></td><td></td><td></td><td></td>
        </tr>
      </table>
    `;
    const res = parseScheduleHtml(stackedHtml);
    expect(res.entries).toHaveLength(2);
    expect(res.entries[0].weeks).toEqual([8, 9, 10, 11, 14, 15]);
    expect(res.entries[1].weeks).toEqual([12, 13]);
    expect(res.entries[1].location).toBe('校本部虚拟教室102');
  });
});

describe('taskPriority', () => {
  const now = new Date('2026-12-06T12:00:00');

  it('raises urgent deadline tasks above non-urgent tasks and puts completed last', () => {
    const tasks: TaskItem[] = [
      {
        id: 'far',
        title: '重要但还早的论文',
        importance: 3,
        dueAt: '2026-12-20T12:00',
        tags: [],
        subtasks: [],
        completed: false,
        reminders: [],
        createdAt: '2026-12-01T10:00:00Z',
      },
      {
        id: 'urgent',
        title: '今晚截止的实验报告',
        importance: 3,
        dueAt: '2026-12-06T20:00',
        tags: [],
        subtasks: [],
        completed: false,
        reminders: [],
        createdAt: '2026-12-02T10:00:00Z',
      },
      {
        id: 'done',
        title: '已完成项',
        importance: 3,
        dueAt: '2026-12-06T13:00',
        tags: [],
        subtasks: [],
        completed: true,
        completedAt: '2026-12-06T11:00:00Z',
        reminders: [],
        createdAt: '2026-12-01T08:00:00Z',
      },
    ];

    const sorted = sortTasksByPriority(tasks, now);
    expect(sorted.map((x) => x.task.id)).toEqual(['urgent', 'far', 'done']);
    expect(classifyQuadrant(tasks[1], now)).toBe('do_first');
    expect(classifyQuadrant(tasks[0], now)).toBe('schedule');
  });
});

describe('scheduleResolver & ICS export', () => {
  it('applies single-week overrides, cancellations, and day swaps without mutating base schedule', () => {
    const state = createEmptyState(new Date('2026-09-07T08:00:00'));
    state.semester.startDate = '2026-09-07'; // Monday Week 1
    state.courses = [
      { id: 'c1', name: '高等数学', teacher: '张老师', color: 'sky', source: 'custom' },
      { id: 'c2', name: '大学英语', teacher: '李老师', color: 'mint', source: 'custom' },
    ];
    state.schedules = [
      {
        id: 's1',
        courseId: 'c1',
        dayOfWeek: 1,
        startSlot: 1,
        endSlot: 2,
        location: 'A101',
        weeks: [1, 2, 3],
      },
      {
        id: 's2',
        courseId: 'c2',
        dayOfWeek: 3,
        startSlot: 3,
        endSlot: 4,
        location: 'B202',
        weeks: [1, 2, 3],
      },
    ];
    // Week 2: s1 moves to B505, s2 cancelled
    state.overrides = [
      {
        id: 'ov1',
        scheduleId: 's1',
        week: 2,
        type: 'modify',
        newLocation: 'B505',
        note: '临时换教室',
      },
      {
        id: 'ov2',
        scheduleId: 's2',
        week: 2,
        type: 'cancel',
      },
    ];
    // Week 3 Saturday uses Wednesday's schedule
    const week3Days = getWeekDateRange(state.semester, 3).days;
    const saturdayYmd = week3Days[5].ymd;
    state.daySwaps = [
      {
        id: 'sw1',
        targetDate: saturdayYmd,
        useDayOfWeek: 3,
        label: '周六补周三课',
      },
    ];

    const week1 = resolveWeekSessions(state, 1);
    expect(week1.sessions).toHaveLength(2);
    expect(week1.sessions[0].location).toBe('A101');

    const week2 = resolveWeekSessions(state, 2);
    expect(week2.sessions).toHaveLength(1);
    expect(week2.sessions[0].location).toBe('B505');
    expect(week2.sessions[0].isOverridden).toBe(true);

    const week3 = resolveWeekSessions(state, 3);
    const satSessions = week3.sessions.filter((s) => s.dayOfWeek === 6);
    expect(satSessions).toHaveLength(1);
    expect(satSessions[0].course.name).toBe('大学英语');

    const ics = exportToICS(state);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('SUMMARY:高等数学');
    expect(ics).toContain('LOCATION:B505');
  });

  it('slices overlapping active and non-current-week cards side-by-side without overlap', () => {
    const layout = assignOverlapColumns([
      { id: 'ghost-a', startSlot: 1, endSlot: 2, priority: 1 },
      { id: 'ghost-b', startSlot: 1, endSlot: 2, priority: 1 },
      { id: 'active-c', startSlot: 3, endSlot: 4, priority: 0 },
      { id: 'ghost-d', startSlot: 3, endSlot: 4, priority: 1 },
      { id: 'solo-e', startSlot: 7, endSlot: 8, priority: 0 },
    ]);

    expect(layout.get('ghost-a')).toEqual({
      id: 'ghost-a',
      colIndex: 0,
      colCount: 2,
    });
    expect(layout.get('ghost-b')).toEqual({
      id: 'ghost-b',
      colIndex: 1,
      colCount: 2,
    });
    expect(layout.get('active-c')).toEqual({
      id: 'active-c',
      colIndex: 0,
      colCount: 2,
    });
    expect(layout.get('ghost-d')).toEqual({
      id: 'ghost-d',
      colIndex: 1,
      colCount: 2,
    });
    expect(layout.get('solo-e')).toEqual({
      id: 'solo-e',
      colIndex: 0,
      colCount: 1,
    });
  });
});

describe('multi-timetable profiles, import modes & typography', () => {
  it('migrates legacy single-timetable state cleanly and switches isolated timetables', () => {
    const legacy = createEmptyState(new Date('2026-09-07T08:00:00'));
    delete legacy.timetables;
    delete legacy.activeTimetableId;
    legacy.courses = [
      { id: 'c1', name: '高等数学', teacher: '张老师', color: 'sky', source: 'custom' },
    ];
    legacy.schedules = [
      {
        id: 's1',
        courseId: 'c1',
        dayOfWeek: 1,
        startSlot: 1,
        endSlot: 2,
        location: 'A101',
        weeks: [1, 2, 3],
      },
    ];

    const normalized = normalizeAppState(legacy);
    expect(normalized.timetables).toHaveLength(1);
    expect(normalized.activeTimetableId).toBe('tt-default');
    expect(normalized.courses).toHaveLength(1);

    // Create blank second timetable
    const withSecond = createTimetableInState(normalized, '考研自习表');
    expect(withSecond.timetables).toHaveLength(2);
    expect(withSecond.courses).toHaveLength(0);
    const secondId = withSecond.activeTimetableId!;

    // Switch back to first timetable
    const backFirst = switchTimetableInState(withSecond, 'tt-default');
    expect(backFirst.courses).toHaveLength(1);
    expect(backFirst.courses[0].name).toBe('高等数学');

    // Rename & guard deletion when only 1 left
    const renamed = renameTimetableInState(backFirst, secondId, '二专课表');
    expect(renamed.timetables?.find((t) => t.id === secondId)?.name).toBe('二专课表');

    const afterDelete = deleteTimetableInState(renamed, secondId);
    expect(afterDelete.timetables).toHaveLength(1);
    const cannotDeleteLast = deleteTimetableInState(afterDelete, 'tt-default');
    expect(cannotDeleteLast.timetables).toHaveLength(1);
  });

  it('supports clear_all, replace_import, merge, and new-timetable import modes', () => {
    const base = createEmptyState(new Date('2026-09-07T08:00:00'));
    base.courses = [
      { id: 'c-old-imp', name: '旧教务课', teacher: '王', color: 'sky', source: 'tcu_import' },
      { id: 'c-custom', name: '自定义晚自习', teacher: '本人', color: 'mint', source: 'custom' },
    ];
    base.schedules = [
      {
        id: 's-old-imp',
        courseId: 'c-old-imp',
        dayOfWeek: 1,
        startSlot: 1,
        endSlot: 2,
        location: '101',
        weeks: [1, 2],
      },
      {
        id: 's-custom',
        courseId: 'c-custom',
        dayOfWeek: 3,
        startSlot: 9,
        endSlot: 10,
        location: '图书馆',
        weeks: [1, 2],
      },
    ];

    const incomingCourses: Course[] = [
      { id: 'c-new', name: '新导入课', teacher: '李', color: 'amber', source: 'tcu_import' },
    ];
    const incomingSchedules: CourseSchedule[] = [
      {
        id: 's-new',
        courseId: 'c-new',
        dayOfWeek: 2,
        startSlot: 3,
        endSlot: 4,
        location: '东配202',
        weeks: [1, 2, 3],
      },
    ];

    const replacedOnly = applyImportToState(base, incomingCourses, incomingSchedules, {
      mode: 'replace_import',
      targetTimetable: 'current',
    });
    expect(replacedOnly.courses.map((c) => c.name)).toEqual([
      '自定义晚自习',
      '新导入课',
    ]);

    const clearedAll = applyImportToState(base, incomingCourses, incomingSchedules, {
      mode: 'clear_all',
      targetTimetable: 'current',
    });
    expect(clearedAll.courses.map((c) => c.name)).toEqual(['新导入课']);

    const merged = applyImportToState(base, incomingCourses, incomingSchedules, {
      mode: 'merge',
      targetTimetable: 'current',
    });
    expect(merged.courses).toHaveLength(3);

    const asNewTable = applyImportToState(base, incomingCourses, incomingSchedules, {
      mode: 'clear_all',
      targetTimetable: 'new',
      newTimetableName: '下学期新表',
      extractedTimeSlots: [
        { index: 1, start: '08:10', end: '08:55', period: 'morning' },
      ],
    });
    expect(asNewTable.timetables).toHaveLength(2);
    expect(asNewTable.courses.map((c) => c.name)).toEqual(['新导入课']);
    expect(asNewTable.semester.timeSlots[0].start).toBe('08:10');
    const original = switchTimetableInState(asNewTable, 'tt-default');
    expect(original.courses).toHaveLength(2);
  });

  it('clamps font scale and normalizes typography settings safely', () => {
    expect(clampFontScale(0.5)).toBe(0.85);
    expect(clampFontScale(2)).toBe(1.35);
    expect(clampFontScale(1.15)).toBe(1.15);

    const typo = normalizeTypography({
      fontScale: 1.8,
      textColorLight: '#172554',
    });
    expect(typo.fontScale).toBe(1.35);
    expect(typo.fontFamilyId).toBe('system');
    expect(typo.textColorLight).toBe('#172554');
    expect(typo.customFonts).toEqual([]);
  });
});

describe('sample achievement filtering & back navigation stack', () => {
  it('initializes createSampleState with zero XP, empty dailyStats, and locked achievements', () => {
    const sample = createSampleState(new Date('2026-12-07T09:00:00'));
    expect(sample.totalXp).toBe(0);
    expect(sample.earlyCompletionsCount).toBe(0);
    expect(sample.dailyStats).toEqual({});
    expect(sample.achievements.every((a) => !a.unlockedAt && a.progress === 0)).toBe(
      true
    );
    expect(sample.courses.every((c) => c.isSample === true)).toBe(true);
    expect(sample.exams.every((e) => e.isSample === true)).toBe(true);
    expect(sample.tasks.every((t) => t.isSample === true)).toBe(true);
  });

  it('ignores sample courses/exams/tasks when evaluating achievements and counts real ones', () => {
    const sample = createSampleState(new Date('2026-12-07T09:00:00'));
    const evalSampleOnly = evaluateAchievements(sample);
    expect(evalSampleOnly.newlyUnlocked).toHaveLength(0);
    expect(
      evalSampleOnly.achievements.every((a) => a.progress === 0 && !a.unlockedAt)
    ).toBe(true);

    // Add real completed task, 4 real courses (across two timetables), and 1 real exam
    const withSecond = createTimetableInState(sample, '真实课表');
    const stateWithReal = {
      ...withSecond,
      courses: [
        { id: 'r-c1', name: '高数', teacher: '张', color: 'sky', source: 'custom' as const, isSample: false },
        { id: 'r-c2', name: '线代', teacher: '李', color: 'mint', source: 'custom' as const, isSample: false },
        { id: 'r-c3', name: '英语', teacher: '王', color: 'amber', source: 'custom' as const, isSample: false },
        { id: 'r-c4', name: '物理', teacher: '赵', color: 'teal', source: 'custom' as const, isSample: false },
      ],
      exams: [
        {
          id: 'r-ex1',
          title: '高数期中',
          date: '2026-12-20',
          startTime: '09:00',
          endTime: '11:00',
          location: '东配201',
          autoReminderMinutes: [60],
          isSample: false,
        },
      ],
      tasks: [
        ...withSecond.tasks,
        {
          id: 'r-t1',
          title: '真实任务',
          importance: 3 as const,
          tags: [],
          subtasks: [],
          completed: true,
          completedAt: '2026-12-07T09:10:00Z',
          reminders: [],
          createdAt: '2026-12-07T08:00:00Z',
          isSample: false,
        },
      ],
    };

    const evalReal = evaluateAchievements(stateWithReal);
    const unlockedIds = evalReal.newlyUnlocked.map((a) => a.id);
    expect(unlockedIds).toContain('first_blood');
    expect(unlockedIds).toContain('course_importer');
    expect(unlockedIds).toContain('exam_planner');
  });

  it('reconciles legacy sample-contaminated stats during normalizeAppState', () => {
    const legacy = createSampleState(new Date('2026-12-07T09:00:00'));
    legacy.totalXp = 170;
    legacy.earlyCompletionsCount = 1;
    legacy.dailyStats = {
      '2026-12-05': { date: '2026-12-05', completedCount: 2, highPriorityCompleted: 1, xpEarned: 60 },
    };
    legacy.achievements = legacy.achievements.map((a) =>
      a.id === 'course_importer'
        ? { ...a, progress: 6, unlockedAt: '2026-12-05T00:00:00Z' }
        : a
    );
    // Simulate older persisted items without explicit isSample flag
    legacy.courses = legacy.courses.map((c) => {
      const copy = { ...c };
      delete copy.isSample;
      return copy;
    });
    legacy.tasks = legacy.tasks.map((t) => {
      const copy = { ...t };
      delete copy.isSample;
      return copy;
    });

    const cleaned = reconcileAchievementsAndStats(normalizeAppState(legacy));
    expect(cleaned.totalXp).toBe(0);
    expect(cleaned.earlyCompletionsCount).toBe(0);
    expect(cleaned.dailyStats).toEqual({});
    const courseAch = cleaned.achievements.find((a) => a.id === 'course_importer');
    expect(courseAch?.progress).toBe(0);
    expect(courseAch?.unlockedAt).toBeUndefined();
  });

  it('handles LIFO back navigation handlers, reordering, and unregistration', () => {
    clearAllBackHandlers();
    const order: string[] = [];

    const unsubA = pushBackHandler('a', () => order.push('a'));
    const unsubB = pushBackHandler('b', () => order.push('b'));
    // Re-push 'a' to promote it above 'b'
    const unsubA2 = pushBackHandler('a', () => order.push('a2'));

    expect(popAndRunBackHandler()).toBe(true);
    expect(order).toEqual(['a2']);

    unsubB();
    unsubA();
    unsubA2();
    expect(popAndRunBackHandler()).toBe(false);
  });
});

describe('custom reminder times, task reminders & daily brief', () => {
  it('triggers task reminders via standalone remindAt even without dueAt, plus custom DDL offsets', () => {
    if (typeof localStorage !== 'undefined') localStorage.clear();
    const state = createEmptyState(new Date('2026-12-07T08:00:00'));
    state.settings.classReminderMinutes = 0;

    state.tasks = [
      {
        id: 'rem-only',
        title: '去取快递',
        importance: 2,
        remindAt: '2026-12-07T10:15',
        tags: [],
        subtasks: [],
        completed: false,
        reminders: [],
        createdAt: '2026-12-07T08:00:00Z',
        isSample: false,
      },
      {
        id: 'rem-custom-offset',
        title: '提交实验报告',
        importance: 3,
        dueAt: '2026-12-07T11:00',
        tags: [],
        subtasks: [],
        completed: false,
        reminders: [45, 0],
        createdAt: '2026-12-07T08:00:00Z',
        isSample: false,
      },
      {
        id: 'rem-muted-ddl',
        title: '关闭提醒的作业',
        importance: 1,
        dueAt: '2026-12-07T11:15',
        tags: [],
        subtasks: [],
        completed: false,
        reminders: [],
        createdAt: '2026-12-07T08:00:00Z',
        isSample: false,
      },
    ];

    const at1016 = checkDueReminders(state, new Date('2026-12-07T10:16:00'));
    expect(at1016.map((a) => a.title)).toEqual([
      '待办提醒 · 去取快递',
      'DDL 提醒 · 提交实验报告',
    ]);
    expect(at1016[1].body).toContain('45 分钟');

    // Exact deadline (offset 0) at 11:00 triggers; muted task at 11:15 - 60m does not force default [60]
    const at1100 = checkDueReminders(state, new Date('2026-12-07T11:00:30'));
    expect(at1100.map((a) => a.title)).toEqual(['DDL 提醒 · 提交实验报告']);
    expect(at1100[0].body).toContain('任务已到达截止时间');
  });

  it('supports custom class lead minutes, daily brief time, and collects upcoming Android events sorted', () => {
    if (typeof localStorage !== 'undefined') localStorage.clear();
    const state = createEmptyState(new Date('2026-12-07T07:00:00'));
    state.semester.startDate = '2026-12-07'; // Monday
    state.settings.classReminderMinutes = 20;
    state.settings.dailyBriefEnabled = true;
    state.settings.dailyBriefTime = '07:35';
    state.courses = [
      { id: 'c1', name: '高等数学', teacher: '张老师', color: 'sky', source: 'custom', isSample: false },
    ];
    state.schedules = [
      {
        id: 's1',
        courseId: 'c1',
        dayOfWeek: 1,
        startSlot: 1, // 08:00
        endSlot: 2,
        location: 'A101',
        weeks: [1],
      },
    ];
    state.tasks = [
      {
        id: 't1',
        title: '背单词',
        importance: 2,
        remindAt: '2026-12-07T07:50',
        tags: [],
        subtasks: [],
        completed: false,
        reminders: [],
        createdAt: '2026-12-07T07:00:00Z',
        isSample: false,
      },
    ];

    // Upcoming events from 07:00 in the next 4 hours: 07:35 brief, 07:40 class, 07:50 task
    const upcoming = collectUpcomingReminderEvents(
      state,
      new Date('2026-12-07T07:00:00'),
      4
    );
    expect(upcoming.map((e) => e.kind)).toEqual(['brief', 'class', 'task']);
    expect(upcoming[1].body).toContain('20 分钟后');

    // Verify due check at 07:36 (brief) and 07:41 (class)
    const briefAlerts = checkDueReminders(state, new Date('2026-12-07T07:36:00'));
    expect(briefAlerts).toHaveLength(1);
    expect(briefAlerts[0].kind).toBe('brief');

    const classAlerts = checkDueReminders(state, new Date('2026-12-07T07:41:00'));
    expect(classAlerts).toHaveLength(1);
    expect(classAlerts[0].kind).toBe('class');
    expect(classAlerts[0].body).toContain('20 分钟后');
  });
});

describe('noticeParser (one-click notice to memo import)', () => {
  const now = new Date('2026-12-07T12:32:00'); // Monday

  it('parses online course deadline notice with Week 14 Sunday 24:00, strips emoji/@mentions, and matches course', () => {
    const notice1 =
      '心理健康教育超星尔雅网课将于本周（14周）周日24：00结束，请提示未完成的学生抓紧观看视频、考试，本学期过期无后补[抱拳]@所有人\u2005';
    const draft = parseNoticeBlock(notice1, {
      now,
      courses: [
        {
          id: 'c-psy',
          name: '心理健康教育_08',
          teacher: '沙翠霞*',
          color: 'sky',
          source: 'tcu_import',
          isSample: false,
        },
      ],
    });

    expect(draft.title).toContain('心理健康教育超星尔雅网课');
    expect(draft.title).not.toContain('[抱拳]');
    expect(draft.description).not.toContain('@所有人');
    expect(draft.dueAt).toBe('2026-12-13T23:59');
    expect(draft.remindAt).toBe('2026-12-12T19:00');
    expect(draft.importance).toBe(3);
    expect(draft.courseId).toBe('c-psy');
    expect(draft.tags).toContain('网课');
  });

  it('parses multi-line speech competition notice with date range as one item and generates 1h-before reminder', () => {
    const notice2 =
      '通知：能源与安全工程学院第二十届红豆杉杯演讲比赛即将开始，此次演讲主题为“砺成长之志 燃奋斗之光 绽青春之彩”。比赛时间为2026年12月11日18:30-20:00。\n各班级出席15人观赛（参赛人员不算在内）。想当观众的同学填表@所有人';
    const items = parseNoticesText(notice2, { now });
    expect(items).toHaveLength(1);

    const draft = items[0];
    expect(draft.title).not.toMatch(/^通知/);
    expect(draft.title).toContain('第二十届红豆杉杯演讲比赛');
    expect(draft.dueAt).toBe('2026-12-11T18:30');
    expect(draft.remindAt).toBe('2026-12-11T17:30');
    expect(draft.kind).toBe('event');
    expect(draft.description).toContain('砺成长之志');
    expect(draft.description).toContain('各班级出席15人观赛');
    expect(draft.tags).toContain('比赛');
  });

  it('splits both user sample notices separated by a blank line into two independent memo drafts', () => {
    const combined = `心理健康教育超星尔雅网课将于本周（14周）周日24：00结束，请提示未完成的学生抓紧观看视频、考试，本学期过期无后补[抱拳]@所有人 

通知：能源与安全工程学院第二十届红豆杉杯演讲比赛即将开始，此次演讲主题为“砺成长之志 燃奋斗之光 绽青春之彩”。比赛时间为2026年12月11日18:30-20:00。
各班级出席15人观赛（参赛人员不算在内）。想当观众的同学填表@所有人`;

    const drafts = parseNoticesText(combined, { now });
    expect(drafts).toHaveLength(2);
    expect(drafts[0].dueAt).toBe('2026-12-13T23:59');
    expect(drafts[1].dueAt).toBe('2026-12-11T18:30');
  });
});

describe('haruhikage piano score & celebration safety', () => {
  it('provides monotonic B-major Haruhikage score events matching Crychic PDF sheet nuances', () => {
    expect(HARUHIKAGE_PIANO_SCORE.length).toBeGreaterThanOrEqual(80);
    const measureMs = 6 * 60000 / (97 * 2);
    const sounding = new Set(HARUHIKAGE_PIANO_SCORE.map(event => Math.floor((event.timeMs + 0.5) / measureMs)));
    expect([...sounding]).toEqual(Array.from({ length: 61 }, (_, index) => index));
    expect(HARUHIKAGE_TOTAL_MS).toBe(Math.round(63 * measureMs));
    let lastTime = -1;
    let hasArpeggio = false;
    let hasBar16NaturalA4 = false;
    let hasBar58NaturalG = false;

    for (const step of HARUHIKAGE_PIANO_SCORE) {
      expect(step.timeMs).toBeGreaterThanOrEqual(lastTime);
      expect(step.timeMs).toBeLessThan(HARUHIKAGE_TOTAL_MS);
      expect(step.notes.length).toBeGreaterThan(0);
      expect(step.durationSec).toBeGreaterThan(0);
      expect(step.velocity).toBeGreaterThan(0);
      expect(step.velocity).toBeLessThanOrEqual(1);
      if (step.arpeggioMs && step.arpeggioMs > 0) hasArpeggio = true;
      if (step.notes.includes('A4')) hasBar16NaturalA4 = true;
      if (step.notes.includes('G4') && step.notes.includes('E4')) {
        hasBar58NaturalG = true;
      }
      if (step.notes.includes('G5')) hasBar58NaturalG = true;

      for (const note of step.notes) {
        const freq = noteToFrequency(note);
        expect(freq).toBeGreaterThan(50);
        expect(freq).toBeLessThanOrEqual(noteToFrequency('E7'));
        expect(noteToPianoKeyLabel(note)).toMatch(/^[A-G]#?5$/);
      }
      lastTime = step.timeMs;
    }

    expect(hasArpeggio).toBe(true);
    expect(hasBar16NaturalA4).toBe(true);
    expect(hasBar58NaturalG).toBe(true);
    // Verify real sheet tempo (97 BPM quarter -> ~1855.7ms per 6/8 bar matching pure piano MP3)
    const bar2Event = HARUHIKAGE_PIANO_SCORE.find((s) => s.notes.includes('E3') && s.timeMs > 1000);
    expect(bar2Event?.timeMs).toBeGreaterThanOrEqual(1840);
    expect(bar2Event?.timeMs).toBeLessThanOrEqual(1875);
    expect(noteToFrequency('A4')).toBe(440);
    expect(noteToPianoKeyLabel('F#4')).toBe('F#5');
    expect(noteToPianoKeyLabel('D#6')).toBe('D#5');
  });

  it('safely stops piano voices and throttles/runs triggerConfetti in jsdom', () => {
    expect(() => stopAllPianoNotes()).not.toThrow();
    expect(() => triggerConfetti({ x: 0.5, y: 0.5 }, 'high')).not.toThrow();
    expect(() => triggerConfetti({ x: 0.5, y: 0.5 }, 'normal')).not.toThrow();
  });
});

describe('complex timetable & offline PDF reconstruction', () => {
  it('parses Zhengfang vertical list-mode table (星期 | 节次 | 课表信息) including slot 14-14 and multi-course cells', () => {
    const verticalListHtml = `
      <table>
        <tr><th>星期</th><th>节次</th><th>课表信息</th></tr>
        <tr>
          <td rowspan="3">星期一</td>
          <td>14-14</td>
          <td>
            <div>
              <strong>早读(理论)</strong><br>
              周数：7-17周 校区:仙葫校区<br>
              上课地点：1-404 教师：管理员2<br>
              教学班：早读-0100 学分：0
            </div>
          </td>
        </tr>
        <tr>
          <td>1-2</td>
          <td>
            中医基础理论(理论)<br>
            周数：7-17周 校区:仙葫校区 上课地点：1-201 教师：王老师 学分：4<br>
            中医基础理论实验<br>
            周数：10-15周 校区:仙葫校区 上课地点：实验楼302 教师：李老师 学分：1
          </td>
        </tr>
        <tr>
          <td>4-5</td>
          <td>大学英语 7-17周<br>周数：7-17周 校区:仙葫校区 上课地点：外语楼105 教师：张老师 学分：2</td>
        </tr>
        <tr>
          <td>星期二</td>
          <td>1-2</td>
          <td>体育(1)<br>周数：4-16周(双) 上课地点：体育馆 教师：陈老师 学分：1</td>
        </tr>
      </table>
    `;

    const res = parseScheduleHtml(verticalListHtml);
    expect(res.strategyUsed).toBe('vertical_list');
    expect(res.entries).toHaveLength(5);

    const morningRead = res.entries.find((e) => e.name.includes('早读'));
    expect(morningRead).toMatchObject({
      dayOfWeek: 1,
      startSlot: 14,
      endSlot: 14,
      teacher: '管理员2',
    });
    expect(morningRead?.location).toContain('1-404');
    expect(morningRead?.weeks).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);

    const tuesdayPE = res.entries.find((e) => e.name.includes('体育'));
    expect(tuesdayPE?.dayOfWeek).toBe(2);
    expect(tuesdayPE?.weeks).toEqual([4, 6, 8, 10, 12, 14, 16]);

    // Applying imported 14-slot schedule expands semester.timeSlots cleanly up to 14
    const base = createEmptyState(new Date('2026-09-07T08:00:00'));
    const next = applyImportToState(base, res.courses, res.schedules, {
      mode: 'clear_all',
      targetTimetable: 'current',
    });
    expect(next.semester.timeSlots.length).toBeGreaterThanOrEqual(14);
    expect(next.semester.timeSlots[13].index).toBe(14);
  });

  it('parses flat course listing tables with multiple time segments and plain-text schedules', () => {
    const flatHtml = `
      <table>
        <tr><th>课程名称</th><th>教师</th><th>上课时间</th><th>上课地点</th></tr>
        <tr>
          <td>数据结构</td>
          <td>赵教授</td>
          <td>周一第1-2节{第1-16周};周三第3-4节{第1-16周}</td>
          <td>计算机楼 201</td>
        </tr>
      </table>
    `;
    const flatRes = parseScheduleHtml(flatHtml);
    expect(flatRes.strategyUsed).toBe('flat_table');
    expect(flatRes.entries).toHaveLength(2);
    expect(flatRes.entries[0]).toMatchObject({ dayOfWeek: 1, startSlot: 1, endSlot: 2 });
    expect(flatRes.entries[1]).toMatchObject({ dayOfWeek: 3, startSlot: 3, endSlot: 4 });

    const textPayload = `
      星期五
      3-4
      大学物理实验
      周数：5-14周 校区:东校区 上课地点：实验楼A301 教师：周老师 学分：1.5
    `;
    const textRes = parseScheduleText(textPayload);
    expect(textRes.strategyUsed).toBe('text');
    expect(textRes.entries).toHaveLength(1);
    expect(textRes.entries[0]).toMatchObject({
      name: '大学物理实验',
      dayOfWeek: 5,
      startSlot: 3,
      endSlot: 4,
      teacher: '周老师',
    });

    const fallbackPayloadRes = parseExtractedPayload({ rawText: textPayload });
    expect(fallbackPayloadRes.entries).toHaveLength(1);
  });

  it('reconstructs both 2D grid PDFs and multi-page vertical list PDFs offline', () => {
    const gridPdfRes = reconstructScheduleFromPdfPages([
      {
        pageIndex: 0,
        width: 800,
        height: 600,
        items: [
          { str: '节次', x: 30, y: 540, width: 30, height: 12 },
          { str: '星期一', x: 140, y: 540, width: 45, height: 12 },
          { str: '星期二', x: 260, y: 540, width: 45, height: 12 },
          { str: '星期三', x: 380, y: 540, width: 45, height: 12 },
          { str: '星期四', x: 500, y: 540, width: 45, height: 12 },
          { str: '星期五', x: 620, y: 540, width: 45, height: 12 },

          { str: '1-2节', x: 30, y: 460, width: 36, height: 12 },
          { str: '高等数学', x: 135, y: 480, width: 55, height: 12 },
          { str: '1-16周', x: 135, y: 464, width: 45, height: 10 },
          { str: '1-2节', x: 135, y: 450, width: 35, height: 10 },
          { str: '东配206', x: 135, y: 436, width: 45, height: 10 },

          { str: '大学英语', x: 375, y: 480, width: 55, height: 12 },
          { str: '2-14双周', x: 375, y: 464, width: 52, height: 10 },
          { str: '行知901', x: 375, y: 448, width: 45, height: 10 },
        ],
      },
    ]);

    expect(gridPdfRes.strategyUsed).toBe('pdf');
    expect(gridPdfRes.entries).toHaveLength(2);
    expect(gridPdfRes.entries[0]).toMatchObject({ name: '高等数学', dayOfWeek: 1, startSlot: 1, endSlot: 2 });
    expect(gridPdfRes.entries[1]).toMatchObject({ name: '大学英语', dayOfWeek: 3 });

    const multiPageListRes = reconstructScheduleFromPdfPages([
      {
        pageIndex: 0,
        width: 600,
        height: 842,
        items: [
          { str: '星期', x: 40, y: 760, width: 30, height: 12 },
          { str: '节次', x: 100, y: 760, width: 30, height: 12 },
          { str: '课表信息', x: 220, y: 760, width: 60, height: 12 },

          { str: '星期一', x: 40, y: 700, width: 40, height: 12 },
          { str: '14-14', x: 100, y: 700, width: 36, height: 12 },
          { str: '早读(理论)', x: 180, y: 705, width: 70, height: 12 },
          { str: '周数：7-17周 上课地点：1-404 教师：管理员2', x: 180, y: 688, width: 240, height: 10 },
        ],
      },
      {
        pageIndex: 1,
        width: 600,
        height: 842,
        items: [
          // Continuation of Monday 14-14 across page break, then switching to 1-2
          { str: '晨间经典诵读', x: 180, y: 760, width: 80, height: 12 },
          { str: '周数：8-16周 上课地点：1-405 教师：刘老师', x: 180, y: 744, width: 220, height: 10 },
          { str: '1-2', x: 100, y: 690, width: 28, height: 12 },
          { str: '中医基础理论', x: 180, y: 695, width: 80, height: 12 },
          { str: '周数：7-17周 上课地点：1-201 教师：王老师', x: 180, y: 678, width: 220, height: 10 },
        ],
      },
    ]);

    expect(multiPageListRes.strategyUsed).toBe('pdf');
    expect(multiPageListRes.entries).toHaveLength(3);
    expect(multiPageListRes.entries[1]).toMatchObject({
      name: '晨间经典诵读',
      dayOfWeek: 1,
      startSlot: 14,
      endSlot: 14,
    });
    expect(multiPageListRes.entries[2]).toMatchObject({
      name: '中医基础理论',
      dayOfWeek: 1,
      startSlot: 1,
      endSlot: 2,
    });
  });
});

describe('smart memo summarization, location/subtask extraction, voice/AI API & config normalization', () => {
  it('extracts spoken Chinese times, location, and actionable subtasks locally without altering original text', () => {
    const now = new Date('2026-12-08T10:00:00');
    const prompt =
      '明天下午三点半在图书馆三楼研讨室开小组会，记得带电脑、打印实验报告，顺便交高数作业';
    const draft = parseNoticeBlock(prompt, { now });

    expect(draft.dueAt).toBe('2026-12-09T15:30');
    expect(draft.location).toBe('图书馆三楼研讨室');
    expect(draft.subtasks).toEqual(
      expect.arrayContaining(['带电脑', '打印实验报告', '交高数作业'])
    );
    expect(draft.description).toBe(prompt);
    expect(draft.source).toBe('local');

    expect(extractLocation('请于今晚7点前进入腾讯会议 882-391-402 参会')).toContain(
      '腾讯会议'
    );
    expect(
      extractActionSubtasks('准备工作：\n1. 带准考证\n2. 买两支2B铅笔\n3. 打印成绩单')
    ).toEqual(['带准考证', '买两支2B铅笔', '打印成绩单']);
  });

  it('resolves OpenAI-compatible URLs, parses fenced JSON, and summarizes memos via AI API', async () => {
    expect(resolveChatCompletionsUrl('https://api.deepseek.com')).toBe(
      'https://api.deepseek.com/v1/chat/completions'
    );
    expect(resolveChatCompletionsUrl('https://api.deepseek.com/v1/')).toBe(
      'https://api.deepseek.com/v1/chat/completions'
    );
    expect(
      resolveChatCompletionsUrl(
        'https://dashscope.aliyuncs.com/compatible-mode/v1'
      )
    ).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions');
    expect(
      resolveChatCompletionsUrl('https://custom.local/v1/chat/completions')
    ).toBe('https://custom.local/v1/chat/completions');

    const extracted = extractJsonObjectFromAiText(
      '下面是提取结果：\n```json\n{"items":[{"title":"测试","subtasks":["a"]}]}\n```'
    ) as { items: Array<{ title: string }> };
    expect(extracted.items[0].title).toBe('测试');

    const base = createSampleState(new Date('2026-12-08T10:00:00'));
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '```json\n' +
                  JSON.stringify({
                    items: [
                      {
                        title: '操作系统期中复习讨论',
                        summary: '明天下午带资料去西配楼讨论期中重点',
                        dueAt: '2026-12-09T14:30',
                        location: '校本部西配楼 204',
                        subtasks: ['带操作系统课本', '整理错题笔记'],
                        importance: 3,
                        tags: ['复习', '讨论'],
                        courseName: '操作系统',
                        kind: 'event',
                      },
                    ],
                  }) +
                  '\n```',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    try {
      const { drafts, modelUsed } = await summarizeMemoWithAi(
        '明天下午两点半去西配楼204讨论操作系统复习，记得带课本和整理错题',
        {
          aiConfig: {
            enabled: true,
            provider: 'deepseek',
            baseUrl: 'https://api.deepseek.com/v1',
            apiKey: 'sk-test-secret',
            model: 'deepseek-flash',
          },
          now: new Date('2026-12-08T10:00:00'),
          semester: base.semester,
          courses: [
            {
              id: 'c-os-1',
              name: '操作系统',
              teacher: '王老师',
              color: 'sky',
              source: 'custom',
            },
          ],
        }
      );

      expect(modelUsed).toBe('deepseek-flash');
      expect(drafts).toHaveLength(1);
      expect(drafts[0]).toMatchObject({
        title: '操作系统期中复习讨论',
        location: '校本部西配楼 204',
        dueAt: '2026-12-09T14:30',
        subtasks: ['带操作系统课本', '整理错题笔记'],
        importance: 3,
        courseId: 'c-os-1',
        source: 'ai',
      });
      expect(drafts[0].remindAt).toBeTruthy();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [calledUrl, init] = fetchSpy.mock.calls[0] as [
        string,
        RequestInit,
      ];
      expect(calledUrl).toBe('https://api.deepseek.com/v1/chat/completions');
      expect((init.headers as Record<string, string>).Authorization).toBe(
        'Bearer sk-test-secret'
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('normalizes legacy AppState without settings.ai and preserves configured AI fields', () => {
    const legacy = createEmptyState();
    delete legacy.settings.ai;

    const normalizedLegacy = normalizeAppState(legacy);
    expect(normalizedLegacy.settings.ai).toEqual({
      enabled: false,
      provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      model: 'deepseek-flash',
    });

    const unconfiguredLegacyDeepSeek = {
      ...normalizedLegacy,
      settings: {
        ...normalizedLegacy.settings,
        ai: {
          enabled: false,
          provider: 'deepseek' as const,
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: '',
          model: 'deepseek-chat',
        },
      },
    };
    expect(normalizeAppState(unconfiguredLegacyDeepSeek).settings.ai?.model).toBe(
      'deepseek-flash'
    );

    const customNamedDeepSeek = {
      ...normalizedLegacy,
      settings: {
        ...normalizedLegacy.settings,
        ai: {
          enabled: true,
          provider: 'deepseek' as const,
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: 'sk-ds-custom',
          model: 'my-custom-model-v9',
        },
      },
    };
    expect(normalizeAppState(customNamedDeepSeek).settings.ai?.model).toBe(
      'my-custom-model-v9'
    );

    const customProviderConfig = {
      ...normalizedLegacy,
      settings: {
        ...normalizedLegacy.settings,
        ai: {
          enabled: true,
          provider: 'custom' as const,
          baseUrl: 'http://127.0.0.1:11434/v1',
          apiKey: '',
          model: 'local-llm-custom',
        },
      },
    };
    expect(normalizeAppState(customProviderConfig).settings.ai).toEqual({
      enabled: true,
      provider: 'custom',
      baseUrl: 'http://127.0.0.1:11434/v1',
      apiKey: '',
      model: 'local-llm-custom',
    });

    const byId = Object.fromEntries(AI_PROVIDER_PRESETS.map((p) => [p.id, p]));
    expect(byId.deepseek.defaultModel).toBe('deepseek-flash');
    expect(byId.deepseek.models).toEqual(['deepseek-flash', 'deepseek-v4-pro']);
    expect(byId.qwen.models).toEqual(
      expect.arrayContaining(['qwen3.8-flash', 'qwen3.7-plus', 'qwen4-max'])
    );
    expect(byId.openai.models).toEqual(
      expect.arrayContaining(['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.2-astra'])
    );
    expect(byId.gemini.models).toEqual(
      expect.arrayContaining([
        'gemini-4-hydrogen',
        'gemini-4-neon',
        'gemini-3.8-flash',
      ])
    );
    expect(byId.siliconflow.models).toEqual(
      expect.arrayContaining(['deepseek-ai/DeepSeek-V4.1-Flash', 'Qwen/Qwen3-32B'])
    );

    const configured = {
      ...normalizedLegacy,
      settings: {
        ...normalizedLegacy.settings,
        ai: {
          enabled: true,
          provider: 'qwen' as const,
          baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
          apiKey: '  sk-qwen-123  ',
          model: 'qwen-plus',
        },
      },
    };
    const normalizedConfigured = normalizeAppState(configured);
    expect(normalizedConfigured.settings.ai).toEqual({
      enabled: true,
      provider: 'qwen',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      apiKey: 'sk-qwen-123',
      model: 'qwen-plus',
    });
  });

  it('splits complex multi-stage volunteer recruitment notice chronologically with accurate times, location, and clean subtasks', () => {
    const marathonNotice = `尊敬的各班级团支书：
        大家好！我是社会实践部委员温馨。
        现《关于招募广西中医药大学大学2026南宁马拉松比赛志愿者的通知》已上传至群文件。请各班级团支书及时下载查看并转发至各班级，鼓励有意愿、符合条件的同学积极报名参与，按时完成报名流程。
注：
        1.活动时间：预计12月20日（星期日）5：30-14：00；
        2.报名时间：12月9日（明天）10：40-11：40；
        3.报名方式：在“到梦空间”APP搜索“桂中医2026年南宁马拉松志愿者招募”（ID：17432154）进行报名，仙葫校区学生优先，先报先得，额满即止；        
        4.12月9日（明天）11：50即可查看自己是否被录取，被录取的同学须按要求进群、培训和到岗，否则视为自动退出，并纳入“到梦空间”黑名单1个月；
        5.本次志愿服务有岗前培训，时间为12月15日（星期二）14：00，地点为仙葫校区学术报告厅，全体志愿者均需到场参加；
        6.志愿者不得染发。
        如有疑问，请联系社会实践部委员。
        收到请回复，谢谢！@全体成员 `;

    const drafts = parseNoticesText(marathonNotice, {
      now: new Date('2026-12-08T22:00:00'),
    });

    expect(drafts).toHaveLength(4);
    expect(drafts.map((d) => d.dueAt)).toEqual([
      '2026-12-09T10:40',
      '2026-12-09T11:50',
      '2026-12-15T14:00',
      '2026-12-20T05:30',
    ]);

    for (const d of drafts) {
      expect(d.title).not.toContain('尊敬的各班级团支书');
      expect(d.subtasks.some((s) => /^(?:活动时间|报名时间)[：:]/.test(s))).toBe(
        false
      );
    }

    // Signup stage includes 到梦空间 APP & ID subtask
    expect(drafts[0].title).toContain('报名');
    expect(drafts[0].subtasks.join(' ')).toContain('到梦空间');
    expect(drafts[0].subtasks.join(' ')).toContain('17432154');

    // Training stage has exact campus auditorium location
    expect(drafts[2].title).toContain('培训');
    expect(drafts[2].location).toBe('仙葫校区学术报告厅');

    // Activity stage carries dress/hair rule
    expect(drafts[3].subtasks).toContain('志愿者不得染发');
  });

  it('repairs malformed/truncated AI JSON (thinking tags, unescaped quotes, trailing commas) and retries without response_format on 400', async () => {
    const noisyWithThinkAndQuotes = `<think>分析中 {暂存:1} ...</think>
\`\`\`json
{
  "items": [
    {
      "title": "南宁马拉松报名",
      "summary": "在"到梦空间"搜索报名，先报先得",
      "dueAt": "2026-12-09T10:40",
      "subtasks": ["按时报名",],
    },
    {"title": "岗前培训", "dueAt": "2026-12-15T14:00", "location": "仙葫校区学术报告厅",
\`\`\``;

    const repaired = extractJsonObjectFromAiText(noisyWithThinkAndQuotes) as {
      items: Array<{ title: string; dueAt?: string }>;
    };
    expect(repaired.items.length).toBeGreaterThanOrEqual(1);
    expect(repaired.items[0].title).toBe('南宁马拉松报名');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { message: 'response_format json_object is unsupported by this model' },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '{"items":[{"title":"成功降级重试"}]}',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    try {
      const { json } = await requestAiJsonCompletion(
        {
          enabled: true,
          provider: 'deepseek',
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: 'sk-test',
          model: 'deepseek-flash',
        },
        [{ role: 'user', content: 'test' }]
      );
      expect((json as { items: Array<{ title: string }> }).items[0].title).toBe(
        '成功降级重试'
      );
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const secondBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body || '{}'));
      expect(secondBody.response_format).toBeUndefined();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('compacts schedule HTML and parses AI schedule JSON including slot 0 morning reading', async () => {
    const dirtyHtml = `<html><head><style>body{color:red}</style></head><body><script>console.log(1)</script><div class="header">导航</div><table><tr><td data-id="1" style="color:blue">早读 07:30-08:00 中医经典诵读</td></tr></table></body></html>`;
    const compacted = compactScheduleSourceForAi(dirtyHtml);
    expect(compacted).not.toContain('console.log');
    expect(compacted).not.toContain('color:red');
    expect(compacted).toContain('中医经典诵读');

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  courses: [
                    {
                      name: '中医经典诵读',
                      teacher: '李老师',
                      location: '仙葫1-204',
                      dayOfWeek: 1,
                      startSlot: 0,
                      endSlot: 0,
                      weeks: [1, 2, 3, 4],
                    },
                    {
                      name: '伤寒论',
                      teacher: '张教授',
                      location: '1-305',
                      dayOfWeek: '星期三',
                      startSlot: 3,
                      endSlot: 4,
                      weekText: '1-16周(单)',
                    },
                  ],
                  timeSlots: [
                    { index: 0, label: '早读', start: '07:30', end: '08:00', period: 'morning' },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    try {
      const parsed = await parseScheduleTextWithAi(compacted, {
        aiConfig: {
          enabled: true,
          provider: 'deepseek',
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: 'sk-test',
          model: 'deepseek-flash',
        },
        totalWeeks: 20,
      });

      expect(parsed.strategyUsed).toBe('ai');
      expect(parsed.courses).toHaveLength(2);
      expect(parsed.schedules[0]).toMatchObject({
        startSlot: 0,
        endSlot: 0,
        dayOfWeek: 1,
      });
      expect(parsed.schedules[1]).toMatchObject({
        dayOfWeek: 3,
        startSlot: 3,
        endSlot: 4,
      });
      expect(parsed.extractedTimeSlots?.[0]).toMatchObject({
        index: 0,
        label: '早读',
        start: '07:30',
        end: '08:00',
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('routes extracted browser payloads to AI text or vision recognition via parseExtractedPayloadWithAi', async () => {
    const aiCfg = {
      enabled: true,
      provider: 'deepseek' as const,
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-browser-ai',
      model: 'deepseek-flash',
    };

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    courses: [
                      {
                        name: '中医诊断学',
                        teacher: '赵老师',
                        location: '1-202',
                        dayOfWeek: 2,
                        startSlot: 1,
                        endSlot: 2,
                        weeks: [1, 2, 3, 4],
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    courses: [
                      {
                        name: '方剂学',
                        teacher: '周老师',
                        location: '2-301',
                        dayOfWeek: 4,
                        startSlot: 5,
                        endSlot: 6,
                        weeks: [1, 3, 5],
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    try {
      const htmlRes = await parseExtractedPayloadWithAi(
        {
          pageUrl: 'https://jwxt.gxtcmu.edu.cn/',
          tablesHtml: ['<table><tr><td>星期二 1-2节 中医诊断学 赵老师 1-202</td></tr></table>'],
          preferAi: true,
        },
        { aiConfig: aiCfg, totalWeeks: 20 }
      );
      expect(htmlRes.strategyUsed).toBe('ai');
      expect(htmlRes.courses[0].name).toBe('中医诊断学');

      const visionRes = await parseExtractedPayloadWithAi(
        {
          pageUrl: 'https://jwxt.example.edu.cn/',
          tablesHtml: [],
          rawText: '',
          preferAi: true,
          pageScreenshotDataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        },
        { aiConfig: aiCfg, totalWeeks: 20 }
      );
      expect(visionRes.strategyUsed).toBe('ai_vision');
      expect(visionRes.courses[0].name).toBe('方剂学');
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
