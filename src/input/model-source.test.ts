import { describe, expect, it, vi } from 'vitest';
import {
  CDN_MODEL_URL,
  LOCAL_MODEL_URL,
  isModelResponse,
  resolveModelUrl,
} from './model-source.ts';

const response = (status: number, contentType: string | null) =>
  new Response(null, {
    status,
    headers: contentType === null ? {} : { 'content-type': contentType },
  });

describe('model source', () => {
  it('only accepts a non-HTML success as the model', () => {
    expect(isModelResponse(true, 'application/octet-stream')).toBe(true);
    expect(isModelResponse(true, null)).toBe(true);
    expect(isModelResponse(true, 'text/html; charset=utf-8')).toBe(false); // SPA fallback
    expect(isModelResponse(false, 'application/octet-stream')).toBe(false);
  });

  it('uses the self-hosted model when it is there', async () => {
    const fetchFn = vi.fn(async () => response(200, 'application/octet-stream'));
    expect(await resolveModelUrl(fetchFn)).toBe(LOCAL_MODEL_URL);
    expect(fetchFn).toHaveBeenCalledWith(LOCAL_MODEL_URL, { method: 'HEAD' });
  });

  it('falls back to the CDN when the local file is missing, HTML, or unreachable', async () => {
    expect(await resolveModelUrl(async () => response(404, 'text/plain'))).toBe(CDN_MODEL_URL);
    expect(await resolveModelUrl(async () => response(200, 'text/html'))).toBe(CDN_MODEL_URL);
    expect(
      await resolveModelUrl(async () => {
        throw new TypeError('Failed to fetch');
      }),
    ).toBe(CDN_MODEL_URL);
  });

  it('retries with GET when HEAD is not allowed', async () => {
    const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) =>
      init?.method === 'HEAD' ? response(405, null) : response(200, 'application/octet-stream'),
    );
    expect(await resolveModelUrl(fetchFn as unknown as typeof fetch)).toBe(LOCAL_MODEL_URL);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
