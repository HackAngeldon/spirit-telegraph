import { describe, expect, it } from 'vitest';
import {
  applyEvent,
  currentPartialWord,
  initialComposerState,
  type ComposerContext,
  type ComposerOutput,
  type ComposerState,
} from './composer.ts';
import type { EngineEvent } from './engine.ts';

const QCODES = { QWA: 'I need water.', QSL: 'Yes, I understand.' };
const ctx = (suggestions: string[] = []): ComposerContext => ({ suggestions, qcodes: QCODES });

const char = (c: string): EngineEvent => ({ type: 'char', char: c });
const control = (
  c: 'SPACE' | 'ERASE' | 'NEXT' | 'ACCEPT' | 'SPEAK' | 'CLEAR' | 'SOS',
): EngineEvent => ({
  type: 'control',
  control: c,
});

function apply(events: EngineEvent[], context = ctx(), start = initialComposerState()) {
  let state: ComposerState = start;
  const outputs: ComposerOutput[] = [];
  for (const e of events) {
    const r = applyEvent(state, e, context);
    state = r.state;
    outputs.push(...r.outputs);
  }
  return { state, outputs };
}

describe('composer', () => {
  it('builds words from characters and spaces (Req 7.1, 7.2)', () => {
    const { state } = apply([char('H'), char('I'), control('SPACE'), control('SPACE'), char('M')]);
    expect(state.text).toBe('HI M');
    expect(currentPartialWord(state.text)).toBe('M');
  });

  it('erases the last character and clears the message (Req 7.3, 7.4)', () => {
    expect(apply([char('H'), char('I'), control('ERASE')]).state.text).toBe('H');
    expect(apply([char('H'), control('CLEAR')]).state.text).toBe('');
    expect(apply([control('ERASE')]).state.text).toBe('');
  });

  it('cycles the highlight with NEXT and wraps around (Req 7.5)', () => {
    const context = ctx(['HELLO', 'HELP']);
    const highlights = [1, 2, 3].map(
      (n) => apply(Array(n).fill(control('NEXT')), context).state.highlight,
    );
    expect(highlights).toEqual([0, 1, 0]);
    expect(apply([control('NEXT')]).state.highlight).toBeNull();
  });

  it('accepts the highlighted suggestion in place of the partial word (Req 7.6)', () => {
    const context = ctx(['HELLO', 'HELP']);
    const { state } = apply(
      [char('H'), char('E'), control('NEXT'), control('NEXT'), control('ACCEPT')],
      context,
    );
    expect(state.text).toBe('HELP ');
    expect(state.highlight).toBeNull();
  });

  it('appends a suggested phrase when there is no partial word', () => {
    const { state } = apply([control('NEXT'), control('ACCEPT')], ctx(['Yes, a blanket please']));
    expect(state.text).toBe('Yes, a blanket please ');
  });

  it('does nothing on ACCEPT with no highlight', () => {
    expect(apply([char('H'), control('ACCEPT')], ctx(['HELLO'])).state.text).toBe('H');
  });

  it('expands Q-codes at a word boundary, ignoring case (Req 7.2)', () => {
    expect(apply([char('Q'), char('W'), char('A'), control('SPACE')]).state.text).toBe(
      'I need water. ',
    );
    expect(apply([char('Q'), char('W'), control('SPACE')]).state.text).toBe('QW ');
  });

  it('speaks the message, expanding a final Q-code, then empties it (Req 7.7)', () => {
    const { state, outputs } = apply([char('Q'), char('S'), char('L'), control('SPEAK')]);
    expect(outputs).toEqual([{ type: 'utterance', text: 'Yes, I understand.' }]);
    expect(state.text).toBe('');
  });

  it('says nothing when SPEAK is sent with an empty message', () => {
    expect(apply([control('SPACE'), control('SPEAK')]).outputs).toEqual([]);
  });

  it('raises the alarm on SOS and keeps the message (Req 7.9)', () => {
    const { state, outputs } = apply([char('H'), control('SOS')]);
    expect(outputs).toEqual([{ type: 'alarm' }]);
    expect(state.text).toBe('H');
  });
});
