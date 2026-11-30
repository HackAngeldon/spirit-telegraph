import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKOFF_MS,
  buildRequestBody,
  createAiClient,
  DEBOUNCE_MS,
  MAX_BODY_BYTES,
  TIMEOUT_MS,
  type AiClientOptions,
  type AiClientStatus,
} from './ai-client.ts';
import type { AiSuggestions } from './ai-state.ts';

interface Call {
  body: {
    requestId: number;
    text: string;
    partialWord: string;
    heard?: string;
    phrases?: string[];
  };
  signal: AbortSignal;
  respond: (status: number, body: unknown) => void;
  fail: (err: unknown) => void;
}

/** A fetch whose responses the test releases by hand. Aborting rejects like real fetch. */
function fakeFetch() {
  const calls: Call[] = [];
  const fn = vi.fn(
    (_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        const signal = init?.signal ?? new AbortController().signal;
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        calls.push({
          body: JSON.parse(String(init?.body)) as Call['body'],
          signal,
          respond: (status, body) => resolve(new Response(JSON.stringify(body), { status })),
          fail: reject,
        });
      }),
  );
  return { fetchImpl: fn as unknown as typeof fetch, fn, calls };
}

function setup(overrides: Partial<AiClientOptions> = {}) {
  const net = fakeFetch();
  const results: AiSuggestions[] = [];
  const statuses: AiClientStatus[] = [];
  const client = createAiClient({
    endpoint: '/api/predict',
    fetchImpl: net.fetchImpl,
    now: () => Date.now(),
    canSend: () => true,
    onResult: (r) => results.push(r),
    onStatus: (s) => statuses.push(s),
    ...overrides,
  });
  return { ...net, client, results, statuses };
}

const ok = (requestId: number, completions: string[] = [], replies: string[] = []) => ({
  requestId,
  completions,
  replies,
});

