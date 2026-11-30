import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTROLS } from './codec.ts';
import { FACE_TIMING, KEYBOARD_TIMING, validateSettings } from './settings.ts';

describe('validateSettings', () => {
  it('accepts both presets', () => {
    expect(validateSettings(KEYBOARD_TIMING)).toEqual([]);
    expect(validateSettings(FACE_TIMING)).toEqual([]);
  });

  it('requires the sleep hold to be longer than the dash maximum (Req 6.4)', () => {
    const problems = validateSettings({ ...KEYBOARD_TIMING, sleepHoldMs: 2000 });
    expect(problems).toContainEqual(expect.objectContaining({ field: 'sleepHoldMs' }));
  });

  it('keeps the dash threshold and letter pause inside their bounds', () => {
    const problems = validateSettings({
      ...KEYBOARD_TIMING,
      dashThresholdMs: 100,
      letterPauseMs: 5000,
    });
    expect(problems.map((p) => (p.kind === 'range' ? p.field : p.kind))).toEqual([
      'dashThresholdMs',
      'letterPauseMs',
    ]);
  });

  it('reports colliding controls (Req 1.5)', () => {
    const problems = validateSettings({
      ...KEYBOARD_TIMING,
      controls: { ...DEFAULT_CONTROLS, NEXT: DEFAULT_CONTROLS.SPACE },
    });
    expect(problems).toContainEqual(expect.objectContaining({ kind: 'controls' }));
  });

  it('requires the word pause to be longer than the letter pause when auto spacing is on', () => {
    const problems = validateSettings({
      ...KEYBOARD_TIMING,
      autoWordSpace: true,
      wordPauseMs: 500,
    });
    expect(problems).toContainEqual(expect.objectContaining({ field: 'wordPauseMs' }));
  });
});
