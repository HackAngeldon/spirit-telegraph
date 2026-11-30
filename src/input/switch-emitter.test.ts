import { describe, expect, it } from 'vitest';
import type { EngineInput } from '../engine/index.ts';
import { createInputBus } from './input-bus.ts';
import { createSwitchEmitter, monotonic } from './switch-emitter.ts';
import type { InputStatus } from './types.ts';

describe('switch emitter', () => {
  it('keeps presses strictly alternating in timed mode (Req 3.4)', () => {
    const out: EngineInput[] = [];
    const sw = createSwitchEmitter('timed', 'primary', (e) => out.push(e));
    sw.release(0);
    sw.cancel(1);
    sw.press(2);
    sw.press(3);
    expect(sw.isDown()).toBe(true);
    sw.release(4);
    sw.release(5);
    sw.press(6);
    sw.cancel(7);
    sw.cancel(8);
    expect(out).toEqual([
      { kind: 'down', t: 2 },
      { kind: 'up', t: 4 },
      { kind: 'down', t: 6 },
      { kind: 'cancel', t: 7 },
    ]);
  });

  it('sends one symbol per press in two-switch mode (Req 1.5)', () => {
    const out: EngineInput[] = [];
    const dot = createSwitchEmitter('two-switch', 'primary', (e) => out.push(e));
    const dash = createSwitchEmitter('two-switch', 'secondary', (e) => out.push(e));
    dot.press(0);
    dot.press(1);
    dot.release(2);
    dash.press(3);
    dash.cancel(4);
    dash.press(5);
    expect(out).toEqual([
      { kind: 'symbol', symbol: '.', t: 0 },
      { kind: 'symbol', symbol: '-', t: 3 },
      { kind: 'symbol', symbol: '-', t: 5 },
    ]);
  });

  it('monotonic never lets timestamps go backwards', () => {
    const out: EngineInput[] = [];
    const emit = monotonic((e) => out.push(e));
    emit({ kind: 'symbol', symbol: '-', t: 100 });
    emit({ kind: 'symbol', symbol: '.', t: 90 });
    emit({ kind: 'tick', t: 120 });
    expect(out.map((e) => e.t)).toEqual([100, 100, 120]);
    expect(out[1]).toEqual({ kind: 'symbol', symbol: '.', t: 100 });
  });
});

describe('input bus', () => {
  it('fans inputs and status out, and gives late subscribers the latest status', () => {
    const bus = createInputBus();
    const a: EngineInput[] = [];
    const statuses: InputStatus[] = [];
    const unsubscribe = bus.subscribe({ input: (e) => a.push(e) });
    bus.status('loading-model');
    bus.input({ kind: 'down', t: 1 });
    bus.subscribe({ status: (s) => statuses.push(s) });
    bus.status('ready');
    unsubscribe();
    bus.input({ kind: 'up', t: 2 });
    expect(a).toEqual([{ kind: 'down', t: 1 }]);
    expect(statuses).toEqual(['loading-model', 'ready']);
    expect(bus.currentStatus()).toBe('ready');
  });
});
