import { useEffect, useMemo, useRef, useState } from 'react';
import { GlassDialog } from './GlassDialog';
import { playPianoNote, stopAllPianoNotes } from '@/utils/celebration';
import { HARUHIKAGE_EIGHTH_MS, noteToFrequency } from '@/utils/haruhikage';

import { practiceBars } from '@/utils/haruhikagePractice';

const pitches = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const pianoKeys = ['Z S X D C V G B H N J M', 'Q 2 W 3 E R 5 T 6 Y 7 U'].flatMap((row, octave) =>
  row.split(' ').map((label, index) => ({
    label, code: (/\d/.test(label) ? 'Digit' : 'Key') + label,
    note: pitches[index] + (5 + octave), black: pitches[index].includes('#'),
  }))
);
const extensions = ['F#3','B3','C#4','D#4','E4','F#4','G4','G#4','A4','A#4','B4','D7','E7'].map((note, i) => {
  const label = 'AFKLOPI89014,'[i];
  return { note, label, code: label === ',' ? 'Comma' : (/\d/.test(label) ? 'Digit' : 'Key') + label, black: note.includes('#') };
});
const defaults = [...pianoKeys, ...extensions];
const storageKey = 'campusflow.piano.bindings.v1';
const punctuation: Record<string, string> = {
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", Minus: '-',
  Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '`',
};
function keyLabel(code: string) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  return Object.prototype.hasOwnProperty.call(punctuation, code) ? punctuation[code] : '';
}
function loadBindings(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (Array.isArray(saved) && saved.length === defaults.length &&
        saved.every(code => typeof code === 'string' && keyLabel(code)) &&
        new Set(saved).size === saved.length) return saved;
  } catch { /* Use the factory layout when storage is unavailable. */ }
  return defaults.map(key => key.code);
}
const whites = pianoKeys.filter(key => !key.black);

const groups = Math.ceil(practiceBars.length / 4);
const section = (index: number) => index < 8 ? '前奏' : index < 20 ? '主歌 A1' : index < 32 ? '主歌 A2' : index < 44 ? '过渡 B' : '副歌与尾奏 C';
const rolledBars = new Set([5, 7, 33, 34, 37]);
const timeline = practiceBars.flatMap((measure, bar) => measure.map(event => ({...event, at: bar * 6 + event.offset})));

