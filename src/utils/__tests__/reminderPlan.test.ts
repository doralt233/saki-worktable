import { expect, it } from 'vitest';
import { createEmptyState } from '@/data/sampleData';
import { collectUpcomingReminderEvents } from '@/services/reminderScheduler';

const now = new Date('2026-12-07T07:00:00');
it('retains reminders past seven days and 48 events, stops repeating final-week classes', () => {
  const state = createEmptyState(now);
  state.semester.startDate = '2026-12-07';
  state.semester.totalWeeks = 12;
  state.settings.dailyBriefEnabled = true;
  state.settings.dailyBriefTime = '08:00';
  state.settings.classReminderMinutes = 20;
  state.courses = [{id:'c',name:'英语',teacher:'王',color:'sky',source:'custom'}];
  state.schedules = [{id:'s',courseId:'c',dayOfWeek:1,weeks:[1,12],startSlot:1,endSlot:2,location:'101'}];
  const all = collectUpcomingReminderEvents(state, now, 366 * 24);
  expect(all.filter(e => e.kind === 'class')).toHaveLength(2);
  expect(all.findIndex(e => e.kind === 'class' && e.id.includes('2027-02-22'))).toBeGreaterThan(48);
  expect(all.every((e,i) => !i || all[i-1].triggerAt <= e.triggerAt)).toBe(true);
});

it('includes the partial last day and retains simultaneous reminders', () => {
  const state = createEmptyState(now);
  state.settings.dailyBriefEnabled = true;
  state.settings.dailyBriefTime = '06:59';
  state.tasks = [{ id:'a',title:'提交',importance:2,createdAt:now.toISOString(),completed:false,
    remindAt:'2026-12-08T06:59',reminders:[],tags:[],subtasks:[] }];
  expect(collectUpcomingReminderEvents(state, now, 24).map(e => e.kind)).toEqual(['task','brief']);
  state.tasks[0].completed = true;
  expect(collectUpcomingReminderEvents(state, now, 24).map(e => e.kind)).toEqual(['brief']);
});
