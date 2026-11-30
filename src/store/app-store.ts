// UI state (Zustand). The real-time pipeline lives in app/controller.ts and publishes here.
import { create } from 'zustand';
import type { MorseSymbol } from '../engine/index.ts';
import type { InputStatus } from '../input/index.ts';
import type { AiStatus } from '../predict/index.ts';
import {
  DEFAULT_PHRASEBOOK,
  DEFAULT_SETTINGS,
  MAX_HISTORY,
  type HistoryItem,
  type HistoryKind,
  type Phrasebook,
  type Settings,
} from './model.ts';

export type Route =
  'telegraph' | 'trainer' | 'phrasebook' | 'settings' | 'onboarding' | 'calibrate';

export interface SessionView {
  readonly tape: readonly MorseSymbol[];
  readonly text: string;
  readonly highlight: number | null;
  readonly yesNo: boolean;
  readonly alarm: boolean;
  readonly asleep: boolean;
  readonly keyDown: boolean;
  readonly lastUnknownAt: number | null;
  readonly lastCommit: { readonly char: string; readonly at: number } | null;
}

export interface AppState {
  readonly ready: boolean;
  readonly persistent: boolean;
  readonly settings: Settings;
  readonly phrasebook: Phrasebook;
  readonly history: readonly HistoryItem[];
  readonly route: Route;
  readonly session: SessionView;
  readonly suggestions: readonly string[];
  readonly inputStatus: InputStatus;
  readonly aiStatus: AiStatus;
  readonly online: boolean;
  readonly heard: { readonly text: string; readonly at: number } | null;
  /** Shown full-screen when there is no speech voice (Req 2.3). */
  readonly fallbackText: string | null;
}

export const EMPTY_SESSION: SessionView = {
  tape: [],
  text: '',
  highlight: null,
  yesNo: false,
  alarm: false,
  asleep: false,
  keyDown: false,
  lastUnknownAt: null,
  lastCommit: null,
};

export const useApp = create<AppState>()(() => ({
  ready: false,
  persistent: true,
  settings: DEFAULT_SETTINGS,
  phrasebook: DEFAULT_PHRASEBOOK,
  history: [],
  route: 'telegraph',
  session: EMPTY_SESSION,
  suggestions: [],
  inputStatus: 'ready',
  aiStatus: 'off',
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  heard: null,
  fallbackText: null,
}));

export const setRoute = (route: Route) => useApp.setState({ route });

export function updateSettings(patch: Partial<Settings>): void {
  useApp.setState((s) => ({ settings: { ...s.settings, ...patch } }));
}

export function addHistory(text: string, kind: HistoryKind): void {
  const item: HistoryItem = {
    id:
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : String(Math.random()),
    text,
    at: Date.now(),
    kind,
  };
  useApp.setState((s) => ({ history: [item, ...s.history].slice(0, MAX_HISTORY) }));
}
