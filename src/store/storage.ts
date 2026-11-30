// On-device storage (IndexedDB via idb-keyval), with an in-memory fallback and export/import.
import { createStore, del, get, set } from 'idb-keyval';
import { z } from 'zod';
import type { HistoryItem, Phrasebook, Settings } from './model.ts';

export const KEYS = {
  settings: 'settings@1',
  phrasebook: 'phrasebook@1',
  history: 'history@1',
  learned: 'lexiconHistory@1', // owned by the predictor; included in exports
} as const;

export interface KeyValueStorage {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  /** False when IndexedDB is unavailable and data lives only in memory. */
  readonly persistent: boolean;
}

export function memoryStorage(): KeyValueStorage {
  const map = new Map<string, unknown>();
  return {
    persistent: false,
    get: async (key) => map.get(key),
    set: async (key, value) => void map.set(key, value),
    del: async (key) => void map.delete(key),
  };
}

/** IndexedDB if it works (it can be missing or blocked in private windows), memory otherwise. */
export async function openStorage(): Promise<KeyValueStorage> {
  try {
    if (typeof indexedDB === 'undefined') return memoryStorage();
    const store = createStore('spirit-telegraph', 'kv');
    await set('__probe', 1, store);
    await del('__probe', store);
    return {
      persistent: true,
      get: (key) => get(key, store),
      set: (key, value) => set(key, value, store),
      del: (key) => del(key, store),
    };
  } catch {
    return memoryStorage();
  }
}

// ---------------------------------------------------------------------------
// Export / import (Req 10.2)

export interface ExportData {
  readonly version: 1;
  readonly settings: Settings;
  readonly phrasebook: Phrasebook;
  readonly history: readonly HistoryItem[];
  readonly learned: unknown;
}

const exportSchema = z.object({
  version: z.literal(1),
  settings: z.record(z.string(), z.unknown()),
  phrasebook: z.record(z.string().regex(/^Q[A-Z]{1,3}$/), z.string().max(300)),
  history: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        at: z.number(),
        kind: z.enum(['utterance', 'yes', 'no', 'sos']),
      }),
    )
    .max(5000),
  learned: z.unknown(),
});

export function serializeExport(data: ExportData): string {
  return JSON.stringify(data, null, 2);
}

export type ImportResult = { ok: true; data: ExportData } | { ok: false; reason: string };

export function parseImport(json: string): ImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'This file is not valid JSON.' };
  }
  const parsed = exportSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      reason: `This is not a Spirit Telegraph export (${issue ? `${issue.path.join('.') || 'file'}: ${issue.message}` : 'unknown problem'}).`,
    };
  }
  return { ok: true, data: parsed.data as unknown as ExportData };
}
