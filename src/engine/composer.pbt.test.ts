import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CONTROLS } from './codec.ts';
import {
  applyEvent,
  initialComposerState,
  type ComposerContext,
  type ComposerState,
} from './composer.ts';
import type { EngineEvent } from './engine.ts';
import { SUPPORTED_CHARS } from './test-gen.ts';

const charEvent = fc
  .constantFrom(...SUPPORTED_CHARS)
  .map((c): EngineEvent => ({ type: 'char', char: c }));
const controlEvent = (allowed: readonly (typeof CONTROLS)[number][]) =>
  fc.constantFrom(...allowed).map((c): EngineEvent => ({ type: 'control', control: c }));
const lowerWord = fc.stringMatching(/^[a-z]{1,8}$/);

describe('composer properties', () => {
  // Property 11: erase is the inverse of typing (Validates: morse-engine 7.1, 7.3)
  it('undoes a typed character with ERASE', () => {
    fc.assert(
      fc.property(fc.string(), fc.constantFrom(...SUPPORTED_CHARS), (text, c) => {
        const ctx: ComposerContext = { suggestions: [], qcodes: {} };
        const typed = applyEvent({ text, highlight: null }, { type: 'char', char: c }, ctx).state;
        const erased = applyEvent(typed, { type: 'control', control: 'ERASE' }, ctx).state;
        expect(erased.text).toBe(text);
      }),
      { numRuns: 500 },
    );
  });

  // Property 12: nothing is put in the user's mouth (Validates: morse-engine 7.6, 7.8)
  it('speaks no suggestion text unless the user accepted it', () => {
    // Characters from Morse are upper case; suggestions here are lower case, so any lower-case
    // text in an utterance must have come from a suggestion.
    const step = fc.record({
      event: fc.oneof(
        { weight: 5, arbitrary: charEvent },
        { weight: 4, arbitrary: controlEvent(CONTROLS) },
      ),
      suggestions: fc.array(lowerWord, { maxLength: 4 }),
    });
    fc.assert(
      fc.property(fc.array(step, { maxLength: 60 }), (steps) => {
        let state: ComposerState = initialComposerState();
        const accepted: string[] = [];
        for (const { event, suggestions } of steps) {
          const ctx: ComposerContext = { suggestions, qcodes: {} };
          if (event.type === 'control' && event.control === 'ACCEPT' && state.highlight !== null) {
            const s = suggestions[state.highlight];
            if (s !== undefined) accepted.push(s);
          }
          const result = applyEvent(state, event, ctx);
          state = result.state;
          for (const out of result.outputs) {
            if (out.type !== 'utterance') continue;
            for (const run of out.text.match(/[a-z]+/g) ?? []) {
              expect(accepted.some((word) => word.includes(run))).toBe(true);
            }
          }
        }
      }),
      { numRuns: 500 },
    );
  });

  // Property 13: Q-codes expand whole words only (Validates: morse-engine 7.2)
  it('expands exactly the phrasebook keys and nothing else', () => {
    const qcodes = { QWA: 'I need water.', QPN: 'I am in pain.' };
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Z]{1,5}$/), fc.boolean(), (word, lower) => {
        const typed = lower ? word.toLowerCase() : word;
        const ctx: ComposerContext = { suggestions: [], qcodes };
        const state = applyEvent(
          { text: typed, highlight: null },
          { type: 'control', control: 'SPACE' },
          ctx,
        ).state;
        const phrase = qcodes[word as keyof typeof qcodes];
        expect(state.text).toBe(`${phrase ?? typed} `);
      }),
      { numRuns: 500 },
    );
  });
});
