import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { KeyboardPiano } from './KeyboardPiano';
import { Moon, Music, Square } from 'lucide-react';
import { playPianoNote, preparePiano, stopAllPianoNotes } from '@/utils/celebration';
import {
  HARUHIKAGE_PIANO_SCORE,
  HARUHIKAGE_TOTAL_MS,
  noteToFrequency,
  noteToPianoKeyLabel,
} from '@/utils/haruhikage';

/**
 * Delicate crescent moon, four-point star sparkles, and flowing staff arc watermark.
 */
export const MoonlightCrest: React.FC<{ className?: string }> = ({
  className = '',
}) => (
  <svg
    viewBox="0 0 180 120"
    fill="none"
    aria-hidden="true"
    className={`pointer-events-none select-none ${className}`}
  >
    {/* Flowing staff lines */}
    <path
      d="M12 88 C 54 64, 108 106, 168 58"
      stroke="currentColor"
      strokeOpacity="0.22"
      strokeWidth="1.2"
    />
    <path
      d="M18 96 C 62 72, 114 114, 172 68"
      stroke="currentColor"
      strokeOpacity="0.16"
      strokeWidth="1.1"
    />
    <path
      d="M24 104 C 68 80, 120 120, 174 78"
      stroke="currentColor"
      strokeOpacity="0.12"
      strokeWidth="1"
    />

    {/* Crescent moon */}
    <path
      d="M126 22 C 114 25, 108 38, 112 50 C 116 62, 129 68, 141 64 C 130 63, 121 54, 119 43 C 117 33, 120 26, 126 22 Z"
      fill="currentColor"
      fillOpacity="0.32"
    />

    {/* Four-point star sparkles */}
    <path
      d="M148 24 L150 30 L156 32 L150 34 L148 40 L146 34 L140 32 L146 30 Z"
      fill="#F5C451"
      fillOpacity="0.65"
    />
    <path
      d="M95 28 L96.3 31.7 L100 33 L96.3 34.3 L95 38 L93.7 34.3 L90 33 L93.7 31.7 Z"
      fill="currentColor"
      fillOpacity="0.35"
    />
    <circle cx="158" cy="48" r="2" fill="#7DD3FC" fillOpacity="0.55" />
  </svg>
);

const PIANO_WHITE_KEYS = [
  { label: 'C5', freq: 523.25 },
  { label: 'D5', freq: 587.33 },
  { label: 'E5', freq: 659.25 },
  { label: 'F5', freq: 698.46 },
  { label: 'G5', freq: 783.99 },
  { label: 'A5', freq: 880.0 },
  { label: 'B5', freq: 987.77 },
];

const PIANO_BLACK_KEYS = [
  { label: 'C#5', freq: 554.37, leftPct: 10.5 },
  { label: 'D#5', freq: 622.25, leftPct: 24.8 },
  { label: 'F#5', freq: 739.99, leftPct: 53.4 },
  { label: 'G#5', freq: 830.61, leftPct: 67.7 },
  { label: 'A#5', freq: 932.33, leftPct: 82.0 },
];

/**
 * Interactive 1-octave glass mini piano keyboard featuring interruptible Haruhikage (春日影) playback.
 */
