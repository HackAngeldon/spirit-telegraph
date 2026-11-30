import { describe, expect, it } from 'vitest';
import { initialFrameRate, stepFrameRate, type FrameRateState } from './frame-rate.ts';

/** Feeds frames every `interval` ms from `from` to `to` and returns the state after each. */
function feed(s: FrameRateState, from: number, to: number, interval: number) {
  const slow: boolean[] = [];
  for (let t = from; t <= to; t += interval) {
    s = stepFrameRate(s, t);
    slow.push(s.slow);
  }
  return { state: s, slow };
}

describe('frame-rate monitor (Req 5.3)', () => {
  it('is never slow at camera rates', () => {
    expect(feed(initialFrameRate(), 0, 10_000, 1000 / 30).slow.some(Boolean)).toBe(false);
  });

  it('waits for 3 s of history before judging', () => {
    const { slow } = feed(initialFrameRate(), 0, 2900, 200); // 5 fps
    expect(slow.some(Boolean)).toBe(false);
    expect(stepFrameRate(feed(initialFrameRate(), 0, 2900, 200).state, 3100).slow).toBe(true);
  });

  it('reports slow below 10 fps over 3 s and recovers at 12 fps', () => {
    const slowRun = feed(initialFrameRate(), 0, 6000, 125); // 8 fps
    expect(slowRun.state.slow).toBe(true);
    const at11 = feed(slowRun.state, 6000 + 91, 9000, 91); // ~11 fps: still slow (hysteresis)
    expect(at11.state.slow).toBe(true);
    const at20 = feed(at11.state, 9050, 13_000, 50);
    expect(at20.state.slow).toBe(false);
  });
});
