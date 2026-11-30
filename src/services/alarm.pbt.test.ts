import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { alarmPulseHz } from './alarm.ts';

describe('alarm properties', () => {
  // Property 4: safe flashing (Validates: communicator-app 5.2)
  it('never pulses faster than 2 Hz', () => {
    fc.assert(
      fc.property(fc.boolean(), (reduceMotion) => {
        const hz = alarmPulseHz(reduceMotion);
        expect(hz).toBeGreaterThan(0);
        expect(hz).toBeLessThanOrEqual(2);
      }),
    );
  });
});
