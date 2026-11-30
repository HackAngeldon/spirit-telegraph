// Merges offline and AI suggestions into one short list. Pure.

export const MAX_SUGGESTIONS = 4;

export interface SuggestionUpdate {
  list: string[];
  /** Index highlighted in `list`, or null when nothing is highlighted. */
  highlighted: number | null;
}

export interface MergeInput {
  partial: string;
  /** A heard utterance is less than 60 s old. */
  heardFresh: boolean;
  offline: readonly string[];
  aiCompletions: readonly string[];
  aiReplies: readonly string[];
  /** The list currently shown. */
  previous: readonly string[];
  /** Index currently highlighted in `previous`. */
  highlighted: number | null;
}

/** Key for de-duplication: lower case, trimmed, inner spaces collapsed, trailing .,!? removed. */
export function normalizeSuggestion(s: string): string {
  return s
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[\s.,!?]+$/, '')
    .toLowerCase();
}

function clean(s: string): string {
  return s.trim().replace(/\s+/g, ' ');
}

function startsWithPartial(s: string, partial: string): boolean {
  return s.toLowerCase().startsWith(partial.toLowerCase());
}

/**
 * Ordering rules:
 * - Partial word not empty: offline completions, then AI completions, then AI replies, keeping
 *   only items that start with the partial word (Req 5.2; replies are filtered too so that
 *   accepting any item continues the word being typed).
 * - Partial word empty and a fresh heard utterance: AI replies first, then offline starters,
 *   then AI completions (Req 5.3).
 * - Partial word empty, nothing fresh heard: AI completions (likely next words), AI replies, then
 *   offline starters. With AI off this is just the offline starters.
 * The previously highlighted item stays at its index when it is still a candidate (Req 5.4);
 * when it is gone, nothing is highlighted, so ACCEPT can never pick an item the user did not see.
 */
export function mergeSuggestions(input: MergeInput): SuggestionUpdate {
  const partial = input.partial.trim();
  let groups: (readonly string[])[];
  if (partial !== '') groups = [input.offline, input.aiCompletions, input.aiReplies];
  else if (input.heardFresh) groups = [input.aiReplies, input.offline, input.aiCompletions];
  else groups = [input.aiCompletions, input.aiReplies, input.offline];

  const pool: string[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    for (const raw of group) {
      const item = clean(raw);
      const key = normalizeSuggestion(item);
      if (key === '' || seen.has(key)) continue;
      if (partial !== '' && !startsWithPartial(item, partial)) continue;
      seen.add(key);
      pool.push(item);
    }
  }
  return keepHighlight(pool, input.previous, input.highlighted);
}

function keepHighlight(
  pool: readonly string[],
  previous: readonly string[],
  highlighted: number | null,
): SuggestionUpdate {
  const prev = highlighted === null ? undefined : previous[highlighted];
  const at = prev === undefined ? -1 : pool.findIndex((s) => sameSuggestion(s, prev));
  if (highlighted === null || at < 0) {
    return { list: pool.slice(0, MAX_SUGGESTIONS), highlighted: null };
  }
  const item = pool[at] as string;
  const rest = pool.filter((_, i) => i !== at);
  const target = Math.min(highlighted, rest.length, MAX_SUGGESTIONS - 1);
  const list = [...rest.slice(0, target), item, ...rest.slice(target, MAX_SUGGESTIONS - 1)];
  return { list, highlighted: target };
}

function sameSuggestion(a: string, b: string): boolean {
  return normalizeSuggestion(a) === normalizeSuggestion(b);
}
