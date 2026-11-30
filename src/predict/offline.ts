// Offline predictor: word completion from the bundled lexicon plus the user's own history.
// Pure: no DOM, no clocks, no randomness. "Recency" counts utterances, not wall-clock time.
import { AAC_CORE, DEFAULT_STARTERS, WORD_BANDS } from './lexicon-data.ts';

/** How often and how recently the user said a word or phrase. */
export interface WordStats {
  count: number;
  /** Utterance index (History.utteranceCount at the time), not wall-clock time. */
  lastUsed: number;
}

/** Everything the predictor learns, persisted on the device only. Keys are normalised. */
export interface History {
  words: Record<string, WordStats>;
  phrases: Record<string, WordStats>;
  utteranceCount: number;
}

/** Word list sorted by word (code-unit order) for binary-search prefix lookup. */
export interface Lexicon {
  words: string[];
  freq: Float32Array;
  /** Phrase starters offered on an empty partial word, most useful first. */
  starters: string[];
}

export const MAX_OFFLINE = 3;
/** A phrase becomes a suggestion once it has been spoken this many times (Req 2.3). */
export const PHRASE_MIN_COUNT = 3;
/** At most this many phrase suggestions in one offline list, so word completions keep room. */
export const MAX_PHRASES_OFFERED = 2;
export const MAX_HISTORY_WORDS = 5000;
export const MAX_HISTORY_PHRASES = 500;
const MAX_WORD_LENGTH = 40;
const MAX_PHRASE_WORDS = 12;
const RECENCY_WEIGHT = 1.5;
const RECENCY_DECAY = 0.9;

/**
 * Frequency given to each band of the bundled list. The scale is
 * small on purpose so the user's own words rise fast: said twice recently, a word beats band 2;
 * said about four times, band 1; about ten times, band 0.
 */
export const BAND_FREQ: readonly number[] = [200, 60, 20, 6];
/** AAC core words sit just above band 0, so they win ties with other everyday words. */
export const AAC_CORE_FREQ = 300;

export function emptyHistory(): History {
  return { words: {}, phrases: {}, utteranceCount: 0 };
}

/**
 * Lower case, curly apostrophes made straight, leading and trailing punctuation removed.
 * Returns '' for tokens that are not words (or are implausibly long).
 */
export function normalizeWord(token: string): string {
  const word = token
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  return word.length > MAX_WORD_LENGTH ? '' : word;
}

/** The normalised words of an utterance, in order. */
export function tokenize(utterance: string): string[] {
  return utterance
    .split(/\s+/)
    .map(normalizeWord)
    .filter((w) => w !== '');
}

function normalizePartial(partial: string): string {
  return partial.trim().toLowerCase().replace(/[‘’]/g, "'");
}

/** Builds a sorted lexicon. Duplicate words keep their highest frequency. */
export function buildLexicon(
  entries: Iterable<readonly [string, number]>,
  starters: readonly string[] = [],
): Lexicon {
  const best = new Map<string, number>();
  for (const [raw, f] of entries) {
    const word = normalizeWord(raw);
    if (word === '' || !Number.isFinite(f) || f < 0) continue;
    best.set(word, Math.max(f, best.get(word) ?? 0));
  }
  const words = [...best.keys()].sort(compareText);
  const freq = Float32Array.from(words, (w) => best.get(w) ?? 0);
  const normStarters = [...new Set(starters.map(normalizeWord).filter((w) => w !== ''))];
  return { words, freq, starters: normStarters };
}

let cachedDefault: Lexicon | null = null;

/** The bundled lexicon (our own word list plus the AAC core), built once on first use. */
export function defaultLexicon(): Lexicon {
  cachedDefault ??= buildLexicon(defaultEntries(), DEFAULT_STARTERS);
  return cachedDefault;
}

