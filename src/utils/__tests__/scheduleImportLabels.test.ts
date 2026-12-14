import { describe, expect, it } from 'vitest';
import { cleanImportedCourseName, cleanImportedTeacherName } from '@/utils/scheduleImportLabels';

describe('course import labels', () => {
  it.each([
    ['高等数学A（1）_16', '高等数学'],
    ['机械图学B (1) _03*', '机械图学'],
    ['思想道德与法治＿０１', '思想道德与法治'],
    ['C* 算法（2）', 'C* 算法'],
    ['高等数学 Ａ', '高等数学'],
    ['C语言程序设计', 'C语言程序设计'],
    ['大学英语 (１)', '大学英语'],
    ['法学（双语）', '法学（双语）'],
    ['工程（2）基础', '工程（2）基础'],
    ['实践-101', '实践-101'],
    ['项目_2基础', '项目_2基础'],
  ])('cleans the label %s', (original, expected) => {
    expect(cleanImportedCourseName(original)).toBe(expected);
  });

  it('removes teacher markers without joining separate names', () => {
    expect(cleanImportedTeacherName('王宇* 李艳菊＊、曹为学★李军（燃）')).toBe('王宇 李艳菊、曹为学 李军（燃）');
  });
});
