import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CHAR_CODES, DEFAULT_CONTROLS, KEYBOARD_TIMING } from '../engine/index.ts';
import { randomInputsArb, SUPPORTED_CHARS } from '../engine/test-gen.ts';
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

/** Session inputs that key a code at clean timing starting at `start`, then pause to commit it. */
function keyCode(
  code: string,
  start: number,
  pauseMs = 1000,
): { inputs: SessionInput[]; end: number } {
  const inputs: SessionInput[] = [];
  let t = start;
  for (const s of code) {
    inputs.push({ kind: 'engine', input: { kind: 'down', t } });
    t += s === '.' ? 100 : 450;
    inputs.push({ kind: 'engine', input: { kind: 'up', t } });
    t += 100;
  }
  t += pauseMs;
  inputs.push({ kind: 'engine', input: { kind: 'tick', t } });
  return { inputs, end: t };
}

function feedAll(start: SessionState, inputs: readonly SessionInput[], ctx: SessionContext) {
  let state = start;
  const effects: SessionEffect[] = [];
  for (const input of inputs) {
    const r = reduceSession(state, input, ctx);
    state = r.state;
    effects.push(...r.effects);
  }
  return { state, effects };
}

const lowerWord = fc.stringMatching(/^[a-z]{1,8}$/);
const action = fc.oneof(
  fc.record({ type: fc.constant('char' as const), char: fc.constantFrom(...SUPPORTED_CHARS) }),
  fc.record({
    type: fc.constant('control' as const),
    control: fc.constantFrom('SPACE', 'ERASE', 'NEXT', 'ACCEPT', 'SPEAK', 'CLEAR' as const),
  }),
  fc.record({ type: fc.constant('pick' as const), index: fc.integer({ min: 0, max: 4 }) }),
  fc.record({ type: fc.constant('yes-no' as const) }),
);