describe('AI client', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits 250 ms after the last change and sends only the latest request', async () => {
    const { client, calls } = setup();
    client.schedule({ text: 'I', partialWord: 'I' });
    await vi.advanceTimersByTimeAsync(100);
    client.schedule({ text: 'I W', partialWord: 'W' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 1);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual({ requestId: 1, text: 'I W', partialWord: 'W' });
  });

  it('applies a valid response', async () => {
    const { client, calls, results } = setup();
    client.schedule({ text: '', partialWord: '', heard: 'Are you cold?' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    calls[0]?.respond(200, ok(1, [], ['Yes, a blanket please', "No, I'm fine"]));
    await vi.advanceTimersByTimeAsync(0);
    expect(results).toEqual([
      { completions: [], replies: ['Yes, a blanket please', "No, I'm fine"] },
    ]);
  });

  it('gives up after 2.5 s without throwing and shows no AI suggestions', async () => {
    const { client, calls, results } = setup();
    client.schedule({ text: 'HI', partialWord: 'HI' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    calls[0]?.respond(200, ok(1, ['hi'])); // first request succeeds
    await vi.advanceTimersByTimeAsync(0);
    client.schedule({ text: 'HI T', partialWord: 'T' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(calls[1]?.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    expect(calls[1]?.signal.aborted).toBe(true);
    expect(results.at(-1)).toEqual({ completions: [], replies: [] });
  });

  it('drops a response that arrives after a newer request was sent', async () => {
    const { client, calls, results } = setup();
    client.schedule({ text: 'A', partialWord: 'A' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    client.schedule({ text: 'AB', partialWord: 'AB' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(calls).toHaveLength(2);
    // The older request was aborted when the newer one went out; even a late answer is ignored.
    expect(calls[0]?.signal.aborted).toBe(true);
    calls[0]?.respond(200, ok(1, ['about']));
    await vi.advanceTimersByTimeAsync(0);
    expect(results.some((r) => r.completions.includes('about'))).toBe(false);
    calls[1]?.respond(200, ok(2, ['abbey']));
    await vi.advanceTimersByTimeAsync(0);
    expect(results.at(-1)).toEqual({ completions: ['abbey'], replies: [] });
  });

  it('treats invalid responses as no AI suggestions', async () => {
    const bad = [
      { requestId: 1, completions: ['x'] }, // missing replies
      { requestId: 1, completions: ['a', 'b', 'c', 'd'], replies: [] }, // too many
      { requestId: 1, completions: [], replies: ['x'.repeat(61)] }, // too long
      { requestId: 99, completions: [], replies: ['wrong id'] },
      'not an object',
    ];
    for (const body of bad) {
      const { client, calls, results } = setup();
      client.schedule({ text: 'A', partialWord: 'A' });
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
      calls[0]?.respond(200, body);
      await vi.advanceTimersByTimeAsync(0);
      expect(results.every((r) => r.completions.length === 0 && r.replies.length === 0)).toBe(true);
      client.dispose();
    }
  });

  it('backs off for 30 s after a 429 or 5xx, then resumes', async () => {
    for (const status of [429, 503]) {
      const { client, calls, statuses } = setup();
      client.schedule({ text: 'A', partialWord: 'A' });
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
      calls[0]?.respond(status, { error: 'busy' });
      await vi.advanceTimersByTimeAsync(0);
      expect(client.status()).toBe('backoff');
      client.schedule({ text: 'AB', partialWord: 'AB' });
      await vi.advanceTimersByTimeAsync(BACKOFF_MS - 1000);
      expect(calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls).toHaveLength(2);
      expect(calls[1]?.body.text).toBe('AB');
      expect(statuses).toEqual(['backoff', 'ready']);
      client.dispose();
    }
  });

  it('sends at most 20 requests per minute', async () => {
    const { client, calls } = setup();
    for (let i = 0; i < 40; i++) {
      client.schedule({ text: `T${i}`, partialWord: `T${i}` });
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS + 50);
      const last = calls.at(-1);
      last?.respond(200, ok(last.body.requestId));
      await vi.advanceTimersByTimeAsync(0);
    }
    // 40 changes over 12 s: the bucket allows 20 at once plus one every 3 s.
    expect(calls.length).toBeLessThanOrEqual(24);
    expect(calls.length).toBeGreaterThanOrEqual(20);
    await vi.advanceTimersByTimeAsync(60_000);
    // The last change is still sent once a token is free.
    expect(calls.at(-1)?.body.text).toBe('T39');
  });

  it('reports a network failure as unavailable and recovers on the next success', async () => {
    const { client, calls, results } = setup();
    client.schedule({ text: 'A', partialWord: 'A' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    calls[0]?.fail(new TypeError('Failed to fetch'));
    await vi.advanceTimersByTimeAsync(0);
    expect(client.status()).toBe('unavailable');
    expect(results).toEqual([]);
    client.schedule({ text: 'AB', partialWord: 'AB' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    calls[1]?.respond(200, ok(2, ['about']));
    await vi.advanceTimersByTimeAsync(0);
    expect(client.status()).toBe('ready');
  });

  it('never calls fetch when sending is no longer allowed', async () => {
    let allowed = true;
    const { client, fn } = setup({ canSend: () => allowed });
    client.schedule({ text: 'A', partialWord: 'A' });
    allowed = false;
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 4);
    expect(fn).not.toHaveBeenCalled();
  });

  it('applies nothing that arrives after cancel', async () => {
    const { client, calls, results } = setup();
    client.schedule({ text: 'A', partialWord: 'A' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    client.cancel();
    calls[0]?.respond(200, ok(1, ['about']));
    await vi.advanceTimersByTimeAsync(0);
    expect(results.some((r) => r.completions.length > 0)).toBe(false);
  });
});

describe('buildRequestBody', () => {
  it('keeps every field within the proxy limits', () => {
    const body = JSON.parse(
      buildRequestBody(7, {
        text: 'A'.repeat(900),
        partialWord: 'B'.repeat(100),
        heard: 'C'.repeat(400),
        phrases: Array.from({ length: 30 }, () => 'D'.repeat(100)),
      }),
    ) as { text: string; partialWord: string; heard: string; phrases: string[] };
    expect(body.text).toHaveLength(500);
    expect(body.partialWord).toHaveLength(60);
    expect(body.heard).toHaveLength(300);
    expect(body.phrases.length).toBeLessThanOrEqual(20);
    for (const p of body.phrases) expect(p.length).toBeLessThanOrEqual(80);
  });

  it('stays under 4 KB even with wide characters', () => {
    const body = buildRequestBody(1, {
      text: '\u{1F600}'.repeat(250),
      partialWord: '',
      heard: '\u{1F600}'.repeat(150),
      phrases: Array.from({ length: 20 }, () => '\u{1F600}'.repeat(40)),
    });
    expect(new TextEncoder().encode(body).length).toBeLessThanOrEqual(MAX_BODY_BYTES);
  });

  it('leaves out an absent heard text and empty phrases', () => {
    expect(JSON.parse(buildRequestBody(3, { text: 'HI', partialWord: 'HI', phrases: [] }))).toEqual(
      {
        requestId: 3,
        text: 'HI',
        partialWord: 'HI',
      },
    );
  });
});
