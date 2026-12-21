import confetti from 'canvas-confetti';
import type { AchievementItem, AppState } from '@/types/models';
import {
  collectRealCourses,
  collectRealExams,
  isSampleTask,
} from '@/utils/sampleFilter';

let sharedAudioCtx: AudioContext | null = null;
let pianoCompressor: DynamicsCompressorNode | null = null;
let pianoMasterGain: GainNode | null = null;
let pianoDryGain: GainNode | null = null;
let pianoWetGain: GainNode | null = null;
let pianoConvolver: ConvolverNode | null = null;
let pianoWetResetTimer: number | null = null;
let pianoBusCtx: AudioContext | null = null;

interface ActivePianoVoice {
  osc1: OscillatorNode;
  osc2: OscillatorNode;
  osc3: OscillatorNode;
  osc4: OscillatorNode;
  unisonGain: GainNode;
  harm2Gain: GainNode;
  harm3Gain: GainNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  cleanupTimer: number | null;
}

const activePianoVoices = new Set<ActivePianoVoice>();

let confettiCanvas: HTMLCanvasElement | null = null;
let confettiRunner: ReturnType<typeof confetti.create> | null = null;
let confettiRafId: number | null = null;
let confettiWaveTimers: number[] = [];
let confettiBurstToken = 0;
let lastConfettiAt = 0;
type ConfettiShape = confetti.Shape;
let cachedConfettiShapes: ConfettiShape[] | null = null;

function getConfettiShapes(): ConfettiShape[] {
  if (cachedConfettiShapes) return cachedConfettiShapes;
  const shapes: ConfettiShape[] = ['square', 'circle'];
  try {
    const shapeFromPath = (
      confetti as unknown as {
        shapeFromPath?: (opts: { path: string }) => ConfettiShape;
      }
    ).shapeFromPath;
    if (typeof shapeFromPath === 'function') {
      const ribbonShape = shapeFromPath({
        path: 'M 0 0 L 14 2 L 12 6 L -2 4 Z',
      });
      const starShape = shapeFromPath({
        path: 'M 0 -7 L 2 -2 L 7 0 L 2 2 L 0 7 L -2 2 L -7 0 L -2 -2 Z',
      });
      shapes.push(ribbonShape, ribbonShape, starShape);
    }
  } catch {
    // Fallback to built-in square/circle shapes in non-DOM or legacy environments
  }
  cachedConfettiShapes = shapes;
  return shapes;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function playCompletionSound(
  level: 'normal' | 'high' | 'achievement' = 'normal'
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes =
    level === 'achievement'
      ? [523.25, 659.25, 783.99, 1046.5]
      : level === 'high'
        ? [587.33, 739.99, 880.0]
        : [523.25, 659.25];

  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const startAt = now + idx * 0.065;
    osc.frequency.setValueAtTime(freq, startAt);

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(0.14, startAt + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.28);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startAt);
    osc.stop(startAt + 0.3);
  });
}

export interface PianoNoteOptions {
  duration?: number;
  velocity?: number;
  trackActive?: boolean;
}

function disposePianoVoice(voice: ActivePianoVoice): void {
  if (voice.cleanupTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(voice.cleanupTimer);
    voice.cleanupTimer = null;
  }
  activePianoVoices.delete(voice);
  try {
    voice.osc1.disconnect();
    voice.osc2.disconnect();
    voice.osc3.disconnect();
    voice.osc4.disconnect();
    voice.unisonGain.disconnect();
    voice.harm2Gain.disconnect();
    voice.harm3Gain.disconnect();
    voice.filter.disconnect();
    voice.gain.disconnect();
  } catch {
    // Ignore already disconnected nodes
  }
}

function buildConcertHallImpulse(ctx: AudioContext): AudioBuffer {
  const durationSec = 1.45;
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const channelData = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const decay = Math.pow(1 - t, 2.75);
      // Early reflection pre-delay soften + smoothed low-pass noise tail
      const white = (Math.random() * 2 - 1) * decay;
      lp = lp * 0.72 + white * 0.28;
      channelData[i] = lp * (i < 160 ? i / 160 : 1);
    }
  }
  return buffer;
}

