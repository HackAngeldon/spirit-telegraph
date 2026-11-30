import { describe, expect, it } from 'vitest';
import {
  CHAR_CODES,
  DEFAULT_CONTROLS,
  WORD_BREAK,
  controlForCode,
  decodeCodes,
  decodeSequence,
  encode,
  isSupportedChar,
  validateControls,
} from './codec.ts';

describe('codec', () => {
  it('has 26 letters, 10 digits and 14 punctuation marks', () => {
    expect(Object.keys(CHAR_CODES)).toHaveLength(50);
  });

  it('decodes known sequences and returns undefined for unknown ones', () => {
    expect(decodeSequence('.-')).toBe('A');
    expect(decodeSequence('-----')).toBe('0');
    expect(decodeSequence('......')).toBeUndefined();
  });

  it('encodes text, treating lower case as upper case and collapsing spaces', () => {
    expect(encode('SOS')).toEqual(['...', '---', '...']);
    expect(encode('hi  me')).toEqual(['....', '..', WORD_BREAK, '--', '.']);
  });

  it('refuses characters without a code, including + and =', () => {
    expect(() => encode('+')).toThrow(RangeError);
    expect(() => encode('=')).toThrow(RangeError);
    expect(() => encode('é')).toThrow(RangeError);
    expect(isSupportedChar('+')).toBe(false);
    expect(isSupportedChar('q')).toBe(true);
  });

  it('refuses unknown codes when decoding a list', () => {
    expect(decodeCodes(['....', '..'])).toBe('HI');
    expect(() => decodeCodes(['......'])).toThrow(RangeError);
  });
});

describe('controls', () => {
  it('finds the control for a code', () => {
    expect(controlForCode(DEFAULT_CONTROLS, '.-.-.')).toBe('SPEAK');
    expect(controlForCode(DEFAULT_CONTROLS, '.-')).toBeUndefined();
  });

  it('reports codes that are not made of dots and dashes', () => {
    const problems = validateControls({ ...DEFAULT_CONTROLS, ERASE: 'abc' });
    expect(problems).toEqual([{ kind: 'invalid', control: 'ERASE', code: 'abc' }]);
  });

  it('reports a control that reuses a character code', () => {
    const problems = validateControls({ ...DEFAULT_CONTROLS, SPACE: '.-' });
    expect(problems).toContainEqual({
      kind: 'collides-with-char',
      control: 'SPACE',
      code: '.-',
      char: 'A',
    });
  });
});
