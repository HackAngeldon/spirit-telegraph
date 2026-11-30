import { describe, expect, it } from 'vitest';
import { mergeSuggestions, normalizeSuggestion, type MergeInput } from './merge.ts';

function input(overrides: Partial<MergeInput>): MergeInput {
  return {
    partial: '',
    heardFresh: false,
    offline: [],
    aiCompletions: [],
    aiReplies: [],
    previous: [],
    highlighted: null,
    ...overrides,
  };
}

describe('mergeSuggestions', () => {
  it('normalises for de-duplication', () => {
    expect(normalizeSuggestion('  Yes,  please! ')).toBe('yes, please');
    expect(normalizeSuggestion('No.')).toBe('no');
  });

  it('lists AI replies first when something was just heard and nothing is typed', () => {
    const out = mergeSuggestions(
      input({
        heardFresh: true,
        offline: ['I', 'yes', 'no'],
        aiReplies: ['Yes, a blanket please', "No, I'm fine", 'A little'],
      }),
    );
    expect(out.list).toEqual(['Yes, a blanket please', "No, I'm fine", 'A little', 'I']);
  });

  it('lists completions first while a word is typed, then matching replies', () => {
    const out = mergeSuggestions(
      input({
        partial: 'n',
        heardFresh: true,
        offline: ['need', 'no'],
        aiCompletions: ['now', 'need'],
        aiReplies: ["No, I'm fine", 'Yes please'],
      }),
    );
    expect(out.list).toEqual(['need', 'no', 'now', "No, I'm fine"]);
  });

  it('drops duplicates that differ only in case and trailing punctuation', () => {
    const out = mergeSuggestions(input({ aiReplies: ['Yes.', 'yes', 'YES!'], offline: ['yes'] }));
    expect(out.list).toEqual(['Yes.']);
  });

  it('keeps the highlighted item at its index when new results arrive', () => {
    const previous = ['I', 'yes', 'no'];
    const out = mergeSuggestions(
      input({
        heardFresh: true,
        offline: ['I', 'yes', 'no'],
        aiReplies: ['Yes, a blanket please', 'No thanks'],
        previous,
        highlighted: 1,
      }),
    );
    expect(out.highlighted).toBe(1);
    expect(out.list[1]).toBe('yes');
    expect(out.list).toHaveLength(4);
  });

  it('clears the highlight when the highlighted item is gone', () => {
    const out = mergeSuggestions(
      input({
        partial: 'wa',
        offline: ['water', 'want'],
        previous: ['need', 'no'],
        highlighted: 0,
      }),
    );
    expect(out).toEqual({ list: ['water', 'want'], highlighted: null });
  });
});
