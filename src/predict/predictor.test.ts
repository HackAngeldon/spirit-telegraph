import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEBOUNCE_MS } from './ai-client.ts';
import {
  createPredictor,
  HISTORY_KEY,
  memoryStorage,
  type AiStatus,
  type PredictContext,
  type PredictorOptions,
  type PredictorStorage,
} from './predictor.ts';
import type { SuggestionUpdate } from './merge.ts';

function ctx(overrides: Partial<PredictContext> = {}): PredictContext {
  return {
    text: '',
    partialWord: '',
    heard: null,
    heardAt: null,
    previous: [],
    highlighted: null,
    ...overrides,
  };
}

interface Pending {
  body: Record<string, unknown>;
  respond: (status: number, body: unknown) => void;
}

function setup(overrides: Partial<PredictorOptions> = {}) {
  const pending: Pending[] = [];
  const fetchImpl = vi.fn(
    (_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        );
        pending.push({
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
          respond: (status, body) => resolve(new Response(JSON.stringify(body), { status })),
        });
      }),
  );
  const storage = overrides.storage ?? memoryStorage();
  const predictor = createPredictor({
    aiEnabled: () => false,
    sharePhrases: () => false,
    savedPhrases: () => [],
    fetchImpl: fetchImpl as unknown as typeof fetch,
    now: () => Date.now(),
    storage,
    online: () => true,
    ...overrides,
  });
  const updates: SuggestionUpdate[] = [];
  const statuses: AiStatus[] = [];
  predictor.onSuggestions((u) => updates.push(u));
  predictor.onAiStatus((s) => statuses.push(s));
  return { predictor, fetchImpl, pending, storage, updates, statuses };
}

