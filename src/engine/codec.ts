// Morse code tables and conversions. Source of truth: .kiro/steering/morse-reference.md

/** One Morse symbol: a dot or a dash. */
export type MorseSymbol = '.' | '-';

/**
 * International Morse (ITU-R M.1677-1) plus '!'.
 * '+' and '=' are deliberately missing: their codes are the AR and BT prosigns.
 */
export const CHAR_CODES: Readonly<Record<string, string>> = Object.freeze({
  A: '.-',
  B: '-...',
  C: '-.-.',
  D: '-..',
  E: '.',
  F: '..-.',
  G: '--.',
  H: '....',
  I: '..',
  J: '.---',
  K: '-.-',
  L: '.-..',
  M: '--',
  N: '-.',
  O: '---',
  P: '.--.',
  Q: '--.-',
  R: '.-.',
  S: '...',
  T: '-',
  U: '..-',
  V: '...-',
  W: '.--',
  X: '-..-',
  Y: '-.--',
  Z: '--..',
  0: '-----',
  1: '.----',
  2: '..---',
  3: '...--',
  4: '....-',
  5: '.....',
  6: '-....',
  7: '--...',
  8: '---..',
  9: '----.',
  '.': '.-.-.-',
  ',': '--..--',
  '?': '..--..',
  "'": '.----.',
  '!': '-.-.--',
  '/': '-..-.',
  '(': '-.--.',
  ')': '-.--.-',
  '&': '.-...',
  ':': '---...',
  ';': '-.-.-.',
  '-': '-....-',
  '"': '.-..-.',
  '@': '.--.-.',
});

const CODE_TO_CHAR: ReadonlyMap<string, string> = new Map(
  Object.entries(CHAR_CODES).map(([char, code]) => [code, char]),
);

/** Placeholder code that `encode` and `decodeCodes` use for a word break. */
export const WORD_BREAK = '/';

/** True if the character (in either case) has a Morse code. */
export function isSupportedChar(char: string): boolean {
  return Object.hasOwn(CHAR_CODES, char.toUpperCase());
}

/** The character for a dot/dash sequence, or undefined if there is none. */
export function decodeSequence(code: string): string | undefined {
  return CODE_TO_CHAR.get(code);
}

/**
 * One code per character. A run of spaces becomes a single WORD_BREAK.
 * Throws RangeError for characters that have no Morse code.
 */
export function encode(text: string): string[] {
  const codes: string[] = [];
  for (const char of text) {
    if (char === ' ') {
      if (codes.at(-1) !== WORD_BREAK) codes.push(WORD_BREAK);
      continue;
    }
    const code = CHAR_CODES[char.toUpperCase()];
    if (code === undefined) throw new RangeError(`No Morse code for ${JSON.stringify(char)}`);
    codes.push(code);
  }
  return codes;
}

/** Inverse of `encode`. Throws RangeError for unknown codes. */
export function decodeCodes(codes: readonly string[]): string {
  return codes
    .map((code) => {
      if (code === WORD_BREAK) return ' ';
      const char = CODE_TO_CHAR.get(code);
      if (char === undefined) throw new RangeError(`Unknown Morse code ${JSON.stringify(code)}`);
      return char;
    })
    .join('');
}

// ---------------------------------------------------------------------------
// Control codes

export const CONTROLS = ['SPACE', 'ERASE', 'NEXT', 'ACCEPT', 'SPEAK', 'CLEAR', 'SOS'] as const;
export type Control = (typeof CONTROLS)[number];
export type ControlMap = Readonly<Record<Control, string>>;

export const DEFAULT_CONTROLS: ControlMap = Object.freeze({
  SPACE: '..--',
  ERASE: '----',
  NEXT: '.-.-',
  ACCEPT: '---.',
  SPEAK: '.-.-.', // AR prosign, "end of message"
  CLEAR: '........', // HH prosign, "error"
  SOS: '...---...',
});

export type ControlProblem =
  | { readonly kind: 'invalid'; readonly control: Control; readonly code: string }
  | {
      readonly kind: 'collides-with-char';
      readonly control: Control;
      readonly code: string;
      readonly char: string;
    }
  | {
      readonly kind: 'collides-with-control';
      readonly controls: readonly [Control, Control];
      readonly code: string;
    };

/** Every way the control map is unusable. An empty list means it is valid. */
export function validateControls(controls: ControlMap): ControlProblem[] {
  const problems: ControlProblem[] = [];
  const seen = new Map<string, Control>();
  for (const control of CONTROLS) {
    const code = controls[control];
    if (!/^[.-]+$/.test(code)) {
      problems.push({ kind: 'invalid', control, code });
      continue;
    }
    const char = CODE_TO_CHAR.get(code);
    if (char !== undefined) problems.push({ kind: 'collides-with-char', control, code, char });
    const earlier = seen.get(code);
    if (earlier === undefined) seen.set(code, control);
    else problems.push({ kind: 'collides-with-control', controls: [earlier, control], code });
  }
  return problems;
}

/** The control whose code this is, if any. */
export function controlForCode(controls: ControlMap, code: string): Control | undefined {
  return CONTROLS.find((control) => controls[control] === code);
}
