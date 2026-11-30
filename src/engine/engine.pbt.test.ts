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
  SUPPORTED_CHARS,
  jitteredTimingArb,
  messageArb,
  normalizeMessage,
  pressesFor,
  randomInputsArb,
  textFromEvents,
  tokensFor,
} from './test-gen.ts';

function runAll(inputs: readonly EngineInput[], settings: TimingSettings) {
  let state = initialEngineState(settings);
  const events: EngineEvent[] = [];
  for (const input of inputs) {
    const result = stepEngine(state, input, settings);
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

/** The symbol produced by a single press of the given length on a fresh engine. */
function symbolFor(durationMs: number, settings: TimingSettings) {
  const { events } = runAll(
    [
      { kind: 'down', t: 0 },
      { kind: 'up', t: durationMs },
    ],
    settings,
  );
  const e = events[0];
  return e?.type === 'symbol' ? e.symbol : undefined;
}

describe('engine properties', () => {
  // Property 3: monotonic classification (Validates: morse-engine 2.2, 2.3)
  it('never classifies a shorter press as a dash when a longer one is a dot', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 150, max: 2000 }),
        fc.integer({ min: KEYBOARD_TIMING.minPressMs, max: KEYBOARD_TIMING.sleepHoldMs - 1 }),
        fc.integer({ min: KEYBOARD_TIMING.minPressMs, max: KEYBOARD_TIMING.sleepHoldMs - 1 }),
        (threshold, a, b) => {
          const settings = { ...KEYBOARD_TIMING, dashThresholdMs: threshold, adaptive: false };
          const [d1, d2] = a <= b ? [a, b] : [b, a];
          if (symbolFor(d2, settings) === '.') expect(symbolFor(d1, settings)).toBe('.');
        },
      ),
      { numRuns: 500 },
    );
  });

  // Property 4: tolerates jitter (Validates: morse-engine 2.2, 2.3, 3.1, 3.2)
  it('decodes messages keyed with ±30% timing jitter', () => {
    fc.assert(
      fc.property(messageArb(30), jitteredTimingArb(), (text, timing) => {
        const settings: TimingSettings = {
          ...KEYBOARD_TIMING,
          adaptive: false,
          dashThresholdMs: 2 * timing.u,
          letterPauseMs: 2.5 * timing.u,
        };
        const { events } = runAll(pressesFor(tokensFor(text), timing), settings);
        expect(textFromEvents(events)).toBe(normalizeMessage(text));
      }),
      { numRuns: 1000 },
    );
  });

  // Property 5: short presses are inert (Validates: morse-engine 2.1)
  it('ignores presses shorter than the minimum, whatever state the engine is in', () => {
    fc.assert(
      fc.property(
        randomInputsArb(),
        fc.integer({ min: 0, max: KEYBOARD_TIMING.minPressMs - 1 }),
        (prefix, d) => {
          let state: EngineState = runAll(prefix, KEYBOARD_TIMING).state;
          const t = Math.max(0, state.lastT);
          state = stepEngine(state, { kind: 'cancel', t }, KEYBOARD_TIMING).state;
          state = stepEngine(state, { kind: 'down', t }, KEYBOARD_TIMING).state;
          const result = stepEngine(state, { kind: 'up', t: t + d }, KEYBOARD_TIMING);
          expect(result.events).toEqual([]);
          expect(result.state).toEqual({ ...state, lastT: t + d, downAt: null });
        },
      ),
      { numRuns: 500 },
    );
  });

  // Property 6: never crashes, never emits junk (Validates: morse-engine 1.2, 2.5)
  it('survives any input stream and only emits supported characters', () => {
    fc.assert(
      fc.property(randomInputsArb(), (inputs) => {
        let state = initialEngineState(KEYBOARD_TIMING);
        for (const input of inputs) {
          const result = stepEngine(state, input, KEYBOARD_TIMING);
          if (input.t < state.lastT) {
            expect(result.state).toBe(state);
            expect(result.events).toEqual([]);
          }
          for (const e of result.events) {
            if (e.type === 'char') expect(SUPPORTED_CHARS).toContain(e.char);
          }
          state = result.state;
        }
      }),
      { numRuns: 500 },
    );
  });
});
