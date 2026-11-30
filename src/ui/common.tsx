// Small shared UI pieces: Morse glyphs and candles.
import { spokenCode } from './format.ts';

/** Dots and dashes drawn as shapes (crisp at any size). Pass label="" when purely decorative. */
export function MorseGlyphs({ code, label }: { code: string; label?: string }) {
  const a11y =
    label === ''
      ? { 'aria-hidden': true }
      : { role: 'img', 'aria-label': label ?? spokenCode(code) };
  return (
    <span className="glyphs" {...a11y}>
      {[...code].map((s, i) => (
        <span key={i} className={`glyph ${s === '.' ? 'glyph-dot' : 'glyph-dash'}`} />
      ))}
    </span>
  );
}

/** A candle that doubles as a status light: lit while listening, snuffed while paused. */
export function Candle({ lit }: { lit: boolean }) {
  return (
    <svg className="candle" viewBox="0 0 28 52" data-lit={lit} aria-hidden="true">
      <path
        className="smoke"
        d="M14 18 C10 13 18 10 14 4"
        fill="none"
        stroke="var(--text-soft)"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.6"
      />
      <g className="flame">
        <path d="M14 4 C20 12 19 18 14 21 C9 18 8 12 14 4 Z" fill="var(--flame)" />
        <path d="M14 10 C17 14 16.5 18 14 19.5 C11.5 18 11 14 14 10 Z" fill="var(--flame-core)" />
      </g>
      <line x1="14" y1="19" x2="14" y2="24" stroke="var(--ink)" strokeWidth="1.5" />
      <rect
        x="8"
        y="23"
        width="12"
        height="25"
        rx="2"
        fill="var(--paper)"
        stroke="var(--paper-edge)"
      />
      <rect x="4" y="47" width="20" height="4" rx="2" fill="var(--brass)" />
    </svg>
  );
}
