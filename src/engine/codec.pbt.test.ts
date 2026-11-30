import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CHAR_CODES,
  CONTROLS,
  DEFAULT_CONTROLS,
  decodeCodes,
  encode,
  validateControls,
} from './codec.ts';
import { messageArb, normalizeMessage } from './test-gen.ts';

describe('codec properties', () => {
  // Property 1: round trip (Validates: morse-engine 1.1, 1.3, 1.4)
  it('decodes its own encoding back to the upper-case text', () => {
    fc.assert(
      fc.property(messageArb(), (text) => {
        expect(decodeCodes(encode(text))).toBe(normalizeMessage(text));
      }),
      { numRuns: 1000 },
    );
  });

  // Property 2: no collisions in the defaults (Validates: morse-engine 1.5)
  it('has no collisions in the default control codes', () => {
    expect(validateControls(DEFAULT_CONTROLS)).toEqual([]);
  });

  it('reports any control that reuses a character code', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...CONTROLS),
        fc.constantFrom(...Object.values(CHAR_CODES)),
        (control, code) => {
          const problems = validateControls({ ...DEFAULT_CONTROLS, [control]: code });
          expect(problems).toContainEqual(
            expect.objectContaining({ kind: 'collides-with-char', control, code }),
          );
        },
      ),
      { numRuns: 200 },
    );
  });

  it('reports any two controls that share a code', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.constantFrom(...CONTROLS), { minLength: 2, maxLength: 2 }),
        ([a, b]) => {
          if (a === undefined || b === undefined) return;
          const code = DEFAULT_CONTROLS[a];
          const problems = validateControls({ ...DEFAULT_CONTROLS, [b]: code });
          expect(problems).toContainEqual(
            expect.objectContaining({ kind: 'collides-with-control', code }),
          );
        },
      ),
      { numRuns: 200 },
    );
  });
});