describe('session properties', () => {
  // Property 1: only the user's words are spoken (Validates: communicator-app 2.4, predictions 5.5)
  it('never speaks a suggestion the user did not accept', () => {
    // Suggestions are lower case and Morse only types upper case, so every lower-case run in
    // speech must come from a suggestion the user picked or accepted. Caregiver speech never
    // enters the session at all, so it can't be spoken.
    fc.assert(
      fc.property(
        fc.array(fc.record({ action, suggestions: fc.array(lowerWord, { maxLength: 4 }) }), {
          maxLength: 30,
        }),
        (steps) => {
          let state = initialSessionState(settings);
          let t = 0;
          const accepted: string[] = [];
          for (const { action: a, suggestions } of steps) {
            const ctx: SessionContext = { settings, suggestions, phrasebook: {} };
            let inputs: SessionInput[];
            if (a.type === 'pick') {
              const s = suggestions[a.index];
              if (s !== undefined) accepted.push(s);
              inputs = [{ kind: 'pick', index: a.index }];
            } else if (a.type === 'yes-no') {
              inputs = [{ kind: 'yes-no', t }];
            } else {
              if (
                a.type === 'control' &&
                a.control === 'ACCEPT' &&
                state.composer.highlight !== null
              ) {
                const s = suggestions[state.composer.highlight];
                if (s !== undefined) accepted.push(s);
              }
              const code =
                a.type === 'char' ? (CHAR_CODES[a.char] ?? '.') : DEFAULT_CONTROLS[a.control];
              const keyed = keyCode(code, t);
              inputs = keyed.inputs;
              t = keyed.end;
            }
            const result = feedAll(state, inputs, ctx);
            state = result.state;
            for (const e of result.effects) {
              if (e.type !== 'speak') continue;
              expect(['utterance', 'yes', 'no', 'repeat']).toContain(e.kind);
              if (e.kind === 'yes' || e.kind === 'no') continue; // the fixed words "Yes" / "No"
              for (const run of e.text.match(/[a-z]+/g) ?? []) {
                expect(accepted.some((word) => word.includes(run))).toBe(true);
              }
            }
            t += 10;
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  // Property 2: SOS always wins (Validates: communicator-app 5.1)
  it('raises the alarm on SOS whatever state the session is in', () => {
    const ctx: SessionContext = {
      settings: KEYBOARD_TIMING,
      suggestions: [],
      phrasebook: DEFAULT_PHRASEBOOK,
    };
    fc.assert(
      fc.property(randomInputsArb(40), fc.boolean(), fc.boolean(), (prefix, yesNo, asleep) => {
        let state = feedAll(
          initialSessionState(KEYBOARD_TIMING),
          prefix.map((input): SessionInput => ({ kind: 'engine', input })),
          ctx,
        ).state;
        let t = Math.max(0, state.engine.lastT) + 5000;
        // Release anything held and let any letter in progress commit.
        const settle: SessionInput[] = [
          { kind: 'engine', input: { kind: 'cancel', t } },
          { kind: 'engine', input: { kind: 'tick', t: t + 5000 } },
        ];
        state = feedAll(state, settle, ctx).state;
        t += 10_000;
        if (asleep !== state.engine.asleep) {
          const hold: SessionInput[] = [
            { kind: 'engine', input: { kind: 'down', t } },
            { kind: 'engine', input: { kind: 'up', t: t + KEYBOARD_TIMING.sleepHoldMs + 10 } },
          ];
          state = feedAll(state, hold, ctx).state;
          t += KEYBOARD_TIMING.sleepHoldMs + 5000;
        }
        if (yesNo) state = feedAll(state, [{ kind: 'yes-no', t }], ctx).state;
        const wasActive = state.alarm !== null;
        // The prefix may have adapted the timing anywhere within its bounds, so key SOS clearly
        // relative to what the engine has learned: dots well under the threshold, dashes well
        // over it (but short of the sleep hold), and a final pause past the longest letter pause.
        const threshold = state.engine.current.dashThresholdMs;
        const dot = Math.max(KEYBOARD_TIMING.minPressMs + 5, threshold / 2);
        const dash = (threshold + KEYBOARD_TIMING.sleepHoldMs) / 2;
        const sosInputs: SessionInput[] = [];
        let k = t + 10;
        for (const s of DEFAULT_CONTROLS.SOS) {
          sosInputs.push({ kind: 'engine', input: { kind: 'down', t: k } });
          k += s === '.' ? dot : dash;
          sosInputs.push({ kind: 'engine', input: { kind: 'up', t: k } });
          k += 100;
        }
        sosInputs.push({
          kind: 'engine',
          input: { kind: 'tick', t: k + KEYBOARD_TIMING.letterPauseBounds[1] + 100 },
        });
        const sos = feedAll(state, sosInputs, ctx);
        expect(sos.state.alarm).not.toBeNull();
        if (!wasActive) expect(sos.effects).toContainEqual({ type: 'start-alarm' });
      }),
      { numRuns: 300 },
    );
  });

  // Property 3: yes/no is exact (Validates: communicator-app 4.2–4.4)
  it('treats exactly one dot as yes, one dash as no, and anything else normally', () => {
    const ctx: SessionContext = { settings, suggestions: [], phrasebook: {} };
    fc.assert(
      fc.property(fc.constantFrom(...SUPPORTED_CHARS), (char) => {
        const keyed = keyCode(CHAR_CODES[char] ?? '.', 100).inputs;
        const withMode = feedAll(
          initialSessionState(settings),
          [{ kind: 'yes-no', t: 0 }, ...keyed],
          ctx,
        );
        const without = feedAll(initialSessionState(settings), keyed, ctx);
        const speaks = withMode.effects.filter((e) => e.type === 'speak');
        if (char === 'E') expect(speaks).toEqual([{ type: 'speak', text: 'Yes', kind: 'yes' }]);
        else if (char === 'T') expect(speaks).toEqual([{ type: 'speak', text: 'No', kind: 'no' }]);
        else expect(withMode.state.composer).toEqual(without.state.composer);
        expect(withMode.state.yesNo).toBeNull();
      }),
      { numRuns: 200 },
    );
  });
});
