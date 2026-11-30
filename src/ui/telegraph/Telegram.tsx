import { controller } from '../../app/controller.ts';
import {
  currentPartialWord,
  DEFAULT_CONTROLS,
  decodeSequence,
  controlForCode,
} from '../../engine/index.ts';
import { useApp } from '../../store/app-store.ts';
import { MorseGlyphs } from '../common.tsx';
import { useNow } from '../hooks.ts';

/** The message being composed, typeset like a telegram form. */
export function Telegram() {
  const text = useApp((s) => s.session.text);
  const lastCommit = useApp((s) => s.session.lastCommit);
  const px = useApp((s) => s.settings.telegramPx);
  const number = useApp((s) => s.history.length + 1);

  const partial = currentPartialWord(text);
  const committed = text.slice(0, text.length - partial.length);
  const stampKey = lastCommit && text.endsWith(lastCommit.char) ? lastCommit.at : null;
  const partialBody = stampKey !== null ? partial.slice(0, -1) : partial;
  const stamped = stampKey !== null ? partial.slice(-1) : '';

  return (
    <section className="telegram" aria-labelledby="telegram-title">
      <div className="telegram-head">
        <span id="telegram-title">Telegram</span>
        <span aria-hidden="true">No. {String(number).padStart(3, '0')}</span>
      </div>
      <p
        className="telegram-text"
        style={{ fontSize: `${px}px` }}
        aria-live="polite"
        aria-atomic="false"
      >
        {text === '' ? (
          <span className="placeholder">Your message appears here.</span>
        ) : (
          <>
            {committed}
            {partial && (
              <span className="partial">
                {partialBody}
                {stamped && (
                  <span className="stamp" key={stampKey ?? undefined}>
                    {stamped}
                  </span>
                )}
              </span>
            )}
          </>
        )}
        <span className="caret" aria-hidden="true" />
      </p>
      <div className="telegram-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => controller().control('SPEAK')}
          disabled={text.trim() === ''}
        >
          Speak <MorseGlyphs code={DEFAULT_CONTROLS.SPEAK} label="" />
        </button>
        <button type="button" className="btn" onClick={() => controller().control('SPACE')}>
          Space
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => controller().control('ERASE')}
          disabled={text === ''}
        >
          Erase
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => controller().clearMessage()}
          disabled={text === ''}
        >
          Clear
        </button>
      </div>
    </section>
  );
}

/** The letter in progress, printed as dots and dashes on paper tape. */
export function PaperTape() {
  const tape = useApp((s) => s.session.tape);
  const lastUnknownAt = useApp((s) => s.session.lastUnknownAt);
  const asleep = useApp((s) => s.session.asleep);
  const controls = useApp((s) => s.settings.timing.controls);
  const now = useNow(lastUnknownAt !== null ? 250 : null);
  const showUnknown = lastUnknownAt !== null && now - lastUnknownAt < 1500;

  const code = tape.join('');
  const guess = code ? (controlForCode(controls, code) ?? decodeSequence(code)) : undefined;

  return (
    <div className="tape" aria-label="Paper tape: the letter in progress">
      <span className="tape-label" aria-hidden="true">
        Tape
      </span>
      <span className="tape-symbols">
        {tape.length === 0 && !showUnknown && (
          <span className="hint" style={{ color: 'var(--ink-soft)' }}>
            {asleep
              ? 'Input paused. Hold the key for 3 seconds to resume.'
              : 'Waiting for a dot or dash…'}
          </span>
        )}
        {tape.map((s, i) => (
          <span
            key={i}
            className={`glyph ${s === '.' ? 'glyph-dot' : 'glyph-dash'}`}
            style={{ fontSize: '2rem' }}
            aria-hidden="true"
          />
        ))}
      </span>
      {showUnknown ? (
        <span className="tape-unknown" role="status">
          Not a letter
        </span>
      ) : (
        guess && (
          <span className="tape-guess" aria-hidden="true">
            → {guess}
          </span>
        )
      )}
    </div>
  );
}