function getPianoOutputBus(ctx: AudioContext): {
  dryTarget: AudioNode;
  wetTarget: AudioNode | null;
} {
  if (pianoBusCtx === ctx && pianoDryGain && pianoCompressor && pianoMasterGain) {
    if (pianoWetGain) {
      if (pianoWetResetTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(pianoWetResetTimer);
        pianoWetResetTimer = null;
      }
      pianoWetGain.gain.cancelScheduledValues(ctx.currentTime);
      pianoWetGain.gain.setValueAtTime(0.18, ctx.currentTime);
    }
    return { dryTarget: pianoDryGain, wetTarget: pianoConvolver };
  }

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-15, ctx.currentTime);
  compressor.knee.setValueAtTime(18, ctx.currentTime);
  compressor.ratio.setValueAtTime(4, ctx.currentTime);
  compressor.attack.setValueAtTime(0.004, ctx.currentTime);
  compressor.release.setValueAtTime(0.16, ctx.currentTime);

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.92, ctx.currentTime);

  const dry = ctx.createGain();
  dry.gain.setValueAtTime(0.82, ctx.currentTime);
  dry.connect(compressor);

  let convolver: ConvolverNode | null = null;
  let wet: GainNode | null = null;
  if (typeof ctx.createConvolver === 'function') {
    try {
      convolver = ctx.createConvolver();
      convolver.buffer = buildConcertHallImpulse(ctx);
      wet = ctx.createGain();
      wet.gain.setValueAtTime(0.18, ctx.currentTime);
      convolver.connect(wet);
      wet.connect(compressor);
    } catch {
      convolver = null;
      wet = null;
    }
  }

  compressor.connect(master);
  master.connect(ctx.destination);

  pianoCompressor = compressor;
  pianoMasterGain = master;
  pianoDryGain = dry;
  pianoWetGain = wet;
  pianoConvolver = convolver;
  pianoBusCtx = ctx;
  return { dryTarget: dry, wetTarget: convolver };
}

/** Prepare the instrument before the first note, without starting playback. */
export function preparePiano(): void {
  const ctx = getAudioContext();
  if (ctx && pianoBusCtx !== ctx) getPianoOutputBus(ctx);
}

export function stopAllPianoNotes(): void {
  const ctx = sharedAudioCtx;
  const now = ctx ? ctx.currentTime : 0;

  if (pianoWetGain && ctx) {
    if (pianoWetResetTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(pianoWetResetTimer);
      pianoWetResetTimer = null;
    }
    try {
      pianoWetGain.gain.cancelScheduledValues(now);
      pianoWetGain.gain.setValueAtTime(
        Math.max(0.0001, pianoWetGain.gain.value || 0.18),
        now
      );
      pianoWetGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
      if (typeof window !== 'undefined') {
        pianoWetResetTimer = window.setTimeout(() => {
          pianoWetResetTimer = null;
          if (pianoWetGain && sharedAudioCtx && activePianoVoices.size === 0) {
            pianoWetGain.gain.setValueAtTime(0.18, sharedAudioCtx.currentTime);
          }
        }, 70);
      }
    } catch {
      // Ignore audio scheduling failure
    }
  }

  if (activePianoVoices.size === 0) return;
  const voices = Array.from(activePianoVoices);

  for (const voice of voices) {
    if (voice.cleanupTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(voice.cleanupTimer);
      voice.cleanupTimer = null;
    }
    try {
      if (ctx) {
        const currentGain = Math.max(0.0001, voice.gain.gain.value || 0.05);
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(currentGain, now);
        voice.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
        voice.osc1.stop(now + 0.036);
        voice.osc2.stop(now + 0.036);
        voice.osc3.stop(now + 0.036);
        voice.osc4.stop(now + 0.036);
      } else {
        voice.osc1.stop();
        voice.osc2.stop();
        voice.osc3.stop();
        voice.osc4.stop();
      }
    } catch {
      // Ignore already stopped oscillators
    }
    if (typeof window !== 'undefined') {
      window.setTimeout(() => disposePianoVoice(voice), 45);
    } else {
      disposePianoVoice(voice);
    }
  }
  activePianoVoices.clear();
}

