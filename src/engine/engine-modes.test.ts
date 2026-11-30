import { describe, expect, it } from 'vitest';
import { initialEngineState, stepEngine, type EngineEvent, type EngineInput } from './engine.ts';
import { KEYBOARD_TIMING, type TimingSettings } from './settings.ts';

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

/** Presses for a pattern starting at `start` (100 ms dots, 450 ms dashes, 100 ms gaps). */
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

describe('automatic word spacing (Req 3.4)', () => {
  const settings: TimingSettings = { ...KEYBOARD_TIMING, autoWordSpace: true, adaptive: false };

  it('adds one SPACE after a long pause following a character', () => {
    const { committed } = run(
      [
        { kind: 'down', t: 0 },
        { kind: 'up', t: 100 },
        { kind: 'tick', t: 1000 },
        { kind: 'tick', t: 2600 },
        { kind: 'tick', t: 9000 },
      ],
      settings,
    );
    expect(committed).toEqual([
      { type: 'char', char: 'E' },
      { type: 'control', control: 'SPACE' },
    ]);
  });

  it('is off by default', () => {
    const { committed } = run([
      { kind: 'down', t: 0 },
      { kind: 'up', t: 100 },
      { kind: 'tick', t: 9000 },
    ]);
    expect(committed).toEqual([{ type: 'char', char: 'E' }]);
  });
});

describe('two-switch mode (Req 4.1, 4.2)', () => {
  it('appends symbols regardless of duration and commits after the pause', () => {
    const { events } = run([
      { kind: 'symbol', symbol: '.', t: 0 },
      { kind: 'symbol', symbol: '-', t: 300 },
      { kind: 'tick', t: 1300 },
    ]);
    expect(events).toEqual([
      { type: 'symbol', symbol: '.' },
      { type: 'symbol', symbol: '-' },
      { type: 'char', char: 'A' },
    ]);
  });
});

describe('sleep and wake (Req 6)', () => {
  it('toggles sleep on a long hold and discards the letter in progress', () => {
    const { events, state } = run([
      { kind: 'down', t: 0 },
      { kind: 'up', t: 100 },
      { kind: 'down', t: 200 },
      { kind: 'up', t: 3300 },
      { kind: 'tick', t: 9000 },
    ]);
    expect(events.filter((e) => e.type !== 'symbol')).toEqual([{ type: 'sleep', asleep: true }]);
    expect(state.asleep).toBe(true);
    expect(state.pending).toEqual([]);
  });

  it('ignores letters while asleep but still hears SOS, then wakes on another hold', () => {
    const inputs: EngineInput[] = [
      { kind: 'down', t: 0 },
      { kind: 'up', t: 3100 },
    ];
    let t = key('....', 4000, inputs); // H: ignored
    t = key('...---...', t + 2000, inputs); // SOS: heard
    inputs.push({ kind: 'down', t: t + 2000 }, { kind: 'up', t: t + 5100 }); // wake
    const end = key('.', t + 6000, inputs);
    inputs.push({ kind: 'tick', t: end + 2000 });

    expect(run(inputs).committed).toEqual([
      { type: 'sleep', asleep: true },
      { type: 'control', control: 'SOS' },
      { type: 'sleep', asleep: false },
      { type: 'char', char: 'E' },
    ]);
  });
});

describe('adaptive timing (Req 5)', () => {
  it('follows a slow user so that their dashes stop being read as dots', () => {
    // Starts at the 350 ms keyboard threshold; this user's dots are 300 ms and dashes 900 ms.
    const inputs: EngineInput[] = [];
    let t = 0;
    for (let i = 0; i < 12; i++) {
      for (const d of [300, 900]) {
        inputs.push({ kind: 'down', t }, { kind: 'up', t: t + d });
        t += d + 300;
      }
    }
    const { state } = run(inputs);
    expect(state.current.dashThresholdMs).toBeGreaterThan(400);
    expect(state.current.dashThresholdMs).toBeLessThan(900);
  });

  it('leaves the timing alone when adaptive timing is off (Req 5.5)', () => {
    const settings = { ...KEYBOARD_TIMING, adaptive: false };
    const inputs: EngineInput[] = [];
    key('.-.-..--', 0, inputs);
    expect(run(inputs, settings).state.current).toEqual({
      dashThresholdMs: settings.dashThresholdMs,
      letterPauseMs: settings.letterPauseMs,
    });
  });
});
