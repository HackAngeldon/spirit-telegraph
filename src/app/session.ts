// Pure session reducer: engine + composer + yes/no mode + alarm precedence.
// Spec: .kiro/specs/communicator-app (design: session controller).
import {
  applyEvent,
  initialComposerState,
  initialEngineState,
  stepEngine,
  type ComposerState,
  type Control,
  type EngineEvent,
  type EngineInput,
  type EngineState,
  type MorseSymbol,
  type TimingSettings,
} from '../engine/index.ts';
import type { HistoryKind, Phrasebook } from '../store/model.ts';

export const SOS_PHRASE = 'I need help now';
export const YES_NO_TIMEOUT_MS = 30_000;

export interface SessionState {
  readonly engine: EngineState;
  readonly composer: ComposerState;
  readonly yesNo: { readonly since: number } | null;
  readonly alarm: { readonly since: number } | null;
  readonly keyDown: boolean;
  readonly lastUnknownAt: number | null;
  readonly lastCommit: { readonly char: string; readonly at: number } | null;
}

export type SessionInput =
  | { readonly kind: 'engine'; readonly input: EngineInput }
  | { readonly kind: 'yes-no'; readonly t: number }
  | { readonly kind: 'yes-no-cancel' }
  | { readonly kind: 'alarm-off' }
  | { readonly kind: 'repeat'; readonly text: string }
  | { readonly kind: 'pick'; readonly index: number }
  /** On-screen control buttons for people who can tap (SPACE, ERASE, SPEAK, CLEAR...). */
  | { readonly kind: 'control'; readonly control: Control }
  | { readonly kind: 'clear' };

export type SpeakKind = 'utterance' | 'yes' | 'no' | 'repeat';

export type SessionEffect =
  | { readonly type: 'speak'; readonly text: string; readonly kind: SpeakKind }
  | { readonly type: 'history'; readonly text: string; readonly kind: HistoryKind }
  | { readonly type: 'start-alarm' }
  | { readonly type: 'stop-alarm' }
  | { readonly type: 'key'; readonly down: boolean }
  | { readonly type: 'stamp'; readonly char: string }
  | { readonly type: 'unknown' }
  | { readonly type: 'text-changed' };

export interface SessionContext {
  readonly settings: TimingSettings;
  readonly suggestions: readonly string[];
  readonly phrasebook: Phrasebook;
}

export interface SessionResult {
  readonly state: SessionState;
  readonly effects: readonly SessionEffect[];
}

export function initialSessionState(settings: TimingSettings): SessionState {
  return {
    engine: initialEngineState(settings),
    composer: initialComposerState(),
    yesNo: null,
    alarm: null,
    keyDown: false,
    lastUnknownAt: null,
    lastCommit: null,
  };
}

/** Symbols of the letter in progress (what the paper tape shows). */
export function tapeOf(state: SessionState): readonly MorseSymbol[] {
  return state.engine.pending;
}

export function reduceSession(
  state: SessionState,
  input: SessionInput,
  ctx: SessionContext,
): SessionResult {
  switch (input.kind) {
    case 'engine':
      return reduceEngineInput(state, input.input, ctx);
    case 'yes-no':
      return { state: { ...state, yesNo: { since: input.t } }, effects: [] };
    case 'yes-no-cancel':
      return { state: { ...state, yesNo: null }, effects: [] };
    case 'alarm-off':
      return state.alarm
        ? { state: { ...state, alarm: null }, effects: [{ type: 'stop-alarm' }] }
        : { state, effects: [] };
    case 'repeat':
      return { state, effects: [{ type: 'speak', text: input.text, kind: 'repeat' }] };
    case 'pick':
      // A tap on a suggestion: highlight it, then accept it (the user chose it).
      return applyComposerEvents(
        { ...state, composer: { ...state.composer, highlight: input.index } },
        [{ type: 'control', control: 'ACCEPT' }],
        ctx,
      );
    case 'control':
      return applyComposerEvents(state, [{ type: 'control', control: input.control }], ctx);
    case 'clear':
      return applyComposerEvents(state, [{ type: 'control', control: 'CLEAR' }], ctx);
  }
}

function reduceEngineInput(
  state: SessionState,
  input: EngineInput,
  ctx: SessionContext,
): SessionResult {
  const effects: SessionEffect[] = [];
  let next: SessionState = state;

  // Key animation and sidetone follow the raw switch.
  if (input.kind === 'down' && !state.keyDown) {
    next = { ...next, keyDown: true };
    effects.push({ type: 'key', down: true });
  } else if ((input.kind === 'up' || input.kind === 'cancel') && state.keyDown) {
    next = { ...next, keyDown: false };
    effects.push({ type: 'key', down: false });
  }

  // Yes/no mode times out after 30 s without an answer (Req 4.5).
  if (next.yesNo && input.t - next.yesNo.since >= YES_NO_TIMEOUT_MS)
    next = { ...next, yesNo: null };

  const stepped = stepEngine(next.engine, input, ctx.settings);
  next = { ...next, engine: stepped.state };

  const composerEvents: EngineEvent[] = [];
  for (const event of stepped.events) {
    if (event.type === 'char' || event.type === 'control' || event.type === 'unknown') {
      if (next.yesNo) {
        // Req 4.2–4.4: exactly one dot (E) is yes, exactly one dash (T) is no; anything else
        // leaves yes/no mode and is processed normally.
        next = { ...next, yesNo: null };
        if (event.type === 'char' && (event.char === 'E' || event.char === 'T')) {
          const yes = event.char === 'E';
          const text = yes ? 'Yes' : 'No';
          effects.push(
            { type: 'speak', text, kind: yes ? 'yes' : 'no' },
            { type: 'history', text, kind: yes ? 'yes' : 'no' },
          );
          continue;
        }
      }
      if (event.type === 'unknown') {
        next = { ...next, lastUnknownAt: input.t };
        effects.push({ type: 'unknown' });
        continue;
      }
      if (event.type === 'char') {
        next = { ...next, lastCommit: { char: event.char, at: input.t } };
        effects.push({ type: 'stamp', char: event.char });
      }
    }
    composerEvents.push(event);
  }

  const composed = applyComposerEvents(next, composerEvents, ctx);
  return { state: composed.state, effects: [...effects, ...composed.effects] };
}

function applyComposerEvents(
  state: SessionState,
  events: readonly EngineEvent[],
  ctx: SessionContext,
): SessionResult {
  const effects: SessionEffect[] = [];
  let composer = state.composer;
  let alarm = state.alarm;
  for (const event of events) {
    const result = applyEvent(composer, event, {
      suggestions: ctx.suggestions,
      qcodes: ctx.phrasebook,
    });
    composer = result.state;
    for (const out of result.outputs) {
      if (out.type === 'utterance') {
        effects.push(
          { type: 'speak', text: out.text, kind: 'utterance' },
          { type: 'history', text: out.text, kind: 'utterance' },
        );
      } else if (!alarm) {
        // Req 5.1: SOS always wins, in every mode.
        alarm = { since: state.engine.lastT };
        effects.push({ type: 'start-alarm' }, { type: 'history', text: 'SOS', kind: 'sos' });
      }
    }
  }
  if (composer.text !== state.composer.text) effects.push({ type: 'text-changed' });
  return { state: { ...state, composer, alarm }, effects };
}
