// Pure face-gesture detector (switch-input task 3.1). Blendshape scores in, engine inputs out.
// No DOM, clocks or timers: time arrives on each sample, so it can be property-tested.
import type { EngineInput } from '../engine/index.ts';
import type { Gesture, GestureThresholds, InputStatus } from './types.ts';

/** Req 3.1: a press is cancelled once the face has been missing for longer than this. */
export const FACE_LOST_MS = 500;

export interface FaceSample {
  t: number;
  faceFound: boolean;
  scores: Record<Gesture, number>;
}

export interface FaceDetectorState {
  /** arming = above `on`, waiting for the minimum hold. */
  phase: 'idle' | 'arming' | 'active';
  /** When the score first crossed `on` for the current excursion (null when idle). */
  armedAt: number | null;
  /** Timestamp of the last sample with a face. */
  lastFaceAt: number;
}

export interface FaceStep {
  state: FaceDetectorState;
  inputs: EngineInput[];
  /** 'ready' on every sample with a face; 'no-face' once it has been missing over FACE_LOST_MS. */
  status?: InputStatus;
}

export function initialFaceState(): FaceDetectorState {
  return { phase: 'idle', armedAt: null, lastFaceAt: Number.NEGATIVE_INFINITY };
}

export function stepFace(
  s: FaceDetectorState,
  sample: FaceSample,
  g: Gesture,
  th: GestureThresholds,
): FaceStep {
  if (!sample.faceFound) return faceMissing(s, sample.t);
  const raw = sample.scores[g];
  const score = Number.isFinite(raw) ? raw : 0;
  const seen: FaceDetectorState = { ...s, lastFaceAt: sample.t };
  return { ...advance(seen, score, sample.t, th), status: 'ready' };
}

/** Req 3.1, 3.3: ride out brief dropouts; after FACE_LOST_MS go idle and cancel any press. */
function faceMissing(s: FaceDetectorState, t: number): FaceStep {
  if (!(t - s.lastFaceAt > FACE_LOST_MS)) return { state: s, inputs: [] };
  const inputs: EngineInput[] = s.phase === 'active' ? [{ kind: 'cancel', t }] : [];
  const state: FaceDetectorState =
    s.phase === 'idle' ? s : { phase: 'idle', armedAt: null, lastFaceAt: s.lastFaceAt };
  return { state, inputs, status: 'no-face' };
}

function advance(
  s: FaceDetectorState,
  score: number,
  t: number,
  th: GestureThresholds,
): Omit<FaceStep, 'status'> {
  switch (s.phase) {
    case 'idle':
      if (!(score > th.on)) return { state: s, inputs: [] };
      return checkHold({ ...s, phase: 'arming', armedAt: t }, t, th);
    case 'arming':
      // Req 2.5: dropped below `off` before the minimum hold, so it was a natural blink or twitch.
      if (score < th.off) return { state: { ...s, phase: 'idle', armedAt: null }, inputs: [] };
      return checkHold(s, t, th);
    case 'active':
      // Req 2.4: released, stamped with this frame's time.
      if (score < th.off) {
        return { state: { ...s, phase: 'idle', armedAt: null }, inputs: [{ kind: 'up', t }] };
      }
      return { state: s, inputs: [] };
  }
}

/** Req 2.3: once held long enough, emit `down` back-dated to when the score crossed `on`. */
function checkHold(
  s: FaceDetectorState,
  t: number,
  th: GestureThresholds,
): Omit<FaceStep, 'status'> {
  const armedAt = s.armedAt ?? t;
  if (t - armedAt < th.minHoldMs) return { state: s, inputs: [] };
  return { state: { ...s, phase: 'active', armedAt }, inputs: [{ kind: 'down', t: armedAt }] };
}

/**
 * Gesture scores from MediaPipe blendshapes. Blink is the lower of the two eyes, so a wink or a
 * one-eyed squint doesn't count. Brow is browInnerUp, mouth is jawOpen. Missing scores read as 0.
 */
export function gestureScore(
  blendshapes: readonly { categoryName: string; score: number }[],
): Record<Gesture, number> {
  let left = 0;
  let right = 0;
  let brow = 0;
  let mouth = 0;
  for (const { categoryName, score } of blendshapes) {
    const v = Number.isFinite(score) ? Math.min(1, Math.max(0, score)) : 0;
    if (categoryName === 'eyeBlinkLeft') left = v;
    else if (categoryName === 'eyeBlinkRight') right = v;
    else if (categoryName === 'browInnerUp') brow = v;
    else if (categoryName === 'jawOpen') mouth = v;
  }
  return { blink: Math.min(left, right), brow, mouth };
}
