import { useEffect, useState, type FormEvent } from 'react';
import { controller } from '../../app/controller.ts';
import { CHAR_CODES, DEFAULT_CONTROLS } from '../../engine/index.ts';
import { listenOnce, recognitionSupported, type Listening } from '../../services/recognition.ts';
import { useApp } from '../../store/app-store.ts';
import { MorseGlyphs } from '../common.tsx';
import { formatTime } from '../format.ts';
import { useNow } from '../hooks.ts';

/** Suggestions in "spirit ink". NEXT moves the planchette, ACCEPT chooses; a tap chooses too. */
export function SpiritSuggestions() {
  const suggestions = useApp((s) => s.suggestions);
  const highlight = useApp((s) => s.session.highlight);
  return (
    <div>
      <div className="suggestions" role="group" aria-label="Suggestions">
        {suggestions.length === 0 ? (
          <span className="suggestions-empty">Suggestions appear as you type.</span>
        ) : (
          suggestions.map((s, i) => (
            <button
              key={`${s}-${i}`}
              type="button"
              className="suggestion"
              aria-pressed={highlight === i}
              onClick={() => controller().pickSuggestion(i)}
            >
              {s}
            </button>
          ))
        )}
      </div>
      <p className="hint" style={{ marginTop: '0.5rem' }}>
        <MorseGlyphs code={DEFAULT_CONTROLS.NEXT} /> NEXT moves the highlight ·{' '}
        <MorseGlyphs code={DEFAULT_CONTROLS.ACCEPT} /> ACCEPT chooses it
      </p>
    </div>
  );
}

const FREQUENCY_ORDER = 'ETAOINSHRDLCUMWFGYPBVKJXQZ'.split('');
const CONTROL_ROWS: { name: string; code: string; what: string }[] = [
  { name: 'SPACE', code: DEFAULT_CONTROLS.SPACE, what: 'end the word' },
  { name: 'ERASE', code: DEFAULT_CONTROLS.ERASE, what: 'delete a letter' },
  { name: 'NEXT', code: DEFAULT_CONTROLS.NEXT, what: 'next suggestion' },
  { name: 'ACCEPT', code: DEFAULT_CONTROLS.ACCEPT, what: 'choose suggestion' },
  { name: 'SPEAK', code: DEFAULT_CONTROLS.SPEAK, what: 'say it aloud' },
  { name: 'CLEAR', code: DEFAULT_CONTROLS.CLEAR, what: 'clear message' },
  { name: 'SOS', code: DEFAULT_CONTROLS.SOS, what: 'call for help' },
];

/** Morse reference: controls first, then letters by English frequency (Req 1.4). */
export function CheatSheet() {
  return (
    <details className="panel" open>
      <summary className="panel-title" style={{ cursor: 'pointer' }}>
        <h3>Cheat sheet</h3>
      </summary>
      <ul className="cheat cheat-controls" aria-label="Controls">
        {CONTROL_ROWS.map((c) => (
          <li key={c.name}>
            <span>
              <span className="ch">{c.name}</span> <span className="hint">{c.what}</span>
            </span>
            <MorseGlyphs code={c.code} />
          </li>
        ))}
        <li>
          <span>
            <span className="ch">PAUSE</span> <span className="hint">hold 3 seconds</span>
          </span>
          <span
            className="glyph glyph-dash"
            style={{ width: '3em', height: '0.5em' }}
            aria-label="long hold"
            role="img"
          />
        </li>
      </ul>
      <ul
        className="cheat"
        aria-label="Letters, most common first"
        style={{ marginTop: '0.75rem' }}
      >
        {[...FREQUENCY_ORDER, ...'0123456789'.split('')].map((ch) => (
          <li key={ch}>
            <span className="ch">{ch}</span>
            <MorseGlyphs code={CHAR_CODES[ch] ?? ''} />
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Messages already spoken. Select one to say it again (Req 2.2). */
export function HistoryList() {
  const history = useApp((s) => s.history);
  return (
    <section className="panel" aria-labelledby="history-title">
      <div className="panel-title">
        <h3 id="history-title">Sent</h3>
        <span className="hint">select to repeat</span>
      </div>
      {history.length === 0 ? (
        <p className="hint">Nothing sent yet.</p>
      ) : (
        <ul className="history">
          {history.slice(0, 50).map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={item.kind === 'sos' ? 'kind-sos' : undefined}
                onClick={() => item.kind !== 'sos' && controller().repeat(item.text)}
              >
                <span>
                  {item.text} <span className="stop">STOP</span>
                </span>
                <time dateTime={new Date(item.at).toISOString()}>{formatTime(item.at)}</time>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The caregiver's side: ask out loud (or type), and start yes/no mode (Req 3, 4.1). */
export function CaregiverPanel() {
  const heard = useApp((s) => s.heard);
  const yesNo = useApp((s) => s.session.yesNo);
  const [typed, setTyped] = useState('');
  const [listening, setListening] = useState<Listening | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const now = useNow(heard ? 5000 : null);
  const supported = recognitionSupported();
  const fresh = heard && now - heard.at < 60_000;

  useEffect(() => () => listening?.cancel(), [listening]);

  const listen = () => {
    setMessage(null);
    const l = listenOnce();
    setListening(l);
    void l.result.then((r) => {
      setListening(null);
      if (r.ok) controller().setHeard(r.text);
      else if (r.reason === 'denied') setMessage('Microphone blocked. Type the question instead.');
      else if (r.reason === 'no-speech') setMessage("I didn't catch that. Try again or type it.");
      else if (r.reason === 'error') setMessage('Listening failed. Type the question instead.');
    });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!typed.trim()) return;
    controller().setHeard(typed);
    setTyped('');
  };

  return (
    <section className="panel caregiver" aria-labelledby="caregiver-title">
      <div className="panel-title">
        <h2 id="caregiver-title">Caregiver</h2>
        <span className="hint">Ask a question to get reply suggestions</span>
      </div>
      <div className="caregiver-row">
        {supported &&
          (listening ? (
            <button type="button" className="btn btn-primary" onClick={() => listening.cancel()}>
              Listening… tap to stop
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={listen}>
              Listen
            </button>
          ))}
        <form onSubmit={submit}>
          <label htmlFor="caregiver-question" className="visually-hidden">
            Type the question
          </label>
          <input
            id="caregiver-question"
            type="text"
            placeholder={supported ? '…or type the question' : 'Type the question'}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
          />
          <button type="submit" className="btn">
            Ask
          </button>
        </form>
        <button
          type="button"
          className="btn"
          aria-pressed={yesNo}
          onClick={() => (yesNo ? controller().cancelYesNo() : controller().enterYesNo())}
        >
          {yesNo ? 'Cancel yes/no' : 'Yes/No question'}
        </button>
      </div>
      {message && (
        <p className="hint" role="status" style={{ marginTop: '0.5rem' }}>
          {message}
        </p>
      )}
      {fresh && heard && (
        <div className="heard" role="status">
          Heard: <q>{heard.text}</q>
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => controller().setHeard('')}
          >
            Clear
          </button>
        </div>
      )}
    </section>
  );
}

/** Shown in yes/no mode: one dot is yes, one dash is no. */
export function YesNoBanner() {
  return (
    <div className="yes-no" role="status">
      <span className="answer">
        <MorseGlyphs code="." /> YES
      </span>
      <span aria-hidden="true">·</span>
      <span className="answer">
        <MorseGlyphs code="-" /> NO
      </span>
    </div>
  );
}
