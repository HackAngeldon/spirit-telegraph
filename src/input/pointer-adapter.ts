// Pointer switch for the on-screen brass key (switch-input task 2.2): mouse, touch or pen.
// The BrassKey component calls these handlers from its own pointer events.
import { eventTime, globalDocument, watchHidden } from './browser.ts';
import { createSwitchEmitter } from './switch-emitter.ts';
import type { InputSink, SwitchProfile, SwitchRole } from './types.ts';

export interface PointerSwitchOptions {
  role: SwitchRole;
  mode: SwitchProfile['mode'];
  sink: InputSink;
}

export interface PointerSwitch {
  onPointerDown(e: {
    timeStamp: number;
    pointerId: number;
    currentTarget: EventTarget | null;
  }): void;
  onPointerUp(e: { timeStamp: number; pointerId: number }): void;
  onPointerCancel(e: { timeStamp: number; pointerId: number }): void;
  /** Emits `cancel` if the key is down. The switch still works afterwards. */
  stop(): void;
}

export function createPointerSwitch(opts: PointerSwitchOptions): PointerSwitch {
  const sw = createSwitchEmitter(opts.mode, opts.role, (e) => opts.sink.input(e));
  let activePointer: number | null = null;
  // Watch visibility only while a press is in progress, so there is nothing to tear down when idle
  // (and a stopped switch can be reused, as React's StrictMode does with effects).
  let unwatch: (() => void) | null = null;

  const end = () => {
    activePointer = null;
    unwatch?.();
    unwatch = null;
  };
  const cancel = (t: number) => {
    end();
    sw.cancel(t);
  };

  return {
    onPointerDown(e) {
      // A second finger on the key doesn't start another press.
      if (activePointer !== null) return;
      activePointer = e.pointerId;
      capturePointer(e.currentTarget, e.pointerId);
      unwatch = watchHidden(globalDocument(), cancel); // Req 3.2
      sw.press(eventTime(e.timeStamp)); // Req 1.3
    },
    onPointerUp(e) {
      if (e.pointerId !== activePointer) return;
      end();
      sw.release(eventTime(e.timeStamp));
    },
    onPointerCancel(e) {
      if (e.pointerId !== activePointer) return;
      cancel(eventTime(e.timeStamp));
    },
    stop() {
      cancel(performance.now());
    },
  };
}

/** Keeps pointer events coming to the key even if the finger slides off it. */
function capturePointer(target: EventTarget | null, pointerId: number): void {
  const el = target as { setPointerCapture?: unknown } | null;
  if (el === null || typeof el.setPointerCapture !== 'function') return;
  try {
    (el as Element).setPointerCapture(pointerId);
  } catch {
    // The pointer may already be gone (InvalidPointerId); the press still counts.
  }
}
