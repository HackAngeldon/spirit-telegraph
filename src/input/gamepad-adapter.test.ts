import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readButton, startGamepadSource, type GamepadLike } from './gamepad-adapter.ts';
import { FakeDocument, fakeAnimationFrames, recordingSink } from './test-fakes.ts';

const pad = (pressed: boolean[], connected = true): GamepadLike => ({
  connected,
  buttons: pressed.map((p) => ({ pressed: p })),
});

describe('readButton', () => {
  it('is pressed if any connected pad presses it', () => {
    expect(readButton([pad([false, false]), pad([false, true])], 1)).toBe('pressed');
    expect(readButton([pad([false, false]), null], 1)).toBe('released');
    expect(readButton([pad([false, true], false)], 1)).toBe('disconnected');
    expect(readButton([pad([true])], 3)).toBe('disconnected');
    expect(readButton([], 0)).toBe('disconnected');
  });
});

describe('gamepad source', () => {
  let pads: (GamepadLike | null)[];
  let raf: ReturnType<typeof fakeAnimationFrames>;
  let doc: FakeDocument;

  beforeEach(() => {
    pads = [pad([false, false])];
    raf = fakeAnimationFrames();
    doc = new FakeDocument();
    vi.stubGlobal('navigator', { getGamepads: () => pads });
    vi.stubGlobal('requestAnimationFrame', raf.requestAnimationFrame);
    vi.stubGlobal('cancelAnimationFrame', raf.cancelAnimationFrame);
    vi.stubGlobal('document', doc);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const setButton = (pressed: boolean) => {
    pads = [pad([false, pressed])];
  };

  it('emits down and up on the frame the button changes (Req 1.4)', () => {
    const sink = recordingSink();
    startGamepadSource({ button: 1, role: 'primary', mode: 'timed', sink });
    raf.frame(16);
    setButton(true);
    raf.frame(33);
    raf.frame(50);
    setButton(false);
    raf.frame(66);
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 33 },
      { kind: 'up', t: 66 },
    ]);
  });

  it('cancels when the pad disconnects mid-press', () => {
    const sink = recordingSink();
    startGamepadSource({ button: 1, role: 'primary', mode: 'timed', sink });
    setButton(true);
    raf.frame(10);
    pads = [];
    raf.frame(20);
    expect(sink.inputs.map((i) => i.kind)).toEqual(['down', 'cancel']);
  });

  it('cancels on hidden and waits for a release before the next press (Req 3.2)', () => {
    const sink = recordingSink();
    startGamepadSource({ button: 1, role: 'primary', mode: 'timed', sink });
    setButton(true);
    raf.frame(10);
    doc.setHidden(true, 20);
    doc.setHidden(false, 500);
    raf.frame(510); // still held: not a new press
    setButton(false);
    raf.frame(520);
    setButton(true);
    raf.frame(530);
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 10 },
      { kind: 'cancel', t: 20 },
      { kind: 'down', t: 530 },
    ]);
  });

  it('maps the secondary button to a dash in two-switch mode', () => {
    const sink = recordingSink();
    startGamepadSource({ button: 1, role: 'secondary', mode: 'two-switch', sink });
    setButton(true);
    raf.frame(10);
    setButton(false);
    raf.frame(20);
    expect(sink.inputs).toEqual([{ kind: 'symbol', symbol: '-', t: 10 }]);
  });

  it('stops polling on stop and cancels a press in progress', () => {
    const sink = recordingSink();
    const source = startGamepadSource({ button: 1, role: 'primary', mode: 'timed', sink });
    setButton(true);
    raf.frame(10);
    source.stop();
    expect(raf.pending()).toBe(0);
    expect(doc.listeners).toBe(0);
    expect(sink.inputs.map((i) => i.kind)).toEqual(['down', 'cancel']);
  });
});
