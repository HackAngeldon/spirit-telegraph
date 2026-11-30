import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PHRASEBOOK, DEFAULT_SETTINGS, validateQCode, type HistoryItem } from './model.ts';
import { parseImport, serializeExport, type ExportData } from './storage.ts';

describe('model properties', () => {
  // Property 5: export round trip (Validates: communicator-app 10.2)
  it('imports exactly what it exported', () => {
    const historyItem: fc.Arbitrary<HistoryItem> = fc.record({
      id: fc.uuid(),
      text: fc.string({ maxLength: 120 }),
      at: fc.integer({ min: 0, max: 4_102_444_800_000 }),
      kind: fc.constantFrom('utterance', 'yes', 'no', 'sos'),
    });
    const data: fc.Arbitrary<ExportData> = fc.record({
      version: fc.constant(1 as const),
      settings: fc
        .record({
          theme: fc.constantFrom('seance', 'contrast-dark', 'contrast-light'),
          telegramPx: fc.integer({ min: 32, max: 64 }),
          reduceMotion: fc.boolean(),
        })
        .map((partial) => ({ ...DEFAULT_SETTINGS, ...partial })),
      phrasebook: fc
        .dictionary(fc.stringMatching(/^Q[A-Z]{1,3}$/), fc.string({ minLength: 1, maxLength: 80 }))
        .map((extra) => ({ ...DEFAULT_PHRASEBOOK, ...extra })),
      history: fc.array(historyItem, { maxLength: 20 }),
      learned: fc.jsonValue(),
    });
    fc.assert(
      fc.property(data, (d) => {
        const result = parseImport(serializeExport(d));
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.data).toEqual(JSON.parse(JSON.stringify(d)));
      }),
      { numRuns: 200 },
    );
  });

  it('rejects files that are not exports', () => {
    expect(parseImport('not json').ok).toBe(false);
    expect(parseImport('{"version":2}').ok).toBe(false);
  });

  // Property 6: Q-code validation (Validates: communicator-app 6.2)
  it('accepts a code only if it is Q plus 1–3 letters and unused', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 6 }), (code) => {
        const valid = /^Q[A-Z]{1,3}$/.test(code) && !Object.hasOwn(DEFAULT_PHRASEBOOK, code);
        expect(validateQCode(code, 'A phrase', DEFAULT_PHRASEBOOK).length === 0).toBe(valid);
      }),
      { numRuns: 1000 },
    );
  });

  it('lets an existing code keep its own name while editing', () => {
    expect(validateQCode('QWA', 'Water please.', DEFAULT_PHRASEBOOK, 'QWA')).toEqual([]);
    expect(validateQCode('QWA', '  ', DEFAULT_PHRASEBOOK, 'QWA')).toEqual(['empty-phrase']);
  });
});
