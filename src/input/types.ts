// Shared switch-input types and defaults (switch-input design: "Shared types").
import type { EngineInput } from '../engine/index.ts';

export type SourceKind = 'keyboard' | 'pointer' | 'gamepad' | 'face';
export type Gesture = 'blink' | 'brow' | 'mouth';
export type InputStatus =
  'ready' | 'no-face' | 'slow' | 'camera-denied' | 'loading-model' | 'model-error';

export interface GestureThresholds {
  /** Score above which the gesture starts to count. */
  on: number;
  /** Score below which an active gesture is released (hysteresis: off < on). */
  off: number;
  /** How long the score must stay at or above `off` after crossing `on` before it counts. */
  minHoldMs: number;
}

export interface SwitchBinding {
  source: SourceKind;
  /** Keyboard: a `KeyboardEvent.key` (such as ' ') or `KeyboardEvent.code` (such as 'Space'). */
  key?: string;
  /** Gamepad: the standard button index. */
  button?: number;
  /** Face: the gesture that acts as the switch. */
  gesture?: Gesture;
}

export interface SwitchProfile {
  mode: 'timed' | 'two-switch';
  primary: SwitchBinding;
  /** Used in two-switch mode only. */
  secondary?: SwitchBinding;
  face?: Partial<Record<Gesture, GestureThresholds>>;
}

/** Req 2.6: 250 ms minimum hold for blink, 120 ms for brow and mouth. */
export const DEFAULT_GESTURE_THRESHOLDS: Readonly<Record<Gesture, GestureThresholds>> =
  Object.freeze({
    blink: Object.freeze({ on: 0.5, off: 0.35, minHoldMs: 250 }),
    brow: Object.freeze({ on: 0.5, off: 0.35, minHoldMs: 120 }),
    // jawOpen tops out lower than the other blendshapes for a comfortable "ah".
    mouth: Object.freeze({ on: 0.4, off: 0.25, minHoldMs: 120 }),
  });

/** Req 1.1: timed mode on the Space bar works with no setup. */
export const DEFAULT_SWITCH_PROFILE: SwitchProfile = Object.freeze({
  mode: 'timed' as const,
  primary: Object.freeze({ source: 'keyboard' as const, key: ' ' }),
});

export interface InputSink {
  input(e: EngineInput): void;
  status(s: InputStatus): void;
}

export interface InputSource {
  stop(): void;
}

/**
 * In two-switch mode the primary switch sends a dot and the secondary a dash, on press start.
 * In timed mode only the primary switch is used.
 */
export type SwitchRole = 'primary' | 'secondary';