describe('createPredictor', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('emits offline suggestions synchronously on update', async () => {
    const { predictor, updates } = setup();
    await predictor.ready;
    predictor.update(ctx({ text: 'WA', partialWord: 'WA' }));
    expect(updates).toHaveLength(1);
    expect(updates[0]?.list).toContain('Want');
    expect(updates[0]?.list.length).toBeLessThanOrEqual(3);
  });

  it('never calls fetch while AI is off', async () => {
    const { predictor, fetchImpl } = setup();
    predictor.update(
      ctx({ text: 'HELLO', partialWord: 'HELLO', heard: 'Hi', heardAt: Date.now() }),
    );
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(predictor.aiStatus()).toBe('off');
  });

  it('never calls fetch while offline, and says AI is unavailable', async () => {
    const { predictor, fetchImpl } = setup({ aiEnabled: () => true, online: () => false });
    predictor.update(ctx({ text: 'HELLO', partialWord: 'HELLO' }));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(predictor.aiStatus()).toBe('unavailable');
  });

  it('learns, persists under lexiconHistory@1, and reloads in a new predictor', async () => {
    const storage = memoryStorage();
    const first = setup({ storage });
    await first.predictor.learn('BOB IS HERE');
    await first.predictor.learn('HI BOB');
    expect(await storage.get(HISTORY_KEY)).toMatchObject({ utteranceCount: 2 });

    const second = setup({ storage });
    await second.predictor.ready;
    second.predictor.update(ctx({ text: 'HI BO', partialWord: 'BO' }));
    expect(second.updates[0]?.list[0]).toBe('bob');
  });

  it('forgets everything it learned', async () => {
    const { predictor, storage, updates } = setup();
    await predictor.learn('QUOKKA');
    predictor.update(ctx({ text: 'QUO', partialWord: 'QUO' }));
    expect(updates[0]?.list).toEqual(['Quokka']);
    await predictor.forget();
    expect(await storage.get(HISTORY_KEY)).toBeUndefined();
    updates.length = 0;
    predictor.update(ctx({ text: 'QUO', partialWord: 'QUO' }));
    expect(updates[0]?.list).toEqual([]);
  });

  it('ignores invalid stored history and survives failing storage', async () => {
    const broken: PredictorStorage = {
      get: async () => ({ words: 'nope' }),
      set: async () => {
        throw new Error('quota');
      },
      del: async () => {
        throw new Error('blocked');
      },
    };
    const { predictor, updates } = setup({ storage: broken });
    await predictor.ready;
    await expect(predictor.learn('ZEBRA')).resolves.toBeUndefined();
    await expect(predictor.forget()).resolves.toBeUndefined();
    predictor.update(ctx({ text: 'Z', partialWord: 'Z' }));
    expect(updates).toHaveLength(1);
  });

  it('asks the AI after 250 ms and lists its replies first for a fresh question', async () => {
    const { predictor, pending, updates, statuses } = setup({
      aiEnabled: () => true,
      sharePhrases: () => false,
      savedPhrases: () => ['I need water.'],
    });
    await predictor.ready;
    predictor.update(ctx({ heard: 'Are you cold?', heardAt: Date.now() }));
    expect(statuses).toEqual(['ready']);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(pending).toHaveLength(1);
    // Only the message, partial word and fresh heard text: no phrases without the opt-in.
    expect(pending[0]?.body).toEqual({
      requestId: 1,
      text: '',
      partialWord: '',
      heard: 'Are you cold?',
    });
    pending[0]?.respond(200, {
      requestId: 1,
      completions: [],
      replies: ['Yes, a blanket please', "No, I'm fine"],
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(updates.at(-1)?.list.slice(0, 2)).toEqual(['Yes, a blanket please', "No, I'm fine"]);
  });

  it('sends saved phrases only with the opt-in, and no stale heard text', async () => {
    const { predictor, pending } = setup({
      aiEnabled: () => true,
      sharePhrases: () => true,
      savedPhrases: () => ['I need water.', 'Call my wife.'],
    });
    predictor.update(
      ctx({ text: 'I N', partialWord: 'N', heard: 'Hi', heardAt: Date.now() - 61_000 }),
    );
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(pending[0]?.body).toEqual({
      requestId: 1,
      text: 'I N',
      partialWord: 'N',
      phrases: ['I need water.', 'Call my wife.'],
    });
  });

  it('does not send the same request twice when only the highlight changes', async () => {
    const { predictor, pending, updates } = setup({ aiEnabled: () => true });
    const base = ctx({ text: 'WA', partialWord: 'WA' });
    predictor.update(base);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    predictor.update({ ...base, previous: updates.at(-1)?.list ?? [], highlighted: 0 });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(pending).toHaveLength(1);
  });

  it('keeps the highlighted suggestion in place when AI results arrive late', async () => {
    const { predictor, pending, updates } = setup({ aiEnabled: () => true });
    await predictor.ready;
    const heardAt = Date.now();
    predictor.update(ctx({ heard: 'Do you want tea?', heardAt }));
    const shown = updates.at(-1)?.list ?? [];
    // The user moves the highlight to the second item; the app reports it.
    predictor.update(ctx({ heard: 'Do you want tea?', heardAt, previous: shown, highlighted: 1 }));
    const highlightedItem = shown[1];
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    pending[0]?.respond(200, {
      requestId: 1,
      completions: [],
      replies: ['Yes please', 'No thanks'],
    });
    await vi.advanceTimersByTimeAsync(0);
    const last = updates.at(-1);
    expect(last?.highlighted).toBe(1);
    expect(last?.list[1]).toBe(highlightedItem);
    expect(last?.list).toContain('Yes please');
  });

  it('never shows replies to an earlier question once a new one is heard', async () => {
    const { predictor, pending, updates } = setup({ aiEnabled: () => true });
    predictor.update(ctx({ heard: 'Are you cold?', heardAt: Date.now() }));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(pending).toHaveLength(1);
    // A new question arrives while the first request is still in flight.
    predictor.update(ctx({ heard: 'Do you want tea?', heardAt: Date.now() }));
    pending[0]?.respond(200, { requestId: 1, completions: [], replies: ['Yes, a blanket'] });
    await vi.advanceTimersByTimeAsync(0);
    expect(updates.some((u) => u.list.includes('Yes, a blanket'))).toBe(false);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(pending[1]?.body['heard']).toBe('Do you want tea?');
    const id = pending[1]?.body['requestId'];
    pending[1]?.respond(200, { requestId: id, completions: [], replies: ['Yes please'] });
    await vi.advanceTimersByTimeAsync(0);
    expect(updates.at(-1)?.list[0]).toBe('Yes please');
  });

  it('drops AI results when AI is switched off', async () => {
    let enabled = true;
    const { predictor, pending, updates, fetchImpl } = setup({ aiEnabled: () => enabled });
    const heardAt = Date.now();
    predictor.update(ctx({ heard: 'Tea?', heardAt }));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    pending[0]?.respond(200, { requestId: 1, completions: [], replies: ['Yes please'] });
    await vi.advanceTimersByTimeAsync(0);
    expect(updates.at(-1)?.list).toContain('Yes please');
    enabled = false;
    predictor.update(ctx({ heard: 'Tea?', heardAt }));
    expect(updates.at(-1)?.list).not.toContain('Yes please');
    expect(predictor.aiStatus()).toBe('off');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('goes into backoff after a server error without surfacing an error', async () => {
    const { predictor, pending, statuses } = setup({ aiEnabled: () => true });
    predictor.update(ctx({ text: 'A', partialWord: 'A' }));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    pending[0]?.respond(500, { error: 'oops' });
    await vi.advanceTimersByTimeAsync(0);
    expect(predictor.aiStatus()).toBe('backoff');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(statuses).toEqual(['ready', 'backoff', 'ready']);
  });

  it('stops emitting after dispose', () => {
    const { predictor, updates } = setup();
    predictor.dispose();
    predictor.update(ctx({ text: 'A', partialWord: 'A' }));
    expect(updates).toEqual([]);
  });
});
