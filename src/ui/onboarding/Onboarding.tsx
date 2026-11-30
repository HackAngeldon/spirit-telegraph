import { useState } from 'react';
import { controller } from '../../app/controller.ts';
import {
  DEFAULT_CONTROLS,
  FACE_TIMING,
  KEYBOARD_TIMING,
  type EngineEvent,
} from '../../engine/index.ts';
import type { SourceKind } from '../../input/index.ts';
import { unlockAudio } from '../../services/audio.ts';
import { setRoute, updateSettings, useApp } from '../../store/app-store.ts';
import { MorseGlyphs } from '../common.tsx';
import { usePracticeEngine } from '../practice.ts';
import { BrassKey } from '../telegraph/BrassKey.tsx';
import { CalibrationWizard } from './CalibrationWizard.tsx';

type Step = 'welcome' | 'input' | 'calibrate' | 'practice' | 'notice';
const ORDER: Step[] = ['welcome', 'input', 'calibrate', 'practice', 'notice'];

const CHOICES: { source: SourceKind; title: string; text: string }[] = [
  { source: 'keyboard', title: 'Keyboard key', text: 'Space bar, or any key you choose.' },
  { source: 'pointer', title: 'Touch or mouse', text: 'Tap the brass key on screen.' },
  {
    source: 'gamepad',
    title: 'Accessibility switch',
    text: 'A USB or Bluetooth switch (gamepad button).',
  },
  {
    source: 'face',
    title: 'Face gesture',
    text: 'Eyebrows, mouth or a long blink, via the webcam.',
  },
];

function finish() {
  updateSettings({ onboarded: true });
  setRoute('telegraph');
}

/** First run (communicator-app Req 8). A caregiver can skip it and come back from Settings. */
export function Onboarding() {
  const input = useApp((s) => s.settings.input);
  const timing = useApp((s) => s.settings.timing);
  const [step, setStep] = useState<Step>('welcome');
  const go = (s: Step) => setStep(s);

  const choose = (source: SourceKind) => {
    const primary =
      source === 'keyboard'
        ? { source, key: ' ' }
        : source === 'gamepad'
          ? { source, button: 0 }
          : source === 'face'
            ? { source, gesture: 'brow' as const }
            : { source };
    const preset = source === 'face' ? FACE_TIMING : KEYBOARD_TIMING;
    updateSettings({
      input: { ...input, mode: 'timed', primary },
      timing: {
        ...timing,
        dashThresholdMs: preset.dashThresholdMs,
        letterPauseMs: preset.letterPauseMs,
      },
    });
    controller().resetEngine();
  };

  return (
    <div className="onboarding stack">
      <ol className="steps" aria-label={`Step ${ORDER.indexOf(step) + 1} of ${ORDER.length}`}>
        {ORDER.map((s, i) => (
          <li key={s} data-done={i <= ORDER.indexOf(step)} />
        ))}
      </ol>

      {step === 'welcome' && (
        <section className="panel stack">
          <h2>Give the living a voice</h2>
          <p>
            Spirit Telegraph turns one small movement into Morse code, suggests the words you mean,
            and speaks them aloud. It works in this browser, offline, and your camera never leaves
            this device.
          </p>
          <p>This setup takes about two minutes. A caregiver can do it with you.</p>
          <div className="field-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                unlockAudio();
                go('input');
              }}
            >
              Begin
            </button>
            <button type="button" className="btn btn-ghost" onClick={finish}>
              Skip setup
            </button>
          </div>
        </section>
      )}

      {step === 'input' && (
        <section className="panel stack">
          <h2>What will you use as your switch?</h2>
          <div className="choice-grid">
            {CHOICES.map((c) => (
              <button
                key={c.source}
                type="button"
                className="choice"
                aria-pressed={input.primary.source === c.source}
                onClick={() => choose(c.source)}
              >
                <strong>{c.title}</strong>
                <span className="hint">{c.text}</span>
              </button>
            ))}
          </div>
          <p className="hint">
            The on-screen key always works too. You can change all of this later in Settings.
          </p>
          <div className="field-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => go(input.primary.source === 'face' ? 'calibrate' : 'practice')}
            >
              Continue
            </button>
          </div>
        </section>
      )}

      {step === 'calibrate' && (
        <section className="panel">
          <CalibrationWizard embedded onDone={() => go('practice')} />
        </section>
      )}

      {step === 'practice' && <Practice onDone={() => go('notice')} />}

      {step === 'notice' && (
        <section className="panel stack">
          <h2>One important thing</h2>
          <p className="notice">
            Spirit Telegraph is <strong>not a medical device</strong>. SOS raises a loud alarm on
            this device, but it does not replace a nurse-call button or emergency services.
          </p>
          <p>
            To pause input (to rest or watch TV), hold your switch for 3 seconds. Hold again to
            resume. SOS still works while paused.
          </p>
          <div className="field-row">
            <button type="button" className="btn btn-primary" onClick={finish}>
              Start talking
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

function Practice({ onDone }: { onDone: () => void }) {
  const [stage, setStage] = useState<'e' | 'sos' | 'done'>('e');
  const [feedback, setFeedback] = useState<string | null>(null);
  const onCommit = (e: EngineEvent) => {
    if (stage === 'e') {
      if (e.type === 'char' && e.char === 'E') {
        setFeedback('That’s an E. Nicely done.');
        setStage('sos');
      } else
        setFeedback(
          `That came out as ${e.type === 'char' ? e.char : e.type === 'control' ? e.control : 'not a letter'}. Try one short press.`,
        );
    } else if (stage === 'sos') {
      if (e.type === 'control' && e.control === 'SOS') {
        setFeedback('SOS received. (Practice only: no alarm.)');
        setStage('done');
      } else setFeedback('Not quite. SOS is three short, three long, three short.');
    }
  };
  const tape = usePracticeEngine(onCommit);

  return (
    <section className="panel stack" aria-live="polite">
      <h2>Practice</h2>
      {stage === 'e' && (
        <p>
          Send the letter <strong>E</strong>: one short press <MorseGlyphs code="." />, then wait.
        </p>
      )}
      {stage === 'sos' && (
        <p>
          Now send <strong>SOS</strong> <MorseGlyphs code={DEFAULT_CONTROLS.SOS} />. In real use
          this calls for help. Here it&rsquo;s just practice.
        </p>
      )}
      {stage === 'done' && <p>You&rsquo;re ready.</p>}
      <div className="tape" aria-label="Your keying">
        <span className="tape-symbols">
          {tape.map((s, i) => (
            <span
              key={i}
              className={`glyph ${s === '.' ? 'glyph-dot' : 'glyph-dash'}`}
              style={{ fontSize: '2rem' }}
            />
          ))}
          {tape.length === 0 && <span style={{ color: 'var(--ink-soft)' }}>Waiting…</span>}
        </span>
      </div>
      {feedback && <p className={stage === 'e' ? 'feedback-bad' : 'feedback-ok'}>{feedback}</p>}
      <BrassKey role="primary" label="Telegraph key" small />
      <div className="field-row">
        <button
          type="button"
          className={stage === 'done' ? 'btn btn-primary' : 'btn btn-ghost'}
          onClick={onDone}
        >
          {stage === 'done' ? 'Continue' : 'Skip practice'}
        </button>
      </div>
    </section>
  );
}
