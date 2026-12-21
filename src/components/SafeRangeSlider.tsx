import React, { useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';

export type TouchAxisLock = 'none' | 'x' | 'y';

export function stepRangeValue(
  current: number,
  deltaSteps: number,
  min: number,
  max: number,
  step: number
): number {
  const stepStr = String(step);
  const dotIdx = stepStr.indexOf('.');
  const decimals = dotIdx >= 0 ? stepStr.length - dotIdx - 1 : 0;
  const raw = current + deltaSteps * step;
  const clamped = Math.min(max, Math.max(min, raw));
  return Number(clamped.toFixed(decimals));
}

export function resolveRangeTouchAxis(
  dx: number,
  dy: number,
  currentLock: TouchAxisLock,
  thresholdPx = 8
): TouchAxisLock {
  if (currentLock !== 'none') return currentLock;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < thresholdPx && absY < thresholdPx) {
    return 'none';
  }
  if (absY >= absX) {
    return 'y';
  }
  return absX > absY * 1.25 ? 'x' : 'y';
}

export interface SafeRangeSliderProps {
  id?: string;
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (nextValue: number) => void;
  onPreviewChange?: (previewValue: number | null) => void;
  decreaseLabel?: string;
  increaseLabel?: string;
  commitTouchOnRelease?: boolean;
  className?: string;
}

/**
 * Scroll-safe range slider:
 * - Desktop pointer & keyboard keep native instant range interaction.
 * - Coarse touch devices disable accidental track tap-to-seek via CSS (only the thumb accepts touch),
 *   guard against vertical scroll gestures via axis locking, and provide dedicated - / + step buttons.
 */
export const SafeRangeSlider: React.FC<SafeRangeSliderProps> = ({
  id,
  ariaLabel,
  value,
  min,
  max,
  step,
  onChange,
  onPreviewChange,
  decreaseLabel = '减小一档',
  increaseLabel = '增大一档',
  commitTouchOnRelease = false,
  className = '',
}) => {
  const [draftValue, setDraftValue] = useState<number | null>(null);
  const touchStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    lock: TouchAxisLock;
    pendingValue: number | null;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    lock: 'none',
    pendingValue: null,
  });

  useEffect(() => {
    if (!touchStateRef.current.active) {
      setDraftValue(null);
      onPreviewChange?.(null);
    }
  }, [value, onPreviewChange]);

  const displayedValue = draftValue ?? value;
  const atMin = displayedValue <= min + step * 0.001;
  const atMax = displayedValue >= max - step * 0.001;

  const resetTouchState = () => {
    touchStateRef.current.active = false;
    touchStateRef.current.lock = 'none';
    touchStateRef.current.pendingValue = null;
    setDraftValue(null);
    onPreviewChange?.(null);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLInputElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStateRef.current = {
      active: true,
      startX: touch.clientX,
      startY: touch.clientY,
      lock: 'none',
      pendingValue: null,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLInputElement>) => {
    const state = touchStateRef.current;
    if (!state.active) return;
    const touch = e.touches[0];
    if (!touch) return;
    const nextLock = resolveRangeTouchAxis(
      touch.clientX - state.startX,
      touch.clientY - state.startY,
      state.lock
    );
    state.lock = nextLock;
    if (nextLock === 'x') {
      const liveVal = stepRangeValue(Number(e.currentTarget.value), 0, min, max, step);
      if (liveVal !== value || state.pendingValue !== null) {
        state.pendingValue = liveVal;
        setDraftValue(liveVal);
        onPreviewChange?.(liveVal);
        if (!commitTouchOnRelease) {
          onChange(liveVal);
        }
      }
    } else if (nextLock === 'y' && (draftValue !== null || state.pendingValue !== null)) {
      state.pendingValue = null;
      setDraftValue(null);
      onPreviewChange?.(null);
    }
  };

  const handleTouchEnd = () => {
    const state = touchStateRef.current;
    const shouldCommit =
      state.active && state.lock === 'x' && state.pendingValue !== null;
    const commitVal = state.pendingValue;
    resetTouchState();
    if (shouldCommit && commitVal !== null && commitVal !== value) {
      onChange(commitVal);
    }
  };

  const handleTouchCancel = () => {
    resetTouchState();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = stepRangeValue(Number(e.target.value), 0, min, max, step);
    const state = touchStateRef.current;
    if (state.active) {
      if (state.lock !== 'x') {
        // Ignore accidental tap-to-seek or vertical scroll touches before horizontal intent is confirmed
        return;
      }
      state.pendingValue = nextVal;
      setDraftValue(nextVal);
      onPreviewChange?.(nextVal);
      if (!commitTouchOnRelease) {
        onChange(nextVal);
      }
      return;
    }
    onChange(nextVal);
  };

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <button
        type="button"
        disabled={atMin}
        aria-label={decreaseLabel}
        onClick={() => onChange(stepRangeValue(value, -1, min, max, step))}
        className="w-8 h-8 rounded-xl glass-pill flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white/90 dark:hover:bg-white/15 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 transition-colors"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>

      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={displayedValue}
        aria-label={ariaLabel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onChange={handleInputChange}
        className="safe-range-input flex-1 min-w-0 accent-blue-500 cursor-pointer"
      />

      <button
        type="button"
        disabled={atMax}
        aria-label={increaseLabel}
        onClick={() => onChange(stepRangeValue(value, 1, min, max, step))}
        className="w-8 h-8 rounded-xl glass-pill flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white/90 dark:hover:bg-white/15 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 transition-colors"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
