import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Course } from '@/types/models';
import {
  buildCustomColorToken,
  COURSE_COLOR_PALETTE,
  createEmptyState,
  DEFAULT_EXAM_COLOR_ID,
  DEFAULT_MEMO_COLOR_ID,
  getAllCardColors,
  getAvailableCourseColors,
  normalizeHexColor,
  pickNextCourseColor,
  reassignReservedCourseColors,
  resolveCourseColorToken,
  resolveSpecialCardColors,
} from '@/data/sampleData';
import { normalizeAppState } from '@/utils/timetableProfiles';
import {
  getHaruhikageSnapshot,
  startHaruhikage,
  stopHaruhikage,
  subscribeHaruhikage,
} from '@/utils/haruhikagePlayer';

describe('card theme palette & reserved exam/memo colors', () => {
  it('provides 16 unique theme colors with surface tokens for expanded overlays', () => {
    expect(COURSE_COLOR_PALETTE).toHaveLength(16);
    const ids = new Set(COURSE_COLOR_PALETTE.map((c) => c.id));
    expect(ids.size).toBe(16);
    for (const token of COURSE_COLOR_PALETTE) {
      expect(token.name.length).toBeGreaterThan(0);
      expect(token.accent).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(token.surfaceLight).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(token.surfaceDark).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });

  it('prevents exam and memo colors from colliding with each other or courses', () => {
    expect(resolveSpecialCardColors()).toEqual({
      examColorId: DEFAULT_EXAM_COLOR_ID,
      memoColorId: DEFAULT_MEMO_COLOR_ID,
    });

    const resolvedSame = resolveSpecialCardColors({
      examCardColor: 'sky',
      memoCardColor: 'sky',
    });
    expect(resolvedSame.examColorId).toBe('sky');
    expect(resolvedSame.memoColorId).not.toBe('sky');

    const available = getAvailableCourseColors({
      examCardColor: 'cobalt',
      memoCardColor: 'emerald',
    });
    expect(available).toHaveLength(14);
    expect(available.some((c) => c.id === 'cobalt')).toBe(false);
    expect(available.some((c) => c.id === 'emerald')).toBe(false);

    for (let i = 0; i < 20; i++) {
      const picked = pickNextCourseColor(i, {
        examCardColor: 'cobalt',
        memoCardColor: 'emerald',
      });
      expect(picked.id).not.toBe('cobalt');
      expect(picked.id).not.toBe('emerald');
    }

    const fallback = resolveCourseColorToken('cobalt', {
      examCardColor: 'cobalt',
      memoCardColor: 'emerald',
    });
    expect(fallback.id).not.toBe('cobalt');
    expect(fallback.id).not.toBe('emerald');
  });

  it('reassigns only conflicting courses to available least-used colors', () => {
    const courses: Course[] = [
      { id: 'c1', name: '高等数学', teacher: '张老师', color: 'rose', source: 'custom' },
      { id: 'c2', name: '大学英语', teacher: '李老师', color: 'amber', source: 'custom' },
      { id: 'c3', name: '数据结构', teacher: '王老师', color: 'sky', source: 'custom' },
    ];
    const reassigned = reassignReservedCourseColors(courses, {
      examCardColor: 'rose',
      memoCardColor: 'amber',
    });
    expect(reassigned[0].color).not.toBe('rose');
    expect(reassigned[0].color).not.toBe('amber');
    expect(reassigned[1].color).not.toBe('rose');
    expect(reassigned[1].color).not.toBe('amber');
    expect(reassigned[1].color).not.toBe(reassigned[0].color);
    expect(reassigned[2].color).toBe('sky');

    const unchanged = reassignReservedCourseColors(reassigned, {
      examCardColor: 'rose',
      memoCardColor: 'amber',
    });
    expect(unchanged).toBe(reassigned);
  });

  it('migrates conflicting course colors during normalizeAppState', () => {
    const state = createEmptyState();
    state.settings.examCardColor = 'indigo';
    state.settings.memoCardColor = 'teal';
    state.courses = [
      { id: 'c1', name: '课程A', teacher: '甲', color: 'indigo', source: 'custom' },
      { id: 'c2', name: '课程B', teacher: '乙', color: 'teal', source: 'custom' },
      { id: 'c3', name: '课程C', teacher: '丙', color: 'mint', source: 'custom' },
    ];
    state.timetables![0].courses = [...state.courses];

    const normalized = normalizeAppState(state);
    expect(normalized.courses[0].color).not.toBe('indigo');
    expect(normalized.courses[0].color).not.toBe('teal');
    expect(normalized.courses[1].color).not.toBe('indigo');
    expect(normalized.courses[1].color).not.toBe('teal');
    expect(normalized.courses[2].color).toBe('mint');
  });

  it('supports adding, using, and safely removing custom card theme colors', () => {
    expect(normalizeHexColor('#3af')).toBe('#33AAFF');
    expect(normalizeHexColor('ff88aa')).toBe('#FF88AA');
    expect(normalizeHexColor('not-a-color')).toBeNull();

    const customColor = { id: 'custom-latte', name: '樱花拿铁', accent: '#E58FA8' };
    const token = buildCustomColorToken(customColor);
    expect(token.accent).toBe('#E58FA8');
    expect(token.surfaceLight).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(token.surfaceDark).toMatch(/^#[0-9A-Fa-f]{6}$/);

    const all = getAllCardColors({ customCardColors: [customColor] });
    expect(all).toHaveLength(17);
    expect(all.some((c) => c.id === 'custom-latte')).toBe(true);

    const avail = getAvailableCourseColors({
      customCardColors: [customColor],
      examCardColor: 'custom-latte',
      memoCardColor: 'amber',
    });
    expect(avail.some((c) => c.id === 'custom-latte')).toBe(false);

    // Deleting a custom color migrates courses and falls back reserved exam/memo color
    const state = createEmptyState();
    state.settings.customCardColors = [];
    state.settings.examCardColor = 'custom-latte';
    state.settings.memoCardColor = 'amber';
    state.courses = [
      { id: 'c1', name: '自定义色课程', teacher: '王', color: 'custom-latte', source: 'custom' },
      { id: 'c2', name: '保留课程', teacher: '李', color: 'sky', source: 'custom' },
    ];
    state.timetables![0].courses = [...state.courses];

    const normalized = normalizeAppState(state);
    expect(normalized.settings.examCardColor).toBe(DEFAULT_EXAM_COLOR_ID);
    expect(normalized.courses[0].color).not.toBe('custom-latte');
    expect(normalized.courses[1].color).toBe('sky');
  });
});

describe('haruhikage persistent singleton player', () => {
  afterEach(() => {
    stopHaruhikage();
    vi.useRealTimers();
  });

  it('keeps playing after subscribers unmount, updates active keys, and stops cleanly on demand', () => {
    vi.useFakeTimers();
    const listener = vi.fn();
    const unsubscribe = subscribeHaruhikage(listener);

    startHaruhikage();
    expect(getHaruhikageSnapshot().isPlaying).toBe(true);

    // Simulate leaving mobile StatsPage (component unmount)
    unsubscribe();
    expect(getHaruhikageSnapshot().isPlaying).toBe(true);

    const callsBefore = listener.mock.calls.length;
    vi.advanceTimersByTime(600);
    expect(getHaruhikageSnapshot().isPlaying).toBe(true);
    expect(listener.mock.calls.length).toBe(callsBefore);

    const resubs = vi.fn();
    const unsub2 = subscribeHaruhikage(resubs);
    vi.advanceTimersByTime(1500);
    expect(getHaruhikageSnapshot().isPlaying).toBe(true);
    expect(resubs).toHaveBeenCalled();
    unsub2();

    stopHaruhikage();
    expect(getHaruhikageSnapshot().isPlaying).toBe(false);
    expect(getHaruhikageSnapshot().activeKeys.size).toBe(0);
  });
});
