import { useEffect, useRef, useState } from 'react';
import { controller } from '../app/controller.ts';
import {
  initialEngineState,
  stepEngine,
  type EngineEvent,
  type MorseSymbol,
} from '../engine/index.ts';
import { useApp } from '../store/app-store.ts';

/**
 * Takes over the switch while mounted and runs a private engine (trainer, onboarding practice).
 * Calls `onCommit` for every committed char, control or unknown sequence. Returns the tape.
 */
export function usePracticeEngine(onCommit: (event: EngineEvent) => void): readonly MorseSymbol[] {
  const timing = useApp((s) => s.settings.timing);
  const engine = useRef(initialEngineState(timing));
  const callback = useRef(onCommit);
  useEffect(() => {
    callback.current = onCommit;
  });
  const [tape, setTape] = useState<readonly MorseSymbol[]>([]);

  useEffect(() => {
    engine.current = initialEngineState(timing);
    controller().setConsumer((input) => {
      const result = stepEngine(engine.current, input, timing);
      engine.current = result.state;
      setTape((prev) => (prev === result.state.pending ? prev : result.state.pending));
      for (const e of result.events) {
        if (e.type === 'char' || e.type === 'control' || e.type === 'unknown') callback.current(e);
      }
    });
    return () => controller().setConsumer(null);
  }, [timing]);

  return tape;
}
