import { useEffect, useRef, useState } from 'react';
import { controller } from '../../app/controller.ts';
import {
  DEFAULT_GESTURE_THRESHOLDS,
  thresholdsFromSamples,
  timingFromPresses,
  type Gesture,
} from '../../input/index.ts';
import { updateSettings, useApp } from '../../store/app-store.ts';
import { BrassKey } from '../telegraph/BrassKey.tsx';
import { CameraPreview, GestureMeters } from './Camera.tsx';
import { useGestureScores } from './use-gesture-scores.ts';

type Step = 'choose' | 'rest' | 'gestures' | 'not-distinct' | 'timing' | 'done';

const REST_MS = 5000;
const GESTURE_COUNT = 5;
const GESTURE_WINDOW_MS = 2500;
const GESTURE_GAP_MS = 1200;
const PRESSES_EACH = 5;

const GESTURES: { id: Gesture; label: string; how: string }[] = [
  { id: 'brow', label: 'Eyebrow raise', how: 'Raise your eyebrows, then relax.' },
  { id: 'mouth', label: 'Open mouth', how: 'Open your mouth, then close it.' },
  { id: 'blink', label: 'Long blink', how: 'Close both eyes for a moment, then open them.' },
];

/** Switch-input Req 4: measure rest vs. deliberate gestures, then the person's dot/dash rhythm. */
export function CalibrationWizard({
  onDone,
  embedded = false,
}: {
  onDone: () => void;
  embedded?: boolean;
}) {
  const input = useApp((s) => s.settings.input);
  const usesFace = input.primary.source === 'face';
  const [step, setStep] = useState<Step>(usesFace ? 'choose' : 'timing');
  const [gesture, setGesture] = useState<Gesture>(input.primary.gesture ?? 'brow');
  const [countdown, setCountdown] = useState(0);
  const [prompt, setPrompt] = useState<string>('');
  const [presses, setPresses] = useState<{ short: number[]; long: number[] }>({
    short: [],
    long: [],
  });
  const [result, setResult] = useState<string>('');
  const { scores, faceFound } = useGestureScores();
  const samples = useRef<number[]>([]);

  // While choosing, make sure the face source is running with the chosen gesture.
  useEffect(() => {
    if (!usesFace) return;
    if (input.primary.gesture !== gesture)
      updateSettings({ input: { ...input, primary: { ...input.primary, gesture } } });
  }, [gesture, usesFace]); // eslint-disable-line react-hooks/exhaustive-deps

  // Collect scores for the chosen gesture while measuring.
  useEffect(() => {
    if (step !== 'rest' && step !== 'gestures') return;
    return controller().onScores((s, found) => {
      if (found) samples.current.push(s[gesture]);
    });
  }, [step, gesture]);

  const runRest = () => {
    samples.current = [];
    setCountdown(REST_MS / 1000);
    setStep('rest');
  };

  // Rest phase: count down, then move on to the gestures with the samples collected.
  const runGesturesRef = useRef<(rest: number[]) => Promise<void>>(async () => {});
  useEffect(() => {
    if (step !== 'rest') return;
    let left = REST_MS;
    const id = window.setInterval(() => {
      left -= 100;
      setCountdown(Math.ceil(Math.max(0, left) / 1000));
      if (left <= 0) {
        window.clearInterval(id);
        void runGesturesRef.current(samples.current);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [step]);

  const runGestures = async (rest: number[]) => {
    setStep('gestures');
    const peaks: number[] = [];
    const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
    for (let i = 0; i < GESTURE_COUNT; i++) {
      setPrompt(`Get ready… (${i + 1} of ${GESTURE_COUNT})`);
      await wait(GESTURE_GAP_MS);
      samples.current = [];
      setPrompt(`Now! ${GESTURES.find((g) => g.id === gesture)?.how ?? ''}`);
      await wait(GESTURE_WINDOW_MS);
      peaks.push(samples.current.length ? Math.max(...samples.current) : 0);
    }
    const thresholds = thresholdsFromSamples(rest, peaks);
    if (!thresholds.ok) {
      setStep('not-distinct');
      return;
    }
    const current = useApp.getState().settings.input;
    updateSettings({
      input: {
        ...current,
        face: {
          ...current.face,
          [gesture]: {
            on: thresholds.on,
            off: thresholds.off,
            minHoldMs: DEFAULT_GESTURE_THRESHOLDS[gesture].minHoldMs,
          },
        },
      },
    });
    setResult(
      `Gesture set: on at ${Math.round(thresholds.on * 100)}, off at ${Math.round(thresholds.off * 100)}.`,
    );
    setStep('timing');
  };
  useEffect(() => {
    runGesturesRef.current = runGestures;
  });

  // Timing: capture raw press durations from whatever switch is in use, and finish on the 10th.
  const pressesRef = useRef<{ short: number[]; long: number[] }>({ short: [], long: [] });
  const startOver = () => {
    pressesRef.current = { short: [], long: [] };
    setPresses(pressesRef.current);
  };
  useEffect(() => {
    if (step !== 'timing') return;
    let downAt: number | null = null;
    controller().setConsumer((e) => {
      if (e.kind === 'down') downAt = e.t;
      if (e.kind === 'cancel') downAt = null;
      if (e.kind !== 'up' || downAt === null) return;
      const d = e.t - downAt;
      downAt = null;
      if (d < 40 || d > 4000) return;
      const p = pressesRef.current;
      const next =
        p.short.length < PRESSES_EACH
          ? { ...p, short: [...p.short, d] }
          : { ...p, long: [...p.long, d] };
      pressesRef.current = next;
      setPresses(next);
      if (next.long.length < PRESSES_EACH) return;
      const current = useApp.getState().settings.timing;
      const t = timingFromPresses(next.short, next.long, {
        dash: current.dashThresholdBounds,
        letter: current.letterPauseBounds,
      });
      updateSettings({
        timing: {
          ...current,
          dashThresholdMs: Math.round(t.dashThresholdMs),
          letterPauseMs: Math.round(t.letterPauseMs),
        },
      });
      controller().resetEngine();
      setResult((r) =>
        `${r} Dashes start at ${Math.round(t.dashThresholdMs)} ms; letters end after ${Math.round(t.letterPauseMs)} ms.`.trim(),
      );
      setStep('done');
    });
    return () => controller().setConsumer(null);
  }, [step]);

  const Wrapper = embedded ? 'div' : 'section';

  return (
    <Wrapper className={embedded ? 'stack' : 'panel stack'} aria-labelledby="calibrate-title">
      <h2 id="calibrate-title">Calibrate</h2>

      {usesFace && step !== 'timing' && step !== 'done' && (
        <div className="two-col">
          <CameraPreview />
          <div>
            {!faceFound && (
              <p className="banner">
                I can&rsquo;t see a face yet. Sit facing the camera in good light.
              </p>
            )}
            <GestureMeters scores={scores} highlight={gesture} />
          </div>
        </div>
      )}

      {step === 'choose' && (
        <>
          <p>
            Choose the movement that is easiest and most reliable. Watch its meter jump when you do
            it.
          </p>
          <div className="choice-grid">
            {GESTURES.map((g) => (
              <button
                key={g.id}
                type="button"
                className="choice"
                aria-pressed={gesture === g.id}
                onClick={() => setGesture(g.id)}
              >
                <strong>{g.label}</strong>
                <span className="hint">{g.how}</span>
              </button>
            ))}
          </div>
          <div className="field-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={runRest}
              disabled={!faceFound}
            >
              Start measuring
            </button>
          </div>
        </>
      )}

      {step === 'rest' && (
        <div role="status">
          <p>Stay relaxed and still. Don&rsquo;t do the gesture.</p>
          <p className="big-count">{countdown}</p>
        </div>
      )}

      {step === 'gestures' && (
        <p className="big-count" role="status" style={{ fontSize: '2rem' }}>
          {prompt}
        </p>
      )}

      {step === 'not-distinct' && (
        <div className="notice" role="alert">
          <p>
            That gesture wasn&rsquo;t different enough from resting. Try a different gesture, or
            exaggerate it a little.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => setStep('choose')}>
            Choose again
          </button>
        </div>
      )}

      {step === 'timing' && (
        <>
          {result && <p role="status">{result}</p>}
          <p>
            Now your rhythm. Make <strong>{PRESSES_EACH} short</strong> presses, then{' '}
            <strong>{PRESSES_EACH} long</strong> presses, with your usual switch
            {usesFace ? ' (your gesture)' : ' or the key below'}.
          </p>
          <p className="big-count" role="status" style={{ fontSize: '2rem' }}>
            {presses.short.length < PRESSES_EACH
              ? `Short: ${presses.short.length} of ${PRESSES_EACH}`
              : `Long: ${presses.long.length} of ${PRESSES_EACH}`}
          </p>
          {!usesFace && <BrassKey role="primary" label="Telegraph key" small />}
          <div className="field-row">
            <button type="button" className="btn" onClick={startOver}>
              Start over
            </button>
            <button type="button" className="btn btn-ghost" onClick={onDone}>
              Skip
            </button>
          </div>
        </>
      )}

      {step === 'done' && (
        <>
          <p role="status">{result}</p>
          <p className="hint">Adaptive timing will keep adjusting as you go.</p>
          <div className="field-row">
            <button type="button" className="btn btn-primary" onClick={onDone}>
              Finish
            </button>
          </div>
        </>
      )}
    </Wrapper>
  );
}
