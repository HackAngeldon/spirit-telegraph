// Keyboard switch (switch-input task 2.1). Many accessibility switches present as a key press.
import { eventTime, isEditableTarget, watchHidden } from './browser.ts';
import { createSwitchEmitter } from './switch-emitter.ts';
import type { InputSink, InputSource, SwitchProfile, SwitchRole } from './types.ts';

export interface KeyboardSourceOptions {
  /** A `KeyboardEvent.key` (such as ' ') or `KeyboardEvent.code` (such as 'Space'). */
  key: string;
  role: SwitchRole;
  mode: SwitchProfile['mode'];
  sink: InputSink;
  /** Defaults to the global window. */
  target?: Window;
}

/** True if the event is the configured key, matched by `key` or `code`, ignoring letter case. */
export function keyMatches(e: { key: string; code: string }, key: string): boolean {
  if (e.key === key || e.code === key) return true;
  return key.length === 1 && e.key.length === 1 && e.key.toLowerCase() === key.toLowerCase();
}

export function startKeyboardSource(opts: KeyboardSourceOptions): InputSource {
  const target = opts.target ?? (typeof window === 'undefined' ? undefined : window);
  if (target === undefined) throw new Error('startKeyboardSource needs a window');
  const sw = createSwitchEmitter(opts.mode, opts.role, (e) => opts.sink.input(e));

  const onKeyDown = (e: KeyboardEvent) => {
    if (!keyMatches(e, opts.key) || isEditableTarget(e.target)) return;
    // Leave browser shortcuts such as Ctrl+Enter alone.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // The key is the switch: don't scroll the page or click a focused button.
    e.preventDefault();
    if (e.repeat) return; // Req 1.2
    sw.press(eventTime(e.timeStamp)); // Req 1.1, 5.2
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (!keyMatches(e, opts.key) || !sw.isDown()) return;
    e.preventDefault();
    sw.release(eventTime(e.timeStamp));
  };
  // Keyup never arrives if the window loses focus mid-press, so treat that like a hidden page.
  const onBlur = (e: Event) => {
    if (e.target === target) sw.cancel(eventTime(e.timeStamp));
  };

  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  target.addEventListener('blur', onBlur);
  const unwatch = watchHidden(target.document, (t) => sw.cancel(t)); // Req 3.2

  return {
    stop() {
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
      target.removeEventListener('blur', onBlur);
      unwatch();
      sw.cancel(performance.now());
    },
  };
}