export function playPianoNote(
  frequency: number,
  options: PianoNoteOptions = {}
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const duration = Math.max(0.16, options.duration ?? 0.65);
  const velocity = Math.min(1, Math.max(0.15, options.velocity ?? 0.85));
  const trackActive = options.trackActive !== false;

  const now = ctx.currentTime;
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const osc3 = ctx.createOscillator();
  const osc4 = ctx.createOscillator();
  const unisonGain = ctx.createGain();
  const harm2Gain = ctx.createGain();
  const harm3Gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  // Dual-string unison detuning (±1.4 cents) for grand-piano body warmth
  osc1.type = 'triangle';
  osc1.frequency.setValueAtTime(frequency, now);
  osc1.detune.setValueAtTime(-1.4, now);

  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(frequency, now);
  osc2.detune.setValueAtTime(1.4, now);
  unisonGain.gain.setValueAtTime(0.45, now);

  osc3.type = 'sine';
  osc3.frequency.setValueAtTime(frequency * 2, now);

  osc4.type = 'sine';
  osc4.frequency.setValueAtTime(frequency * 3, now);

  // Adaptive hammer brightness that decays softly into warm sustain
  filter.type = 'lowpass';
  const attackCutoff = Math.min(5600, Math.max(1300, frequency * (4.5 + velocity * 2.2)));
  filter.frequency.setValueAtTime(attackCutoff, now);
  filter.frequency.exponentialRampToValueAtTime(
    Math.max(650, frequency * 2.15),
    now + Math.min(duration * 0.72, 0.9)
  );

  // Upper partials decay faster than fundamental
  harm2Gain.gain.setValueAtTime(0.24 * velocity, now);
  harm2Gain.gain.exponentialRampToValueAtTime(0.012, now + Math.min(duration * 0.5, 0.4));

  harm3Gain.gain.setValueAtTime(0.065 * velocity, now);
  harm3Gain.gain.exponentialRampToValueAtTime(0.001, now + Math.min(duration * 0.2, 0.085));

  const peakGain = Math.min(0.155, 0.13 * velocity);
  const stopAt = now + duration + 0.1;

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.007);
  gain.gain.exponentialRampToValueAtTime(
    peakGain * 0.48,
    now + Math.min(0.18, duration * 0.35)
  );
  gain.gain.exponentialRampToValueAtTime(0.0001, stopAt - 0.012);

  osc1.connect(filter);
  osc2.connect(unisonGain);
  unisonGain.connect(filter);
  osc3.connect(harm2Gain);
  harm2Gain.connect(filter);
  osc4.connect(harm3Gain);
  harm3Gain.connect(filter);
  filter.connect(gain);

  const { dryTarget, wetTarget } = getPianoOutputBus(ctx);
  gain.connect(dryTarget);
  if (wetTarget) {
    gain.connect(wetTarget);
  }

  const voice: ActivePianoVoice = {
    osc1,
    osc2,
    osc3,
    osc4,
    unisonGain,
    harm2Gain,
    harm3Gain,
    filter,
    gain,
    cleanupTimer: null,
  };

  if (trackActive) {
    activePianoVoices.add(voice);
    if (typeof window !== 'undefined') {
      voice.cleanupTimer = window.setTimeout(() => {
        disposePianoVoice(voice);
      }, Math.ceil((duration + 0.16) * 1000));
    }
  }

  osc1.start(now);
  osc2.start(now);
  osc3.start(now);
  osc4.start(now);
  osc1.stop(stopAt);
  osc2.stop(stopAt);
  osc3.stop(stopAt);
  osc4.stop(stopAt);
}

function getConfettiRunner(): ReturnType<typeof confetti.create> | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  if (confettiRunner && confettiCanvas && document.body.contains(confettiCanvas)) {
    return confettiRunner;
  }
  const canvas = document.createElement('canvas');
  try {
    if (!canvas.getContext('2d')) {
      return null;
    }
  } catch {
    return null;
  }
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.position = 'fixed';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '9999';
  canvas.style.contain = 'strict';
  canvas.style.transform = 'translateZ(0)';
  canvas.style.display = 'none';
  document.body.appendChild(canvas);

  confettiCanvas = canvas;
  confettiRunner = confetti.create(canvas, {
    resize: true,
    useWorker: false,
    disableForReducedMotion: true,
  });
  return confettiRunner;
}

