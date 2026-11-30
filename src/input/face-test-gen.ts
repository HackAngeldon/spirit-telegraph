// Shared helpers and fast-check generators for face detector tests.
import fc from 'fast-check';
import type { EngineInput } from '../engine/index.ts';
import {
  initialFaceState,
  stepFace,
  type FaceDetectorState,
  type FaceSample,
} from './face-detector.ts';
import type { Gesture, GestureThresholds, InputStatus } from './types.ts';

export const GESTURES: readonly Gesture[] = ['blink', 'brow', 'mouth'];

export function sample(t: number, score: number, faceFound = true): FaceSample {
  return { t, faceFound, scores: { blink: score, brow: score, mouth: score } };
}

export interface Run {
  state: FaceDetectorState;
  inputs: EngineInput[];
  /** The index of the sample that produced each input. */
  at: number[];
  statuses: (InputStatus | undefined)[];
  /** State after each sample. */
  states: FaceDetectorState[];
}

export function runFace(
  samples: readonly FaceSample[],
  g: Gesture,
  th: GestureThresholds,
  from: FaceDetectorState = initialFaceState(),
): Run {
  let state = from;
  const run: Run = { state, inputs: [], at: [], statuses: [], states: [] };
  samples.forEach((s, i) => {
    const step = stepFace(state, s, g, th);
    state = step.state;
    for (const input of step.inputs) {
      run.inputs.push(input);
      run.at.push(i);
    }
    run.statuses.push(step.status);
    run.states.push(state);
  });
  run.state = state;
  return run;
}

/** Thresholds with off strictly below on and a minimum hold of 0 to 400 ms. */
export function thresholdsArb(minHold = 0): fc.Arbitrary<GestureThresholds> {
  return fc
    .record({
      on: fc.double({ min: 0.2, max: 0.9, noNaN: true }),
      gap: fc.double({ min: 0.02, max: 0.15, noNaN: true }),
      minHoldMs: fc.integer({ min: minHold, max: 400 }),
    })
    .map(({ on, gap, minHoldMs }) => ({ on, off: on - gap, minHoldMs }));
}

export const gestureArb: fc.Arbitrary<Gesture> = fc.constantFrom(...GESTURES);

/** Frame gaps: mostly camera-like, sometimes long enough to lose the face. */
const dtArb = fc.oneof(
  { weight: 9, arbitrary: fc.integer({ min: 1, max: 120 }) },
  { weight: 1, arbitrary: fc.integer({ min: 120, max: 1500 }) },
);

/**
 * Score bands that hold whatever the thresholds are (on is 0.2–0.9, off is at least 0.05):
 * high is always above on, low always below off, and any can fall anywhere.
 */
const BANDS = { low: [0, 0.04], high: [0.91, 1], any: [0, 1] } as const;

/**
 * Any stream: increasing times, a face most of the time, and scores that hold a level for a
 * while (like real gestures) so that presses, releases, chatter and face loss all happen.
 */
export function anyStreamArb(maxSegments = 25): fc.Arbitrary<FaceSample[]> {
  const segment = fc.record({
    band: fc.constantFrom<keyof typeof BANDS>('low', 'high', 'any'),
    faceFound: fc.oneof(
      { weight: 5, arbitrary: fc.constant(true) },
      { weight: 1, arbitrary: fc.constant(false) },
    ),
    frames: fc.array(
      fc.record({
        dt: dtArb,
        blink: fc.double({ min: 0, max: 1, noNaN: true }),
        brow: fc.double({ min: 0, max: 1, noNaN: true }),
        mouth: fc.double({ min: 0, max: 1, noNaN: true }),
      }),
      { minLength: 1, maxLength: 12 },
    ),
  });
  return fc.array(segment, { maxLength: maxSegments }).map((segments) => {
    let t = 0;
    return segments.flatMap(({ band, faceFound, frames }) => {
      const [lo, hi] = BANDS[band];
      const level = (u: number) => lo + u * (hi - lo);
      return frames.map(({ dt, blink, brow, mouth }) => {
        t += dt;
        return {
          t,
          faceFound,
          scores: { blink: level(blink), brow: level(brow), mouth: level(mouth) },
        };
      });
    });
  });
}

/** Sorted offsets in (0, 0.98 × length], for samples inside an excursion. */
function offsetsArb(maxLength: number): fc.Arbitrary<number[]> {
  return fc
    .array(fc.double({ min: 0.001, max: 0.98, noNaN: true }), { maxLength })
    .map((xs) => [...new Set(xs)].sort((a, b) => a - b));
}

/**
 * One excursion above `on`, described relative to its own start. `holdFractions` place samples at
 * or above `off` inside it; it ends with a sample below `off` after `length` ms.
 */
export interface Pulse {
  gap: number;
  rest: number[];
  length: number;
  holdFractions: number[];
  startScore: number;
  holdScores: number[];
  endScore: number;
}

/** Excursions whose length is a multiple (0.01 to `maxLengthHolds`) of the minimum hold. */
export function pulsesArb(maxLengthHolds: number): fc.Arbitrary<Pulse[]> {
  return fc.array(
    fc.record({
      gap: fc.double({ min: 1, max: 200, noNaN: true }),
      rest: fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { maxLength: 4 }),
      length: fc.double({ min: 0.01, max: maxLengthHolds, noNaN: true }),
      holdFractions: offsetsArb(6),
      startScore: fc.double({ min: 0, max: 1, noNaN: true }),
      holdScores: fc.array(fc.double({ min: 0, max: 1, noNaN: true }), {
        minLength: 6,
        maxLength: 6,
      }),
      endScore: fc.double({ min: 0, max: 1, noNaN: true }),
    }),
    { maxLength: 12 },
  );
}

export interface BuiltPulse {
  start: number;
  end: number;
  /** Latest sample time at or above `off` before the end sample, relative to the start. */
  heldFor: number;
}

/**
 * Turns pulse descriptions into samples for the given thresholds. Rest samples sit at or below
 * `on`, the start sample above `on`, holds at or above `off`, and the end sample below `off`.
 * Unit-interval values are scaled into each band. The face is always found.
 */
export function buildPulses(
  pulses: readonly Pulse[],
  th: GestureThresholds,
): { samples: FaceSample[]; built: BuiltPulse[] } {
  const samples: FaceSample[] = [];
  const built: BuiltPulse[] = [];
  const hold = Math.max(th.minHoldMs, 1);
  let t = 0;
  for (const p of pulses) {
    const step = p.gap / (p.rest.length + 1);
    for (const r of p.rest) {
      t += step;
      samples.push(sample(t, r * th.on)); // at or below on
    }
    const start = t + step;
    const length = p.length * hold;
    samples.push(sample(start, th.on + (1 - th.on) * (0.01 + 0.99 * p.startScore))); // above on
    let last = start;
    let heldFor = 0;
    p.holdFractions.forEach((f, i) => {
      const at = start + f * length;
      if (at <= last) return;
      last = at;
      heldFor = at - start;
      samples.push(sample(at, th.off + (1 - th.off) * (p.holdScores[i] ?? 0))); // at or above off
    });
    const end = Math.max(start + length, last + 0.001);
    samples.push(sample(end, th.off * 0.999 * p.endScore)); // below off
    built.push({ start, end, heldFor });
    t = end;
  }
  return { samples, built };
}
