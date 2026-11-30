import { useState, type FormEvent } from 'react';
import { CHAR_CODES } from '../../engine/index.ts';
import { useApp } from '../../store/app-store.ts';
import { DEFAULT_PHRASEBOOK, validateQCode, type QCodeProblem } from '../../store/model.ts';
import { MorseGlyphs } from '../common.tsx';

const PROBLEM_TEXT: Record<QCodeProblem, string> = {
  'not-q': 'Codes start with Q.',
  length: 'Use 2 to 4 letters.',
  letters: 'Letters A–Z only.',
  taken: 'That code is already used.',
  'empty-phrase': 'Enter the phrase.',
};

function CodeGlyphs({ code }: { code: string }) {
  return (
    <span style={{ display: 'inline-flex', gap: '0.9em' }}>
      {[...code].map((ch, i) => (
        <MorseGlyphs key={i} code={CHAR_CODES[ch] ?? ''} label={ch} />
      ))}
    </span>
  );
}

function setPhrasebook(next: Record<string, string>) {
  useApp.setState({ phrasebook: next });
}

/** Q-code shortcuts (Req 6): type the code as a word and it expands at the word boundary. */
export function Phrasebook() {
  const phrasebook = useApp((s) => s.phrasebook);
  const [editing, setEditing] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [phrase, setPhrase] = useState('');
  const [problems, setProblems] = useState<QCodeProblem[]>([]);

  const startEdit = (c: string) => {
    setEditing(c);
    setCode(c);
    setPhrase(phrasebook[c] ?? '');
    setProblems([]);
  };

  const reset = () => {
    setEditing(null);
    setCode('');
    setPhrase('');
    setProblems([]);
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    const upper = code.trim().toUpperCase();
    const found = validateQCode(upper, phrase, phrasebook, editing ?? undefined);
    setProblems(found);
    if (found.length > 0) return;
    const next = { ...phrasebook };
    if (editing && editing !== upper) delete next[editing];
    next[upper] = phrase.trim();
    setPhrasebook(next);
    reset();
  };

  const remove = (c: string) => {
    const next = { ...phrasebook };
    delete next[c];
    setPhrasebook(next);
    if (editing === c) reset();
  };

  const entries = Object.entries(phrasebook).sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className="two-col">
      <section className="panel" aria-labelledby="phrasebook-title">
        <div className="panel-title">
          <h2 id="phrasebook-title">Phrasebook</h2>
          <span className="hint">Type a code as a word, then SPACE or SPEAK</span>
        </div>
        <table className="phrase-table">
          <thead>
            <tr>
              <th scope="col">Code</th>
              <th scope="col">Says</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([c, p]) => (
              <tr key={c}>
                <td>
                  <div className="phrase-code">{c}</div>
                  <CodeGlyphs code={c} />
                </td>
                <td>{p}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => startEdit(c)}
                    aria-label={`Edit ${c}`}
                  >
                    Edit
                  </button>{' '}
                  <button
                    type="button"
                    className="btn btn-small btn-ghost"
                    onClick={() => remove(c)}
                    aria-label={`Delete ${c}`}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel" aria-labelledby="phrase-form-title">
        <div className="panel-title">
          <h3 id="phrase-form-title">{editing ? `Edit ${editing}` : 'Add a shortcut'}</h3>
        </div>
        <form onSubmit={save} noValidate>
          <div className="field">
            <label htmlFor="qcode">Code (Q plus 1–3 letters)</label>
            <input
              id="qcode"
              type="text"
              value={code}
              maxLength={4}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              aria-describedby="qcode-help"
              autoComplete="off"
            />
            <span id="qcode-help" className="hint">
              Short codes are faster to send. QWA = 3 letters.
            </span>
          </div>
          <div className="field">
            <label htmlFor="qphrase">Phrase</label>
            <input
              id="qphrase"
              type="text"
              value={phrase}
              maxLength={200}
              onChange={(e) => setPhrase(e.target.value)}
            />
          </div>
          {problems.length > 0 && (
            <ul className="error-text" role="alert">
              {problems.map((p) => (
                <li key={p}>{PROBLEM_TEXT[p]}</li>
              ))}
            </ul>
          )}
          <div className="field-row">
            <button type="submit" className="btn btn-primary">
              {editing ? 'Save' : 'Add'}
            </button>
            {editing && (
              <button type="button" className="btn" onClick={reset}>
                Cancel
              </button>
            )}
          </div>
        </form>
        <hr style={{ borderColor: 'var(--border)', margin: '1.25rem 0' }} />
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => setPhrasebook({ ...DEFAULT_PHRASEBOOK })}
        >
          Restore the default shortcuts
        </button>
      </section>
    </div>
  );
}
