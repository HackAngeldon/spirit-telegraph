// Gamepad switch (switch-input task 2.3). Many accessibility switch interfaces present as a gamepad.
// Polls navigator.getGamepads() every animation frame and diffs one button (Req 1.4).
import { globalDocument, watchHidden } from './browser.ts';
import { createSwitchEmitter } from './switch-emitter.ts';
import type { InputSink, InputSource, SwitchProfile, SwitchRole } from './types.ts';

export interface GamepadSourceOptions {
  /** Standard gamepad button index. */
  button: number;
  role: SwitchRole;
  mode: SwitchProfile['mode'];
  sink: InputSink;
}

/** The parts of a Gamepad the adapter reads. */
export interface GamepadLike {
  readonly connected: boolean;
  readonly buttons: readonly { readonly pressed: boolean }[];
}

export type ButtonState = 'pressed' | 'released' | 'disconnected';

/** Pure: the button is pressed if it is pressed on any connected pad that has it. */
export function readButton(pads: readonly (GamepadLike | null)[], button: number): ButtonState {
  let found = false;
  for (const pad of pads) {
    if (pad === null || !pad.connected) continue;
    const b = pad.buttons[button];
    if (b === undefined) continue;
    if (b.pressed) return 'pressed';
    found = true;
  }
  return found ? 'released' : 'disconnected';
}

export function startGamepadSource(opts: GamepadSourceOptions): InputSource {
  const sw = createSwitchEmitter(opts.mode, opts.role, (e) => opts.sink.input(e));
  const nav: Navigator | undefined = typeof navigator === 'undefined' ? undefined : navigator;
  if (nav === undefined || typeof nav.getGamepads !== 'function') return { stop() {} };

  // After a cancel, wait for the button to be let go before the next press counts.
  let needRelease = false;
  let frame: number | null = null;
  let stopped = false;

  const poll = (t: number) => {
    if (stopped) return;
    const state = readButton(nav.getGamepads(), opts.button);
    if (state === 'disconnected') {
      // Unplugged mid-press: that is not a deliberate release.
      sw.cancel(t);
      needRelease = false;
    } else if (state === 'released') {
      needRelease = false;
      sw.release(t);
    } else if (!needRelease) {
      sw.press(t);
    }
    // A sink may stop this source while handling the input above.
    if (!stopped) frame = requestAnimationFrame(poll);
  };
  frame = requestAnimationFrame(poll);

  const unwatch = watchHidden(globalDocument(), (t) => {
    if (!sw.isDown()) return;
    sw.cancel(t); // Req 3.2
    needRelease = true;
  });

  return {
    stop() {
      stopped = true;
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      unwatch();
      sw.cancel(performance.now());
    },
  };
}
