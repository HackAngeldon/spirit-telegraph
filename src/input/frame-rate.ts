// Pure frame-rate monitor for the face adapter (Req 5.3). No clocks: frame times are passed in.

/** Below this many frames per second, averaged over SLOW_WINDOW_MS, detection is slow. */
export const SLOW_FPS = 10;
/** Once slow, the rate must climb back to this before the warning clears (avoids flicker at 10). */
export const RECOVER_FPS = 12;
export const SLOW_WINDOW_MS = 3000;

export interface FrameRateState {
  /** Frame times inside the current window. */
  readonly frames: readonly number[];
  /** First frame since the monitor (re)started, or null. */
  readonly since: number | null;
  readonly slow: boolean;
}

export function initialFrameRate(): FrameRateState {
  return { frames: [], since: null, slow: false };
}

/** Records a processed frame at `t` and re-evaluates whether detection is slow. */
export function stepFrameRate(s: FrameRateState, t: number): FrameRateState {
  const since = s.since ?? t;
  const frames = [...s.frames.filter((f) => f > t - SLOW_WINDOW_MS), t];
  // Not enough history to judge yet.
  if (t - since < SLOW_WINDOW_MS) return { frames, since, slow: false };
  const fps = frames.length / (SLOW_WINDOW_MS / 1000);
  const slow = s.slow ? fps < RECOVER_FPS : fps < SLOW_FPS;
  return { frames, since, slow };
}
