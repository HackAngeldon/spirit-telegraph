import { useEffect, useState } from 'react';
import { controller } from '../../app/controller.ts';
import type { Gesture } from '../../input/index.ts';

interface Scores {
  readonly scores: Record<Gesture, number>;
  readonly faceFound: boolean;
}

const INITIAL: Scores = { scores: { brow: 0, blink: 0, mouth: 0 }, faceFound: false };

/** Live 0–1 scores for each gesture, plus whether a face is visible (at most once per frame). */
export function useGestureScores(): Scores {
  const [state, setState] = useState<Scores>(INITIAL);
  useEffect(() => {
    let frame = 0;
    let latest = INITIAL;
    const off = controller().onScores((scores, faceFound) => {
      latest = { scores, faceFound };
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          setState(latest);
        });
      }
    });
    return () => {
      off();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return state;
}
