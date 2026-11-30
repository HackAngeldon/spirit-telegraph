import { describe, expect, it } from 'vitest';
import { keyMatches, startKeyboardSource } from './keyboard-adapter.ts';
import { FakeWindow, keyEvent, recordingSink } from './test-fakes.ts';
import type { SwitchProfile, SwitchRole } from './types.ts';

function setup(opts: { key?: string; role?: SwitchRole; mode?: SwitchProfile['mode'] } = {}) {
  const win = new FakeWindow();
  const sink = recordingSink();
  const source = startKeyboardSource({
    key: opts.key ?? ' ',
    role: opts.role ?? 'primary',
    mode: opts.mode ?? 'timed',
    sink,
    target: win as unknown as Window,
  });
  const press = (type: 'keydown' | 'keyup', t: number, extra: Record<string, unknown> = {}) => {
    const e = keyEvent(type, { t, ...extra });
    win.dispatchEvent(e);
    return e;
  };
  return { win, sink, source, press };
}

describe('keyboard source', () => {
  it('emits down and up with the event timestamps (Req 1.1)', () => {
    const { sink, press } = setup();
    press('keydown', 1000);
    press('keyup', 1180);
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 1000 },
      { kind: 'up', t: 1180 },
    ]);
  });

  it('ignores auto-repeat while the key is held (Req 1.2)', () => {
    const { sink, press } = setup();
    press('keydown', 10);
    press('keydown', 500, { repeat: true });
    press('keydown', 533, { repeat: true });
    press('keyup', 900);
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 10 },
      { kind: 'up', t: 900 },
    ]);
  });

  it('ignores a second keydown without repeat set while already down', () => {
    const { sink, press } = setup();
    press('keydown', 10);
    press('keydown', 10);
    press('keyup', 100);
    press('keyup', 110);
    expect(sink.inputs.map((i) => i.kind)).toEqual(['down', 'up']);
  });

  it('ignores other keys and leaves their default action alone', () => {
    const { sink, press } = setup();
    const e = press('keydown', 10, { key: 'a', code: 'KeyA' });
    press('keyup', 50, { key: 'a', code: 'KeyA' });
    expect(sink.inputs).toEqual([]);
    expect(e.defaultPrevented).toBe(false);
  });

  it('prevents the default action of the switch key, so the page does not scroll', () => {
    const { press } = setup();
    expect(press('keydown', 10).defaultPrevented).toBe(true);
    expect(press('keyup', 50).defaultPrevented).toBe(true);
  });

  it('matches a binding by code as well as key', () => {
    const { sink, press } = setup({ key: 'Space' });
    press('keydown', 10);
    press('keyup', 70);
    expect(sink.inputs.map((i) => i.kind)).toEqual(['down', 'up']);
  });

  it('ignores typing in a text field and shortcuts with Ctrl', () => {
    const { sink, press } = setup();
    press('keydown', 10, { target: { tagName: 'INPUT', type: 'text' } });
    press('keyup', 50, { target: { tagName: 'INPUT', type: 'text' } });
    press('keydown', 100, { ctrlKey: true });
    press('keyup', 150);
    expect(sink.inputs).toEqual([]);
  });

  it('cancels a press when the page becomes hidden (Req 3.2)', () => {
    const { win, sink, press } = setup();
    press('keydown', 10);
    win.document.setHidden(true, 300);
    press('keyup', 400); // already cancelled: nothing more
    win.document.setHidden(false, 500);
    press('keydown', 600, { repeat: true }); // still held after coming back: auto-repeat only
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 10 },
      { kind: 'cancel', t: 300 },
    ]);
  });

  it('does nothing when the page is hidden with no key down', () => {
    const { win, sink } = setup();
    win.document.setHidden(true, 300);
    expect(sink.inputs).toEqual([]);
  });

  it('cancels a press when the window loses focus', () => {
    const { win, sink, press } = setup();
    press('keydown', 10);
    win.dispatchEvent(new Event('blur'));
    expect(sink.inputs.map((i) => i.kind)).toEqual(['down', 'cancel']);
  });

  it('maps the primary key to a dot and the secondary key to a dash in two-switch mode (Req 1.5)', () => {
    const win = new FakeWindow();
    const sink = recordingSink();
    const target = win as unknown as Window;
    startKeyboardSource({ key: 'j', role: 'primary', mode: 'two-switch', sink, target });
    startKeyboardSource({ key: 'k', role: 'secondary', mode: 'two-switch', sink, target });
    const send = (type: 'keydown' | 'keyup', key: string, t: number) =>
      win.dispatchEvent(keyEvent(type, { t, key, code: `Key${key.toUpperCase()}` }));
    send('keydown', 'j', 10);
    send('keyup', 'j', 80);
    send('keydown', 'k', 200);
    send('keydown', 'k', 700); // held: ignored
    send('keyup', 'k', 900);
    send('keydown', 'J', 1000); // Shift or Caps Lock still counts
    send('keyup', 'J', 1050);
    expect(sink.inputs).toEqual([
      { kind: 'symbol', symbol: '.', t: 10 },
      { kind: 'symbol', symbol: '-', t: 200 },
      { kind: 'symbol', symbol: '.', t: 1000 },
    ]);
  });

  it('emits nothing on hidden in two-switch mode, since the symbol has already gone', () => {
    const { win, sink, press } = setup({ mode: 'two-switch' });
    press('keydown', 10);
    win.document.setHidden(true, 100);
    expect(sink.inputs).toEqual([{ kind: 'symbol', symbol: '.', t: 10 }]);
  });

  it('stops listening on stop, cancelling a press in progress', () => {
    const { win, sink, source, press } = setup();
    press('keydown', 10);
    source.stop();
    press('keyup', 100);
    press('keydown', 200);
    expect(sink.inputs.map((i) => i.kind)).toEqual(['down', 'cancel']);
    expect(win.document.listeners).toBe(0);
  });
});

describe('keyMatches', () => {
  it('compares key, code and letter case', () => {
    expect(keyMatches({ key: ' ', code: 'Space' }, ' ')).toBe(true);
    expect(keyMatches({ key: ' ', code: 'Space' }, 'Space')).toBe(true);
    expect(keyMatches({ key: 'A', code: 'KeyA' }, 'a')).toBe(true);
    expect(keyMatches({ key: 'Enter', code: 'Enter' }, 'e')).toBe(false);
    expect(keyMatches({ key: 'b', code: 'KeyB' }, 'a')).toBe(false);
  });
});
