// Pure calibration math (switch-input task 5.1). No DOM, clocks or timers.

/** Req 4.2: the median gesture peak must clear the resting 95th percentile by this much. */
export const MIN_DISTINCT = 0.15;
/** Req 4.1: on and off thresholds as fractions of the way from rest to peak. */
export const ON_FRACTION = 0.6;
export const OFF_FRACTION = 0.4;
/** Req 4.3: the letter pause is this many median short presses. */
export const LETTER_PAUSE_SHORTS = 2.5;

/** Median of the finite values, or NaN if there are none. */
export function median(values: readonly number[]): number {
  return percentile(values, 0.5);
}

/**
 * Percentile `p` (0 to 1) of the finite values, interpolating linearly between ranks
 * (the common "type 7" definition). NaN if there are no finite values.
 */
export function percentile(values: readonly number[], p: number): number {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return Number.NaN;
  const rank = Math.min(1, Math.max(0, p)) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  const a = sorted[lo] ?? Number.NaN;
  const b = sorted[hi] ?? Number.NaN;
  return a + (b - a) * (rank - lo);
}

/**
 * Req 4.1, 4.2: thresholds from resting scores and deliberate gesture peaks. Not distinct if the
 * median peak is less than MIN_DISTINCT above the resting 95th percentile, or there is no data.
 */
export function thresholdsFromSamples(
  rest: number[],
  peaks: number[],
): { ok: true; on: number; off: number } | { ok: false; reason: 'not-distinct' } {
  const rest95 = percentile(rest, 0.95);
  const peak = median(peaks);
  const gap = peak - rest95;
  if (!(gap >= MIN_DISTINCT)) return { ok: false, reason: 'not-distinct' };
  return { ok: true, on: rest95 + ON_FRACTION * gap, off: rest95 + OFF_FRACTION * gap };
}

/**
 * Req 4.3: the dash threshold is the geometric mean of the median short and long presses; the
 * letter pause is 2.5 median short presses. Both are clamped to the engine's bounds. Samples that
 * are not positive finite durations are ignored; with none left, the middle of the bounds is used.
 */
export function timingFromPresses(
  shortMs: number[],
  longMs: number[],
  bounds: { dash: readonly [number, number]; letter: readonly [number, number] },
): { dashThresholdMs: number; letterPauseMs: number } {
  const short = median(shortMs.filter(isDuration));
  const long = median(longMs.filter(isDuration));
  return {
    dashThresholdMs: clampTo(Math.sqrt(short * long), bounds.dash),
    letterPauseMs: clampTo(LETTER_PAUSE_SHORTS * short, bounds.letter),
  };
}

function isDuration(ms: number): boolean {
  return Number.isFinite(ms) && ms > 0;
}

function clampTo(value: number, [min, max]: readonly [number, number]): number {
  if (Number.isNaN(value)) return (min + max) / 2;
  return Math.min(max, Math.max(min, value));
}
