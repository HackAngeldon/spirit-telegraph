import {
  DEFAULT_CONTROLS,
  validateControls,
  type ControlMap,
  type ControlProblem,
} from './codec.ts';

export type Bounds = readonly [min: number, max: number];

export interface TimingSettings {
  readonly mode: 'timed' | 'two-switch';
  /** Presses shorter than this are ignored (switch bounce, twitches). */
  readonly minPressMs: number;
  /** Presses at or above this are dashes. */
  readonly dashThresholdMs: number;
  readonly dashThresholdBounds: Bounds;
  /** Silence after which pending symbols are committed. */
  readonly letterPauseMs: number;
  readonly letterPauseBounds: Bounds;
  readonly autoWordSpace: boolean;
  readonly wordPauseMs: number;
  /** A press this long toggles input pause (sleep). Must exceed the dash threshold maximum. */
  readonly sleepHoldMs: number;
  readonly adaptive: boolean;
  readonly controls: ControlMap;
}

export const KEYBOARD_TIMING: TimingSettings = Object.freeze<TimingSettings>({
  mode: 'timed',
  minPressMs: 40,
  dashThresholdMs: 350,
  dashThresholdBounds: [150, 2000],
  letterPauseMs: 900,
  letterPauseBounds: [400, 4000],
  autoWordSpace: false,
  wordPauseMs: 2500,
  sleepHoldMs: 3000,
  adaptive: true,
  controls: DEFAULT_CONTROLS,
});

export const FACE_TIMING: TimingSettings = Object.freeze<TimingSettings>({
  ...KEYBOARD_TIMING,
  dashThresholdMs: 700,
  letterPauseMs: 1500,
});

export type SettingsProblem =
  | { readonly kind: 'controls'; readonly problem: ControlProblem }
  | { readonly kind: 'range'; readonly field: keyof TimingSettings; readonly message: string };

/** Every way the settings are unusable. An empty list means they are valid. */
export function validateSettings(s: TimingSettings): SettingsProblem[] {
  const problems: SettingsProblem[] = validateControls(s.controls).map((problem) => ({
    kind: 'controls' as const,
    problem,
  }));
  const range = (field: keyof TimingSettings, message: string) =>
    problems.push({ kind: 'range', field, message });
  const validBounds = ([min, max]: Bounds) => min > 0 && min < max && Number.isFinite(max);

  if (!(s.minPressMs > 0)) range('minPressMs', 'must be greater than 0');
  if (!validBounds(s.dashThresholdBounds)) {
    range('dashThresholdBounds', 'minimum must be above 0 and below the maximum');
  } else {
    const [min, max] = s.dashThresholdBounds;
    if (!(s.dashThresholdMs >= min && s.dashThresholdMs <= max)) {
      range('dashThresholdMs', `must be between ${min} and ${max} ms`);
    }
    if (!(s.minPressMs < min)) range('minPressMs', `must be below ${min} ms (the dash minimum)`);
    if (!(s.sleepHoldMs > max))
      range('sleepHoldMs', `must be longer than ${max} ms (the dash maximum)`);
  }
  if (!validBounds(s.letterPauseBounds)) {
    range('letterPauseBounds', 'minimum must be above 0 and below the maximum');
  } else {
    const [min, max] = s.letterPauseBounds;
    if (!(s.letterPauseMs >= min && s.letterPauseMs <= max)) {
      range('letterPauseMs', `must be between ${min} and ${max} ms`);
    }
  }
  if (s.autoWordSpace && !(s.wordPauseMs > s.letterPauseMs)) {
    range('wordPauseMs', 'must be longer than the letter pause');
  }
  return problems;
}
