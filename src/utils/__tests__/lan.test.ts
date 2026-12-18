// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createSampleState, createEmptyState } from '@/data/sampleData';
import {
  shared,
  applyShared,
  preview,
  mustAsk,
  type Shared,
  type Preview,
  type SyncMode,
} from '@/services/lanData';
import {
  hostSession,
  phoneSession,
  newCode,
  validIP,
  validEndpoint,
} from '@/services/lanSession';

function task(id: string) {
  return {
    id,
    title: id,
    importance: 1 as const,
    createdAt: '2026-01-01',
    subtasks: [],
    tags: [],
    completed: false,
    reminders: [],
  };
}
function device() {
  let data = shared(createEmptyState(new Date('2026-01-01')));
  return {
    read: () => data,
    write: (next: Shared) => {
      data = structuredClone(next);
    },
    add: (id: string) => {
      data = { ...data, tasks: [...data.tasks, task(id)] };
    },
  };
}
async function pair(
  decision: (p: Preview) => boolean = () => true,
  mode: SyncMode = 'merge',
) {
  const pc = device(),
    phone = device(),
    code = newCode();
  const reports: string[] = [],
    plans: Preview[] = [];
  const host = await hostSession(code, pc, () => {});
  let offline = false;
  const sync = await phoneSession(
    code,
    phone,
    (p) => (offline ? Promise.reject(Error('offline')) : host.receive(p)),
    (s) => reports.push(s),
    async (p) => {
      plans.push(p);
      return decision(p);
    },
    mode,
  );
  return {
    pc,
    phone,
    sync,
    host,
    reports,
    plans,
    drop: (flag: boolean) => {
      offline = flag;
    },
  };
}
describe('局域网', () => {
  it('只允许有效的局域网地址与端口', () => {
    expect(validEndpoint('192.168.43.215:10454')).toBe(true);
    for (const s of [
      '192.168.0.1',
      '192.168.0.1:0',
      '10.0.1.2:65536',
      '10.0.1.2:80:90',
      '10.0.1.2:80@a.cn',
      '8.8.8.8:80',
    ])
      expect(validEndpoint(s)).toBe(false);
  });
  for (const mode of ['pc', 'phone'] as const) {
    it(mode + ' 覆盖单向传播，每次都须确认，取消不写入', async () => {
      let allow = false;
      const { pc, phone, sync, plans } = await pair((p) => {
        expect(mustAsk(p, false)).toBe(true);
        expect(p.mode).toBe(mode);
        return allow;
      }, mode);
      const [source, target] = mode === 'pc' ? [pc, phone] : [phone, pc];
      source.add('source');
      target.add('target');
      await expect(sync.tick()).rejects.toThrow('paused');
      expect(target.read().tasks[0].id).toBe('target');
      allow = true;
      await sync.tick();
      expect(target.read()).toEqual(source.read());
      expect(target.read().tasks.map((t) => t.id)).toEqual(['source']);
      await sync.tick();
      expect(plans).toHaveLength(2);
      target.add('target-only');
      await sync.tick();
      expect(plans).toHaveLength(3);
      expect(source.read().tasks).toHaveLength(1);
      expect(target.read()).toEqual(source.read());
      source.write({ ...source.read(), tasks: [] });
      await sync.tick();
      expect(target.read().tasks).toHaveLength(0);
      expect(plans).toHaveLength(4);
    });
    it(mode + ' 确认期间电脑变化，旧批准作废', async () => {
      const { pc, phone, sync, plans } = await pair(() => {
        if (!plans.slice(1).length) pc.add('late');
        return true;
      }, mode);
      phone.add('mobile');
      pc.add('desktop');
      await sync.tick();
      expect(phone.read().tasks[0].id).toBe('mobile');
      expect(pc.read().tasks.length).toBe(2);
      await sync.tick();
      expect(plans).toHaveLength(2);
      expect(pc.read()).toEqual(phone.read());
    });
  }
  it('首次安装时示例备忘时间不同，展示确认但不误报冲突', async () => {
    const { pc, phone, sync, plans } = await pair();
    pc.write(shared(createSampleState(new Date('2026-12-10T12:00'))));
    phone.write(shared(createSampleState(new Date('2026-12-10T14:00'))));
    await sync.tick();
    expect(plans[0].first).toBe(true);
    expect(plans[0].conflict).toBe(false);
    expect(pc.read()).toEqual(phone.read());
  });
  it('双向新增、断线重试、完成和删除，无变化不询问', async () => {
    const { sync, pc, phone, drop, plans } = await pair();
    await sync.tick();
    await sync.tick();
    expect(plans).toHaveLength(0);
    pc.add('电脑');
    phone.add('手机');
    drop(true);
    await expect(sync.tick()).rejects.toThrow('offline');
    drop(false);
    await sync.tick();
    expect(pc.read()).toEqual(phone.read());
    expect(pc.read().tasks).toHaveLength(2);
    phone.write({
      ...phone.read(),
      tasks: [{ ...phone.read().tasks[0], completed: true }],
    });
    await sync.tick();
    await sync.tick();
    expect(pc.read().tasks).toHaveLength(1);
    expect(pc.read().tasks[0].completed).toBe(true);
    expect(plans).toHaveLength(2);
  });
  it('取消不写两端，修改后必须重新核对', async () => {
    let edits = 0;
    const { pc, phone, sync } = await pair(() => {
      if (++edits === 2) pc.add('later');
      return edits !== 1;
    });
    pc.add('pc');
    phone.add('phone');
    await expect(sync.tick()).rejects.toThrow('paused');
    expect(pc.read().tasks).toHaveLength(1);
    expect(phone.read().tasks).toHaveLength(1);
    await sync.tick();
    expect(phone.read().tasks).toHaveLength(1);
    await sync.tick();
    expect(phone.read().tasks).toHaveLength(3);
    expect(edits).toBe(3);
  });
  it('同一条两端修改先选版本', async () => {
    const { pc, phone, sync, reports, plans } = await pair();
    pc.add('a');
    await sync.tick();
    for (const d of [pc, phone])
      d.write({
        ...d.read(),
        tasks: [{ ...task('a'), title: d === pc ? 'pc' : 'phone' }],
      });
    await sync.tick();
    expect(reports.at(-1)).toContain('暂停');
    await sync.tick('phone');
    expect(pc.read().tasks[0].title).toBe('phone');
    expect(plans.at(-1)?.conflict).toBe(true);
  });
  it('课表和考试双向同步，保留本机设置', async () => {
    const { pc, phone, sync } = await pair();
    await sync.tick();
    const t = pc.read().timetables[0];
    pc.write({
      ...pc.read(),
      timetables: [
        {
          ...t,
          courses: [
            {
              name: '代数',
              id: 'a',
              color: 'red',
              teacher: '张',
              source: 'custom',
            },
          ],
        },
      ],
    });
    phone.write({
      ...phone.read(),
      timetables: [
        {
          ...t,
          exams: [
            {
              id: 'b',
              title: '英语',
              date: '2026-12-30',
              startTime: '08:00',
              endTime: '09:00',
              location: '东',
              autoReminderMinutes: [],
            },
          ],
        },
      ],
    });
    await sync.tick();
    expect(pc.read()).toEqual(phone.read());
    const state = createEmptyState();
    state.settings.theme = 'dark';
    const next = applyShared(state, pc.read());
    expect(next.exams.length).toBe(1);
    expect(next.courses.length).toBe(1);
    expect(next.settings.theme).toBe('dark');
    expect(shared(next)).not.toHaveProperty('settings');
  });
  it('普通提示可关，大批量增删及整份删除不可关', () => {
    const old = device().read(),
      many = {
        ...old,
        tasks: Array.from({ length: 12 }, (_, i) => task(String(i))),
      };
    const one = { ...old, tasks: [task('1')] };
    expect(mustAsk(preview(old, one, one, false, false), false)).toBe(false);
    expect(mustAsk(preview(old, one, one, true, false), false)).toBe(true);
    expect(mustAsk(preview(old, many, many, false, false), false)).toBe(true);
    expect(mustAsk(preview(many, old, old, false, false), false)).toBe(true);
    expect(
      mustAsk(
        preview(
          {
            ...old,
            timetables: [
              ...old.timetables,
              { ...old.timetables[0], id: 'new' },
            ],
          },
          old,
          old,
          false,
          false,
        ),
        false,
      ),
    ).toBe(true);
  });
  it('拦截错误配对码、重放和公网地址', async () => {
    const { host } = await pair();
    const wrong = await phoneSession(
      newCode(),
      device(),
      host.receive,
      () => {},
      async () => true,
    );
    await expect(wrong.tick()).rejects.toThrow();
    const code = newCode(),
      server = await hostSession(code, device(), () => {});
    let packet = '';
    const client = await phoneSession(
      code,
      device(),
      (p) => {
        packet = p;
        return server.receive(p);
      },
      () => {},
      async () => true,
    );
    await client.tick();
    await expect(server.receive(packet)).rejects.toThrow('replay');
    expect(validIP('192.168.43.1')).toBe(true);
    expect(validIP('172.20.10.2')).toBe(true);
    expect(validIP('192.168.1.1@example.com')).toBe(false);
    expect(validIP('8.8.8.8')).toBe(false);
  });
});
