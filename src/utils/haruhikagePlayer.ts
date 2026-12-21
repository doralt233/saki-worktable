import { useSyncExternalStore } from 'react';
import { playPianoNote, preparePiano, stopAllPianoNotes } from '@/utils/celebration';
import {
  HARUHIKAGE_PIANO_SCORE,
  HARUHIKAGE_TOTAL_MS,
  noteToFrequency,
  noteToPianoKeyLabel,
} from '@/utils/haruhikage';

export interface HaruhikagePlaybackSnapshot {
  isPlaying: boolean;
  activeKeys: ReadonlySet<string>;
}

const listeners = new Set<() => void>();
let timers: number[] = [];
let sessionId = 0;
let isPlaying = false;
let activeKeys = new Set<string>();
let snapshot: HaruhikagePlaybackSnapshot = {
  isPlaying,
  activeKeys,
};

function emitChange(): void {
  snapshot = {
    isPlaying,
    activeKeys: new Set(activeKeys),
  };
  for (const listener of listeners) {
    listener();
  }
}

function highlightKeys(labels: string[], durationMs = 200): void {
  if (labels.length === 0) return;
  const next = new Set(activeKeys);
  for (const label of labels) next.add(label);
  activeKeys = next;
  emitChange();

  const timerId = window.setTimeout(() => {
    const updated = new Set(activeKeys);
    for (const label of labels) updated.delete(label);
    activeKeys = updated;
    emitChange();
  }, durationMs);
  timers.push(timerId);
}

export function getHaruhikageSnapshot(): HaruhikagePlaybackSnapshot {
  return snapshot;
}

export function subscribeHaruhikage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    // Unsubscribing on page/tab unmount must NOT stop active playback.
    listeners.delete(listener);
  };
}

export function getHaruhikagePlaying(): boolean {
  return isPlaying;
}

export function useHaruhikagePlayer(): HaruhikagePlaybackSnapshot {
  return useSyncExternalStore(
    subscribeHaruhikage,
    getHaruhikageSnapshot,
    getHaruhikageSnapshot
  );
}

export function useHaruhikagePlaying(): boolean {
  return useSyncExternalStore(
    subscribeHaruhikage,
    getHaruhikagePlaying,
    getHaruhikagePlaying
  );
}

export function stopHaruhikage(): void {
  sessionId += 1;
  for (const timerId of timers) {
    window.clearTimeout(timerId);
  }
  timers = [];
  stopAllPianoNotes();
  if (!isPlaying && activeKeys.size === 0) return;
  isPlaying = false;
  activeKeys = new Set();
  emitChange();
}

export function startHaruhikage(): void {
  stopHaruhikage();
  preparePiano();
  const currentSession = ++sessionId;
  isPlaying = true;
  emitChange();

  for (const step of HARUHIKAGE_PIANO_SCORE) {
    const eventTimer = window.setTimeout(() => {
      if (sessionId !== currentSession) return;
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
            if (sessionId !== currentSession) return;
            playPianoNote(noteToFrequency(note), {
              duration: step.durationSec,
              velocity: step.velocity,
            });
          }, idx * step.arpeggioMs!);
          timers.push(arpTimer);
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
    timers.push(eventTimer);
  }

  const endTimer = window.setTimeout(() => {
    if (sessionId !== currentSession) return;
    timers = [];
    isPlaying = false;
    activeKeys = new Set();
    emitChange();
  }, HARUHIKAGE_TOTAL_MS);
  timers.push(endTimer);
}

export function toggleHaruhikage(): void {
  if (isPlaying) {
    stopHaruhikage();
  } else {
    startHaruhikage();
  }
}

export function pressManualPianoKey(label: string, freq: number): void {
  preparePiano();
  highlightKeys([label], 190);
  playPianoNote(freq, { duration: 0.55, velocity: 0.88 });
}
