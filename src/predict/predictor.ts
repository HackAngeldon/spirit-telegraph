// The predictor the app uses: offline suggestions at once, AI suggestions later if enabled.
// It never speaks or inserts anything; it only hands out lists (product principle 1).
import { del, get, set } from 'idb-keyval';
import { z } from 'zod';
import { createAiClient, type AiRequest } from './ai-client.ts';
import { NO_AI, type AiSuggestions } from './ai-state.ts';
import { mergeSuggestions, type SuggestionUpdate } from './merge.ts';
import {
  defaultLexicon,
  emptyHistory,
  learn as learnHistory,
  suggestOffline,
  type History,
} from './offline.ts';

export interface PredictContext {
  /** Full composed message so far (includes the partial word). */
  text: string;
  /** Letters since the last space (may be ''). */
  partialWord: string;
  /** The caregiver's last utterance. */
  heard: string | null;
  /** When it was heard, in ms on the same clock as `now`. */
  heardAt: number | null;
  /** Suggestions currently shown. */
  previous: string[];
  /** Index currently highlighted in `previous`. */
  highlighted: number | null;
}

export type AiStatus = 'off' | 'ready' | 'unavailable' | 'backoff';

export interface PredictorStorage {
  get(key: string): Promise<unknown>;
  set(key: string, v: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

export interface PredictorOptions {
  aiEnabled: () => boolean;
  sharePhrases: () => boolean;
  /** For example phrasebook expansions; sent only if sharePhrases(). */
  savedPhrases: () => string[];
  /** Default '/api/predict'. */
  endpoint?: string;
  fetchImpl?: typeof fetch;
  /** Default performance.now(). */
  now?: () => number;
  /** Default idb-keyval, or memory when indexedDB is undefined. */
  storage?: PredictorStorage;
  /** Default navigator.onLine (true where there is no navigator.onLine, as in Node). */
  online?: () => boolean;
}

export interface Predictor {
  /** Lexicon and history loaded. Never rejects. */
  ready: Promise<void>;
  /**
   * Emits the offline-merged list synchronously, then schedules an AI request (debounced) if AI
   * is enabled and the device is online. Call it on every change to the context, including
   * highlight changes, so late AI results keep the highlight stable.
   */
  update(ctx: PredictContext): void;
  onSuggestions(cb: (u: SuggestionUpdate) => void): () => void;
  /** Updates and persists history (key 'lexiconHistory@1'). Never rejects. */
  learn(utterance: string): Promise<void>;
  /** Deletes all learned data. Never rejects. */
  forget(): Promise<void>;
  aiStatus(): AiStatus;
  onAiStatus(cb: (s: AiStatus) => void): () => void;
  dispose(): void;
}

export const HISTORY_KEY = 'lexiconHistory@1';
/** A heard utterance counts as fresh context for this long (Req 3.3, 5.3). */
export const HEARD_FRESH_MS = 60_000;
const MAX_SAVED_PHRASES = 20;

const StatsSchema = z.object({
  count: z.number().int().positive(),
  lastUsed: z.number().int().nonnegative(),
});
const HistorySchema = z.object({
  words: z.record(z.string(), StatsSchema),
  phrases: z.record(z.string(), StatsSchema),
  utteranceCount: z.number().int().nonnegative(),
});

/** Stored history if it is valid, otherwise null (it is then ignored and overwritten later). */
export function parseHistory(raw: unknown): History | null {
  const parsed = HistorySchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function memoryStorage(): PredictorStorage {
  const map = new Map<string, unknown>();
  return {
    get: async (key) => map.get(key),
    set: async (key, v) => {
      map.set(key, v);
    },
    del: async (key) => {
      map.delete(key);
    },
  };
}

function defaultStorage(): PredictorStorage {
  if (typeof indexedDB === 'undefined') return memoryStorage();
  return { get: (key) => get(key), set: (key, v) => set(key, v), del: (key) => del(key) };
}

function defaultOnline(): boolean {
  return typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean'
    ? true
    : navigator.onLine;
}

export function isHeardFresh(ctx: PredictContext, now: number): boolean {
  return (
    ctx.heard !== null &&
    ctx.heard.trim() !== '' &&
    ctx.heardAt !== null &&
    now - ctx.heardAt < HEARD_FRESH_MS
  );
}

function textBeforePartial(ctx: PredictContext): string {
  const { text, partialWord } = ctx;
  return partialWord !== '' && text.endsWith(partialWord)
    ? text.slice(0, -partialWord.length)
    : text;
}

/** At the start of a sentence, offline suggestions get a capital first letter. */
function caseForPosition(items: string[], ctx: PredictContext): string[] {
  const before = textBeforePartial(ctx).trim();
  if (before !== '' && !/[.!?]$/.test(before)) return items;
  return items.map((s) => s.charAt(0).toUpperCase() + s.slice(1));
}

/** Rethrows a listener's error outside our call stack so one bad listener cannot break us. */
function callSafely<T>(cb: (v: T) => void, v: T): void {
  try {
    cb(v);
  } catch (err) {
    queueMicrotask(() => {
      throw err;
    });
  }
}

export function createPredictor(opts: PredictorOptions): Predictor {
  const now = opts.now ?? (() => performance.now());
  const online = opts.online ?? defaultOnline;
  const storage = opts.storage ?? defaultStorage();
  const fetchImpl: typeof fetch = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  const lexicon = defaultLexicon();
  const suggestionListeners = new Set<(u: SuggestionUpdate) => void>();
  const statusListeners = new Set<(s: AiStatus) => void>();

  let history: History = emptyHistory();
  let ai: AiSuggestions = NO_AI;
  let lastCtx: PredictContext | null = null;
  let shown: SuggestionUpdate = { list: [], highlighted: null };
  let heardKey: string | null = null;
  let lastPayloadKey: string | null = null;
  let status: AiStatus = 'off';
  let disposed = false;
  /** True while update() runs: it emits once itself, so client callbacks must not. */
  let updating = false;

  const check = <T>(read: () => T, fallback: T): T => {
    try {
      return read();
    } catch {
      return fallback;
    }
  };
  const aiAllowed = () => !disposed && check(opts.aiEnabled, false) && check(online, false);

  const refreshStatus = (): AiStatus => {
    let next: AiStatus;
    if (!check(opts.aiEnabled, false)) next = 'off';
    else if (!check(online, false)) next = 'unavailable';
    else next = client.status();
    if (next !== status && !disposed) {
      status = next;
      for (const cb of statusListeners) callSafely(cb, next);
    }
    return status;
  };

  const client = createAiClient({
    endpoint: opts.endpoint ?? '/api/predict',
    fetchImpl,
    now,
    canSend: aiAllowed,
    onResult: (result) => {
      ai = result;
      // Late results merge against what is on screen now, so the highlight does not move.
      if (!updating && lastCtx !== null) emit(compute(lastCtx, shown.list, shown.highlighted));
    },
    onStatus: () => {
      refreshStatus();
    },
  });

  const emit = (u: SuggestionUpdate) => {
    if (disposed) return;
    shown = u;
    for (const cb of suggestionListeners) callSafely(cb, u);
  };

  const compute = (
    ctx: PredictContext,
    previous: readonly string[],
    highlighted: number | null,
  ): SuggestionUpdate => {
    const offline = caseForPosition(suggestOffline(lexicon, history, ctx.partialWord), ctx);
    return mergeSuggestions({
      partial: ctx.partialWord,
      heardFresh: isHeardFresh(ctx, now()),
      offline,
      aiCompletions: ai.completions,
      aiReplies: ai.replies,
      previous,
      highlighted,
    });
  };

  const buildPayload = (ctx: PredictContext): AiRequest => {
    const req: AiRequest = { text: ctx.text, partialWord: ctx.partialWord };
    if (isHeardFresh(ctx, now()) && ctx.heard !== null) req.heard = ctx.heard;
    if (check(opts.sharePhrases, false)) {
      const phrases = check(opts.savedPhrases, []).slice(0, MAX_SAVED_PHRASES);
      if (phrases.length > 0) req.phrases = phrases;
    }
    return req;
  };

  /** AI results no longer fit after a new heard utterance, or once the message is cleared. */
  const aiIsStale = (ctx: PredictContext): boolean => {
    const key = ctx.heard === null ? null : `${ctx.heardAt ?? ''}\u0000${ctx.heard}`;
    const cleared = lastCtx !== null && lastCtx.text.trim() !== '' && ctx.text.trim() === '';
    const stale = key !== heardKey || cleared;
    heardKey = key;
    return stale;
  };

  const ready = (async () => {
    try {
      const loaded = parseHistory(await storage.get(HISTORY_KEY));
      if (loaded !== null) history = loaded;
    } catch {
      // Unreadable storage: start with an empty history.
    }
  })();

  return {
    ready,
    update(ctx) {
      if (disposed) return;
      updating = true;
      try {
        const stale = aiIsStale(ctx);
        const allowed = aiAllowed();
        if ((stale || !allowed) && (ai !== NO_AI || lastPayloadKey !== null)) {
          // Also stops a request still in flight for the old context from being applied later.
          client.cancel();
          ai = NO_AI;
          if (!allowed) lastPayloadKey = null;
        }
        lastCtx = ctx;
        emit(compute(ctx, ctx.previous, ctx.highlighted));
        refreshStatus();
        if (!allowed) return;
        const payload = buildPayload(ctx);
        const key = JSON.stringify(payload);
        if (key === lastPayloadKey) return;
        lastPayloadKey = key;
        client.schedule(payload);
      } catch {
        // Never throw to the caller; at worst the list is not refreshed this time.
      } finally {
        updating = false;
      }
    },
    onSuggestions(cb) {
      suggestionListeners.add(cb);
      return () => suggestionListeners.delete(cb);
    },
    async learn(utterance) {
      await ready;
      history = learnHistory(history, utterance);
      try {
        await storage.set(HISTORY_KEY, history);
      } catch {
        // Kept in memory for this session even if it could not be saved.
      }
    },
    async forget() {
      await ready;
      history = emptyHistory();
      try {
        await storage.del(HISTORY_KEY);
      } catch {
        // Nothing more we can do; the in-memory history is already empty.
      }
    },
    aiStatus: () => refreshStatus(),
    onAiStatus(cb) {
      statusListeners.add(cb);
      return () => statusListeners.delete(cb);
    },
    dispose() {
      disposed = true;
      client.dispose();
      suggestionListeners.clear();
      statusListeners.clear();
    },
  };
}
