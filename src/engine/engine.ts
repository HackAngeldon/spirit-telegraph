// Pure Morse engine: switch inputs in, engine events out. No DOM, clocks or timers.
// Spec: .kiro/specs/morse-engine (requirements 1–6).
import {
  controlForCode,
  decodeSequence,
  type Control,
  type ControlMap,
  type MorseSymbol,
} from './codec.ts';
import type { Bounds, TimingSettings } from './settings.ts';

export type EngineInput =
  | { readonly kind: 'down'; readonly t: number }
  | { readonly kind: 'up'; readonly t: number }
  | { readonly kind: 'symbol'; readonly symbol: MorseSymbol; readonly t: number }
  | { readonly kind: 'cancel'; readonly t: number }
  | { readonly kind: 'tick'; readonly t: number };

export type EngineEvent =
  | { readonly type: 'symbol'; readonly symbol: MorseSymbol }
  | { readonly type: 'char'; readonly char: string }
  | { readonly type: 'control'; readonly control: Control }
  | { readonly type: 'unknown'; readonly code: string }
  | { readonly type: 'sleep'; readonly asleep: boolean };

export interface EngineState {
  /**
   * Timestamp of the last accepted switch input. Ticks don't move it: a tick stamped "now" can run
   * just before a key event stamped a few ms earlier is handled, and that event must not be dropped.
   */
  readonly lastT: number;
  /** Start of the press in progress, or null. */
  readonly downAt: number | null;
  /** End of the last counted press (or time of the last symbol input), or null. */
  readonly lastUpAt: number | null;
  readonly pending: readonly MorseSymbol[];
  /** Input is paused: only SOS and the wake hold are recognised. */
  readonly asleep: boolean;
  /** A character was committed and no word space has followed yet (for auto word spacing). */
  readonly wordSpacePending: boolean;
  /** Running averages for adaptive timing. */
  readonly estimates: { readonly dotMs: number; readonly dashMs: number; readonly gapMs: number };
  /** Effective timing after adaptation. */
  readonly current: { readonly dashThresholdMs: number; readonly letterPauseMs: number };
}

export interface StepResult {
  readonly state: EngineState;
  readonly events: readonly EngineEvent[];
}

const NO_EVENTS: readonly EngineEvent[] = Object.freeze([]);
const EMA_ALPHA = 0.2;
const MIN_SEPARATION = 1.8;

const clamp = (value: number, [min, max]: Bounds) => Math.min(max, Math.max(min, value));
const ema = (previous: number, sample: number) => previous + EMA_ALPHA * (sample - previous);

export function initialEngineState(settings: TimingSettings): EngineState {
  return {
    lastT: Number.NEGATIVE_INFINITY,
    downAt: null,
    lastUpAt: null,
    pending: [],
    asleep: false,
    wordSpacePending: false,
    estimates: {
      // Seeded so the geometric mean of the two estimates equals the starting threshold.
      dotMs: settings.dashThresholdMs / Math.sqrt(3),
      dashMs: settings.dashThresholdMs * Math.sqrt(3),
      gapMs: settings.letterPauseMs / 3,
    },
    current: { dashThresholdMs: settings.dashThresholdMs, letterPauseMs: settings.letterPauseMs },
  };
}

/** Dot if shorter than the threshold, otherwise dash. */
export function classifyPress(durationMs: number, dashThresholdMs: number): MorseSymbol {
  return durationMs < dashThresholdMs ? '.' : '-';
}

export function stepEngine(
  s: EngineState,
  input: EngineInput,
  settings: TimingSettings,
): StepResult {
  // Req 2.5: ignore inputs from the past (this also rejects NaN timestamps).
  if (!(input.t >= s.lastT)) return { state: s, events: NO_EVENTS };

  let state: EngineState = input.kind === 'tick' ? s : { ...s, lastT: input.t };
  const events: EngineEvent[] = [];
  const apply = (result: StepResult) => {
    state = result.state;
    events.push(...result.events);
  };

  // Req 3.1, 4.2: a pause long enough commits the pending symbols, checked on the next down,
  // symbol or tick.
  if (input.kind === 'down' || input.kind === 'tick' || input.kind === 'symbol') {
    apply(commitIfPaused(state, input.t, settings.controls));
  }

  switch (input.kind) {
    case 'down':
      if (state.downAt === null) {
        state = adaptGap(state, input.t, settings);
        state = { ...state, downAt: input.t };
      }
      // A second down while already down keeps the original press.
      break;
    case 'up':
      apply(endPress(state, input.t, settings));
      break;
    case 'cancel':
      // Req 2.4: drop the press in progress without a symbol.
      state = { ...state, downAt: null };
      break;
    case 'symbol':
      // Req 4.1: two-switch mode. Duration doesn't matter; the pause clock starts now.
      state = adaptGap(state, input.t, settings);
      state = { ...state, lastUpAt: input.t, pending: [...state.pending, input.symbol] };
      events.push({ type: 'symbol', symbol: input.symbol });
      break;
    case 'tick':
      apply(autoWordSpace(state, input.t, settings));
      break;
  }

  return { state, events: events.length > 0 ? events : NO_EVENTS };
}

