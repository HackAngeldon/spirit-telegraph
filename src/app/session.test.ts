import { describe, expect, it } from 'vitest';
import { KEYBOARD_TIMING, type EngineInput } from '../engine/index.ts';
import { DEFAULT_PHRASEBOOK } from '../store/model.ts';
import {
  initialSessionState,
  reduceSession,
  type SessionContext,
  type SessionEffect,
  type SessionInput,
  type SessionState,
} from './session.ts';

const settings = { ...KEYBOARD_TIMING, adaptive: false };
const ctx = (suggestions: string[] = []): SessionContext => ({
  settings,
  suggestions,
  phrasebook: DEFAULT_PHRASEBOOK,
});

function run(inputs: SessionInput[], context = ctx(), start?: SessionState) {
  let state = start ?? initialSessionState(settings);
  const effects: SessionEffect[] = [];
  for (const input of inputs) {
    const r = reduceSession(state, input, context);
    state = r.state;
    effects.push(...r.effects);
  }
  return { state, effects };
}

/** Engine inputs keying a pattern (100 ms dots, 450 ms dashes), then a pause long enough to commit. */
function keyed(pattern: string, start: number): { inputs: SessionInput[]; end: number } {
  const inputs: SessionInput[] = [];
  let t = start;
  for (const s of pattern) {
    inputs.push(engine({ kind: 'down', t }));
    t += s === '.' ? 100 : 450;
    inputs.push(engine({ kind: 'up', t }));
    t += 100;
  }
  t += 1000;
  inputs.push(engine({ kind: 'tick', t }));
  return { inputs, end: t };
}
const engine = (input: EngineInput): SessionInput => ({ kind: 'engine', input });

describe('session reducer', () => {
  it('types, speaks and files a message', () => {
    const h = keyed('....', 0);
    const i = keyed('..', h.end);
    const speak = keyed('.-.-.', i.end);
    const { effects, state } = run([...h.inputs, ...i.inputs, ...speak.inputs]);
    expect(effects).toContainEqual({ type: 'speak', text: 'HI', kind: 'utterance' });
    expect(effects).toContainEqual({ type: 'history', text: 'HI', kind: 'utterance' });
    expect(state.composer.text).toBe('');
  });

  it('answers yes with one dot and no with one dash in yes/no mode (Req 4.2, 4.3)', () => {
    const yes = run([{ kind: 'yes-no', t: 0 }, ...keyed('.', 10).inputs]);
    expect(yes.effects).toContainEqual({ type: 'speak', text: 'Yes', kind: 'yes' });
    expect(yes.state.yesNo).toBeNull();
    expect(yes.state.composer.text).toBe('');

    const no = run([{ kind: 'yes-no', t: 0 }, ...keyed('-', 10).inputs]);
    expect(no.effects).toContainEqual({ type: 'speak', text: 'No', kind: 'no' });
  });

  it('leaves yes/no mode on anything else and types it normally (Req 4.4)', () => {
    const { state, effects } = run([{ kind: 'yes-no', t: 0 }, ...keyed('.-', 10).inputs]);
    expect(state.yesNo).toBeNull();
    expect(state.composer.text).toBe('A');
    expect(effects.some((e) => e.type === 'speak')).toBe(false);
  });

  it('times out of yes/no mode after 30 seconds (Req 4.5)', () => {
    const { state } = run([{ kind: 'yes-no', t: 0 }, engine({ kind: 'tick', t: 30_000 })]);
    expect(state.yesNo).toBeNull();
  });

  it('raises the alarm once on SOS and stops it on alarm-off (Req 5.1, 5.3)', () => {
    const sos = keyed('...---...', 0);
    const again = keyed('...---...', sos.end);
    const { state, effects } = run([...sos.inputs, ...again.inputs]);
    expect(effects.filter((e) => e.type === 'start-alarm')).toHaveLength(1);
    expect(state.alarm).not.toBeNull();
    const off = run([{ kind: 'alarm-off' }], ctx(), state);
    expect(off.effects).toEqual([{ type: 'stop-alarm' }]);
  });

  it('accepts a tapped suggestion', () => {
    const h = keyed('....', 0);
    const { state } = run([...h.inputs, { kind: 'pick', index: 1 }], ctx(['HELLO', 'HELP']));
    expect(state.composer.text).toBe('HELP ');
  });

  it('marks unknown sequences without typing them', () => {
    const { state, effects } = run(keyed('......', 0).inputs);
    expect(effects).toContainEqual({ type: 'unknown' });
    expect(state.lastUnknownAt).not.toBeNull();
    expect(state.composer.text).toBe('');
  });
});
