import { useEffect, useState } from 'react';
import { syncModes, type SyncMode } from '@/services/lanData';
import { ConfirmDialog } from './ConfirmDialog';
import { PairingQR, ScanPairing } from './LanPairing';
import { Wifi } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { getRuntimeEnv } from '@/services/nativeBridge';
import { GlassDialog } from './GlassDialog';

const button =
  'rounded-xl bg-blue-600 text-white px-4 py-2 font-semibold disabled:opacity-50';
const field =
  'w-full rounded-xl p-3 bg-slate-500/10 border border-slate-400/30';
export function LanPanel() {
  const { lan } = useApp();
  const [addresses, setAddresses] = useState<{ ip: string; name: string }[]>(
    [],
  );
  const [ip, setIp] = useState('');
  const [code, setCode] = useState('');
  const [choice, setChoice] = useState<SyncMode>();
  const bridge = window.lanBridge;
  const refresh = () => {
    void bridge?.addresses().then((list) => {
      setAddresses(list);
      setIp(list[0]?.ip ?? '');
    });
  };
  useEffect(refresh, [bridge]);
  if (getRuntimeEnv() === 'web') return null;
  return (
    <section className="glass-panel cv-section rounded-[28px] p-5 space-y-3 text-sm">
      <h2 className="flex items-center gap-2 text-base font-bold">
        <Wifi size={18} />
        局域网直连
      </h2>
      <p>
        两端连接同一个 Wi-Fi
        或热点。电脑开启后，在手机扫码配对，也可手动填写地址和配对码。仅与自己的设备配对。
      </p>
      <p
        className="font-semibold text-blue-600 dark:text-blue-300"
        role="status"
      >
        {lan.status}
      </p>
      {!bridge && (
        <>
          <label className="block font-semibold">
            同步模式
            <select
              className={field + ' mt-1'}
              disabled={!!lan.session || lan.busy}
              value={lan.mode}
              onChange={(e) => {
                const next = e.target.value as SyncMode;
                if (next === 'merge') lan.setMode(next);
                else setChoice(next);
              }}
            >
              {Object.entries(syncModes).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs">
            本次连接期间使用所选模式。断开后恢复双向合并。单向覆盖每次都需确认。
          </p>
          <ConfirmDialog
            open={!!choice}
            title="启用单向覆盖？"
            tone="danger"
            description={choice ? syncModes[choice] : ''}
            details={[
              '目标设备独有的课表、考试与备忘将被删除。本机设置不变。',
              '建议先导出备份。实际覆盖前将再次列出变更，请核对后确认。',
            ]}
            confirmText="选择此方向"
            cancelText="取消"
            onClose={() => setChoice(undefined)}
            onConfirm={() => {
              if (choice) lan.setMode(choice);
            }}
          />
        </>
      )}
      {lan.session ? (
        <>
          <p>电脑地址　{lan.session.ip}</p>
          {bridge && lan.session.code && <PairingQR {...lan.session} />}
          <div className="flex flex-wrap gap-2">
            {lan.paused && (
              <button className={button} onClick={() => lan.resume()}>
                继续同步
              </button>
            )}
            <button
              className="glass-pill px-4 py-2 rounded-xl"
              onClick={lan.stop}
            >
              {bridge ? '关闭直连' : '断开连接'}
            </button>
          </div>
          <p className="text-xs">
            断线会自动重试。主动断开或重启应用后，请在电脑上关闭再开启，重新配对。
          </p>
        </>
      ) : bridge ? (
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="选择电脑网络"
            className={field}
            value={ip}
            onChange={(e) => setIp(e.target.value)}
          >
            {!addresses.length && (
              <option>未找到局域网，请连接 Wi-Fi 或热点</option>
            )}
            {addresses.map((a) => (
              <option key={a.ip} value={a.ip}>
                {a.name} · {a.ip}
              </option>
            ))}
          </select>
          <button
            className={button}
            disabled={!ip || lan.busy}
            onClick={() => void lan.start(ip)}
          >
            开启直连
          </button>
          <button onClick={refresh} className="px-3">
            刷新地址
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <ScanPairing busy={lan.busy} connect={lan.start} />
          <details>
            <summary className="cursor-pointer py-2 font-semibold">
              手动输入地址和配对码
            </summary>
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void lan.start(ip.trim(), code);
              }}
            >
              <input
                className={field}
                aria-label="电脑地址"
                placeholder="电脑地址，例如 192.168.1.8:50120"
                value={ip}
                onChange={(e) => setIp(e.target.value)}
              />
              <input
                className={field}
                aria-label="配对码"
                autoComplete="off"
                spellCheck={false}
                placeholder="20 位配对码，空格可省略"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <button className={button} disabled={lan.busy}>
                配对并核对数据
              </button>
            </form>
          </details>
        </div>
      )}
      {!bridge && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={lan.ask}
            onChange={(e) => lan.changeAsk(e.target.checked)}
          />
          双向合并时每次同步前确认
        </label>
      )}
      <p className="text-xs leading-5 opacity-80">
        同步所有课表、考试和备忘，包括删除操作。配对后由手机确认两端的改动，可在手机关闭普通提示。首次合并、冲突、一次变更
        ≥10 条、删除 ≥3 条、删除整份课表或改删至少一半记录（共 ≥4
        条）仍须确认。双向模式重新配对时合并两端已有记录，断开期间删除的条目可能恢复。
      </p>
    </section>
  );
}

export function LanPrompt() {
  const { lan } = useApp();
  const p = lan.pending;
  if (!p && !lan.conflicts.length) return null;
  return (
    <GlassDialog
      open
      title={
        !p
          ? '两端修改了同一条记录'
          : p.mode !== 'merge'
            ? syncModes[p.mode]
            : p.large
              ? '大规模变更，请核对'
              : '确认本次同步'
      }
      maxWidthClass="w-[min(94vw,460px)]"
      onClose={() => lan.decide(false)}
    >
      <div className="space-y-3 text-sm break-words">
        {!p ? (
          <>
            <p>
              以下冲突项统一保留所选设备的版本，其他记录照常合并。下一步会显示变更数量。
            </p>
            {lan.conflicts.map((c, i) => (
              <p key={i}>{c}</p>
            ))}
            <div className="flex flex-wrap gap-2">
              <button className={button} onClick={() => lan.resume('pc')}>
                保留电脑版本
              </button>
              <button className={button} onClick={() => lan.resume('phone')}>
                保留手机版本
              </button>
            </div>
          </>
        ) : (
          <>
            {p.mode !== 'merge' && (
              <p className="font-bold text-rose-600 dark:text-rose-300">
                确认后将用{p.mode === 'pc' ? '电脑' : '手机'}
                上的课表、考试和备忘完整替换{p.mode === 'pc' ? '手机' : '电脑'}
                上的对应数据。目标端独有记录会被删除。
              </p>
            )}
            {p.large && (
              <p className="text-amber-600">
                本次涉及多条数据或重要删除，关闭普通提示后仍须确认。
              </p>
            )}
            {p.details.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
            <button className={button} onClick={() => lan.decide(true)}>
              {p.mode === 'merge'
                ? '确认同步'
                : p.mode === 'pc'
                  ? '确认覆盖手机'
                  : '确认覆盖电脑'}
            </button>
          </>
        )}
        <button className="px-3 py-2" onClick={() => lan.decide(false)}>
          暂不同步
        </button>
      </div>
    </GlassDialog>
  );
}