export function KeyboardPiano({ onClose }: { onClose: () => void }) {
  const [codes, setCodes] = useState(loadBindings);
  const [editing, setEditing] = useState(false);
  const [target, setTarget] = useState('');
  const [message, setMessage] = useState('');
  const keys = useMemo(() => defaults.map((key, i) => ({
    ...key, code: codes[i], label: keyLabel(codes[i]),
  })), [codes]);
  const labels = new Map(keys.map(key => [key.note, key.label]));
  function saveBindings(next: string[], status: string) {
    setCodes(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setMessage(status);
    } catch {
      setMessage('当前布局已生效，但此设备无法保存设置。');
    }
    setTarget('');
  }
  function press(note: string) {
    if (editing) { setTarget(note); setMessage(''); }
    else playPianoNote(noteToFrequency(note), { duration: 0.85 });
  }
  const [bar, setBar] = useState(0);
  const [held, setHeld] = useState<string[]>([]);
  const [demoKeys, setDemoKeys] = useState<string[]>([]);
  const [playing, setPlaying] = useState<null | 'bar' | 'group'>(null);
  const group = Math.floor(bar / 4);
  const first = group * 4;
  const last = Math.min(first + 4, practiceBars.length);
  const timers = useRef<number[]>([]);
  function stopDemo() {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setDemoKeys([]);
    setPlaying(null);
    stopAllPianoNotes();
  }
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      if (editing) {
        if (!target || event.repeat || event.key === 'Tab') return;
        if (event.key === 'Escape') { event.preventDefault(); setTarget(''); return; }
        event.preventDefault();
        if (!keyLabel(event.code)) { setMessage('请选择字母、数字或标点键。'); return; }
        const index = keys.findIndex(k => k.note === target);
        const other = codes.indexOf(event.code);
        const next = [...codes];
        if (other >= 0) next[other] = next[index];
        next[index] = event.code;
        saveBindings(next, other >= 0 && other !== index ? target + ' 与 ' + keys[other].note + ' 已交换按键。' : target + ' 的按键已保存。');
        return;
      }
      if (event.target instanceof HTMLSelectElement) return;
      const key = keys.find(k => k.code === event.code);
      if (!key) return;
      event.preventDefault();
      if (event.repeat) return;
      playPianoNote(noteToFrequency(key.note), { duration: 0.85 });
      setHeld(prev => [...prev.filter(k => k !== key.note), key.note]);
    };
    const up = (event: KeyboardEvent) => {
      const key = keys.find(k => k.code === event.code);
      if (key) setHeld(prev => prev.filter(note => note !== key.note));
    };
    const reset = () => { setHeld([]); stopDemo(); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', reset);
      timers.current.forEach(clearTimeout);
      stopAllPianoNotes();
    };
  }, [editing, target, keys, codes]);
  function choose(index: number) {
    stopDemo();
    setBar(index);
  }

  function demonstrate(mode: 'bar' | 'group', selected = bar) {
    stopDemo();
    if (playing === mode && (mode === 'group' || selected === bar)) return;
    setBar(selected);
    const start = (mode === 'bar' ? selected : first) * 6;
    const end = (mode === 'bar' ? selected + 1 : last) * 6;
    setPlaying(mode);
    timeline.forEach((step, index) => {
      if (step.at < start || step.at >= end || (step.tied && step.at !== start)) return;
      let next = index + 1;
      while (timeline[next]?.tied) next++;
      // Bar 63 is a written whole-bar rest.
      const lastSoundingBar = Math.floor(timeline[next - 1].at / 6);
      const until = Math.min(timeline[next]?.at ?? 62 * 6, (lastSoundingBar + 1) * 6, end);
      const duration = (until - step.at) * HARUHIKAGE_EIGHTH_MS / 1000;
      timers.current.push(window.setTimeout(() => {
        setDemoKeys(step.notes);
        const roll = rolledBars.has(Math.floor(step.at / 6) + 1) && step.offset === 0;
        step.notes.forEach((note, i) => {
          const play = () => playPianoNote(noteToFrequency(note), { duration, velocity: 0.82 });
          if (roll && i > 0) timers.current.push(window.setTimeout(play, 30 * i));
          else play();
        });
      }, (step.at - start) * HARUHIKAGE_EIGHTH_MS));
      timers.current.push(window.setTimeout(() => setDemoKeys([]), (until - start) * HARUHIKAGE_EIGHTH_MS - 1));
    });
    timers.current.push(window.setTimeout(stopDemo, (end - start) * HARUHIKAGE_EIGHTH_MS));
  }
  return (
    <GlassDialog open onClose={onClose} preventEscapeClose={editing && Boolean(target)} title="键盘钢琴" subtitle="按电脑键盘上的字母或数字弹奏，也可以点击琴键。" maxWidthClass="w-[min(94vw,760px)]">
      <div className="mb-3 flex flex-wrap gap-2 items-center text-sm">
        <button type="button" className="glass-pill px-3 py-1" onClick={() => {
          stopDemo(); setHeld([]); setEditing(!editing); setTarget(''); setMessage('');
        }}>{editing ? '完成改键' : '自定义键位'}</button>
        {editing && <button type="button" className="glass-pill px-3 py-1" onClick={() => saveBindings(defaults.map(k => k.code), '已恢复默认键位。')}>恢复默认键位</button>}
        {editing && <span role="status">{message || (target ? '请为 ' + target + ' 按下新键（Esc 取消）。' : '点选琴键，再按字母、数字或标点。已占用的按键会互换。')}</span>}
      </div>
      <div className="relative flex h-32 select-none rounded-lg bg-slate-800 p-px">
        {keys.slice(0, pianoKeys.length).map((key, index) => {
          const active = held.includes(key.note) || demoKeys.includes(key.note);
          const position = pianoKeys.slice(0, index).filter(k => !k.black).length;
          return <button type="button" key={key.note} aria-label={key.note + ' · ' + key.label} aria-pressed={active}
            onClick={() => press(key.note)}
            style={key.black ? { left: position * 100 / whites.length + '%', width: '4.6%' } : undefined}
            className={`flex flex-col items-center justify-end rounded-b-md pb-2 border border-slate-500/40 active:bg-sky-300 ${key.black ? 'absolute top-0 z-10 h-[58%] -translate-x-1/2 text-white' : 'flex-1 min-w-0 text-slate-900'} ${active ? 'bg-sky-400' : key.black ? 'bg-slate-800' : 'bg-white'}`}>
            <small className="text-[10px]">{key.note}</small><strong>{key.label}</strong>
          </button>;
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-1" aria-label="扩展音域">
        {keys.slice(pianoKeys.length).map(key => <button type="button" key={key.note} aria-label={key.note + ' · ' + key.label}
          aria-pressed={held.includes(key.note) || demoKeys.includes(key.note)}
          className="glass-pill rounded px-2 py-1 text-xs aria-pressed:bg-sky-400"
          onClick={() => press(key.note)}>
          {key.note} <b>{key.label}</b>
        </button>)}
      </div>
      <h2 className="mt-5 font-semibold">《春日影》全曲 · 右手键盘声部</h2>
      <p className="my-2 text-sm">每段数八个大拍，每拍数三下。每两个大拍是一个原谱小节。加号表示同时按键，「延音」表示保持上一组音。谱源为翎澔整理的 Crychic Ver. 键盘谱。</p>
      <div className="flex flex-wrap gap-2 items-center py-2 text-sm">
        <label>练习段 <select className="glass-input rounded px-2 py-1" value={group} onChange={e => choose(Number(e.target.value) * 4)}>
          {Array.from({length: groups}, (_, i) => <option key={i} value={i}>
            {section(i * 4)} · {i * 4 + 1}–{Math.min(i * 4 + 4, practiceBars.length)} 小节
          </option>)}
        </select></label>
        <button type="button" className="rounded-full bg-blue-600 text-white px-3 py-1" disabled={editing} onClick={() => demonstrate('group')}>
          {playing === 'group' ? '停止连听' : '连听本段'}
        </button>
      </div>
      {practiceBars.slice(first, last).map((measure, i) => {
        const index = first + i;
        return <section key={index} className="mt-2 rounded-xl border border-slate-400/30 p-3">
          <div className="flex items-center justify-between text-sm">
            <strong>第 {index + 1} 小节 · 第 {2*i+1}–{2*i+2} 拍</strong>
            <button type="button" className="glass-pill px-3 py-1" disabled={editing} onClick={() => demonstrate('bar', index)}>
              {playing === 'bar' && bar === index ? '停止试听' : '试听本小节'}
            </button>
          </div>
          <ol className="mt-2 flex flex-wrap gap-2">
            {measure.map(step => {
              const beat = 2*i + 1 + Math.floor(step.offset / 3);
              const sub = step.offset % 3 + 1;
              return <li key={step.offset} className="rounded-lg bg-sky-500/10 px-2 py-1">
                <small>第 {beat} 拍 · 第 {Math.floor(sub)} 下{sub % 1 ? '后半' : ''}</small>
                <div className="font-mono font-bold">{(step.tied ? '延音 · ' : '') + step.notes.map(n => labels.get(n)).join(' + ')}</div>
                <small>{rolledBars.has(index + 1) && step.offset === 0 ? '从低到高琶奏 · ' : ''}{step.notes.join(' · ')}</small>
              </li>;
            })}
          </ol>
          {index === 29 && <small>小节开始休止两下。</small>}
          {index === 39 && <small>高音和弦后向下滑到末音；键盘练习弹滑奏的起止音。</small>}
          {index === 51 && <small>末尾向上滑奏；键盘练习弹滑奏的起止音。</small>}
          {!measure.length && <small>全小节休止。</small>}
        </section>;
      })}
    </GlassDialog>
  );
}
