// App data model: settings, phrasebook and history, with defaults and validation.
import { KEYBOARD_TIMING, validateSettings, type TimingSettings } from '../engine/index.ts';
import { DEFAULT_SWITCH_PROFILE, type SwitchProfile } from '../input/index.ts';

export type ThemeName = 'seance' | 'contrast-dark' | 'contrast-light';

export interface Settings {
  readonly input: SwitchProfile;
  readonly timing: TimingSettings;
  readonly voice: { readonly name?: string; readonly rate: number; readonly pitch: number };
  readonly theme: ThemeName;
  readonly telegramPx: number;
  readonly reduceMotion: boolean;
  readonly sounds: {
    readonly sidetone: boolean;
    readonly stamp: boolean;
    readonly unknown: boolean;
  };
  readonly ai: { readonly enabled: boolean; readonly sharePhrases: boolean };
  readonly onboarded: boolean;
  readonly trainer: { readonly level: number };
}

export type HistoryKind = 'utterance' | 'yes' | 'no' | 'sos';
export interface HistoryItem {
  readonly id: string;
  readonly text: string;
  readonly at: number;
  readonly kind: HistoryKind;
}

/** Upper-case Q-code → phrase. */
export type Phrasebook = Readonly<Record<string, string>>;

export const DEFAULT_SETTINGS: Settings = {
  input: DEFAULT_SWITCH_PROFILE,
  timing: KEYBOARD_TIMING,
  voice: { rate: 1, pitch: 1 },
  theme: 'seance',
  telegramPx: 40,
  reduceMotion: false,
  sounds: { sidetone: true, stamp: true, unknown: true },
  ai: { enabled: false, sharePhrases: false },
  onboarded: false,
  trainer: { level: 0 },
};

/** Defaults from .kiro/steering/morse-reference.md (the first five borrow real radio Q-codes). */
export const DEFAULT_PHRASEBOOK: Phrasebook = {
  QSL: 'Yes, I understand.',
  QRS: 'Please speak more slowly.',
  QRZ: 'Who is there?',
  QRT: 'I need to rest now.',
  QTH: 'Where am I?',
  QWA: 'I need water.',
  QPN: 'I am in pain.',
  QPO: 'Please change my position.',
  QNR: 'Please call the nurse.',
  QLY: 'I love you.',
};

export const MAX_HISTORY = 200;
export const TELEGRAM_PX_RANGE = [32, 64] as const;

export type QCodeProblem = 'not-q' | 'length' | 'letters' | 'taken' | 'empty-phrase';

/** Req 6.2 (communicator-app): starts with Q, 2–4 letters A–Z, unique, with a phrase. */
export function validateQCode(
  code: string,
  phrase: string,
  existing: Phrasebook,
  editing?: string,
): QCodeProblem[] {
  const problems: QCodeProblem[] = [];
  if (!code.startsWith('Q')) problems.push('not-q');
  if (code.length < 2 || code.length > 4) problems.push('length');
  if (!/^[A-Z]*$/.test(code)) problems.push('letters');
  if (code !== editing && Object.hasOwn(existing, code)) problems.push('taken');
  if (phrase.trim() === '') problems.push('empty-phrase');
  return problems;
}

/** Merges stored settings over the defaults, falling back field by field when something is invalid. */
export function reviveSettings(stored: unknown): Settings {
  if (typeof stored !== 'object' || stored === null) return DEFAULT_SETTINGS;
  const s = stored as Partial<Settings>;
  const timing = { ...DEFAULT_SETTINGS.timing, ...(s.timing ?? {}) } as TimingSettings;
  const merged: Settings = {
    ...DEFAULT_SETTINGS,
    ...s,
    input: { ...DEFAULT_SETTINGS.input, ...(s.input ?? {}) },
    timing: validateSettings(timing).length === 0 ? timing : DEFAULT_SETTINGS.timing,
    voice: { ...DEFAULT_SETTINGS.voice, ...(s.voice ?? {}) },
    sounds: { ...DEFAULT_SETTINGS.sounds, ...(s.sounds ?? {}) },
    ai: { ...DEFAULT_SETTINGS.ai, ...(s.ai ?? {}) },
    trainer: { ...DEFAULT_SETTINGS.trainer, ...(s.trainer ?? {}) },
  };
  const [minPx, maxPx] = TELEGRAM_PX_RANGE;
  return {
    ...merged,
    telegramPx: Math.min(
      maxPx,
      Math.max(minPx, Number(merged.telegramPx) || DEFAULT_SETTINGS.telegramPx),
    ),
    theme: (['seance', 'contrast-dark', 'contrast-light'] as const).includes(merged.theme)
      ? merged.theme
      : 'seance',
  };
}
