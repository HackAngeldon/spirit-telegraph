import { describe, expect, it } from 'vitest';
import { FACE_LOST_MS, gestureScore, initialFaceState, stepFace } from './face-detector.ts';
import { runFace, sample } from './face-test-gen.ts';
import { DEFAULT_GESTURE_THRESHOLDS } from './types.ts';

const BLINK = DEFAULT_GESTURE_THRESHOLDS.blink; // on 0.5, off 0.35, hold 250
const BROW = DEFAULT_GESTURE_THRESHOLDS.brow; // hold 120

/** Samples every 33 ms from t0 with the given scores. */
function frames(t0: number, scores: number[]) {
  return scores.map((s, i) => sample(t0 + i * 33, s));
}

describe('stepFace', () => {
  it('uses the default minimum holds from the spec (Req 2.6)', () => {
    expect(DEFAULT_GESTURE_THRESHOLDS.blink.minHoldMs).toBe(250);
    expect(DEFAULT_GESTURE_THRESHOLDS.brow.minHoldMs).toBe(120);
    expect(DEFAULT_GESTURE_THRESHOLDS.mouth.minHoldMs).toBe(120);
    for (const th of Object.values(DEFAULT_GESTURE_THRESHOLDS)) expect(th.off).toBeLessThan(th.on);
  });

  it('emits down back-dated to the first frame above on, and up at the release frame', () => {
    // Above on from t=1033 (frame 1); held at or above off until frame 12 (t=1396).
    const scores = [0.1, 0.6, 0.7, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.4, 0.36, 0.2, 0.1];
    const run = runFace(frames(1000, scores), 'blink', BLINK);
    expect(run.inputs).toEqual([
      { kind: 'down', t: 1033 },
      { kind: 'up', t: 1396 },
    ]);
    // down is only known once the hold has passed: 1033 + 250 <= 1297 (frame 9).
    expect(run.at[0]).toBe(9);
    expect(run.state.phase).toBe('idle');
  });

  it('ignores a natural blink shorter than the minimum hold (Req 2.5)', () => {
    const run = runFace(frames(0, [0.1, 0.9, 0.95, 0.9, 0.6, 0.2, 0.1]), 'blink', BLINK);
    expect(run.inputs).toEqual([]);
    expect(run.state.phase).toBe('idle');
  });

  it('only counts the selected gesture', () => {
    const s = (t: number, brow: number) => ({
      t,
      faceFound: true,
      scores: { blink: 0.9, brow, mouth: 0.9 },
    });
    const run = runFace([s(0, 0.1), s(100, 0.8), s(250, 0.8), s(300, 0.1)], 'brow', BROW);
    expect(run.inputs).toEqual([
      { kind: 'down', t: 100 },
      { kind: 'up', t: 300 },
    ]);
  });

  it('rides out a brief face dropout without cancelling', () => {
    const samples = [
      sample(0, 0.8),
      sample(300, 0.8),
      sample(400, 0, false),
      sample(700, 0, false), // 400 ms since the last face: still within FACE_LOST_MS
      sample(750, 0.8),
      sample(800, 0.1),
    ];
    const run = runFace(samples, 'blink', BLINK);
    expect(run.inputs).toEqual([
      { kind: 'down', t: 0 },
      { kind: 'up', t: 800 },
    ]);
    expect(run.statuses).toEqual(['ready', 'ready', undefined, undefined, 'ready', 'ready']);
  });

  it('cancels a press and reports no-face once the face is gone too long (Req 3.1, 3.3)', () => {
    const samples = [
      sample(0, 0.8),
      sample(300, 0.8),
      sample(300 + FACE_LOST_MS, 0, false),
      sample(301 + FACE_LOST_MS, 0, false),
      sample(900, 0, false),
    ];
    const run = runFace(samples, 'blink', BLINK);
    expect(run.inputs).toEqual([
      { kind: 'down', t: 0 },
      { kind: 'cancel', t: 301 + FACE_LOST_MS },
    ]);
    expect(run.statuses).toEqual(['ready', 'ready', undefined, 'no-face', 'no-face']);
    expect(run.state).toEqual({ phase: 'idle', armedAt: null, lastFaceAt: 300 });
  });

  it('drops an arming gesture silently when the face is lost', () => {
    const run = runFace([sample(0, 0.8), sample(600, 0, false), sample(700, 0.8)], 'blink', BLINK);
    expect(run.inputs).toEqual([]);
    expect(run.states[1]?.phase).toBe('idle');
    expect(run.state).toEqual({ phase: 'arming', armedAt: 700, lastFaceAt: 700 });
  });

  it('reports no-face straight away if no face has ever been seen', () => {
    const step = stepFace(initialFaceState(), sample(10, 0, false), 'blink', BLINK);
    expect(step.status).toBe('no-face');
    expect(step.inputs).toEqual([]);
  });

  it('activates on the first frame when the minimum hold is 0', () => {
    const th = { on: 0.5, off: 0.3, minHoldMs: 0 };
    const run = runFace([sample(5, 0.6), sample(10, 0.2)], 'mouth', th);
    expect(run.inputs).toEqual([
      { kind: 'down', t: 5 },
      { kind: 'up', t: 10 },
    ]);
  });

  it('treats a NaN score as 0', () => {
    const run = runFace([sample(0, 0.8), sample(300, Number.NaN)], 'blink', BLINK);
    expect(run.inputs).toEqual([]);
    expect(run.state.phase).toBe('idle');
  });
});

describe('gestureScore', () => {
  const shapes = (entries: Record<string, number>) =>
    Object.entries(entries).map(([categoryName, score]) => ({ categoryName, score }));

  it('reads blink as the lower eye, brow as browInnerUp and mouth as jawOpen', () => {
    expect(
      gestureScore(
        shapes({
          eyeBlinkLeft: 0.9,
          eyeBlinkRight: 0.7,
          browInnerUp: 0.4,
          jawOpen: 0.2,
          mouthSmileLeft: 1,
        }),
      ),
    ).toEqual({ blink: 0.7, brow: 0.4, mouth: 0.2 });
  });

  it('does not count a wink as a blink', () => {
    expect(gestureScore(shapes({ eyeBlinkLeft: 0.95, eyeBlinkRight: 0.05 })).blink).toBe(0.05);
  });

  it('reads missing or invalid scores as 0 and clamps to 0..1', () => {
    expect(gestureScore([])).toEqual({ blink: 0, brow: 0, mouth: 0 });
    expect(gestureScore(shapes({ browInnerUp: Number.NaN, jawOpen: 1.2 }))).toEqual({
      blink: 0,
      brow: 0,
      mouth: 1,
    });
  });
});
