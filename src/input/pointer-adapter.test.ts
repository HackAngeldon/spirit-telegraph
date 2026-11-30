import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPointerSwitch } from './pointer-adapter.ts';
import { FakeDocument, recordingSink } from './test-fakes.ts';
import type { SwitchProfile, SwitchRole } from './types.ts';

let doc: FakeDocument;

beforeEach(() => {
  doc = new FakeDocument();
  vi.stubGlobal('document', doc);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(role: SwitchRole = 'primary', mode: SwitchProfile['mode'] = 'timed') {
  const sink = recordingSink();
  const sw = createPointerSwitch({ role, mode, sink });
  const key = { setPointerCapture: vi.fn() };
  const down = (t: number, pointerId = 1) =>
    sw.onPointerDown({ timeStamp: t, pointerId, currentTarget: key as unknown as EventTarget });
  return { sink, sw, key, down };
}

describe('pointer switch', () => {
  it('emits down and up for a press of the brass key (Req 1.3)', () => {
    const { sink, sw, key, down } = setup();
    down(100);
    sw.onPointerUp({ timeStamp: 260, pointerId: 1 });
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 100 },
      { kind: 'up', t: 260 },
    ]);
    expect(key.setPointerCapture).toHaveBeenCalledWith(1);
  });

  it('ignores a second finger and an up from another pointer', () => {
    const { sink, sw, down } = setup();
    down(10, 1);
    down(50, 2);
    sw.onPointerUp({ timeStamp: 80, pointerId: 2 });
    sw.onPointerUp({ timeStamp: 120, pointerId: 1 });
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 10 },
      { kind: 'up', t: 120 },
    ]);
  });

  it('turns pointercancel into cancel', () => {
    const { sink, sw, down } = setup();
    down(10);
    sw.onPointerCancel({ timeStamp: 40, pointerId: 1 });
    sw.onPointerUp({ timeStamp: 90, pointerId: 1 });
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 10 },
      { kind: 'cancel', t: 40 },
    ]);
  });

  it('cancels when the page becomes hidden mid-press, and only watches while pressed (Req 3.2)', () => {
    const { sink, sw, down } = setup();
    expect(doc.listeners).toBe(0);
    down(10);
    expect(doc.listeners).toBe(1);
    doc.setHidden(true, 70);
    expect(doc.listeners).toBe(0);
    sw.onPointerUp({ timeStamp: 90, pointerId: 1 });
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 10 },
      { kind: 'cancel', t: 70 },
    ]);
  });

  it('cancels on stop and still works afterwards (as React StrictMode reuses it)', () => {
    const { sink, sw, down } = setup();
    down(10);
    sw.stop();
    expect(doc.listeners).toBe(0);
    down(500);
    sw.onPointerUp({ timeStamp: 600, pointerId: 1 });
    sw.stop(); // not down: nothing
    expect(sink.inputs.map((i) => i.kind)).toEqual(['down', 'cancel', 'down', 'up']);
  });

  it('still presses if pointer capture fails', () => {
    const sink = recordingSink();
    const sw = createPointerSwitch({ role: 'primary', mode: 'timed', sink });
    const key = {
      setPointerCapture: () => {
        throw new Error('InvalidPointerId');
      },
    };
    sw.onPointerDown({ timeStamp: 5, pointerId: 3, currentTarget: key as unknown as EventTarget });
    sw.onPointerDown({ timeStamp: 6, pointerId: 4, currentTarget: null });
    expect(sink.inputs).toEqual([{ kind: 'down', t: 5 }]);
  });

  it('sends a dot or a dash on press in two-switch mode, and nothing on release (Req 1.5)', () => {
    const dot = setup('primary', 'two-switch');
    const dash = setup('secondary', 'two-switch');
    dot.down(10);
    dot.sw.onPointerUp({ timeStamp: 50, pointerId: 1 });
    dash.down(100);
    doc.setHidden(true, 150); // nothing in progress in the engine: no cancel
    expect(dot.sink.inputs).toEqual([{ kind: 'symbol', symbol: '.', t: 10 }]);
    expect(dash.sink.inputs).toEqual([{ kind: 'symbol', symbol: '-', t: 100 }]);
  });
});
