// Input bus (switch-input task 1): fans engine inputs and status out to subscribers.
// Pure: no DOM, clocks or timers.
import type { EngineInput } from '../engine/index.ts';
import type { InputSink, InputStatus } from './types.ts';

export interface InputBus extends InputSink {
  /** Adds a subscriber. It hears the latest status straight away. Returns an unsubscribe function. */
  subscribe(listener: Partial<InputSink>): () => void;
  /** The latest status reported, or null before any source has reported. */
  currentStatus(): InputStatus | null;
}

export function createInputBus(): InputBus {
  const listeners = new Set<Partial<InputSink>>();
  let latest: InputStatus | null = null;

  return {
    input(e: EngineInput) {
      for (const l of [...listeners]) l.input?.(e);
    },
    status(s: InputStatus) {
      latest = s;
      for (const l of [...listeners]) l.status?.(s);
    },
    subscribe(listener) {
      listeners.add(listener);
      if (latest !== null) listener.status?.(latest);
      return () => {
        listeners.delete(listener);
      };
    },
    currentStatus: () => latest,
  };
}
