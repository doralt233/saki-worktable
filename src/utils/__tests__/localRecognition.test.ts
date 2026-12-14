import { describe, expect, it } from 'vitest';
import { parseScheduleText } from '../scheduleParser';
import { parseNoticesText } from '../noticeParser';

describe('local schedule text', () => {
  it.each([
    ['数据结构 周一 第３至４节 第１至８周（单） 明德楼302', 3, 4, [1, 3, 5, 7]],
    ['数据结构 第1-8周（双） 周一 第5节 明德楼302', 5, 5, [2, 4, 6, 8]],
    ['数据结构 周一 第5节 明德楼302', 5, 5, Array.from({length: 16}, (_, i) => i + 1)],
  ])('reads each field independently in %s', (text, startSlot, endSlot, weeks) => {
    expect(parseScheduleText(String(text)).entries[0]).toMatchObject({
      dayOfWeek: 1, name: '数据结构', startSlot, endSlot, weeks, location: '明德楼302',
    });
  });

  it('flags a missing period instead of taking a week range or room number', () => {
    const result = parseScheduleText('数据结构 周一 第1-8周 明德楼302');
    expect(result.entries).toHaveLength(0);
    expect(result.warnings.join(' ')).toContain('节次');
  });
});

describe('local memo autofill', () => {
  const now = new Date(2026, 11, 7, 8); // Monday
  it.each([
    ['下周三下午三点半交报告', '2026-12-16T15:30'],
    ['下下周一上午九点一刻交作业', '2026-12-21T09:15'],
    ['本周一早上七点交表', '2026-12-07T07:00'],
    ['明天中午一点三刻集合', '2026-12-08T13:45'],
    ['这周礼拜五下午两点提交材料', '2026-12-11T14:00'],
  ])('fills the local calendar time in %s', (text, expected) => {
    const [draft] = parseNoticesText(text, { now });
    expect(draft.dueAt).toBe(expected);
    expect(draft.description).toBe(text);
  });
});
