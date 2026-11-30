import { describe, expect, it } from 'vitest';
import { initialEngineState, stepEngine, type EngineEvent, type EngineInput } from './engine.ts';
import { KEYBOARD_TIMING, type TimingSettings } from './settings.ts';

// KEYBOARD_TIMING: minPress 40 ms, dash threshold 350 ms, letter pause 900 ms.
function run(inputs: EngineInput[], settings: TimingSettings = KEYBOARD_TIMING) {
  let state = initialEngineState(settings);
  const events: EngineEvent[] = [];
  for (const input of inputs) {
    const result = stepEngine(state, input, settings);
    state = result.state;
    events.push(...result.events);
  }
  return { state, events, committed: events.filter((e) => e.type !== 'symbol') };
}

/** Presses for a dot/dash pattern, 100 ms dots, 450 ms dashes, 100 ms gaps. Returns the end time. */
function key(pattern: string, start: number, inputs: EngineInput[]): number {
  let t = start;
  for (const symbol of pattern) {
    inputs.push({ kind: 'down', t });
    t += symbol === '.' ? 100 : 450;
    inputs.push({ kind: 'up', t });
    t += 100;
  }
  return t;
}

describe('stepEngine (timed mode)', () => {
  it('turns a short press and a pause into E (Req 2.2, 3.1, 3.2)', () => {
    const { events } = run([
      { kind: 'down', t: 0 },
      { kind: 'up', t: 100 },
      { kind: 'tick', t: 1000 },
    ]);
    expect(events).toEqual([
      { type: 'symbol', symbol: '.' },
      { type: 'char', char: 'E' },
    ]);
  });

  it('turns a long press into a dash (Req 2.3)', () => {
    const { committed } = run([
      { kind: 'down', t: 0 },
      { kind: 'up', t: 400 },
      { kind: 'tick', t: 1300 },
    ]);
    expect(committed).toEqual([{ type: 'char', char: 'T' }]);
  });

  it('does not commit before the letter pause has passed', () => {
    const { committed, state } = run([
      { kind: 'down', t: 0 },
      { kind: 'up', t: 100 },
      { kind: 'tick', t: 999 },
    ]);
    expect(committed).toEqual([]);
    expect(state.pending).toEqual(['.']);
  });

  it('commits on the next press when the pause has passed', () => {
    const inputs: EngineInput[] = [];
    const t = key('...', 0, inputs);
    key('---', t + 1000, inputs);
    inputs.push({ kind: 'tick', t: 10_000 });
    expect(run(inputs).committed).toEqual([
      { type: 'char', char: 'S' },
      { type: 'char', char: 'O' },
    ]);
  });

  it('turns control codes into controls, including AR as SPEAK (Req 3.3)', () => {
    const inputs: EngineInput[] = [];
    key('...---...', 0, inputs);
    inputs.push({ kind: 'tick', t: 10_000 });
    key('.-.-.', 10_000, inputs);
    inputs.push({ kind: 'tick', t: 20_000 });
    expect(run(inputs).committed).toEqual([
      { type: 'control', control: 'SOS' },
      { type: 'control', control: 'SPEAK' },
    ]);
  });

  it('reports sequences that are neither a character nor a control (Req 1.2)', () => {
    const inputs: EngineInput[] = [];
    key('......', 0, inputs);
    inputs.push({ kind: 'tick', t: 10_000 });
    expect(run(inputs).committed).toEqual([{ type: 'unknown', code: '......' }]);
  });

  it('never commits while a press is in progress (Req 3.5)', () => {
    const { committed, events } = run([
      { kind: 'down', t: 0 },
      { kind: 'up', t: 100 },
      { kind: 'down', t: 150 },
      { kind: 'tick', t: 1500 }, // still held, well past the letter pause
      { kind: 'up', t: 1600 },
      { kind: 'tick', t: 6000 },
    ]);
    expect(events.filter((e) => e.type === 'symbol')).toHaveLength(2);
    expect(committed).toEqual([{ type: 'char', char: 'A' }]);
  });

  it('ignores presses shorter than the minimum (Req 2.1)', () => {
    const { events, state } = run([
      { kind: 'down', t: 0 },
      { kind: 'up', t: 30 },
    ]);
    expect(events).toEqual([]);
    expect(state.pending).toEqual([]);
  });

  it('drops a cancelled press (Req 2.4)', () => {
    const { events } = run([
      { kind: 'down', t: 0 },
      { kind: 'cancel', t: 200 },
      { kind: 'up', t: 300 },
      { kind: 'tick', t: 5000 },
    ]);
    expect(events).toEqual([]);
  });

  it('keeps a key event that is handled just after a later tick (regression)', () => {
    // The tick is stamped when it runs; the key events carry the time the key really moved.
    const { events } = run([
      { kind: 'tick', t: 1005 },
      { kind: 'down', t: 1000 },
      { kind: 'tick', t: 1105 },
      { kind: 'up', t: 1100 },
      { kind: 'tick', t: 3000 },
    ]);
    expect(events).toEqual([
      { type: 'symbol', symbol: '.' },
      { type: 'char', char: 'E' },
    ]);
  });

  it('ignores inputs with timestamps from the past (Req 2.5)', () => {
    let state = initialEngineState(KEYBOARD_TIMING);
    state = stepEngine(state, { kind: 'down', t: 500 }, KEYBOARD_TIMING).state;
    const result = stepEngine(state, { kind: 'up', t: 400 }, KEYBOARD_TIMING);
    expect(result.state).toBe(state);
    expect(result.events).toEqual([]);
  });
});
