import type { AppState, TimetableProfile } from '@/types/models';
import { createSampleState } from '@/data/sampleData';
import { normalizeAppState } from '@/utils/timetableProfiles';

export type Shared = {
  tasks: AppState['tasks'];
  timetables: TimetableProfile[];
};
export const shared = (s: AppState): Shared => ({
  tasks: s.tasks,
  timetables: s.timetables ?? [],
});
export const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
export type Preference = 'phone' | 'pc';
export const syncModes = {
  merge: '双向智能合并',
  pc: '以电脑为准，覆盖手机',
  phone: '以手机为准，覆盖电脑',
} as const;
export type SyncMode = keyof typeof syncModes;

export function applyShared(state: AppState, data: Shared) {
  if (!data.timetables.length || !Array.isArray(data.tasks))
    throw Error('invalid');
  return normalizeAppState({
    ...state,
    tasks: data.tasks,
    timetables: data.timetables,
  });
}

type Row = { id: string };
function index<T extends Row>(rows: T[]) {
  const result = new Map(rows.map((r) => [r.id, r]));
  if (result.size !== rows.length || rows.some((r) => !r.id))
    throw Error('duplicate');
  return result;
}

// Compare both copies to the last acknowledged state. Absence only means
// deletion when that record existed in the shared baseline.
export function reconcile(
  base: Shared | undefined,
  phone: Shared,
  pc: Shared,
  prefer?: Preference,
) {
  const conflicts: string[] = [];
  function choose<T>(
    before: T | undefined,
    a: T | undefined,
    b: T | undefined,
    label: string,
  ) {
    if (same(a, b) || same(before, a)) return b;
    if (same(before, b)) return a;
    conflicts.push(label);
    return prefer === 'phone' ? a : b;
  }
  function rows<T extends Row>(
    old: T[],
    a: T[],
    b: T[],
    label: string,
    combine?: (o: T | undefined, x: T, y: T) => T,
  ) {
    const prev = index(old),
      left = index(a),
      right = index(b);
    const result: T[] = [];
    for (const id of new Set([...right.keys(), ...left.keys()])) {
      const x = left.get(id),
        y = right.get(id),
        o = prev.get(id);
      const row = x ?? y;
      const name =
        row && ('title' in row ? row.title : 'name' in row ? row.name : id);
      const selected =
        combine && x && y
          ? combine(o, x, y)
          : choose(o, x, y, label + ' · ' + name);
      if (selected) result.push(selected);
    }
    return result;
  }
  const meta = (t: TimetableProfile) => ({
    name: t.name,
    semester: t.semester,
  });
  const timetables = rows(
    base?.timetables ?? [],
    phone.timetables,
    pc.timetables,
    '课表',
    (o, x, y) => ({
      id: y.id,
      createdAt: y.createdAt,
      ...choose(o && meta(o), meta(x), meta(y), '学期 · ' + y.name)!,
      courses: rows(o?.courses ?? [], x.courses, y.courses, '课程'),
      schedules: rows(o?.schedules ?? [], x.schedules, y.schedules, '排课'),
      overrides: rows(o?.overrides ?? [], x.overrides, y.overrides, '调课'),
      daySwaps: rows(o?.daySwaps ?? [], x.daySwaps, y.daySwaps, '调休'),
      exams: rows(o?.exams ?? [], x.exams, y.exams, '考试'),
    }),
  );
  // Fresh installations create the same demo tasks with different relative
  // dates. Only collapse records still identical to each original template.
  function originalDemo(s: Shared) {
    const stamp = s.timetables.find((t) => t.id === 'tt-default')?.createdAt;
    return stamp && Number.isFinite(Date.parse(stamp))
      ? index(createSampleState(new Date(stamp)).tasks)
      : new Map();
  }
  const a = !base && originalDemo(phone);
  const b = !base && originalDemo(pc);
  const tasks = rows(
    base?.tasks ?? [],
    phone.tasks,
    pc.tasks,
    '备忘',
    (o, x, y) => {
      if (
        a &&
        b &&
        x.isSample &&
        y.isSample &&
        same(x, a.get(x.id)) &&
        same(y, b.get(y.id))
      )
        return y;
      return choose(o, x, y, '备忘 · ' + x.title)!;
    },
  );
  if (
    !timetables.length ||
    timetables.some((t) =>
      t.schedules.some((s) => !t.courses.some((c) => c.id === s.courseId)),
    )
  ) {
    throw Error('incompatible');
  }
  return { data: { tasks, timetables }, conflicts };
}

function records(s: Shared) {
  const result = new Map<string, { text: string; value: unknown }>();
  for (const task of s.tasks)
    result.set('task/' + task.id, { text: '备忘 ' + task.title, value: task });
  for (const t of s.timetables) {
    const id = 'table/' + t.id;
    result.set(id, { text: '课表 ' + t.name, value: [t.name, t.semester] });
    for (const [kind, list] of [
      ['课程', t.courses],
      ['排课', t.schedules],
      ['考试', t.exams],
      ['调课', t.overrides],
      ['调休', t.daySwaps],
    ] as const) {
      for (const row of list)
        result.set(id + '/' + kind + '/' + row.id, {
          text:
            kind +
            ' ' +
            ('title' in row ? row.title : 'name' in row ? row.name : t.name),
          value: row,
        });
    }
  }
  return result;
}
export function preview(
  phone: Shared,
  pc: Shared,
  next: Shared,
  first: boolean,
  conflict: boolean,
  mode: SyncMode = 'merge',
) {
  const after = records(next);
  let changes = 0,
    deletes = 0,
    large = false;
  const examples: string[] = [];
  function delta(device: string, old: Shared) {
    const before = records(old);
    let add = 0,
      edit = 0,
      remove = 0;
    for (const [key, row] of before) {
      if (!after.has(key)) {
        remove++;
        examples.unshift('删除 ' + row.text);
      } else if (!same(row.value, after.get(key)?.value)) {
        edit++;
        examples.push('修改 ' + row.text);
      }
    }
    for (const [key, row] of after)
      if (!before.has(key)) {
        add++;
        examples.push('新增 ' + row.text);
      }
    changes += add + edit + remove;
    deletes += remove;
    if (
      old.timetables.some((t) => !next.timetables.some((n) => n.id === t.id)) ||
      (before.size >= 4 && (edit + remove) * 2 >= before.size)
    )
      large = true;
    return (
      device +
      '端将新增 ' +
      add +
      ' 条、修改 ' +
      edit +
      ' 条、删除 ' +
      remove +
      ' 条'
    );
  }
  const summary = [delta('手机', phone), delta('电脑', pc)];
  return {
    changes,
    mode,
    first,
    conflict,
    large: large || changes >= 10 || deletes >= 3,
    details: [...summary, ...examples.slice(0, 4)],
  };
}
export type Preview = ReturnType<typeof preview>;
export const mustAsk = (p: Preview, ask: boolean) =>
  p.mode !== 'merge' ||
  (p.changes > 0 && (ask || p.first || p.large || p.conflict));