export const MiniPianoBar: React.FC<{ compact?: boolean }> = ({
  compact = false,
}) => {
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [activeKeys, setActiveKeys] = useState<Set<string>>(() => new Set());
  const [isPlaying, setIsPlaying] = useState(false);
  const timersRef = useRef<number[]>([]);
  const sessionRef = useRef(0);

  const highlightKeys = useCallback((labels: string[], durationMs = 200) => {
    if (labels.length === 0) return;
    setActiveKeys((prev) => {
      const next = new Set(prev);
      for (const label of labels) next.add(label);
      return next;
    });
    const timerId = window.setTimeout(() => {
      setActiveKeys((prev) => {
        const next = new Set(prev);
        for (const label of labels) next.delete(label);
        return next;
      });
    }, durationMs);
    timersRef.current.push(timerId);
  }, []);

  const stopPerformance = useCallback(() => {
    sessionRef.current += 1;
    for (const timerId of timersRef.current) {
      window.clearTimeout(timerId);
    }
    timersRef.current = [];
    stopAllPianoNotes();
    setActiveKeys(new Set());
    setIsPlaying(false);
  }, []);

  useEffect(() => {
    return () => {
      stopPerformance();
    };
  }, [stopPerformance]);

  const handlePress = (label: string, freq: number) => {
    highlightKeys([label], 190);
    playPianoNote(freq, { duration: 0.55, velocity: 0.88 });
  };

  const toggleHaruhikage = () => {
    if (isPlaying) {
      stopPerformance();
      return;
    }

    stopPerformance();
    preparePiano();
    const currentSession = ++sessionRef.current;
    setIsPlaying(true);

    for (const step of HARUHIKAGE_PIANO_SCORE) {
      const eventTimer = window.setTimeout(() => {
        if (sessionRef.current !== currentSession) return;
        const keyLabels = Array.from(
          new Set(step.notes.map((n) => noteToPianoKeyLabel(n)))
        );
        highlightKeys(
          keyLabels,
          Math.min(520, Math.max(160, Math.round(step.durationSec * 420)))
        );
        if (step.arpeggioMs && step.notes.length > 1) {
          step.notes.forEach((note, idx) => {
            const arpTimer = window.setTimeout(() => {
              if (sessionRef.current !== currentSession) return;
              playPianoNote(noteToFrequency(note), {
                duration: step.durationSec,
                velocity: step.velocity,
              });
            }, idx * step.arpeggioMs!);
            timersRef.current.push(arpTimer);
          });
        } else {
          for (const note of step.notes) {
            playPianoNote(noteToFrequency(note), {
              duration: step.durationSec,
              velocity: step.velocity,
            });
          }
        }
      }, step.timeMs);
      timersRef.current.push(eventTimer);
    }

    const endTimer = window.setTimeout(() => {
      if (sessionRef.current !== currentSession) return;
      timersRef.current = [];
      setActiveKeys(new Set());
      setIsPlaying(false);
    }, HARUHIKAGE_TOTAL_MS);
    timersRef.current.push(endTimer);
  };

  return (
    <div
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') preparePiano(); }}
      onPointerDownCapture={preparePiano}
      onFocusCapture={preparePiano}
      className={
        compact
          ? ''
          : 'mt-3 pt-2.5 border-t border-slate-900/5 dark:border-white/10'
      }
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
          <Music className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
          月光琴键
        </span>
        <button
          type="button"
          onClick={toggleHaruhikage}
          title={
            isPlaying
              ? '点击立即终止《春日影》演奏'
              : '演奏《春日影》(Crychic Ver.) 钢琴原谱伴奏，点击可随时停止'
          }
          className={`inline-flex items-center gap-1 text-xs font-semibold transition-colors ${
            isPlaying
              ? 'px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:bg-rose-400/20 dark:text-rose-300 hover:bg-rose-500/25'
              : 'text-sky-700 dark:text-sky-300 hover:underline'
          }`}
        >
          {isPlaying ? (
            <>
              <Square className="w-2.5 h-2.5 fill-current" />
              停止演奏
            </>
          ) : (
            '春日影 ♪'
          )}
        </button>
      </div>

      <div className="relative h-9 select-none flex gap-[2px]">
        {PIANO_WHITE_KEYS.map((k) => {
          const pressed = activeKeys.has(k.label);
          return (
            <button
              key={k.label}
              type="button"
              title={k.label}
              onClick={() => handlePress(k.label, k.freq)}
              className={`flex-1 rounded-b-lg border transition-all duration-100 ${
                pressed
                  ? 'bg-sky-200 dark:bg-sky-500/40 border-sky-500 translate-y-[1px]'
                  : 'bg-white dark:bg-slate-200/85 border-slate-400/65 hover:bg-sky-50'
              }`}
            />
          );
        })}

        {PIANO_BLACK_KEYS.map((bk) => {
          const pressed = activeKeys.has(bk.label);
          return (
            <button
              key={bk.label}
              type="button"
              title={bk.label}
              onClick={() => handlePress(bk.label, bk.freq)}
              style={{ left: `${bk.leftPct}%`, width: '8.2%' }}
              className={`absolute top-0 h-[56%] rounded-b-md z-10 border transition-all duration-100 ${
                pressed
                  ? 'bg-sky-600 border-sky-300 translate-y-[1px]'
                  : 'bg-slate-800 dark:bg-slate-950 border-slate-700 hover:bg-slate-700'
              }`}
            />
          );
        })}
      </div>
      {Capacitor.getPlatform() !== 'android' && (
        <button type="button" className="mt-2 w-full rounded-lg bg-sky-500/10 py-1.5 text-xs font-semibold" onClick={() => { stopPerformance(); setKeyboardOpen(true); }}>
          键盘演奏
        </button>
      )}
      {keyboardOpen && <KeyboardPiano onClose={() => setKeyboardOpen(false)} />}
    </div>
  );
};

const SAKIKO_QUOTES = [
  '把每天的乐章排得井井有条，才能在舞台上从容发光。',
  '哪怕再小的进展，也是属于自己的华彩小节。',
  '保持优雅与秩序，一切 DDL 都会迎刃而解。',
  '愿你在安静的夜色与晨光里，稳稳弹奏出心仪的节奏。',
];

export const SakikoQuotePill: React.FC = () => {
  const [idx, setIdx] = useState(0);

  return (
    <button
      type="button"
      onClick={() => setIdx((i) => (i + 1) % SAKIKO_QUOTES.length)}
      title="点击切换寄语"
      className="mt-2.5 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full glass-pill text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white/90 dark:hover:bg-white/15 transition-colors text-left"
    >
      <Moon className="w-3 h-3 text-amber-500 shrink-0" />
      <span>{SAKIKO_QUOTES[idx]}</span>
    </button>
  );
};
