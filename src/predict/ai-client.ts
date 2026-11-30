// Browser client for /api/predict: debounce, token bucket, timeout, request ids, silent fallback.
// It never throws to its caller; every failure ends as "no AI suggestions".
import { z } from 'zod';
import { initialAiState, reduceAi, type AiEvent, type AiSuggestions } from './ai-state.ts';

export const DEBOUNCE_MS = 250;
export const TIMEOUT_MS = 2500;
export const BACKOFF_MS = 30_000;
export const BUCKET_CAPACITY = 20;
export const BUCKET_REFILL_MS = 60_000;
/** Must stay below the proxy's 4 KB body limit. */
export const MAX_BODY_BYTES = 4000;

/** Field limits shared with the proxy (predictions Req 4.1, 4.4). */
export const REQUEST_LIMITS = {
  text: 500,
  partialWord: 60,
  heard: 300,
  phrase: 80,
  phrases: 20,
} as const;
const MAX_SUGGESTION_CHARS = 60;

export interface AiRequest {
  text: string;
  partialWord: string;
  heard?: string;
  phrases?: string[];
}

export type AiClientStatus = 'ready' | 'unavailable' | 'backoff';

export interface AiClientOptions {
  endpoint: string;
  fetchImpl: typeof fetch;
  now: () => number;
  /** Checked again just before sending: AI still enabled and the device online. */
  canSend: () => boolean;
  /** Called whenever the AI suggestions shown change (new results, or cleared after a failure). */
  onResult: (s: AiSuggestions) => void;
  onStatus: (s: AiClientStatus) => void;
}

export interface AiClient {
  /** Debounced: only the last request within DEBOUNCE_MS is sent. */
  schedule(req: AiRequest): void;
  /** Drops any pending request and aborts the one in flight. */
  cancel(): void;
  status(): AiClientStatus;
  dispose(): void;
}

const suggestionList = (max: number) => z.array(z.string().max(MAX_SUGGESTION_CHARS)).max(max);

/** What a valid proxy response looks like; anything else counts as a failure (Req 3.6). */
export const AiResponseSchema = z.object({
  requestId: z.number(),
  completions: suggestionList(3),
  replies: suggestionList(4),
});

export interface TokenBucket {
  take(now: number): boolean;
  /** Milliseconds until the next token is available (at least 1). */
  msUntilNext(now: number): number;
}

export function createTokenBucket(capacity: number, refillMs: number): TokenBucket {
  let tokens = capacity;
  let last: number | null = null;
  const refill = (now: number) => {
    if (last !== null && now > last)
      tokens = Math.min(capacity, tokens + ((now - last) * capacity) / refillMs);
    if (last === null || now > last) last = now;
  };
  return {
    take(now) {
      refill(now);
      if (tokens < 1) return false;
      tokens -= 1;
      return true;
    },
    msUntilNext(now) {
      refill(now);
      return Math.max(1, Math.ceil(((1 - tokens) * refillMs) / capacity));
    },
  };
}

const encoder = new TextEncoder();

function byteLength(s: string): number {
  return encoder.encode(s).length;
}

/** The JSON body for a request, with every field inside the proxy's limits and under 4 KB. */
export function buildRequestBody(requestId: number, req: AiRequest): string {
  const text = req.text.slice(-REQUEST_LIMITS.text);
  const partialWord = req.partialWord.slice(0, REQUEST_LIMITS.partialWord);
  const heard = req.heard?.slice(0, REQUEST_LIMITS.heard);
  const phrases = (req.phrases ?? [])
    .filter((p) => p.trim() !== '')
    .slice(0, REQUEST_LIMITS.phrases)
    .map((p) => p.slice(0, REQUEST_LIMITS.phrase));
  const build = () =>
    JSON.stringify({
      requestId,
      text,
      partialWord,
      ...(heard ? { heard } : {}),
      ...(phrases.length > 0 ? { phrases } : {}),
    });
  let body = build();
  while (byteLength(body) > MAX_BODY_BYTES && phrases.length > 0) {
    phrases.pop();
    body = build();
  }
  if (byteLength(body) > MAX_BODY_BYTES) {
    // Only with very wide characters: keep the newest part of the message and the heard text.
    body = JSON.stringify({
      requestId,
      text: text.slice(-150),
      partialWord,
      ...(heard ? { heard: heard.slice(0, 150) } : {}),
    });
  }
  return body;
}

