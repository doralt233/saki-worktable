import { useRef, useState, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { CapacitorHttp } from '@capacitor/core';
import {
  applyShared,
  mustAsk,
  shared,
  type Preference,
  type SyncMode,
  type Preview,
} from '@/services/lanData';
import {
  alphabet,
  hostSession,
  newCode,
  phoneSession,
  validIP,
  validEndpoint,
  type Report,
  type Store,
} from '@/services/lanSession';
import type { AppState } from '@/types/models';

declare global {
  interface Window {
    lanBridge?: {
      addresses(): Promise<{ name: string; ip: string }[]>;
      start(ip: string): Promise<number>;
      stop(): Promise<void>;
      receive(callback: (packet: string) => Promise<string>): () => void;
    };
  }
}
const messages: Record<string, string> = {
  busy: '电脑已配对其他会话，请在电脑上重新开启连接。',
  large: '数据超出直连传输上限，请改用备份导入。',
  incompatible: '课表之间存在无效关联，请先核对课程和排课。',
  duplicate: '检测到重复记录编号，已暂停，请核对两端数据。',
  paused: '已暂停，两端保留原数据。点继续同步可重新核对。',
  auth: '配对失败，请重新开启电脑连接并核对配对码。',
};
export function useLan(
  ref: React.MutableRefObject<AppState>,
  setState: React.Dispatch<React.SetStateAction<AppState>>,
) {
  const [mode, setMode] = useState<SyncMode>('merge');
  const [status, setStatus] = useState('未连接');
  const [session, setSession] = useState<{ ip: string; code: string }>();
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [pending, setPending] = useState<Preview>();
  const [ask, setAsk] = useState(
    () => localStorage.getItem('lan.ask') !== 'off',
  );
  const askRef = useRef(ask);
  const answer = useRef<(approved: boolean) => void>();
  const cleanup = useRef<() => void>();
  const resume = useRef<(preference?: Preference) => void>();
  const store: Store = {
    read: () => shared(ref.current),
    write: (data) => {
      const next = applyShared(ref.current, data);
      flushSync(() => setState(next));
      ref.current = next;
    },
  };
  const decide = (ok: boolean) => {
    if (!ok) setConflicts([]);
    const resolve = answer.current;
    answer.current = undefined;
    setPending(undefined);
    resolve?.(ok);
  };
  function stop() {
    cleanup.current?.();
    cleanup.current = undefined;
    resume.current = undefined;
    decide(false);
    setMode('merge');
    setSession(undefined);
    setPaused(false);
    setConflicts([]);
    setStatus('未连接');
  }
  useEffect(
    () => () => {
      cleanup.current?.();
      answer.current?.(false);
    },
    [],
  );
  async function start(ip: string, raw = '') {
    const bridge = window.lanBridge;
    const code = bridge ? newCode() : raw.toUpperCase().replace(/[\s-]/g, '');
    ip = ip.replace('：', ':');
    if (bridge ? !validIP(ip) : !validEndpoint(ip))
      return setStatus('请填写电脑显示的完整地址，包括冒号后的数字');
    if (
      code.length !== 20 ||
      Array.from(code).some((c) => !alphabet.includes(c))
    )
      return setStatus('请输入电脑上的 20 位配对码');
    if (busy || cleanup.current) return;
    setBusy(true);
    setStatus('正在连接…');
    let timer: number | undefined;
    let closed = false;
    let blocked = false;
    const report: Report = (text, items = []) => {
      if (closed) return;
      setStatus(text);
      if (items.length) {
        blocked = true;
        setPaused(true);
        setConflicts(items);
      }
    };
    try {
      if (bridge) {
        const host = await hostSession(code, store, (text) => {
          if (closed) return;
          // The host session now accepts only this phone. Hide the pairing secret.
          setSession(current => current?.code ? {...current,code:''} : current);
          report(text);
          window.clearTimeout(timer);
          timer = window.setTimeout(() => report('等待手机回应或确认…'), 10000);
        });
        const remove = bridge.receive(host.receive);
        try {
          const port = await bridge.start(ip);
          ip = ip + ':' + port;
        } catch (e) {
          remove();
          throw e;
        }
        cleanup.current = () => {
          closed = true;
          host.stop();
          window.clearTimeout(timer);
          remove();
          void bridge.stop();
        };
        report('等待手机配对');
        setSession({ ip, code });
      } else {
        const phone = await phoneSession(
          code,
          store,
          async (packet) => {
            const result = await CapacitorHttp.post({
              url: 'http://' + ip + '/pair',
              headers: { 'Content-Type': 'application/json' },
              data: { packet },
              responseType: 'json',
              connectTimeout: 3500,
              readTimeout: 6500,
              disableRedirects: true,
            });
            if (result.status === 401) throw Error('auth');
            if (
              result.status !== 200 ||
              typeof result.data?.packet !== 'string'
            )
              throw Error('network');
            return result.data.packet;
          },
          report,
          async (plan) => {
            if (!mustAsk(plan, askRef.current)) return true;
            report('等待确认');
            return new Promise((resolve) => {
              answer.current = resolve;
              setPending(plan);
            });
          },
          mode,
        );
        let running = false;
        const tick = async (prefer?: Preference) => {
          if (closed || running) return;
          running = true;
          let repeat = true;
          try {
            await phone.tick(prefer);
            if (blocked) repeat = false;
          } catch (e) {
            const reason = messages[(e as Error).message];
            if (reason) {
              repeat = false;
              if (!closed) setPaused(true);
            }
            report(
              reason ||
                '连接中断，正在重试。请检查地址、热点隔离和电脑防火墙。',
            );
          } finally {
            running = false;
            if (!closed && repeat)
              timer = window.setTimeout(() => void tick(), 2200);
          }
        };
        cleanup.current = () => {
          closed = true;
          phone.stop();
          window.clearTimeout(timer);
        };
        resume.current = (choice) => {
          blocked = false;
          setPaused(false);
          setConflicts([]);
          report('正在核对…');
          void tick(choice);
        };
        setSession({ ip, code: '' });
        void tick();
      }
    } catch {
      setStatus('开启失败，请刷新地址并选择当前使用的 Wi-Fi 或以太网。');
    } finally {
      setBusy(false);
    }
  }
  return {
    status,
    mode,
    setMode,
    session,
    start,
    stop,
    busy,
    conflicts,
    paused,
    pending,
    decide,
    ask,
    changeAsk: (next: boolean) => {
      askRef.current = next;
      setAsk(next);
      localStorage.setItem('lan.ask', next ? 'on' : 'off');
    },
    resume: (choice?: Preference) => resume.current?.(choice),
  };
}
