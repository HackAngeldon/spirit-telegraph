import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { learn, rankWords, suggestOffline, tokenize, type History } from './offline.ts';
import { historyArb, lexiconArb, partialArb, utteranceArb, wordArb } from './test-gen.ts';

function prefixesOf(word: string): string[] {
  return Array.from({ length: word.length }, (_, i) => word.slice(0, i + 1));
}

/** Position of `word` in the ranking for `prefix`; Infinity when it is not a candidate. */
function rankOf(ranking: readonly string[], word: string): number {
  const i = ranking.indexOf(word);
  return i < 0 ? Infinity : i;
}

describe('offline predictor properties', () => {
  // Property 1: prefix consistency (Validates: predictions 1.1, 5.2)
  it('only returns completions that start with the partial word, ignoring case', () => {
    fc.assert(
      fc.property(lexiconArb, historyArb, partialArb, (lex, h, partial) => {
        const out = suggestOffline(lex, h, partial);
        expect(out.length).toBeLessThanOrEqual(3);
        const p = partial.trim().toLowerCase();
        for (const s of out) expect(s.toLowerCase().startsWith(p)).toBe(true);
      }),
      { numRuns: 500 },
    );
  });

  // Property 3: learning never demotes (Validates: predictions 2.2)
  it('ranks a just-spoken word no lower than before for every prefix of it', () => {
    fc.assert(
      fc.property(
        lexiconArb,
        historyArb,
        wordArb,
        fc.constantFrom('', '.', '?'),
        (lex, h, w, p) => {
          const after = learn(h, `${w.toUpperCase()}${p}`);
          const [word] = tokenize(w);
          if (word === undefined) return;
          for (const prefix of prefixesOf(word)) {
            const before = rankOf(rankWords(lex, h, prefix), word);
            const now = rankOf(rankWords(lex, after, prefix), word);
            expect(now).toBeLessThanOrEqual(before);
            expect(now).toBeLessThan(Infinity);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  // Property 3: learning never demotes (Validates: predictions 2.2)
  // With several words in one utterance, two of them can share a prefix and both rise, so their
  // order between themselves may change. What must hold is that no word outside the utterance
  // overtakes any word of it, for any prefix.
  it('never lets a word outside the utterance overtake a word of it', () => {
    fc.assert(
      fc.property(lexiconArb, historyArb, utteranceArb, (lex, h, utterance) => {
        const after = learn(h, utterance);
        const spoken = new Set(tokenize(utterance));
        const outsidersAbove = (hist: History, prefix: string, word: string) => {
          const ranking = rankWords(lex, hist, prefix);
          const at = ranking.indexOf(word);
          return (at < 0 ? ranking : ranking.slice(0, at)).filter((x) => !spoken.has(x));
        };
        for (const word of spoken) {
          for (const prefix of prefixesOf(word)) {
            const before = new Set(outsidersAbove(h, prefix, word));
            for (const x of outsidersAbove(after, prefix, word)) expect(before.has(x)).toBe(true);
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  // Property 4: deterministic ranking (Validates: predictions 1.2)
  it('returns the same list on every call', () => {
    fc.assert(
      fc.property(
        lexiconArb,
        historyArb,
        fc.oneof(partialArb, fc.constant('')),
        (lex, h, partial) => {
          const first = suggestOffline(lex, h, partial);
          expect(suggestOffline(lex, h, partial)).toEqual(first);
          expect(suggestOffline(lex, structuredClone(h), partial)).toEqual(first);
        },
      ),
      { numRuns: 500 },
    );
  });

  it('does not change the history it learns from', () => {
    fc.assert(
      fc.property(historyArb, utteranceArb, (h, utterance) => {
        const copy = structuredClone(h);
        learn(h, utterance);
        expect(h).toEqual(copy);
      }),
      { numRuns: 200 },
    );
  });
});
