import { describe, expect, it } from 'vitest';
import {
  resolveRangeTouchAxis,
  stepRangeValue,
} from '@/components/SafeRangeSlider';

describe('SafeRangeSlider helpers', () => {
  it('steps integer and decimal range values cleanly within bounds', () => {
    expect(stepRangeValue(100, 1, 85, 135, 5)).toBe(105);
    expect(stepRangeValue(135, 1, 85, 135, 5)).toBe(135);
    expect(stepRangeValue(85, -1, 85, 135, 5)).toBe(85);

    expect(stepRangeValue(0.9, 1, 0.9, 2.2, 0.05)).toBe(0.95);
    expect(stepRangeValue(1.0, 2, 0.9, 2.2, 0.05)).toBe(1.1);
    expect(stepRangeValue(2.2, 1, 0.9, 2.2, 0.05)).toBe(2.2);
  });

  it('locks vertical scroll and slight diagonal touches away from horizontal slider edits', () => {
    // Below threshold: stay unlocked so accidental taps do not alter slider
    expect(resolveRangeTouchAxis(3, 4, 'none')).toBe('none');
    // Vertical scroll gesture locks to y
    expect(resolveRangeTouchAxis(4, 14, 'none')).toBe('y');
    // Slightly diagonal upward scroll still prefers y to protect vertical scrolling
    expect(resolveRangeTouchAxis(10, 9, 'none')).toBe('y');
    // Clear intentional horizontal drag locks to x
    expect(resolveRangeTouchAxis(16, 5, 'none')).toBe('x');
    // Existing axis lock persists throughout the touch sequence
    expect(resolveRangeTouchAxis(30, 0, 'y')).toBe('y');
    expect(resolveRangeTouchAxis(0, 30, 'x')).toBe('x');
  });
});
