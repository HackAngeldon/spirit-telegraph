import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  initialEngineState,
  stepEngine,
  type EngineEvent,
  type EngineInput,
  type EngineState,
} from './engine.ts';
import { KEYBOARD_TIMING, type TimingSettings } from './settings.ts';
import {
  jitteredTimingArb,
  messageArb,
  pressesFor,
  randomInputsArb,
  symbolInputsFor,
  tokensFor,
} from './test-gen.ts';

function runAll(inputs: readonly EngineInput[], settings: TimingSettings, start?: EngineState) {
  let state = start ?? initialEngineState(settings);
  const events: EngineEvent[] = [];
  for (const input of inputs) {
    const result = stepEngine(state, input, settings);
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

const committedOnly = (events: readonly EngineEvent[]) =>
  events.filter((e) => e.type === 'char' || e.type === 'control' || e.type === 'unknown');

describe('engine mode properties', () => {
  // Property 7: adaptive bounds hold (Validates: morse-engine 5.3, 5.4)
  it('keeps the adaptive threshold and letter pause inside their bounds', () => {
    fc.assert(
      fc.property(randomInputsArb(80), (inputs) => {
        const settings = KEYBOARD_TIMING;
        let state = initialEngineState(settings);
        const [dMin, dMax] = settings.dashThresholdBounds;
        const [lMin, lMax] = settings.letterPauseBounds;
        for (const input of inputs) {
          state = stepEngine(state, input, settings).state;
          expect(state.current.dashThresholdMs).toBeGreaterThanOrEqual(dMin);
          expect(state.current.dashThresholdMs).toBeLessThanOrEqual(dMax);
          expect(state.current.letterPauseMs).toBeGreaterThanOrEqual(lMin);
          expect(state.current.letterPauseMs).toBeLessThanOrEqual(lMax);
        }
      }),
      { numRuns: 500 },
    );
  });

  // Property 8: adaptation converges (Validates: morse-engine 5.2)
  it("moves the threshold between the user's dots and dashes", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 100, max: 600 }),
        fc.double({ min: 1.3, max: 2.3, noNaN: true }),
        fc.array(
          fc.record({
            dash: fc.boolean(),
            jitter: fc.double({ min: 0.85, max: 1.15, noNaN: true }),
          }),
          { minLength: 30, maxLength: 30 },
        ),
        (a, startFactor, presses) => {
          const settings: TimingSettings = {
            ...KEYBOARD_TIMING,
            dashThresholdMs: Math.max(150, startFactor * a),
          };
          const inputs: EngineInput[] = [];
          let t = 0;
          for (const { dash, jitter } of presses) {
            const d = (dash ? 3 : 1) * a * jitter;
            inputs.push({ kind: 'down', t }, { kind: 'up', t: t + d });
            t += d + a;
          }
          const threshold = runAll(inputs, settings).state.current.dashThresholdMs;
          expect(threshold).toBeGreaterThan(1.15 * a);
          expect(threshold).toBeLessThan(2.55 * a);
        },
      ),
      { numRuns: 500 },
    );
  });

  // Property 9: two-switch matches timed (Validates: morse-engine 4.3)
  it('produces the same characters in two-switch mode as in timed mode', () => {
    fc.assert(
      fc.property(messageArb(25), jitteredTimingArb(), (text, jittered) => {
        const timing = { ...jittered, jitter: [1] }; // ideal 1u/3u presses
        const settings: TimingSettings = {
          ...KEYBOARD_TIMING,
          adaptive: false,
          dashThresholdMs: 2 * timing.u,
          letterPauseMs: 2.5 * timing.u,
        };
        const tokens = tokensFor(text);
        const timed = committedOnly(runAll(pressesFor(tokens, timing), settings).events);
        const twoSwitch = committedOnly(runAll(symbolInputsFor(tokens, timing), settings).events);
        expect(twoSwitch).toEqual(timed);
      }),
      { numRuns: 500 },
    );
  });

  // Property 10: asleep is silent except SOS (Validates: morse-engine 6.2, 6.3)
  it('emits nothing but SOS while asleep', () => {
    const asleep = runAll(
      [
        { kind: 'down', t: 0 },
        { kind: 'up', t: KEYBOARD_TIMING.sleepHoldMs },
      ],
      KEYBOARD_TIMING,
    ).state;
    expect(asleep.asleep).toBe(true);

    fc.assert(
      fc.property(randomInputsArb(80), (rest) => {
        let state = asleep;
        const offset = asleep.lastT;
        for (const input of rest) {
          const result = stepEngine(state, { ...input, t: input.t + offset }, KEYBOARD_TIMING);
          state = result.state;
          for (const e of result.events) {
            if (e.type === 'sleep') return; // woken by a sleep hold: the rest is out of scope
            expect(e.type).not.toBe('char');
            expect(e.type).not.toBe('unknown');
            if (e.type === 'control') expect(e.control).toBe('SOS');
          }
        }
      }),
      { numRuns: 500 },
    );
  });
});
