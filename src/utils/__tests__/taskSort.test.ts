import { describe, it, expect } from 'vitest';
import type { TaskItem } from '../../types/models';
import { sortTasksByPriority } from '../taskPriority';

const now = new Date('2026-12-12T09:00');
const base: TaskItem = {
  id: 'a', title: 'A', importance: 2, completed: false, createdAt: '2026-12-10T10:00',
  tags: [], subtasks: [], reminders: [],
};
describe('备忘排序', () => {
  for (const field of ['dueAt', 'createdAt', 'remindAt'] as const) {
    it(field + ' 双向排序，未设置的时间在后，完成项最后', () => {
      const tasks = [
        { ...base, id: 'x', [field]: 'invalid' },
        { ...base, id: 'b', [field]: '2026-12-14T12:00' },
        { ...base, id: 'c', completed: true, [field]: '2026-12-01T11:00' },
        { ...base, [field]: '2026-12-14T11:00' },
      ];
      expect(sortTasksByPriority(tasks, now, `${field}-asc`).map(x => x.task.id)).toEqual(['a','b','x','c']);
      expect(sortTasksByPriority(tasks, now, `${field}-desc`).map(x => x.task.id)).toEqual(['b','a','x','c']);
      expect(tasks[0].id).toBe('x');
    });
  }
  it('时间相同时延用智能排序', () => {
    const tasks = [base, { ...base, id: 'z', importance: 3 as const }];
    expect(sortTasksByPriority(tasks, now, 'dueAt-asc')).toEqual(sortTasksByPriority(tasks, now));
  });
});
