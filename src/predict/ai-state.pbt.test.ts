import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { initialAiState, NO_AI, reduceAi, type AiEvent, type AiSuggestions } from './ai-state.ts';

/** A script step: send a new request, or deliver one outstanding request (picked by index). */
type Step = { kind: 'send' } | { kind: 'deliver'; pick: number; ok: boolean };

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  fc.constant<Step>({ kind: 'send' }),
  fc.record({ kind: fc.constant('deliver' as const), pick: fc.nat(), ok: fc.boolean() }),
);

function suggestionsFor(id: number): AiSuggestions {
  return { completions: [`c${id}`], replies: [`r${id}`] };
}

describe('AI response ordering properties', () => {
  // Property 5: stale responses are dropped (Validates: predictions 3.5)
  it('only ever shows the outcome of the latest request sent, never an older one', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 40 }), (steps) => {
        let state = initialAiState;
        let nextId = 0;
        const outstanding: number[] = [];
        const outcome = new Map<number, AiSuggestions>();
        for (const step of steps) {
          let event: AiEvent;
          if (step.kind === 'send' || outstanding.length === 0) {
            nextId += 1;
            outstanding.push(nextId);
            event = { type: 'sent', id: nextId };
          } else {
            const [id] = outstanding.splice(step.pick % outstanding.length, 1) as [number];
            outcome.set(id, step.ok ? suggestionsFor(id) : NO_AI);
            event = step.ok
              ? { type: 'received', id, suggestions: suggestionsFor(id) }
              : { type: 'failed', id };
          }
          const before = state;
          state = reduceAi(state, event);

          // The applied request id never goes backwards.
          expect(state.appliedId).toBeGreaterThanOrEqual(before.appliedId);
          if (state.appliedId !== before.appliedId) {
            // Anything newly applied answers the latest request sent at that moment.
            expect(state.appliedId).toBe(before.latestSent);
            expect(event.id).toBe(before.latestSent);
          }
          if (event.type !== 'sent' && event.id < before.latestSent) {
            // An older response arriving after a newer request changes nothing.
            expect(state).toBe(before);
          }
          // What is shown always belongs to the applied request.
          const expected = state.appliedId === 0 ? NO_AI : outcome.get(state.appliedId);
          expect(state.shown).toEqual(expected);
        }
      }),
      { numRuns: 500 },
    );
  });
});
