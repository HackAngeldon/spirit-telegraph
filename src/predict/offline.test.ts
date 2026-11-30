import { describe, expect, it } from 'vitest';
import {
  buildLexicon,
  defaultLexicon,
  emptyHistory,
  learn,
  MAX_HISTORY_WORDS,
  suggestOffline,
  tokenize,
  type History,
} from './offline.ts';

const lex = buildLexicon(
  [
    ['want', 1000],
    ['water', 3000],
    ['was', 300],
    ['wash', 100],
    ['i', 10000],
    ['it', 3000],
    ['in', 3000],
    ['need', 3000],
    ['needle', 10],
  ],
  ['i', 'yes', 'no', 'please'],
);

function learnAll(h: History, ...utterances: string[]): History {
  return utterances.reduce(learn, h);
}

describe('suggestOffline', () => {
  it('ranks completions by frequency, at most three', () => {
    expect(suggestOffline(lex, emptyHistory(), 'wa')).toEqual(['water', 'want', 'was']);
  });

  it('ignores the case of the partial word', () => {
    expect(suggestOffline(lex, emptyHistory(), 'WA')).toEqual(['water', 'want', 'was']);
  });

  it('writes I and its contractions with a capital letter', () => {
    const h = learn(emptyHistory(), "I'M HERE");
    expect(suggestOffline(lex, h, 'i')).toContain('I');
    expect(suggestOffline(lex, h, "i'")).toEqual(["I'm"]);
  });

  it('moves a word the user says up the list', () => {
    const h = learnAll(emptyHistory(), 'WASH', 'WASH');
    expect(suggestOffline(lex, h, 'wa')[0]).toBe('wash');
  });

  it('learns words that are not in the lexicon', () => {
    expect(suggestOffline(lex, emptyHistory(), 'bo')).toEqual([]);
    expect(suggestOffline(lex, learn(emptyHistory(), 'BOB'), 'bo')).toEqual(['bob']);
  });

  it('prefers recently used words over ones used as often but longer ago', () => {
    const lexEqual = buildLexicon([
      ['tea', 100],
      ['ten', 100],
    ]);
    const h = learnAll(emptyHistory(), 'TEN', 'TEA');
    expect(suggestOffline(lexEqual, h, 'te')).toEqual(['tea', 'ten']);
  });

  it('offers a phrase once it has been spoken three times and its first word is typed', () => {
    const twice = learnAll(emptyHistory(), 'I NEED WATER.', 'i need water');
    expect(suggestOffline(lex, twice, 'need')).not.toContain('need water');
    const thrice = learn(twice, 'NEED WATER');
    expect(suggestOffline(lex, thrice, 'need')).not.toContain('need water');
    const asStart = learnAll(emptyHistory(), 'NEED WATER', 'NEED WATER', 'NEED WATER');
    expect(suggestOffline(lex, asStart, 'need')[0]).toBe('need water');
    expect(suggestOffline(lex, asStart, 'nee')).not.toContain('need water');
    expect(suggestOffline(lex, learn(learn(twice, 'I NEED WATER'), 'x'), 'I')[0]).toBe(
      'I need water',
    );
  });

  it('offers default phrase starters on an empty partial word', () => {
    expect(suggestOffline(lex, emptyHistory(), '')).toEqual(['I', 'yes', 'no']);
  });

  it("offers the user's own most frequent starters on an empty partial word", () => {
    const h = learnAll(emptyHistory(), 'PLEASE HELP', 'PLEASE COME', 'BOB IS HERE');
    expect(suggestOffline(lex, h, '').slice(0, 2)).toEqual(['please', 'bob']);
  });

  it('suggests common words from the bundled lexicon within 10 ms', () => {
    const big = defaultLexicon();
    expect(big.words.length).toBeGreaterThan(900);
    expect(suggestOffline(big, emptyHistory(), 'wa')).toContain('want');
    expect(suggestOffline(big, emptyHistory(), 'hel')).toContain('help');

    let h = emptyHistory();
    for (let i = 0; i < 400; i++) h = learn(h, `word${i} other${i % 37} thing${i % 11}`);
    const prefixes = 'abcdefghijklmnopqrstuvwxyz'.split('');
    const start = performance.now();
    for (const p of prefixes) suggestOffline(big, h, p);
    const perCall = (performance.now() - start) / prefixes.length;
    expect(perCall).toBeLessThan(10);
  });
});

describe('learn', () => {
  it('records words and the whole phrase, normalised', () => {
    const h = learn(emptyHistory(), 'I need WATER, please!');
    expect(Object.keys(h.words).sort()).toEqual(['i', 'need', 'please', 'water']);
    expect(h.phrases['i need water please']).toEqual({ count: 1, lastUsed: 1 });
    expect(h.utteranceCount).toBe(1);
  });

  it('ignores empty utterances', () => {
    const h = emptyHistory();
    expect(learn(h, '  ... ')).toBe(h);
  });

  it('caps the number of words it keeps, dropping the least recently used', () => {
    const full: History = {
      words: Object.fromEntries(
        Array.from({ length: MAX_HISTORY_WORDS }, (_, i) => [`w${i}`, { count: 1, lastUsed: i }]),
      ),
      phrases: {},
      utteranceCount: MAX_HISTORY_WORDS,
    };
    const h = learn(full, 'newest');
    expect(Object.keys(h.words)).toHaveLength(MAX_HISTORY_WORDS);
    expect(Object.hasOwn(h.words, 'w0')).toBe(false);
    expect(Object.hasOwn(h.words, 'w1')).toBe(true);
    expect(Object.hasOwn(h.words, 'newest')).toBe(true);
  });

  it('copes with words that are also Object.prototype names', () => {
    const h = learn(emptyHistory(), 'constructor toString __proto__');
    expect(h.words['constructor']).toEqual({ count: 1, lastUsed: 1 });
    expect(Object.getPrototypeOf(h.words)).toBe(Object.prototype);
    expect(suggestOffline(lex, h, 'con')).toEqual(['constructor']);
  });

  it('tokenizes with curly apostrophes made straight', () => {
    expect(tokenize('I’m  “fine”')).toEqual(["i'm", 'fine']);
  });
});