function endPress(state: EngineState, t: number, settings: TimingSettings): StepResult {
  if (state.downAt === null) return { state, events: NO_EVENTS };
  const duration = t - state.downAt;

  // Req 6.1: a very long hold toggles sleep and discards the letter in progress.
  if (duration >= settings.sleepHoldMs) {
    const asleep = !state.asleep;
    return {
      state: { ...state, downAt: null, lastUpAt: t, pending: [], asleep, wordSpacePending: false },
      events: [{ type: 'sleep', asleep }],
    };
  }

  // Req 2.1: too short to count. lastUpAt is left alone so a twitch doesn't delay the commit.
  if (duration < settings.minPressMs) {
    return { state: { ...state, downAt: null }, events: NO_EVENTS };
  }

  // Req 2.2, 2.3
  const symbol = classifyPress(duration, state.current.dashThresholdMs);
  const next: EngineState = {
    ...state,
    downAt: null,
    lastUpAt: t,
    pending: [...state.pending, symbol],
  };
  return {
    state: adaptPress(next, symbol, duration, settings),
    events: [{ type: 'symbol', symbol }],
  };
}

function commitIfPaused(state: EngineState, t: number, controls: ControlMap): StepResult {
  const paused =
    state.pending.length > 0 &&
    state.downAt === null && // Req 3.5: never commit mid-press
    state.lastUpAt !== null &&
    t - state.lastUpAt >= state.current.letterPauseMs;
  if (!paused) return { state, events: NO_EVENTS };

  const event = eventForCode(state.pending.join(''), controls);
  const cleared: EngineState = { ...state, pending: [] };

  // Req 6.2, 6.3: while asleep, only SOS gets through.
  if (state.asleep) {
    const isSos = event.type === 'control' && event.control === 'SOS';
    return { state: cleared, events: isSos ? [event] : NO_EVENTS };
  }
  return {
    state: { ...cleared, wordSpacePending: event.type === 'char' },
    events: [event],
  };
}

/** Req 3.4: optional automatic word space after a long pause following a character. */
function autoWordSpace(state: EngineState, t: number, settings: TimingSettings): StepResult {
  const due =
    settings.autoWordSpace &&
    !state.asleep &&
    state.wordSpacePending &&
    state.pending.length === 0 &&
    state.downAt === null &&
    state.lastUpAt !== null &&
    t - state.lastUpAt >= settings.wordPauseMs;
  if (!due) return { state, events: NO_EVENTS };
  return {
    state: { ...state, wordSpacePending: false },
    events: [{ type: 'control', control: 'SPACE' }],
  };
}

/** Req 5.1, 5.2: learn dot and dash lengths; move the threshold to their geometric mean. */
function adaptPress(
  state: EngineState,
  symbol: MorseSymbol,
  duration: number,
  settings: TimingSettings,
): EngineState {
  if (!settings.adaptive || state.asleep) return state;
  const { dotMs, dashMs, gapMs } = state.estimates;
  const estimates =
    symbol === '.'
      ? { dotMs: ema(dotMs, duration), dashMs, gapMs }
      : { dotMs, dashMs: ema(dashMs, duration), gapMs };
  const separated = estimates.dashMs >= MIN_SEPARATION * estimates.dotMs;
  const dashThresholdMs = separated
    ? clamp(Math.sqrt(estimates.dotMs * estimates.dashMs), settings.dashThresholdBounds)
    : state.current.dashThresholdMs;
  return { ...state, estimates, current: { ...state.current, dashThresholdMs } };
}

/** Req 5.4: learn the gap inside a letter; the letter pause becomes three times that gap. */
function adaptGap(state: EngineState, t: number, settings: TimingSettings): EngineState {
  // Only gaps inside a letter count: symbols are pending and none was just committed.
  if (!settings.adaptive || state.asleep || state.pending.length === 0 || state.lastUpAt === null) {
    return state;
  }
  const gapMs = ema(state.estimates.gapMs, t - state.lastUpAt);
  return {
    ...state,
    estimates: { ...state.estimates, gapMs },
    current: { ...state.current, letterPauseMs: clamp(3 * gapMs, settings.letterPauseBounds) },
  };
}

/** Req 3.2, 3.3, 1.2: controls win over characters; anything else is unknown. */
function eventForCode(code: string, controls: ControlMap): EngineEvent {
  const control = controlForCode(controls, code);
  if (control !== undefined) return { type: 'control', control };
  const char = decodeSequence(code);
  if (char !== undefined) return { type: 'char', char };
  return { type: 'unknown', code };
}
