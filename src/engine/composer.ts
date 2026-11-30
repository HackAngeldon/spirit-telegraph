// Pure composer: applies engine events to the message being written.
// Spec: .kiro/specs/morse-engine requirement 7.
import type { EngineEvent } from './engine.ts';

export interface ComposerState {
  /** Committed text, including the current partial word. */
  readonly text: string;
  /** Index into the current suggestions, or null. */
  readonly highlight: number | null;
}

export interface ComposerContext {
  /** Already filtered and ranked by the predictor. */
  readonly suggestions: readonly string[];
  /** Upper-case Q-code → phrase, e.g. 'QWA' → 'I need water.' */
  readonly qcodes: Readonly<Record<string, string>>;
}

export type ComposerOutput =
  | { readonly type: 'utterance'; readonly text: string }
  | { readonly type: 'alarm' };

export interface ComposerResult {
  readonly state: ComposerState;
  readonly outputs: readonly ComposerOutput[];
}

const NO_OUTPUTS: readonly ComposerOutput[] = Object.freeze([]);

export function initialComposerState(): ComposerState {
  return { text: '', highlight: null };
}

/** The letters typed since the last space. */
export function currentPartialWord(text: string): string {
  const lastSpace = text.lastIndexOf(' ');
  return text.slice(lastSpace + 1);
}

/** Replaces the partial word with its phrase if it is exactly a Q-code (ignoring case). */
export function expandQCode(text: string, qcodes: Readonly<Record<string, string>>): string {
  const partial = currentPartialWord(text);
  if (partial === '') return text;
  const phrase = qcodes[partial.toUpperCase()];
  return phrase === undefined ? text : text.slice(0, text.length - partial.length) + phrase;
}

function endWord(text: string): string {
  return text === '' || text.endsWith(' ') ? text : `${text} `;
}

function dropLastCharacter(text: string): string {
  const chars = Array.from(text);
  chars.pop();
  return chars.join('');
}

export function applyEvent(c: ComposerState, e: EngineEvent, ctx: ComposerContext): ComposerResult {
  const done = (state: ComposerState, outputs = NO_OUTPUTS): ComposerResult => ({ state, outputs });

  switch (e.type) {
    case 'char':
      // Req 7.1
      return done({ text: c.text + e.char, highlight: null });
    case 'control':
      switch (e.control) {
        case 'SPACE':
          // Req 7.2
          return done({ text: endWord(expandQCode(c.text, ctx.qcodes)), highlight: null });
        case 'ERASE':
          // Req 7.3
          return done({ text: dropLastCharacter(c.text), highlight: null });
        case 'CLEAR':
          // Req 7.4
          return done({ text: '', highlight: null });
        case 'NEXT': {
          // Req 7.5
          const count = ctx.suggestions.length;
          if (count === 0) return done(c);
          const highlight = c.highlight === null ? 0 : (c.highlight + 1) % count;
          return done({ ...c, highlight });
        }
        case 'ACCEPT': {
          // Req 7.6
          const suggestion = c.highlight === null ? undefined : ctx.suggestions[c.highlight];
          if (suggestion === undefined) return done(c);
          const partial = currentPartialWord(c.text);
          const base = c.text.slice(0, c.text.length - partial.length);
          return done({ text: endWord(base + suggestion), highlight: null });
        }
        case 'SPEAK': {
          // Req 7.7
          const text = expandQCode(c.text, ctx.qcodes).trim();
          if (text === '') return done({ text: '', highlight: null });
          return done({ text: '', highlight: null }, [{ type: 'utterance', text }]);
        }
        case 'SOS':
          // Req 7.9
          return done(c, [{ type: 'alarm' }]);
      }
      return done(c);
    case 'symbol':
    case 'unknown':
    case 'sleep':
      return done(c);
  }
}
