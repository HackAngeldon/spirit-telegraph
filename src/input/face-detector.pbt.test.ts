import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { EngineInput } from '../engine/index.ts';
import { FACE_LOST_MS } from './face-detector.ts';
import {
  anyStreamArb,
  buildPulses,
  gestureArb,
  pulsesArb,
  runFace,
  sample,
  thresholdsArb,
} from './face-test-gen.ts';

/** Throws unless downs and ups/cancels strictly alternate, starting with a down. Returns whether a press is open. */
function expectAlternation(inputs: readonly EngineInput[]): boolean {
  let open = false;
  for (const input of inputs) {
    expect(['down', 'up', 'cancel']).toContain(input.kind);
    if (input.kind === 'down') {
      expect(open).toBe(false);
      open = true;
    } else {
      expect(open).toBe(true);
      open = false;
    }
  }
  return open;
}

describe('face detector properties', () => {
  // Property 1: strict alternation (Validates: switch-input 3.4, 2.3, 2.4)
  it('never emits two downs in a row, or an up or cancel without a down', () => {
    fc.assert(
      fc.property(anyStreamArb(), gestureArb, thresholdsArb(), (samples, g, th) => {
        const run = runFace(samples, g, th);
        const open = expectAlternation(run.inputs);
        // A press is open exactly when the detector is active.
        expect(open).toBe(run.state.phase === 'active');
      }),
      { numRuns: 500 },
    );
  });

  // Property 2: brief activations are filtered (Validates: switch-input 2.5, 2.6)
  it('emits nothing when every excursion above on drops below off within the minimum hold', () => {
    fc.assert(
      fc.property(pulsesArb(0.98), gestureArb, thresholdsArb(1), (pulses, g, th) => {
        const { samples, built } = buildPulses(pulses, th);
        for (const p of built) expect(p.heldFor).toBeLessThan(th.minHoldMs);
        const run = runFace(samples, g, th);
        expect(run.inputs).toEqual([]);
        expect(run.state.phase).toBe('idle');
      }),
      { numRuns: 500 },
    );
  });

  // Property 3: faithful timestamps (Validates: switch-input 2.3)
  it('emits non-decreasing timestamps, each down at a sample above on', () => {
    fc.assert(
      fc.property(anyStreamArb(), gestureArb, thresholdsArb(), (samples, g, th) => {
        const run = runFace(samples, g, th);
        run.inputs.forEach((input, i) => {
          const prev = run.inputs[i - 1];
          if (prev !== undefined) expect(input.t).toBeGreaterThanOrEqual(prev.t);
          const emittedAt = samples[run.at[i] ?? -1];
          expect(emittedAt).toBeDefined();
          if (input.kind === 'down') {
            const first = samples.find((s) => s.t === input.t);
            expect(first?.faceFound).toBe(true);
            expect(first?.scores[g]).toBeGreaterThan(th.on);
            // Held long enough before it was announced.
            expect((emittedAt?.t ?? 0) - input.t).toBeGreaterThanOrEqual(th.minHoldMs);
          } else {
            // up and cancel carry the time of the sample that ended the press.
            expect(input.t).toBe(emittedAt?.t);
          }
        });
      }),
      { numRuns: 500 },
    );
  });

  // Property 3 (structured): faithful timestamps (Validates: switch-input 2.3, 2.4)
  it('stamps each down at the first sample of its excursion and each up at the release', () => {
    fc.assert(
      fc.property(pulsesArb(3), gestureArb, thresholdsArb(), (pulses, g, th) => {
        const { samples, built } = buildPulses(pulses, th);
        const expected = built
          .filter((p) => p.heldFor >= th.minHoldMs)
          .flatMap((p) => [
            { kind: 'down', t: p.start },
            { kind: 'up', t: p.end },
          ]);
        expect(runFace(samples, g, th).inputs).toEqual(expected);
      }),
      { numRuns: 500 },
    );
  });

  // Property 4: nothing stuck when the face disappears (Validates: switch-input 3.1)
  it('ends idle, with a cancel for any open press, after more than 500 ms without a face', () => {
    const tailArb = fc.array(fc.integer({ min: 1, max: 200 }), { minLength: 1, maxLength: 10 });
    fc.assert(
      fc.property(anyStreamArb(), tailArb, gestureArb, thresholdsArb(), (prefix, tail, g, th) => {
        const lastFace = [...prefix].reverse().find((s) => s.faceFound);
        const before = runFace(prefix, g, th);
        let t = prefix[prefix.length - 1]?.t ?? 0;
        const tailSamples = tail.map((dt) => sample((t += dt), 0.9, false));
        // Make sure the tail runs more than FACE_LOST_MS past the last face.
        const last = tailSamples[tailSamples.length - 1];
        const lostFrom = lastFace?.t ?? 0;
        if (last !== undefined) last.t = Math.max(last.t, lostFrom + FACE_LOST_MS + 1);

        const after = runFace(tailSamples, g, th, before.state);
        expect(after.state.phase).toBe('idle');
        expect(after.inputs.every((i) => i.kind === 'cancel')).toBe(true);
        const open = expectAlternation([...before.inputs, ...after.inputs]);
        expect(open).toBe(false);
        if (before.state.phase === 'active') {
          expect(after.inputs).toHaveLength(1);
          expect(after.statuses).toContain('no-face');
        } else {
          expect(after.inputs).toEqual([]);
        }
      }),
      { numRuns: 500 },
    );
  });

  // Property 5: hysteresis prevents chatter (Validates: switch-input 2.3, 2.4)
  it('emits nothing more while the score stays strictly between off and on after activation', () => {
    const wobbleArb = fc.array(
      fc.record({
        dt: fc.integer({ min: 1, max: 120 }),
        u: fc.double({ min: 0.001, max: 0.999, noNaN: true }),
      }),
      { maxLength: 100 },
    );
    fc.assert(
      fc.property(wobbleArb, gestureArb, thresholdsArb(), (wobble, g, th) => {
        const activate = [sample(0, 1), sample(th.minHoldMs, 1)];
        let t = th.minHoldMs;
        const between = wobble.map(({ dt, u }) => sample((t += dt), th.off + u * (th.on - th.off)));
        for (const s of between) {
          expect(s.scores[g]).toBeGreaterThan(th.off);
          expect(s.scores[g]).toBeLessThan(th.on);
        }
        const run = runFace([...activate, ...between], g, th);
        expect(run.inputs).toEqual([{ kind: 'down', t: 0 }]);
        expect(run.state.phase).toBe('active');
      }),
      { numRuns: 500 },
    );
  });
});
