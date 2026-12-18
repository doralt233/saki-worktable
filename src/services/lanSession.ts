import {
  preview,
  syncModes,
  type SyncMode,
  type Preview,
  reconcile,
  same,
  type Shared,
  type Preference,
} from './lanData';

export interface Store {
  read: () => Shared;
  write: (state: Shared) => void;
}
export type Report = (message: string, conflicts?: string[]) => void;
export const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = () =>
  Array.from(
    crypto.getRandomValues(new Uint8Array(20)),
    (v) => alphabet[v % 32],
  ).join('');
export const validIP = (ip: string) =>
  /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) &&
  ip.split('.').length === 4 &&
  ip.split('.').every((n) => /^(0|[1-9]\d?\d?)$/.test(n) && Number(n) < 256);
export function validEndpoint(value: string) {
  const parts = value.split(':');
  return (
    parts.length === 2 &&
    validIP(parts[0]) &&
    /^[1-9]\d{0,4}$/.test(parts[1]) &&
    Number(parts[1]) <= 65535
  );
}
const enc = new TextEncoder();
export async function channel(code: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    await crypto.subtle.digest('SHA-256', enc.encode(code)),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  );
  return {
    async seal(data: unknown) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const bytes = new Uint8Array(
        await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv },
          key,
          enc.encode(JSON.stringify(data)),
        ),
      );
      let binary = String.fromCharCode(...iv);
      for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return btoa(binary);
    },
    async open(packet: string) {
      const bytes = Uint8Array.from(atob(packet), (c) => c.charCodeAt(0));
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(0, 12) },
        key,
        bytes.slice(12),
      );
      return JSON.parse(new TextDecoder().decode(plain));
    },
  };
}
type Request = {
  mode: SyncMode;
  client: string;
  seq: number;
  revision: number;
  update?: Shared;
};
type Reply = {
  reply: number;
  client: string;
  revision: number;
  current?: Shared;
  saved?: boolean;
  busy?: boolean;
};
export async function hostSession(code: string, store: Store, report: Report) {
  const cipher = await channel(code);
  let client = '',
    seq = 0,
    revision = 0,
    last: Shared | undefined,
    active = true;
  return {
    stop() {
      active = false;
    },
    async receive(packet: string) {
      const req: Request = await cipher.open(packet);
      if (!active || !req.client || !Number.isSafeInteger(req.seq))
        throw Error('invalid');
      const reply: Reply = { reply: req.seq, client: req.client, revision };
      if (client && client !== req.client)
        return cipher.seal({ ...reply, busy: true });
      if (req.seq <= seq) throw Error('replay');
      if (
        !Object.prototype.hasOwnProperty.call(syncModes, req.mode) ||
        (req.mode === 'pc' && req.update)
      )
        throw Error('invalid');
      client = req.client;
      seq = req.seq;
      const local = store.read();
      if (!same(local, last)) {
        last = local;
        revision++;
      }
      if (req.revision !== revision) reply.current = local;
      else if (req.update) {
        store.write(req.update);
        last = store.read();
        revision++;
        reply.saved = true;
      }
      reply.revision = revision;
      report(
        req.update && !reply.saved
          ? '两端都有变化，正在核对'
          : '手机已连接 · ' + syncModes[req.mode],
      );
      return cipher.seal(reply);
    },
  };
}

export async function phoneSession(
  code: string,
  store: Store,
  post: (packet: string) => Promise<string>,
  report: Report,
  confirm: (plan: Preview) => Promise<boolean>,
  mode: SyncMode = 'merge',
) {
  const cipher = await channel(code),
    client = newCode();
  let seq = 0,
    revision = 0,
    base: Shared | undefined,
    active = true;
  let conflict: { local: Shared; remote: Shared; revision: number } | undefined;
  async function send(rev: number, update?: Shared) {
    const req: Request = { mode, client, seq: ++seq, revision: rev, update };
    const packet = await cipher.seal(req);
    if (packet.length > 4100000) throw Error('large');
    if (!active) throw Error('stop');
    const reply: Reply = await cipher.open(await post(packet));
    if (!active || reply.reply !== req.seq || reply.client !== client)
      throw Error('invalid');
    if (reply.busy) throw Error('busy');
    return reply;
  }
  return {
    stop() {
      active = false;
    },
    async tick(prefer?: Preference) {
      const local = store.read();
      let result: Reply;
      if (conflict && prefer && same(local, conflict.local)) {
        result = {
          revision: conflict.revision,
          current: conflict.remote,
          client,
          reply: seq,
        };
      } else {
        prefer = undefined;
        result = await send(revision);
      }
      conflict = undefined;
      if (!same(store.read(), local)) return;
      const remote = result.current ?? base;
      if (!remote) throw Error('invalid');
      if (!result.current && same(local, base)) {
        report('已同步');
        return;
      }
      const { data, conflicts } =
        mode === 'merge'
          ? reconcile(base, local, remote, prefer)
          : { data: mode === 'pc' ? remote : local, conflicts: [] };
      if (conflicts.length && !prefer) {
        conflict = { local, remote, revision: result.revision };
        report('同步暂停，请选择冲突项的保留版本', conflicts);
        return;
      }
      const plan = preview(
        local,
        remote,
        data,
        !base,
        !!conflicts.length,
        mode,
      );
      // A different record order or creation stamp also replaces the target snapshot.
      const overwrite = mode !== 'merge' && !same(local, remote);
      if (overwrite && !plan.changes)
        plan.details.push('两端记录顺序或课表创建时间不同。');
      if ((plan.changes || overwrite) && !(await confirm(plan)))
        throw Error('paused');
      if (!active || !same(store.read(), local)) return;
      // Revalidate the desktop revision after the user finishes reading.
      if (plan.changes || overwrite || !same(remote, data)) {
        result = await send(
          result.revision,
          same(remote, data) ? undefined : data,
        );
        if (result.current || !same(store.read(), local)) return;
      }
      if (!active) return;
      if (!same(local, data)) store.write(data);
      base = data;
      revision = result.revision;
      report('已同步');
    },
  };
}