function* defaultEntries(): Generator<readonly [string, number]> {
  for (const [band, text] of WORD_BANDS.entries()) {
    const f = BAND_FREQ[band] ?? BAND_FREQ[BAND_FREQ.length - 1] ?? 1;
    for (const word of text.split(/\s+/)) yield [word, f];
  }
  for (const word of AAC_CORE.split(/\s+/)) yield [word, AAC_CORE_FREQ];
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Index of the first word >= key. */
function lowerBound(words: readonly string[], key: string): number {
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((words[mid] ?? '') < key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function ownStats(record: Record<string, WordStats>, key: string): WordStats | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function recency(stats: WordStats | undefined, utteranceCount: number): number {
  if (stats === undefined || stats.count <= 0) return 0;
  return RECENCY_WEIGHT * RECENCY_DECAY ** Math.max(0, utteranceCount - stats.lastUsed);
}

function usage(stats: WordStats | undefined): number {
  return stats === undefined ? 0 : 2 * Math.log1p(Math.max(0, stats.count));
}

interface Scored {
  text: string;
  score: number;
}

/** Higher score first; ties break alphabetically so the ranking is deterministic. */
function better(a: Scored, b: Scored): number {
  return b.score - a.score || compareText(a.text, b.text);
}

/** Keeps the best `k` items seen so far, best first (a tiny bounded heap for small k). */
function pushTop(top: Scored[], item: Scored, k: number): void {
  if (k <= 0) return;
  let i = top.length;
  while (i > 0 && better(item, top[i - 1] as Scored) < 0) i--;
  if (i >= k) return;
  top.splice(i, 0, item);
  if (top.length > k) top.pop();
}

/** Calls `visit` for every candidate word (lexicon or history) that starts with `prefix`. */
function forEachCandidate(
  lex: Lexicon,
  h: History,
  prefix: string,
  visit: (word: string, freq: number) => void,
): void {
  for (let i = lowerBound(lex.words, prefix); i < lex.words.length; i++) {
    const word = lex.words[i] ?? '';
    if (!word.startsWith(prefix)) break;
    visit(word, lex.freq[i] ?? 0);
  }
  for (const word of Object.keys(h.words)) {
    if (word.startsWith(prefix) && !lexHas(lex, word)) visit(word, 0);
  }
}

function lexHas(lex: Lexicon, word: string): boolean {
  return lex.words[lowerBound(lex.words, word)] === word;
}

/** log(1 + freq) + 2·log(1 + count) + 1.5·0.9^(utterances since last use). */
function scoreCandidate(h: History, word: string, freq: number): number {
  const stats = ownStats(h.words, word);
  return Math.log1p(freq) + usage(stats) + recency(stats, h.utteranceCount);
}

/** Every candidate word for a non-empty prefix, best first (normalised forms). */
export function rankWords(lex: Lexicon, h: History, prefix: string): string[] {
  const p = normalizePartial(prefix);
  if (p === '') return [];
  const all: Scored[] = [];
  forEachCandidate(lex, h, p, (word, freq) => {
    all.push({ text: word, score: scoreCandidate(h, word, freq) });
  });
  return all.sort(better).map((s) => s.text);
}

function topWords(lex: Lexicon, h: History, p: string, k: number): string[] {
  const top: Scored[] = [];
  forEachCandidate(lex, h, p, (word, freq) => {
    pushTop(top, { text: word, score: scoreCandidate(h, word, freq) }, k);
  });
  return top.map((s) => s.text);
}

/** Phrases (two or more words, spoken PHRASE_MIN_COUNT+ times) whose first word is `p`. */
function topPhrases(h: History, p: string, k: number): string[] {
  const top: Scored[] = [];
  for (const [phrase, stats] of Object.entries(h.phrases)) {
    if (stats.count < PHRASE_MIN_COUNT) continue;
    const space = phrase.indexOf(' ');
    if (space < 0 || phrase.slice(0, space) !== p) continue;
    pushTop(top, { text: phrase, score: usage(stats) + recency(stats, h.utteranceCount) }, k);
  }
  return top.map((s) => s.text);
}

function starterBase(lex: Lexicon, word: string): number {
  const i = lex.starters.indexOf(word);
  return i < 0 ? 0 : Math.max(0.2, 2 - 0.1 * i);
}

/** The user's most frequent phrase starters, falling back to the lexicon's defaults (Req 1.3). */
function topStarters(lex: Lexicon, h: History, k: number): string[] {
  const learned = new Map<string, { count: number; recency: number }>();
  for (const [phrase, stats] of Object.entries(h.phrases)) {
    const first = phrase.split(' ', 1)[0] ?? '';
    if (first === '') continue;
    const prev = learned.get(first) ?? { count: 0, recency: 0 };
    learned.set(first, {
      count: prev.count + Math.max(0, stats.count),
      recency: Math.max(prev.recency, recency(stats, h.utteranceCount)),
    });
  }
  const top: Scored[] = [];
  const seen = new Set<string>();
  for (const word of [...lex.starters, ...learned.keys()]) {
    if (seen.has(word)) continue;
    seen.add(word);
    const l = learned.get(word);
    const score = starterBase(lex, word) + (l ? 2 * Math.log1p(l.count) + l.recency : 0);
    pushTop(top, { text: word, score }, k);
  }
  return top.map((s) => s.text);
}

/** Display form of a normalised word: "i", "i'm", "i'll"... are written with a capital I. */
export function displayWord(word: string): string {
  return word === 'i' || word.startsWith("i'") ? `I${word.slice(1)}` : word;
}

function displayPhrase(phrase: string): string {
  return phrase.split(' ').map(displayWord).join(' ');
}

/**
 * Up to `max` suggestions for the partial word. With a partial word, every item starts with it
 * (ignoring case): phrases the user often says that begin with that exact word come first, then
 * word completions. With an empty partial word, the user's most frequent phrase starters.
 */
export function suggestOffline(
  lex: Lexicon,
  h: History,
  partial: string,
  max = MAX_OFFLINE,
): string[] {
  const k = Math.max(0, Math.floor(max));
  if (k === 0) return [];
  const p = normalizePartial(partial);
  if (p === '') return topStarters(lex, h, k).map(displayWord);
  const phrases = topPhrases(h, p, Math.min(MAX_PHRASES_OFFERED, k)).map(displayPhrase);
  const words = topWords(lex, h, p, k - phrases.length).map(displayWord);
  return [...phrases, ...words];
}

/**
 * Records an utterance: each word's count and recency, and the whole phrase. Returns a new
 * History; the input is not changed. Empty utterances change nothing.
 */
export function learn(h: History, utterance: string): History {
  const tokens = tokenize(utterance);
  if (tokens.length === 0) return h;
  const now = h.utteranceCount + 1;
  const words: Record<string, WordStats> = { ...h.words };
  for (const w of tokens) {
    words[w] = { count: (ownStats(words, w)?.count ?? 0) + 1, lastUsed: now };
  }
  const phrases: Record<string, WordStats> = { ...h.phrases };
  if (tokens.length <= MAX_PHRASE_WORDS) {
    const key = tokens.join(' ');
    phrases[key] = { count: (ownStats(phrases, key)?.count ?? 0) + 1, lastUsed: now };
  }
  return {
    words: prune(words, MAX_HISTORY_WORDS),
    phrases: prune(phrases, MAX_HISTORY_PHRASES),
    utteranceCount: now,
  };
}

/** Drops the least recently used entries above `cap`. The newest entries are never dropped. */
function prune(record: Record<string, WordStats>, cap: number): Record<string, WordStats> {
  const entries = Object.entries(record);
  if (entries.length <= cap) return record;
  entries.sort(
    ([ka, a], [kb, b]) => b.lastUsed - a.lastUsed || b.count - a.count || compareText(ka, kb),
  );
  return Object.fromEntries(entries.slice(0, cap));
}
