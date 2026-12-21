import { describe, expect, it } from 'vitest';
import type { TimeSlot } from '@/types/models';
import {
  addMinutesToClock,
  computeTimeRangeGridFractions,
  computeVisibleWeekdays,
  getCourseGridDisplayName,
  getMemoCardLayoutMetrics,
  getMobileCourseTypography,
  groupOverlappingTimetableItems,
  normalizeTimetableRowScale,
  resolveTaskTimetableRange,
} from '@/utils/scheduleResolver';

const sampleSlots: TimeSlot[] = [
  { index: 1, start: '08:00', end: '08:45', period: 'morning' },
  { index: 2, start: '08:55', end: '09:40', period: 'morning' },
  { index: 3, start: '10:00', end: '10:45', period: 'morning' },
  { index: 4, start: '10:55', end: '11:40', period: 'morning' },
];

describe('timetableLayout helpers', () => {
  it('normalizes timetableRowScale within [0.9, 2.2]', () => {
    expect(normalizeTimetableRowScale(undefined)).toBe(1);
    expect(normalizeTimetableRowScale(Number.NaN)).toBe(1);
    expect(normalizeTimetableRowScale(0.5)).toBe(0.9);
    expect(normalizeTimetableRowScale(1.456)).toBe(1.46);
    expect(normalizeTimetableRowScale(3)).toBe(2.2);
  });

  it('adds minutes safely and resolves task timetable start/end range', () => {
    expect(addMinutesToClock('09:00', 30)).toBe('09:30');
    expect(addMinutesToClock('23:45', 30)).toBe('23:59');

    expect(
      resolveTaskTimetableRange({
        dueAt: '2026-12-22T09:15',
        timetableEndTime: '10:30',
      })
    ).toEqual({
      date: '2026-12-22',
      startTime: '09:15',
      endTime: '10:30',
    });

    // Missing end time defaults to +30m
    expect(resolveTaskTimetableRange({ dueAt: '2026-12-22T14:00' })).toEqual({
      date: '2026-12-22',
      startTime: '14:00',
      endTime: '14:30',
    });

    // Late start clamps to 23:59
    expect(resolveTaskTimetableRange({ dueAt: '2026-12-22T23:45' })).toEqual({
      date: '2026-12-22',
      startTime: '23:45',
      endTime: '23:59',
    });

    // Invalid end time before start falls back to +30m
    expect(
      resolveTaskTimetableRange({
        dueAt: '2026-12-22T14:00',
        timetableEndTime: '13:00',
      })
    ).toEqual({
      date: '2026-12-22',
      startTime: '14:00',
      endTime: '14:30',
    });
  });

  it('computes accurate percentage positions for single-slot, cross-slot, and boundary ranges', () => {
    // Second half of slot 1: 08:22 - 08:45 (approx 48.9% - 100%)
    const single = computeTimeRangeGridFractions(sampleSlots, '08:22', '08:45');
    expect(single.startRow).toBe(1);
    expect(single.endRow).toBe(1);
    expect(single.topPercent).toBeGreaterThan(45);
    expect(single.topPercent).toBeLessThan(52);
    expect(single.heightPercent).toBeGreaterThan(45);
    expect(single.heightPercent).toBeLessThan(55);

    // Cross slot 1 -> slot 2: 08:22.5 (≈0.5) to 09:17.5 (≈1.5)
    const cross = computeTimeRangeGridFractions(sampleSlots, '08:23', '09:18');
    expect(cross.startRow).toBe(1);
    expect(cross.endRow).toBe(2);
    expect(cross.topPercent).toBeGreaterThan(20);
    expect(cross.topPercent).toBeLessThan(30);
    expect(cross.heightPercent).toBeGreaterThan(45);
    expect(cross.heightPercent).toBeLessThan(55);

    // Very short break-time range enforces minimum readable span (0.36)
    const tiny = computeTimeRangeGridFractions(sampleSlots, '08:47', '08:50');
    expect(tiny.endFraction - tiny.startFraction).toBeCloseTo(0.36, 2);

    // Out-of-bounds early / late ranges stay clamped inside [0, N]
    const early = computeTimeRangeGridFractions(sampleSlots, '06:00', '06:30');
    expect(early.startRow).toBe(1);
    expect(early.startFraction).toBe(0);

    const late = computeTimeRangeGridFractions(sampleSlots, '20:00', '21:00');
    expect(late.endRow).toBe(4);
    expect(late.endFraction).toBe(4);
  });

  it('clusters overlapping courses, exams, and memos by priority without merging disjoint items', () => {
    const groups = groupOverlappingTimetableItems([
      { id: 'course-1', startFraction: 0, endFraction: 2, priority: 1 },
      { id: 'memo-1', startFraction: 0.5, endFraction: 1.1, priority: 2 },
      { id: 'exam-1', startFraction: 1.0, endFraction: 2.0, priority: 0 },
      { id: 'course-2', startFraction: 2, endFraction: 4, priority: 1 },
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0].items.map((x) => x.id)).toEqual(['exam-1', 'course-1', 'memo-1']);
    expect(groups[1].items.map((x) => x.id)).toEqual(['course-2']);
  });

  it('computes adaptive memo card densities and minimum readable height floors', () => {
    expect(
      getMemoCardLayoutMetrics({
        spanRows: 1,
        rowHeightPx: 66,
        rowGapPx: 6,
        heightPercent: 66.67,
      })
    ).toEqual({
      estimatedPx: 44,
      minHeightPx: 32,
      effectivePx: 44,
      density: 'compact',
    });

    expect(
      getMemoCardLayoutMetrics({
        spanRows: 1,
        rowHeightPx: 66,
        rowGapPx: 6,
        heightPercent: 36,
      })
    ).toEqual({
      estimatedPx: 24,
      minHeightPx: 32,
      effectivePx: 32,
      density: 'micro',
    });

    expect(
      getMemoCardLayoutMetrics({
        spanRows: 2,
        rowHeightPx: 66,
        rowGapPx: 6,
        heightPercent: 80,
      })
    ).toEqual({
      estimatedPx: 110,
      minHeightPx: 32,
      effectivePx: 110,
      density: 'regular',
    });

    expect(
      getMemoCardLayoutMetrics({
        spanRows: 1,
        rowHeightPx: 43,
        rowGapPx: 2,
        heightPercent: 36,
        isMobile: true,
      })
    ).toEqual({
      estimatedPx: 15,
      minHeightPx: 42,
      effectivePx: 42,
      density: 'compact',
    });

    expect(
      getMemoCardLayoutMetrics({
        spanRows: 1,
        rowHeightPx: 48,
        rowGapPx: 2,
        heightPercent: 75,
        isMobile: true,
      })
    ).toEqual({
      estimatedPx: 36,
      minHeightPx: 42,
      effectivePx: 42,
      density: 'compact',
    });

    expect(
      getMemoCardLayoutMetrics({
        spanRows: 2,
        rowHeightPx: 48,
        rowGapPx: 2,
        heightPercent: 80,
        isMobile: true,
      })
    ).toEqual({
      estimatedPx: 78,
      minHeightPx: 42,
      effectivePx: 78,
      density: 'regular',
    });
  });

  it('resolves course shortName, weekend hiding, and adaptive mobile course typography', () => {
    expect(
      getCourseGridDisplayName({ name: '建筑环境与能源应用工程概论', shortName: '建环概论' })
    ).toBe('建环概论');
    expect(
      getCourseGridDisplayName({ name: '高等数学_01', shortName: '   ' })
    ).toBe('高等数学');

    expect(
      computeVisibleWeekdays({
        hideEmptyWeekend: true,
        items: [{ dayOfWeek: 1 }, { dayOfWeek: 5 }],
      })
    ).toEqual([1, 2, 3, 4, 5]);
    expect(
      computeVisibleWeekdays({
        hideEmptyWeekend: true,
        items: [{ dayOfWeek: 1 }, { dayOfWeek: 6 }],
      })
    ).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(
      computeVisibleWeekdays({
        hideEmptyWeekend: false,
        items: [{ dayOfWeek: 2 }],
      })
    ).toEqual([1, 2, 3, 4, 5, 6, 7]);

    const long7Col = getMobileCourseTypography({
      displayName: '建筑环境与能源应用工程概论',
      location: '校本部西配403',
      effectiveRows: 2,
      isCompact5Col: false,
    });
    expect(long7Col.titleSizeClass).toBe('text-[8.5px]');
    expect(long7Col.showTeacher).toBe(false);

    const short5Col = getMobileCourseTypography({
      displayName: '高等数学',
      location: '西配403',
      effectiveRows: 2,
      isCompact5Col: true,
    });
    expect(short5Col.titleSizeClass).toBe('text-[11px]');
    expect(short5Col.showTeacher).toBe(true);

    const standard7Col = getMobileCourseTypography({
      displayName: '大学英语（一）',
      location: '仙葫校区 2-208',
      effectiveRows: 2,
      isCompact5Col: false,
    });
    expect(standard7Col.titleSizeClass).toBe('text-[10.5px]');
    expect(standard7Col.showTeacher).toBe(true);
  });
});
