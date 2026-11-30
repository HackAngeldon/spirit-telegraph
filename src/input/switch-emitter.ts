// One physical switch: tracks whether it is down and turns press/release/cancel into engine inputs.
// Pure: no DOM, clocks or timers. Every adapter goes through this, so strict alternation (Req 3.4)
// and the two-switch mapping (Req 1.5) live in one place.
import type { EngineInput } from '../engine/index.ts';
import type { SwitchProfile, SwitchRole } from './types.ts';

export interface SwitchEmitter {
  isDown(): boolean;
  /** Starts a press. Ignored if the switch is already down. */
  press(t: number): void;
  /** Ends a press. Ignored if the switch is not down. */
  release(t: number): void;
  /** Abandons a press (page hidden, face lost, pointer cancelled). Ignored if not down. */
  cancel(t: number): void;
}

/** What a press start sends: `down` in timed mode, the role's symbol in two-switch mode. */
export function pressInput(mode: SwitchProfile['mode'], role: SwitchRole, t: number): EngineInput {
  if (mode === 'timed') return { kind: 'down', t };
  return { kind: 'symbol', symbol: role === 'primary' ? '.' : '-', t };
}

export function createSwitchEmitter(
  mode: SwitchProfile['mode'],
  role: SwitchRole,
  emit: (e: EngineInput) => void,
): SwitchEmitter {
  let down = false;
  return {
    isDown: () => down,
    press(t) {
      if (down) return;
      down = true;
      emit(pressInput(mode, role, t));
    },
    release(t) {
      if (!down) return;
      down = false;
      // Two-switch mode: the symbol went out on press start; the release says nothing.
      if (mode === 'timed') emit({ kind: 'up', t });
    },
    cancel(t) {
      if (!down) return;
      down = false;
      // Two-switch mode: nothing is in progress in the engine, so there is nothing to cancel.
      if (mode === 'timed') emit({ kind: 'cancel', t });
    },
  };
}

/** Wraps an emit function so timestamps never go backwards (the engine drops inputs from the past). */
export function monotonic(emit: (e: EngineInput) => void): (e: EngineInput) => void {
  let lastT = Number.NEGATIVE_INFINITY;
  return (e) => {
    if (e.t >= lastT) {
      lastT = e.t;
      emit(e);
    } else {
      emit({ ...e, t: lastT });
    }
  };
}