export function triggerConfetti(
  origin?: { x: number; y: number },
  intensity: 'normal' | 'high' = 'normal'
): void {
  if (typeof window === 'undefined') return;
  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }

  const nowMs = Date.now();
  const isRapidClick = nowMs - lastConfettiAt < 220;
  lastConfettiAt = nowMs;

  if (confettiRafId !== null) {
    window.cancelAnimationFrame(confettiRafId);
    confettiRafId = null;
  }
  if (confettiWaveTimers.length > 0) {
    for (const timerId of confettiWaveTimers) {
      window.clearTimeout(timerId);
    }
    confettiWaveTimers = [];
  }

  const burstId = ++confettiBurstToken;
  const x = origin ? Math.min(0.92, Math.max(0.08, origin.x)) : 0.5;
  const y = origin ? Math.min(0.9, Math.max(0.1, origin.y)) : 0.6;
  const effectiveIntensity: 'normal' | 'high' =
    isRapidClick ? 'normal' : intensity;

  const scheduleLaunch = (cb: () => void) => {
    if (typeof window.requestAnimationFrame === 'function') {
      confettiRafId = window.requestAnimationFrame(() => {
        confettiRafId = null;
        cb();
      });
    } else {
      cb();
    }
  };

  scheduleLaunch(() => {
    if (burstId !== confettiBurstToken) return;
    try {
      const runner = getConfettiRunner();
      if (!runner) return;
      if (confettiCanvas) {
        confettiCanvas.style.display = 'block';
      }

      const hideIfIdle = () => {
        if (burstId === confettiBurstToken && confettiCanvas) {
          confettiCanvas.style.display = 'none';
        }
      };

      const shapes = getConfettiShapes();
      const mainPalette = ['#7DD3FC', '#38BDF8', '#F5C451', '#A5B4FC', '#F9A8D4', '#E0F2FE'];
      const accentPalette = ['#93C5FD', '#FDE68A', '#C4B5FD', '#BAE6FD', '#FBCFE8'];

      if (effectiveIntensity === 'high') {
        const p1 = runner({
          particleCount: 28,
          angle: 90,
          spread: 76,
          startVelocity: 36,
          gravity: 0.82,
          decay: 0.91,
          drift: (x - 0.5) * -0.45,
          ticks: 165,
          scalar: 0.95,
          flat: false,
          shapes,
          origin: { x, y },
          colors: mainPalette,
        });

        let lastPromise: Promise<null> | null = p1;

        const scheduleWave = (
          delayMs: number,
          opts: confetti.Options,
          isFinal: boolean
        ) => {
          const timerId = window.setTimeout(() => {
            if (burstId !== confettiBurstToken) return;
            try {
              const p = runner(opts);
              lastPromise = p || lastPromise;
              if (isFinal) {
                lastPromise?.then(hideIfIdle).catch(hideIfIdle);
              }
            } catch {
              if (isFinal) hideIfIdle();
            }
          }, delayMs);
          confettiWaveTimers.push(timerId);
        };

        scheduleWave(
          110,
          {
            particleCount: 19,
            angle: 108,
            spread: 64,
            startVelocity: 30,
            gravity: 0.78,
            decay: 0.905,
            drift: -0.35,
            ticks: 170,
            scalar: 0.86,
            flat: false,
            shapes,
            origin: { x: Math.max(0.08, x - 0.04), y: Math.max(0.1, y - 0.03) },
            colors: accentPalette,
          },
          false
        );

        scheduleWave(
          220,
          {
            particleCount: 15,
            angle: 72,
            spread: 58,
            startVelocity: 27,
            gravity: 0.76,
            decay: 0.905,
            drift: 0.35,
            ticks: 165,
            scalar: 0.8,
            flat: false,
            shapes,
            origin: { x: Math.min(0.92, x + 0.04), y: Math.max(0.1, y - 0.04) },
            colors: mainPalette,
          },
          true
        );

        if (confettiWaveTimers.length === 0) {
          lastPromise?.then(hideIfIdle).catch(hideIfIdle);
        }
      } else {
        const p1 = runner({
          particleCount: isRapidClick ? 14 : 20,
          angle: 90,
          spread: 58,
          startVelocity: 30,
          gravity: 0.88,
          decay: 0.915,
          drift: 0.22,
          ticks: 145,
          scalar: 0.88,
          flat: false,
          shapes,
          origin: { x, y },
          colors: mainPalette,
        });

        if (isRapidClick) {
          p1?.then(hideIfIdle).catch(hideIfIdle);
        } else {
          let lastPromise: Promise<null> | null = p1;
          const t2 = window.setTimeout(() => {
            if (burstId !== confettiBurstToken) return;
            try {
              const p2 = runner({
                particleCount: 12,
                angle: 96,
                spread: 52,
                startVelocity: 23,
                gravity: 0.82,
                decay: 0.91,
                drift: -0.28,
                ticks: 140,
                scalar: 0.78,
                flat: false,
                shapes,
                origin: { x, y: Math.max(0.1, y - 0.03) },
                colors: accentPalette,
              });
              lastPromise = p2 || lastPromise;
              lastPromise?.then(hideIfIdle).catch(hideIfIdle);
            } catch {
              hideIfIdle();
            }
          }, 120);
          confettiWaveTimers.push(t2);
        }
      }
    } catch {
      if (confettiCanvas) {
        confettiCanvas.style.display = 'none';
      }
    }
  });
}

