// Shared fast-check generators for predict tests.
import fc from 'fast-check';
import { buildLexicon, type History, type Lexicon, type WordStats } from './offline.ts';

// A small alphabet so that generated words share prefixes often.
const LETTERS = ['a', 'b', 'e', 'i', 'n', 's', 't'] as const;

/** A lower-case word, sometimes with an inner apostrophe. */
export const wordArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom(...LETTERS),
    fc.array(fc.constantFrom(...LETTERS, "'"), { maxLength: 5 }),
    fc.constantFrom(...LETTERS),
  )
  .map(([first, middle, last]) => `${first}${middle.join('')}${last}`.replace(/'{2,}/g, "'"));

/** Mixed case, as the Morse engine produces upper case text. */
export function randomCase(s: string): fc.Arbitrary<string> {
  return fc
    .array(fc.boolean(), { minLength: s.length, maxLength: s.length })
    .map((flags) => [...s].map((c, i) => (flags[i] ? c.toUpperCase() : c)).join(''));
}

export const lexiconArb: fc.Arbitrary<Lexicon> = fc
  .tuple(
    fc.array(fc.tuple(wordArb, fc.integer({ min: 0, max: 20000 })), { maxLength: 60 }),
    fc.array(wordArb, { maxLength: 5 }),
  )
  .map(([entries, starters]) => buildLexicon(entries, starters));

function statsArb(utteranceCount: number): fc.Arbitrary<WordStats> {
  return fc.record({
    count: fc.integer({ min: 1, max: 30 }),
    lastUsed: fc.integer({ min: 0, max: utteranceCount }),
  });
}

/** A valid history: every lastUsed is at most utteranceCount. */
export const historyArb: fc.Arbitrary<History> = fc
  .integer({ min: 0, max: 60 })
  .chain((utteranceCount) =>
    fc.record({
      words: fc.dictionary(wordArb, statsArb(utteranceCount), { maxKeys: 30 }),
      phrases: fc.dictionary(
        fc.array(wordArb, { minLength: 1, maxLength: 4 }).map((ws) => ws.join(' ')),
        statsArb(utteranceCount),
        { maxKeys: 10 },
      ),
      utteranceCount: fc.constant(utteranceCount),
    }),
  );

/** An utterance as the composer might hand it over: mixed case, some punctuation. */
export const utteranceArb: fc.Arbitrary<string> = fc
  .array(
    fc
      .tuple(wordArb, fc.constantFrom('', '', '', '.', ',', '?', '!'))
      .chain(([w, p]) => randomCase(w).map((cased) => cased + p)),
    { minLength: 1, maxLength: 5 },
  )
  .map((ws) => ws.join(' '));

/** A non-empty partial word: often a prefix of a generated word, in random case. */
export const partialArb: fc.Arbitrary<string> = fc.oneof(
  wordArb.chain((w) =>
    fc.integer({ min: 1, max: w.length }).chain((n) => randomCase(w.slice(0, n))),
  ),
  fc.string({ minLength: 1, maxLength: 4 }).filter((s) => s.trim() !== ''),
);
