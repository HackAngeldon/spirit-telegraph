// Small browser fakes for adapter tests. Vitest runs in Node, which has EventTarget and Event.
import type { EngineInput } from '../engine/index.ts';
import type { InputSink, InputStatus } from './types.ts';

export class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible';
  listeners = 0;
  override addEventListener(...args: Parameters<EventTarget['addEventListener']>): void {
    if (args[0] === 'visibilitychange') this.listeners += 1;
    super.addEventListener(...args);
  }
  override removeEventListener(...args: Parameters<EventTarget['removeEventListener']>): void {
    if (args[0] === 'visibilitychange') this.listeners -= 1;
    super.removeEventListener(...args);
  }
  setHidden(hidden: boolean, t: number): void {
    this.visibilityState = hidden ? 'hidden' : 'visible';
    this.dispatchEvent(withProps(new Event('visibilitychange'), { timeStamp: t }));
  }
}

export class FakeWindow extends EventTarget {
  readonly document = new FakeDocument();
}

/** Overrides read-only Event properties (key, timeStamp, target...) on one event. */
export function withProps<E extends Event>(e: E, props: Record<string, unknown>): E {
  for (const [name, value] of Object.entries(props)) {
    Object.defineProperty(e, name, { value, configurable: true });
  }
  return e;
}

export interface KeyProps {
  t: number;
  key?: string;
  code?: string;
  repeat?: boolean;
  ctrlKey?: boolean;
  target?: unknown;
}

export function keyEvent(type: 'keydown' | 'keyup', p: KeyProps): Event {
  const props: Record<string, unknown> = {
    key: p.key ?? ' ',
    code: p.code ?? 'Space',
    repeat: p.repeat ?? false,
    ctrlKey: p.ctrlKey ?? false,
    metaKey: false,
    altKey: false,
    timeStamp: p.t,
  };
  if (p.target !== undefined) props.target = p.target;
  return withProps(new Event(type, { cancelable: true }), props);
}

export interface RecordingSink extends InputSink {
  inputs: EngineInput[];
  statuses: InputStatus[];
}

export function recordingSink(): RecordingSink {
  const inputs: EngineInput[] = [];
  const statuses: InputStatus[] = [];
  return {
    inputs,
    statuses,
    input: (e) => inputs.push(e),
    status: (s) => statuses.push(s),
  };
}

/** A manual requestAnimationFrame: call `frame(t)` to run the queued callbacks. */
export function fakeAnimationFrames() {
  let next = 1;
  const queue = new Map<number, FrameRequestCallback>();
  return {
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      queue.set(next, cb);
      return next++;
    },
    cancelAnimationFrame: (id: number) => {
      queue.delete(id);
    },
    frame(t: number) {
      const due = [...queue.values()];
      queue.clear();
      for (const cb of due) cb(t);
    },
    pending: () => queue.size,
  };
}