export function calculateStreakDays(
  dailyStats: AppState['dailyStats'],
  now = new Date()
): number {
  const toYMD = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  let streak = 0;
  const cursor = new Date(now);
  const todayStat = dailyStats[toYMD(cursor)];

  // If nothing completed today yet, start counting from yesterday
  if (!todayStat || todayStat.completedCount === 0) {
    cursor.setDate(cursor.getDate() - 1);
  }

  for (let i = 0; i < 365; i++) {
    const key = toYMD(cursor);
    const stat = dailyStats[key];
    if (stat && stat.completedCount > 0) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }

  return streak;
}

export function evaluateAchievements(
  state: AppState,
  now = new Date()
): { achievements: AchievementItem[]; newlyUnlocked: AchievementItem[] } {
  const realCompletedTasks = state.tasks.filter(
    (t) => t.completed && !isSampleTask(t)
  );
  const highPriorityCompleted = realCompletedTasks.filter(
    (t) => t.importance === 3
  ).length;
  const realCoursesCount = collectRealCourses(state).length;
  const realExamsCount = collectRealExams(state).length;
  const streak = calculateStreakDays(state.dailyStats, now);
  const nowIso = now.toISOString();

  const progressById: Record<string, number> = {
    first_blood: realCompletedTasks.length,
    ddl_terminator: state.earlyCompletionsCount,
    high_priority_hunter: highPriorityCompleted,
    streak_3: streak,
    streak_7: streak,
    course_importer: realCoursesCount,
    exam_planner: realExamsCount,
    century_xp: state.totalXp,
  };

  const newlyUnlocked: AchievementItem[] = [];
  const achievements = state.achievements.map((item) => {
    const prog = Math.min(item.target, progressById[item.id] ?? item.progress);
    const shouldUnlock = prog >= item.target;
    if (shouldUnlock && !item.unlockedAt) {
      const unlockedItem: AchievementItem = {
        ...item,
        progress: prog,
        unlockedAt: nowIso,
      };
      newlyUnlocked.push(unlockedItem);
      return unlockedItem;
    }
    return {
      ...item,
      progress: prog,
    };
  });

  return { achievements, newlyUnlocked };
}

/**
 * Strips legacy sample-data XP/streak/achievements carried over from earlier
 * createSampleState() versions while preserving genuinely earned progress.
 */
export function reconcileAchievementsAndStats(
  state: AppState,
  now = new Date()
): AppState {
  const realCompletedTasks = state.tasks.filter(
    (t) => t.completed && !isSampleTask(t)
  );
  const hasAnySampleTasks = state.tasks.some(isSampleTask);
  const hasLegacyFakeStats =
    realCompletedTasks.length === 0 &&
    hasAnySampleTasks &&
    (state.totalXp > 0 ||
      state.earlyCompletionsCount > 0 ||
      Object.keys(state.dailyStats ?? {}).length > 0);

  const cleanedState: AppState = hasLegacyFakeStats
    ? {
        ...state,
        dailyStats: {},
        totalXp: 0,
        earlyCompletionsCount: 0,
      }
    : state;

  const { achievements: evaluated } = evaluateAchievements(cleanedState, now);
  const reconciledAchievements = evaluated.map((item) => {
    if (item.progress < item.target && item.unlockedAt) {
      const rest = { ...item };
      delete rest.unlockedAt;
      return rest;
    }
    return item;
  });

  return {
    ...cleanedState,
    achievements: reconciledAchievements,
  };
}

const ENCOURAGEMENTS = [
  '漂亮，这段乐章圆满收尾',
  '以优雅的节奏攻克了一项关键目标',
  '从容不迫，继续奏响下一小节吧',
  '今天的秩序，会成为未来闪耀的底气',
  'DDL 退散！一气呵成的华彩段落',
];

export function pickEncouragement(isHighPriority: boolean): string {
  if (isHighPriority) {
    return '完美演奏！攻克了一项关键高优乐章';
  }
  return ENCOURAGEMENTS[Math.floor(Math.random() * ENCOURAGEMENTS.length)];
}
