import { useCallback, useMemo, useState } from 'react';
import { CHAR_CODES, type EngineEvent } from '../../engine/index.ts';
import { playCode } from '../../services/audio.ts';
import { updateSettings, useApp } from '../../store/app-store.ts';
import { MorseGlyphs } from '../common.tsx';
import { usePracticeEngine } from '../practice.ts';
import { BrassKey } from '../telegraph/BrassKey.tsx';
import { LESSONS, PASS, pickTarget as pick, WINDOW } from './lessons.ts';

const EMPTY: readonly string[] = [];

export function Trainer() {
  const level = useApp((s) => s.settings.trainer.level);
  const controls = useApp((s) => s.settings.timing.controls);
  const [lesson, setLessonIndex] = useState(() => Math.min(level, LESSONS.length - 1));
  const items = LESSONS[lesson] ?? EMPTY;
  const [target, setTarget] = useState(() => pick(items));
  const [results, setResults] = useState<boolean[]>([]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const codeFor = useCallback(
    (t: string) => (t in controls ? controls[t as keyof typeof controls] : (CHAR_CODES[t] ?? '')),
    [controls],
  );

  const play = useCallback((t: string) => playCode(codeFor(t)), [codeFor]);

  // A new lesson starts fresh.
  const setLesson = (index: number) => {
    setLessonIndex(index);
    setTarget(pick(LESSONS[index] ?? EMPTY));
    setResults([]);
    setFeedback(null);
  };

  const onCommit = (e: EngineEvent) => {
    const got = e.type === 'char' ? e.char : e.type === 'control' ? e.control : 'not a letter';
    const ok = got === target;
    const updated = [...results, ok].slice(-WINDOW);
    setResults(updated);
    setFeedback(
      ok
        ? { ok, text: `Correct: ${target}` }
        : { ok, text: `That was ${got}. Try ${target} again.` },
    );
    const accuracy = updated.filter(Boolean).length / updated.length;
    if (
      updated.length >= WINDOW &&
      accuracy >= PASS &&
      lesson === level &&
      level < LESSONS.length - 1
    ) {
      updateSettings({ trainer: { level: level + 1 } });
    }
    if (ok) {
      const next = pick(items, target);
      setTarget(next);
      window.setTimeout(() => play(next), 400);
    }
  };

  const tape = usePracticeEngine(onCommit);
  const accuracy = results.length
    ? Math.round((results.filter(Boolean).length / results.length) * 100)
    : null;
  const code = useMemo(() => codeFor(target), [codeFor, target]);

  return (
    <div className="stack">
      <section className="panel" aria-labelledby="trainer-title">
        <div className="panel-title">
          <h2 id="trainer-title">Morse trainer</h2>
          <span className="hint">90% over your last 20 tries unlocks the next lesson</span>
        </div>
        <ul className="lessons" aria-label="Lessons">
          {LESSONS.map((l, i) => (
            <li key={l.join()}>
              <button
                type="button"
                className="btn btn-small"
                aria-current={i === lesson}
                disabled={i > level}
                onClick={() => setLesson(i)}
              >
                {i + 1}. {l.join(' ')}
                {i > level && <span className="visually-hidden"> (locked)</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <div className="two-col">
        <section className="panel trainer-prompt" aria-live="polite">
          <span className="hint">Send this</span>
          <span className="trainer-target">{target}</span>
          <span className="trainer-glyphs">
            <MorseGlyphs code={code} />
          </span>
          <button type="button" className="btn" onClick={() => play(target)}>
            Play the sound
          </button>
          <div
            className="tape"
            style={{ width: '100%', justifyContent: 'center' }}
            aria-label="Your keying"
          >
            <span className="tape-symbols">
              {tape.map((s, i) => (
                <span
                  key={i}
                  className={`glyph ${s === '.' ? 'glyph-dot' : 'glyph-dash'}`}
                  style={{ fontSize: '2rem' }}
                />
              ))}
              {tape.length === 0 && <span style={{ color: 'var(--ink-soft)' }}>Key it in…</span>}
            </span>
          </div>
          {feedback && (
            <p className={feedback.ok ? 'feedback-ok' : 'feedback-bad'}>{feedback.text}</p>
          )}
          <p className="hint">
            Accuracy:{' '}
            {accuracy === null
              ? 'no tries yet'
              : `${accuracy}% over ${results.length} ${results.length === 1 ? 'try' : 'tries'}`}
          </p>
        </section>

        <section className="panel key-area" aria-label="Telegraph key">
          <BrassKey role="primary" label="Telegraph key" />
          <p className="key-hint">
            Use the key or your usual switch. Short for a dot, long for a dash.
          </p>
        </section>
      </div>
    </div>
  );
}
