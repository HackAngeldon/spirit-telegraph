// Property tests for the proxy. The leading underscore keeps Vercel from deploying this file as a
// function (it treats every other file in api/ as one).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  createRateLimiter,
  handlePredict,
  LIMITS,
  sanitizeModelOutput,
  type ModelReply,
} from './predict.ts';

const item = z
  .string()
  .min(1)
  .max(LIMITS.suggestion)
  .refine((s) => !/\p{Cc}/u.test(s) && s === s.trim(), 'clean');

const suggestionsSchema = z.strictObject({
  completions: z.array(item.refine((s) => !/\s/.test(s), 'one word')).max(LIMITS.completions),
  replies: z.array(item).max(LIMITS.replies),
});

const responseSchema = suggestionsSchema.extend({ requestId: z.number().int() });

/** JSON-like model output, biased towards the right shape with wrong contents. */
const modelOutputArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.anything(),
  fc.record(
    {
      completions: fc.oneof(
        fc.array(fc.oneof(fc.string({ maxLength: 80 }), fc.anything()), { maxLength: 200 }),
        fc.anything(),
      ),
      replies: fc.oneof(
        fc.array(
          fc.oneof(fc.string({ maxLength: 200 }), fc.string({ unit: 'grapheme', maxLength: 70 })),
          { maxLength: 200 },
        ),
        fc.anything(),
      ),
      extra: fc.anything(),
    },
    { requiredKeys: [] },
  ),
);

const partialArb = fc.oneof(fc.constant(''), fc.string({ maxLength: 4 }));

describe('proxy properties', () => {
  // Property 7: the proxy never passes through unsafe output (Validates: predictions 4.4, 3.6)
  it('sanitises any model output into the response limits', () => {
    fc.assert(
      fc.property(modelOutputArb, partialArb, (raw, partial) => {
        const out = sanitizeModelOutput(raw, partial);
        expect(suggestionsSchema.safeParse(out).success).toBe(true);
        const p = partial.trim().toLowerCase();
        for (const c of out.completions) expect(c.toLowerCase().startsWith(p)).toBe(true);
      }),
      { numRuns: 500 },
    );
  });

  // Property 7: the proxy never passes through unsafe output (Validates: predictions 4.4, 3.6)
  it('always answers with a valid response, whatever the model returns', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.jsonValue().map((v) => JSON.stringify(v)),
          fc.string({ maxLength: 300 }),
        ),
        fc.constantFrom('end_turn', 'refusal', 'max_tokens', 'pause_turn', null),
        fc.nat({ max: 1_000_000 }),
        async (text, stop, requestId) => {
          const reply: ModelReply = { stop_reason: stop, content: [{ type: 'text', text }] };
          const res = await handlePredict(
            { requestId, text: 'I AM', partialWord: 'AM' },
            {
              client: { createMessage: async () => reply },
              model: 'test-model',
              ip: '192.0.2.1',
              now: 0,
              limiter: createRateLimiter(Infinity, 60_000),
            },
          );
          expect(res.status).toBe(200);
          const parsed = responseSchema.safeParse(res.body);
          expect(parsed.success).toBe(true);
          expect(parsed.data?.requestId).toBe(requestId);
        },
      ),
      { numRuns: 300 },
    );
  });
});
