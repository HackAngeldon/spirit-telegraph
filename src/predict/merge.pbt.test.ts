import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MAX_SUGGESTIONS,
  mergeSuggestions,
  normalizeSuggestion,
  type MergeInput,
} from './merge.ts';

// Suggestions drawn from a small pool so that duplicates (by case and punctuation) are common.
const BASE = ['yes', 'no', 'water', 'want', 'wait', 'I am fine', 'Yes please', 'no thanks', 'we'];
const itemArb = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(...BASE) },
  {
    weight: 3,
    arbitrary: fc
      .tuple(fc.constantFrom(...BASE), fc.constantFrom('', '.', '!', '?', ' ', ','))
      .map(([s, p]) => s + p),
  },
  { weight: 2, arbitrary: fc.constantFrom(...BASE).map((s) => s.toUpperCase()) },
  { weight: 1, arbitrary: fc.string({ maxLength: 8 }) },
);
const listArb = fc.array(itemArb, { maxLength: 7 });

const inputArb: fc.Arbitrary<MergeInput> = fc
  .record({
    partial: fc.oneof(fc.constant(''), fc.constantFrom('w', 'W', 'y', 'n', 'wa', 'I', 'x')),
    heardFresh: fc.boolean(),
    offline: listArb,
    aiCompletions: listArb,
    aiReplies: listArb,
    previous: listArb,
  })
  .chain((base) =>
    fc
      .oneof(fc.constant(null), fc.integer({ min: 0, max: Math.max(0, base.previous.length) }))
      .map((highlighted) => ({ ...base, highlighted })),
  );

describe('merge properties', () => {
  // Property 1: prefix consistency (Validates: predictions 1.1, 5.2)
  it('lists only items that start with a non-empty partial word, ignoring case', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const p = input.partial.trim().toLowerCase();
        if (p === '') return;
        for (const s of mergeSuggestions(input).list) {
          expect(s.toLowerCase().startsWith(p)).toBe(true);
        }
      }),
      { numRuns: 500 },
    );
  });

  // Property 2: bounded and unique (Validates: predictions 5.1)
  it('returns at most four items with no duplicates after normalisation', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const { list, highlighted } = mergeSuggestions(input);
        expect(list.length).toBeLessThanOrEqual(MAX_SUGGESTIONS);
        const keys = list.map(normalizeSuggestion);
        expect(new Set(keys).size).toBe(keys.length);
        expect(keys).not.toContain('');
        if (highlighted !== null) expect(list[highlighted]).toBeDefined();
      }),
      { numRuns: 500 },
    );
  });

  // Property 6: stable highlight (Validates: predictions 5.4)
  it('keeps the highlighted item at the same index when it is still in the list', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const { list, highlighted } = mergeSuggestions(input);
        const prev = input.highlighted === null ? undefined : input.previous[input.highlighted];
        const key = prev === undefined ? null : normalizeSuggestion(prev);
        const at = key === null ? -1 : list.findIndex((s) => normalizeSuggestion(s) === key);
        if (at < 0) {
          // The highlighted item is gone: nothing stays highlighted, so ACCEPT cannot pick a
          // suggestion the user has not looked at.
          expect(highlighted).toBeNull();
          return;
        }
        expect(highlighted).toBe(at);
        // Same index, unless the new list is too short to reach it; then it sits at the end.
        const expected = Math.min(input.highlighted ?? 0, list.length - 1);
        expect(at).toBe(expected);
      }),
      { numRuns: 500 },
    );
  });

  it('puts AI replies first when the partial word is empty and something was just heard', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const replies = input.aiReplies.map(normalizeSuggestion).filter((k) => k !== '');
        if (input.partial !== '' || !input.heardFresh || input.highlighted !== null) return;
        const { list } = mergeSuggestions(input);
        const firstReplies = [...new Set(replies)].slice(0, MAX_SUGGESTIONS);
        expect(list.slice(0, firstReplies.length).map(normalizeSuggestion)).toEqual(firstReplies);
      }),
      { numRuns: 300 },
    );
  });
});
