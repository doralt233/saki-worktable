import { practiceBars } from './haruhikagePractice';

export interface PianoScoreEvent {
  timeMs: number;
  notes: string[];
  durationSec: number;
  velocity: number;
  arpeggioMs?: number;
}

const SEMITONE_INDEX: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

const PITCH_CLASS_LABELS = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
];

function parseNoteParts(note: string): { semitone: number; octave: number } | null {
  const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(note.trim());
  if (!match) return null;
  const letter = match[1].toUpperCase();
  const accidental = match[2];
  const octave = Number(match[3]);
  const semitone = SEMITONE_INDEX[`${letter}${accidental}`];
  if (semitone === undefined || Number.isNaN(octave)) return null;
  return { semitone, octave };
}

/**
 * Converts a scientific pitch name (e.g. "F#5", "B3") to frequency in Hz (A4 = 440 Hz).
 */
export function noteToFrequency(note: string): number {
  const parts = parseNoteParts(note);
  if (!parts) return 440;
  const midi = (parts.octave + 1) * 12 + parts.semitone;
  return Number((440 * Math.pow(2, (midi - 69) / 12)).toFixed(2));
}

/**
 * Maps any octave pitch name onto the 1-octave mini piano keyboard labels (C5..B5).
 */
export function noteToPianoKeyLabel(note: string): string {
  const parts = parseNoteParts(note);
  if (!parts) return 'B5';
  return `${PITCH_CLASS_LABELS[parts.semitone]}5`;
}

// Verified against pure-piano audio: 97 BPM quarter beat -> 309.278ms per 8th note, 1855.67ms per 6/8 bar
export const HARUHIKAGE_EIGHTH_MS = 60000 / (97 * 2);
// Left hand, in eighth-note offsets within each original 6/8 measure.
const introB = '0:B3+F#4';
const introE = '0:E3+B3';
const a1 = [
  '0:B2 1:F#3', '0:E2 1:E3 4:E3', '0:B2 1:F#3 4:F#3', '0:~F#3 1:F#3 4:F#3',
  '0:E2 1:E3 4:E3', '0:F#2+F#3 1:F#3 4:F#3', '0:B2 1:F#3 4:F#3', '0:B2 1:F#3 4:F#3',
  '0:E2+E3 1:E3 3:F#2+F#3 4:F#3', '0:G#2 1:G#3 4:G#3',
  '0:E2+E3 3:F#2+F#3', '0:B2+B3 2:B3 3:B3 4:B3 5:B2',
];
const a2 = [...a1];
a2[9] = '0:G#2 1:G#3 4:G#3+B3';
a2[11] = '0:B2+B3 2:B3+D#4 3:B3+D#4 4:B3 5:F#4';
const bassBars = [
  introB, introE, introB, introE, introB, introE, introB, introE,
  ...a1, ...a2,
  '0:B3+E4', '0:B3+F#4+A#4', '0:D#3+D#4', '0:G#2+G#3',
  '0:E3+B3+E4', '0:E3+C#4', '0:D#3 1:D#4 4:D#4', '0:C#2+C#3 1:C#2+C#3 2:C#2+C#3 3:C#2+C#3 4:C#2+C#3 5:C#2+C#3',
  '0:E2 1:E3 4:E3', '0:~E3 1:E3 4:E3', '0:F#2+F#3', '0:F#2+F#3 3:G#2+G#3 5:A#2+A#3',
  '0:B2+B3 3:F#3 4:B3', '0:E2+E3 1:E3 2:B3 3:E3 4:B3 5:E3',
  '0:F#2+F#3 1:F#3 2:C#4 3:F#3 4:C#4 5:F#3', '0:G#2+G#3 1:G#3 4:G#3',
  '0:B2+B3 1:B3 3:F#3 4:B3', '0:E2+E3 1:E3 3:D#2+D#3 5:D#3',
  '0:D#2+D#3 3:G2+G3', '0:G#2+G#3 3:F#2+F#3',
  '0:E2+E3 3:B3 4:D#4 5:B3', '0:F#2+F#3 3:C#4 4:F#4 5:C#4',
  '0:B2+B3 1:F#3 2:B3 3:B3 5:B3', '0:B2 1:F#3 2:B3 3:F#3 4:B3 5:F#3',
  '0:E2+E3 3:B3 4:E4 5:B3', '0:E2+E3 3:B3 4:E4 5:B3',
  '0:B2+B3 3:A#2+A#3', '0:B2+B3 1:B3 3:E2+E3', '0:B1+B2', '0:~B1+B2', '',
].map(bar => bar.split(' ').filter(Boolean).map(token => {
  const [offset, chord] = token.split(':');
  return { offset: Number(offset), tied: chord.startsWith('~'), notes: chord.replace('~', '').split('+') };
}));

function renderPart(bars: typeof practiceBars, bass: boolean): PianoScoreEvent[] {
  const events: PianoScoreEvent[] = [];
  bars.forEach((measure, bar) => {
    measure.forEach((step, index) => {
      const length = (measure[index + 1]?.offset ?? 6) - step.offset;
      const durationSec = length * HARUHIKAGE_EIGHTH_MS / 1000;
      if (step.tied && events.length) {
        events[events.length - 1].durationSec += durationSec;
        return;
      }
      const rolled = (bass ? [32, 33, 36] : [4, 6, 32, 33, 36]).includes(bar) && step.offset === 0;
      events.push({
        timeMs: Math.round((bar * 6 + step.offset) * HARUHIKAGE_EIGHTH_MS),
        notes: step.notes, durationSec, velocity: bass ? 0.63 : 0.82,
        ...(rolled ? { arpeggioMs: 30 } : {}),
      });
    });
  });
  return events;
}

export const HARUHIKAGE_PIANO_SCORE = [...renderPart(bassBars, true), ...renderPart(practiceBars, false)]
  .sort((a, b) => a.timeMs - b.timeMs);
export const HARUHIKAGE_TOTAL_MS = Math.round(practiceBars.length * 6 * HARUHIKAGE_EIGHTH_MS);
