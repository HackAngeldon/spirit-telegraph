import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { KEYBOARD_TIMING } from '../engine/index.ts';
import { MIN_DISTINCT, thresholdsFromSamples, timingFromPresses } from './calibration.ts';

/** Reference percentile (linear interpolation between ranks), written independently of calibration.ts. */
function refPercentile(values: readonly number[], p: number): number {
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 0) return Number.NaN;
  const pos = p * (s.length - 1);
  const i = Math.floor(pos);
  const lo = s[i] ?? Number.NaN;
  const hi = s[Math.min(i + 1, s.length - 1)] ?? Number.NaN;
  return lo + (hi - lo) * (pos - i);
}
const refMedian = (values: readonly number[]) => refPercentile(values, 0.5);

const score = (min: number, max: number) => fc.double({ min, max, noNaN: true });

const boundsArb = fc.oneof(
  fc.constant({
    dash: KEYBOARD_TIMING.dashThresholdBounds,
    letter: KEYBOARD_TIMING.letterPauseBounds,
  }),
  fc
    .record({
      dashMin: fc.integer({ min: 50, max: 500 }),
      dashSpan: fc.integer({ min: 1, max: 3000 }),
      letterMin: fc.integer({ min: 100, max: 1000 }),
      letterSpan: fc.integer({ min: 1, max: 5000 }),
    })
    .map(({ dashMin, dashSpan, letterMin, letterSpan }) => ({
      dash: [dashMin, dashMin + dashSpan] as const,
      letter: [letterMin, letterMin + letterSpan] as const,
    })),
);

const clamp = (x: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, x));

describe('calibration properties', () => {
  // Property 6: sensible calibration (Validates: switch-input 4.1, 4.2)
  it('orders rest < off < on < peak when distinct, and says not-distinct otherwise', () => {
    fc.assert(
      fc.property(
        fc.array(score(0, 0.7), { minLength: 1, maxLength: 150 }),
        fc.array(score(0, 1), { minLength: 1, maxLength: 10 }),
        (rest, peaks) => {
          const rest95 = refPercentile(rest, 0.95);
          const peak = refMedian(peaks);
          const result = thresholdsFromSamples(rest, peaks);
          if (peak - rest95 >= MIN_DISTINCT) {
            expect(result.ok).toBe(true);
            if (!result.ok) return;
            expect(rest95).toBeLessThan(result.off);
            expect(result.off).toBeLessThan(result.on);
            expect(result.on).toBeLessThan(peak);
            expect(result.on).toBeCloseTo(rest95 + 0.6 * (peak - rest95), 9);
            expect(result.off).toBeCloseTo(rest95 + 0.4 * (peak - rest95), 9);
          } else {
            expect(result).toEqual({ ok: false, reason: 'not-distinct' });
          }
        },
      ),
      { numRuns: 1000 },
    );
  });

  // Property 6 (distinct samples only): sensible calibration (Validates: switch-input 4.1)
  it('always succeeds, in order, when peaks clearly clear the resting scores', () => {
    fc.assert(
      fc.property(
        fc.array(score(0, 0.5), { minLength: 1, maxLength: 150 }),
        fc.array(score(0.65, 1), { minLength: 1, maxLength: 10 }),
        (rest, peaks) => {
          const result = thresholdsFromSamples(rest, peaks);
          expect(result.ok).toBe(true);
          if (!result.ok) return;
          expect(refPercentile(rest, 0.95)).toBeLessThan(result.off);
          expect(result.off).toBeLessThan(result.on);
          expect(result.on).toBeLessThan(refMedian(peaks));
          expect(result.on).toBeLessThanOrEqual(1);
          expect(result.off).toBeGreaterThanOrEqual(0);
        },
      ),
      { numRuns: 500 },
    );
  });

  // Property 7: timing calibration stays in bounds and in order (Validates: switch-input 4.3)
  it('keeps timing within the bounds, with the dash threshold between the medians', () => {
    const presses = fc.array(fc.double({ min: 1, max: 10_000, noNaN: true }), {
      minLength: 1,
      maxLength: 10,
    });
    fc.assert(
      fc.property(presses, presses, boundsArb, (shortMs, longMs, bounds) => {
        const result = timingFromPresses(shortMs, longMs, bounds);
        const [dMin, dMax] = bounds.dash;
        const [lMin, lMax] = bounds.letter;
        expect(result.dashThresholdMs).toBeGreaterThanOrEqual(dMin);
        expect(result.dashThresholdMs).toBeLessThanOrEqual(dMax);
        expect(result.letterPauseMs).toBeGreaterThanOrEqual(lMin);
        expect(result.letterPauseMs).toBeLessThanOrEqual(lMax);

        const ms = refMedian(shortMs);
        const ml = refMedian(longMs);
        const raw = Math.sqrt(ms * ml);
        expect(result.dashThresholdMs).toBeCloseTo(clamp(raw, bounds.dash), 6);
        expect(result.letterPauseMs).toBeCloseTo(clamp(2.5 * ms, bounds.letter), 6);
        if (ml > ms) {
          // Between the medians before clamping, so between the clamped medians after.
          expect(raw).toBeGreaterThanOrEqual(ms);
          expect(raw).toBeLessThanOrEqual(ml);
          expect(result.dashThresholdMs).toBeGreaterThanOrEqual(clamp(ms, bounds.dash));
          expect(result.dashThresholdMs).toBeLessThanOrEqual(clamp(ml, bounds.dash));
        }
      }),
      { numRuns: 500 },
    );
  });
});
