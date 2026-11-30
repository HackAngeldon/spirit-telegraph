import { describe, expect, it } from 'vitest';
import { KEYBOARD_TIMING } from '../engine/index.ts';
import { median, percentile, thresholdsFromSamples, timingFromPresses } from './calibration.ts';

const BOUNDS = {
  dash: KEYBOARD_TIMING.dashThresholdBounds,
  letter: KEYBOARD_TIMING.letterPauseBounds,
};

describe('median and percentile', () => {
  it('interpolates between ranks', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(percentile([0, 10], 0.95)).toBeCloseTo(9.5);
    expect(percentile([5], 0.95)).toBe(5);
  });

  it('ignores non-finite values and is NaN for no data', () => {
    expect(median([1, Number.NaN, 3])).toBe(2);
    expect(median([])).toBeNaN();
  });
});

describe('thresholdsFromSamples', () => {
  it('puts on at 60% and off at 40% of the way from rest (p95) to the median peak (Req 4.1)', () => {
    const rest = Array.from({ length: 21 }, (_, i) => i * 0.005); // 0 .. 0.1, p95 = 0.095
    const result = thresholdsFromSamples(rest, [0.7, 0.8, 0.9, 0.85, 0.75]); // median 0.8
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.on).toBeCloseTo(0.095 + 0.6 * 0.705);
    expect(result.off).toBeCloseTo(0.095 + 0.4 * 0.705);
  });

  it('says not distinct when the peak is under 0.15 above rest (Req 4.2)', () => {
    expect(thresholdsFromSamples([0.1, 0.2, 0.3], [0.4, 0.42, 0.44])).toEqual({
      ok: false,
      reason: 'not-distinct',
    });
  });

  it('says not distinct when there is no data', () => {
    expect(thresholdsFromSamples([], [0.9])).toEqual({ ok: false, reason: 'not-distinct' });
    expect(thresholdsFromSamples([0.1], [])).toEqual({ ok: false, reason: 'not-distinct' });
  });
});

describe('timingFromPresses', () => {
  it('uses the geometric mean of the medians and 2.5 short presses (Req 4.3)', () => {
    const result = timingFromPresses([200, 180, 220, 210, 190], [800, 780, 820, 790, 810], BOUNDS);
    expect(result.dashThresholdMs).toBeCloseTo(Math.sqrt(200 * 800)); // 400
    expect(result.letterPauseMs).toBe(500);
  });

  it("clamps to the engine's bounds", () => {
    const fast = timingFromPresses([40, 50, 45], [90, 100, 95], BOUNDS);
    expect(fast.dashThresholdMs).toBe(150);
    expect(fast.letterPauseMs).toBe(400);
    const slow = timingFromPresses([3000], [9000], BOUNDS);
    expect(slow.dashThresholdMs).toBe(2000);
    expect(slow.letterPauseMs).toBe(4000);
  });

  it('falls back to the middle of the bounds without usable samples', () => {
    const result = timingFromPresses([], [-5, Number.NaN], BOUNDS);
    expect(result.dashThresholdMs).toBe((150 + 2000) / 2);
    expect(result.letterPauseMs).toBe((400 + 4000) / 2);
  });
});
