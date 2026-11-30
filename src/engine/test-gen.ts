// Shared fast-check generators for engine tests (morse-engine task 3.3).
import fc from 'fast-check';
import { CHAR_CODES, DEFAULT_CONTROLS, type MorseSymbol } from './codec.ts';
import type { EngineEvent, EngineInput } from './engine.ts';

export const SUPPORTED_CHARS: readonly string[] = Object.keys(CHAR_CODES);
const LOWER_CASE = SUPPORTED_CHARS.filter((c) => /[A-Z]/.test(c)).map((c) => c.toLowerCase());

/** Text made of supported characters (either case) and spaces. */
export function messageArb(maxLength = 40): fc.Arbitrary<string> {
  return fc
    .array(
      fc.oneof(
        { weight: 6, arbitrary: fc.constantFrom(...SUPPORTED_CHARS) },
        { weight: 3, arbitrary: fc.constantFrom(...LOWER_CASE) },
        { weight: 1, arbitrary: fc.constant(' ') },
      ),
      { maxLength },
    )
    .map((chars) => chars.join(''));
}

/** What the engine should produce for a message: upper case, runs of spaces collapsed. */
export function normalizeMessage(text: string): string {
  return text.toUpperCase().replace(/ +/g, ' ');
}

/** One code per character, with spaces sent as the SPACE control. */
export function tokensFor(text: string): string[] {
  return [...normalizeMessage(text)].map((char) =>
    char === ' ' ? DEFAULT_CONTROLS.SPACE : (CHAR_CODES[char] ?? ''),
  );
}

export interface JitteredTiming {
  /** Length of one dot, in ms. */
  readonly u: number;
  /** Multipliers applied in turn to every dot, dash and gap inside a letter. */
  readonly jitter: readonly number[];
  /** Gaps between letters, in units of u, used in turn. */
  readonly letterGaps: readonly number[];
}

export function jitteredTimingArb(): fc.Arbitrary<JitteredTiming> {
  return fc.record({
    u: fc.integer({ min: 160, max: 600 }),
    jitter: fc.array(fc.double({ min: 0.7, max: 1.3, noNaN: true }), {
      minLength: 1,
      maxLength: 64,
    }),
    letterGaps: fc.array(fc.double({ min: 3, max: 5, noNaN: true }), {
      minLength: 1,
      maxLength: 16,
    }),
  });
}

/** Presses that key out the tokens, ending with a tick late enough to commit the last one. */
export function pressesFor(tokens: readonly string[], timing: JitteredTiming): EngineInput[] {
  const inputs: EngineInput[] = [];
  let t = 1000;
  let j = 0;
  let g = 0;
  const jitter = () => timing.jitter[j++ % timing.jitter.length] ?? 1;
  const letterGap = () => timing.letterGaps[g++ % timing.letterGaps.length] ?? 4;

  for (const code of tokens) {
    const symbols = [...code];
    symbols.forEach((symbol, i) => {
      inputs.push({ kind: 'down', t });
      t += (symbol === '.' ? 1 : 3) * timing.u * jitter();
      inputs.push({ kind: 'up', t });
      if (i < symbols.length - 1) t += timing.u * jitter();
    });
    t += timing.u * letterGap();
  }
  inputs.push({ kind: 'tick', t });
  return inputs;
}

/**
 * Two-switch version of `pressesFor`: one `symbol` input per symbol, with the same silences
 * between symbols and letters as the timed stream (so every commit decision is identical).
 */
export function symbolInputsFor(tokens: readonly string[], timing: JitteredTiming): EngineInput[] {
  const inputs: EngineInput[] = [];
  let t = 1000;
  let j = 0;
  let g = 0;
  const jitter = () => timing.jitter[j++ % timing.jitter.length] ?? 1;
  const letterGap = () => timing.letterGaps[g++ % timing.letterGaps.length] ?? 4;

  for (const code of tokens) {
    const symbols = [...code] as MorseSymbol[];
    symbols.forEach((symbol, i) => {
      jitter(); // keep the jitter sequence aligned with pressesFor (which jitters the press too)
      inputs.push({ kind: 'symbol', symbol, t });
      if (i < symbols.length - 1) t += timing.u * jitter();
    });
    t += timing.u * letterGap();
  }
  inputs.push({ kind: 'tick', t });
  return inputs;
}

/** Turns committed char and SPACE events back into text. Throws on anything else. */
export function textFromEvents(events: readonly EngineEvent[]): string {
  let text = '';
  for (const e of events) {
    if (e.type === 'char') text += e.char;
    else if (e.type === 'control' && e.control === 'SPACE') text += ' ';
    else if (e.type !== 'symbol') throw new Error(`Unexpected event ${JSON.stringify(e)}`);
  }
  return text;
}

/** Random input streams: arbitrary kinds and mostly-forward timestamps with some going backwards. */
export function randomInputsArb(maxLength = 60): fc.Arbitrary<EngineInput[]> {
  return fc
    .array(
      fc.record({
        kind: fc.constantFrom('down', 'up', 'cancel', 'tick', 'symbol'),
        dt: fc.integer({ min: -300, max: 3000 }),
        symbol: fc.constantFrom<MorseSymbol>('.', '-'),
      }),
      { maxLength },
    )
    .map((steps) => {
      let t = 0;
      return steps.map(({ kind, dt, symbol }): EngineInput => {
        t += dt;
        return kind === 'symbol' ? { kind, symbol, t } : { kind, t };
      });
    });
}