export function createAiClient(opts: AiClientOptions): AiClient {
  const bucket = createTokenBucket(BUCKET_CAPACITY, BUCKET_REFILL_MS);
  let state = initialAiState;
  let nextId = 0;
  let pending: AiRequest | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let backoffTimer: ReturnType<typeof setTimeout> | null = null;
  let backoffUntil = -Infinity;
  let inflight: AbortController | null = null;
  let status: AiClientStatus = 'ready';
  let disposed = false;

  const setStatus = (s: AiClientStatus) => {
    if (s === status || disposed) return;
    status = s;
    opts.onStatus(s);
  };

  const dispatch = (event: AiEvent) => {
    const next = reduceAi(state, event);
    if (next === state) return;
    const changed = next.shown !== state.shown;
    state = next;
    if (changed && !disposed) opts.onResult(state.shown);
  };

  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const arm = (ms: number) => {
    clearTimer();
    timer = setTimeout(fire, ms);
  };

  const startBackoff = () => {
    backoffUntil = opts.now() + BACKOFF_MS;
    setStatus('backoff');
    if (backoffTimer !== null) clearTimeout(backoffTimer);
    backoffTimer = setTimeout(() => {
      backoffTimer = null;
      if (status === 'backoff') setStatus('ready');
    }, BACKOFF_MS);
  };

  function fire() {
    timer = null;
    if (disposed || pending === null) return;
    if (!safeCanSend()) {
      pending = null;
      return;
    }
    const now = opts.now();
    if (now < backoffUntil) return arm(Math.max(1, Math.ceil(backoffUntil - now)));
    if (!bucket.take(now)) return arm(bucket.msUntilNext(now));
    const req = pending;
    pending = null;
    void send(req);
  }

  const safeCanSend = () => {
    try {
      return opts.canSend();
    } catch {
      return false;
    }
  };

  async function send(req: AiRequest): Promise<void> {
    const id = ++nextId;
    dispatch({ type: 'sent', id });
    inflight?.abort();
    const controller = new AbortController();
    inflight = controller;
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await opts.fetchImpl(opts.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: buildRequestBody(id, req),
        signal: controller.signal,
      });
      if (res.status === 429 || res.status >= 500) {
        startBackoff();
        dispatch({ type: 'failed', id });
        return;
      }
      if (!res.ok) {
        dispatch({ type: 'failed', id });
        return;
      }
      const parsed = AiResponseSchema.safeParse(await res.json());
      if (controller.signal.aborted || !parsed.success || parsed.data.requestId !== id) {
        dispatch({ type: 'failed', id });
        return;
      }
      if (status === 'unavailable') setStatus('ready');
      dispatch({
        type: 'received',
        id,
        suggestions: { completions: parsed.data.completions, replies: parsed.data.replies },
      });
    } catch {
      // Network error, timeout, superseded request or unreadable body: no AI suggestions.
      if (!controller.signal.aborted) setStatus('unavailable');
      dispatch({ type: 'failed', id });
    } finally {
      clearTimeout(timeout);
      if (inflight === controller) inflight = null;
    }
  }

  return {
    schedule(req) {
      if (disposed) return;
      pending = req;
      arm(DEBOUNCE_MS);
    },
    cancel() {
      pending = null;
      clearTimer();
      inflight?.abort();
      inflight = null;
      // Make sure nothing still on its way is applied after a cancel.
      dispatch({ type: 'sent', id: ++nextId });
      dispatch({ type: 'failed', id: nextId });
    },
    status: () => status,
    dispose() {
      disposed = true;
      pending = null;
      clearTimer();
      if (backoffTimer !== null) clearTimeout(backoffTimer);
      inflight?.abort();
      inflight = null;
    },
  };
}
