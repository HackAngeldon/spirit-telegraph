// Wires the real-time pipeline: switches → engine → composer → speech / alarm / history,
// with predictions alongside. Pure logic lives in session.ts; this file runs the side effects.
import { currentPartialWord, type Control, type EngineInput } from '../engine/index.ts';
import {
  createPointerSwitch,
  startSwitches,
  type Gesture,
  type InputSink,
  type InputSource,
  type SwitchProfile,
  type SwitchRole,
} from '../input/index.ts';
import { createPredictor, type Predictor } from '../predict/index.ts';
import { startAlarm, stopAlarm } from '../services/alarm.ts';
import {
  sidetoneOff,
  sidetoneOn,
  stampSound,
  unknownSound,
  unlockAudio,
} from '../services/audio.ts';
import { listVoices, speak } from '../services/speech.ts';
import { addHistory, useApp, type SessionView } from '../store/app-store.ts';
import { reviveSettings, DEFAULT_PHRASEBOOK, type Settings } from '../store/model.ts';
import { KEYS, openStorage, type KeyValueStorage } from '../store/storage.ts';
import {
  initialSessionState,
  reduceSession,
  tapeOf,
  type SessionEffect,
  type SessionInput,
  type SessionState,
} from './session.ts';

export type InputConsumer = (input: EngineInput) => void;
type ScoresListener = (scores: Record<Gesture, number>, faceFound: boolean, t: number) => void;

const TICK_MS = 50;
const HEARD_FRESH_MS = 60_000;

class Controller {
  private storage: KeyValueStorage | null = null;
  private predictor: Predictor | null = null;
  private session: SessionState = initialSessionState(useApp.getState().settings.timing);
  private sources: InputSource | null = null;
  private consumer: InputConsumer | null = null;
  private tickTimer: number | null = null;
  private scoresListeners = new Set<ScoresListener>();
  private rawListeners = new Set<InputConsumer>();
  private started = false;
  readonly video: HTMLVideoElement;
  private inputKey = '';

  constructor() {
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.setAttribute('aria-hidden', 'true');
    this.video.className = 'camera-video';
    // Kept in the document (off-screen) so it keeps decoding frames; the camera preview borrows it.
    document.body.appendChild(this.video);
  }

  /** The sink every switch source feeds. */
  readonly sink: InputSink = {
    input: (e) => this.handleInput(e),
    status: (s) => useApp.setState({ inputStatus: s }),
  };

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    this.storage = await openStorage();
    const [settings, phrasebook, history] = await Promise.all([
      this.storage.get(KEYS.settings),
      this.storage.get(KEYS.phrasebook),
      this.storage.get(KEYS.history),
    ]);
    const revived = reviveSettings(settings);
    useApp.setState({
      settings: revived,
      phrasebook: isRecord(phrasebook)
        ? (phrasebook as Record<string, string>)
        : DEFAULT_PHRASEBOOK,
      history: Array.isArray(history) ? history : [],
      persistent: this.storage.persistent,
      route: revived.onboarded ? 'telegraph' : 'onboarding',
    });
    this.session = initialSessionState(revived.timing);

    const storage = this.storage;
    this.predictor = createPredictor({
      aiEnabled: () => useApp.getState().settings.ai.enabled,
      sharePhrases: () => useApp.getState().settings.ai.sharePhrases,
      savedPhrases: () => Object.values(useApp.getState().phrasebook),
      storage: {
        get: (k) => storage.get(k),
        set: (k, v) => storage.set(k, v),
        del: (k) => storage.del(k),
      },
      online: () => navigator.onLine,
    });
    this.predictor.onSuggestions((u) => {
      useApp.setState({ suggestions: u.list });
      this.session = {
        ...this.session,
        composer: { ...this.session.composer, highlight: u.highlighted },
      };
      this.publish();
    });
    this.predictor.onAiStatus((aiStatus) => useApp.setState({ aiStatus }));
    useApp.setState({ aiStatus: this.predictor.aiStatus() });

    // Persist settings, phrasebook and history whenever they change.
    useApp.subscribe((state, prev) => {
      if (state.settings !== prev.settings) {
        void storage.set(KEYS.settings, state.settings);
        if (state.settings.input !== prev.settings.input) void this.restartSources();
        if (state.settings.ai !== prev.settings.ai) this.refreshPredictions();
      }
      if (state.phrasebook !== prev.phrasebook) void storage.set(KEYS.phrasebook, state.phrasebook);
      if (state.history !== prev.history) void storage.set(KEYS.history, state.history);
    });

    window.addEventListener('online', () => useApp.setState({ online: true }));
    window.addEventListener('offline', () => useApp.setState({ online: false }));
    window.addEventListener('pointerdown', unlockAudio, { capture: true });
    window.addEventListener('keydown', unlockAudio, { capture: true });

    listVoices(); // starts the browser loading its voice list early
    this.tickTimer = window.setInterval(
      () => this.handleInput({ kind: 'tick', t: performance.now() }),
      TICK_MS,
    );
    await this.predictor.ready.catch(() => {});
    await this.restartSources();
    this.refreshPredictions();
    useApp.setState({ ready: true });
  }

  /** Stops switches, ticks and the alarm (used by hot reload in development). */
  stop(): void {
    if (this.tickTimer !== null) window.clearInterval(this.tickTimer);
    this.tickTimer = null;
    this.sources?.stop();
    this.sources = null;
    this.predictor?.dispose();
    stopAlarm();
    this.started = false;
  }

  /** Starts the adapters the switch profile needs (keyboard, gamepad, face). */
  async restartSources(): Promise<void> {
    const { input } = useApp.getState().settings;
    const key = JSON.stringify(input);
    if (key === this.inputKey && this.sources) return;
    this.inputKey = key;
    this.sources?.stop();
    this.sources = null;
    useApp.setState({ inputStatus: 'ready' });
    try {
      this.sources = await startSwitches(input, this.sink, {
        video: this.video,
        onScores: (scores, faceFound, t) => {
          for (const l of this.scoresListeners) l(scores, faceFound, t);
        },
      });
    } catch {
      // Status (camera-denied / model-error) has already been reported through the sink.
    }
  }

  /** Handlers for an on-screen key. */
  pointerSwitch(role: SwitchRole, mode: SwitchProfile['mode']) {
    return createPointerSwitch({ role, mode, sink: this.sink });
  }

  /** Routes switch input to a screen (trainer, calibration, onboarding). Pass null to restore. */
  setConsumer(consumer: InputConsumer | null): void {
    this.consumer = consumer;
    if (this.session.keyDown)
      this.dispatch({ kind: 'engine', input: { kind: 'cancel', t: performance.now() } });
  }

  /** Raw switch input regardless of consumer, for meters and the brass key animation. */
  onRawInput(listener: InputConsumer): () => void {
    this.rawListeners.add(listener);
    return () => this.rawListeners.delete(listener);
  }

  onScores(listener: ScoresListener): () => void {
    this.scoresListeners.add(listener);
    return () => this.scoresListeners.delete(listener);
  }

  // --- Caregiver and UI actions ------------------------------------------------

  setHeard(text: string): void {
    const trimmed = text.trim();
    useApp.setState({ heard: trimmed ? { text: trimmed, at: performance.now() } : null });
    this.refreshPredictions();
  }

  enterYesNo(): void {
    this.dispatch({ kind: 'yes-no', t: performance.now() });
  }

  cancelYesNo(): void {
    this.dispatch({ kind: 'yes-no-cancel' });
  }

  pickSuggestion(index: number): void {
    this.dispatch({ kind: 'pick', index });
  }

  repeat(text: string): void {
    this.dispatch({ kind: 'repeat', text });
  }

  clearMessage(): void {
    this.dispatch({ kind: 'clear' });
  }

  alarmOff(): void {
    this.dispatch({ kind: 'alarm-off' });
  }

  dismissFallback(): void {
    useApp.setState({ fallbackText: null });
  }

  async forgetHistory(): Promise<void> {
    await this.predictor?.forget();
    this.refreshPredictions();
  }

  async readAll(): Promise<{ settings: Settings; learned: unknown }> {
    return { settings: useApp.getState().settings, learned: await this.storage?.get(KEYS.learned) };
  }

  async writeLearned(learned: unknown): Promise<void> {
    if (learned === undefined) await this.storage?.del(KEYS.learned);
    else await this.storage?.set(KEYS.learned, learned);
  }

  async deleteEverything(): Promise<void> {
    stopAlarm();
    await Promise.all(Object.values(KEYS).map((k) => this.storage?.del(k)));
    window.location.reload();
  }

  /** Re-seeds the engine after timing settings change. */
  resetEngine(): void {
    const timing = useApp.getState().settings.timing;
    this.session = {
      ...initialSessionState(timing),
      composer: this.session.composer,
      alarm: this.session.alarm,
    };
    this.publish();
  }

  // --- Internals -------------------------------------------------------------

  private handleInput(input: EngineInput): void {
    if (input.kind !== 'tick') for (const l of this.rawListeners) l(input);
    if (this.consumer) {
      this.consumer(input);
      // While a screen owns the switch, the session only keeps receiving ticks (timeouts).
      if (input.kind !== 'tick') return;
    }
    this.dispatch({ kind: 'engine', input });
  }

  /** On-screen control buttons (Space, Erase, Speak...). */
  control(control: Control): void {
    this.dispatch({ kind: 'control', control });
  }

  private dispatch(input: SessionInput): void {
    const { settings, suggestions, phrasebook } = useApp.getState();
    const before = this.session;
    const result = reduceSession(before, input, {
      settings: settings.timing,
      suggestions,
      phrasebook,
    });
    this.session = result.state;
    for (const effect of result.effects) this.run(effect, settings);
    // The predictor merges late AI results against the highlight it last saw, so tell it when
    // NEXT moves the highlight (text changes already refresh it via the 'text-changed' effect).
    const textChanged = result.effects.some((e) => e.type === 'text-changed');
    if (!textChanged && result.state.composer.highlight !== before.composer.highlight)
      this.refreshPredictions();
    if (result.state !== before) this.publish();
  }

  private run(effect: SessionEffect, settings: Settings): void {
    switch (effect.type) {
      case 'speak': {
        const showText = () => useApp.setState({ fallbackText: effect.text });
        if (!speak(effect.text, settings.voice, { interrupt: true, onError: showText })) showText();
        if (effect.kind === 'utterance') void this.predictor?.learn(effect.text);
        break;
      }
      case 'history':
        addHistory(effect.text, effect.kind);
        break;
      case 'start-alarm':
        startAlarm(settings.voice);
        break;
      case 'stop-alarm':
        stopAlarm();
        break;
      case 'key':
        if (settings.sounds.sidetone) {
          if (effect.down) sidetoneOn();
          else sidetoneOff();
        }
        break;
      case 'stamp':
        if (settings.sounds.stamp) stampSound();
        break;
      case 'unknown':
        if (settings.sounds.unknown) unknownSound();
        break;
      case 'text-changed':
        this.refreshPredictions();
        break;
    }
  }

  private refreshPredictions(): void {
    if (!this.predictor) return;
    const { heard, suggestions } = useApp.getState();
    const now = performance.now();
    const fresh = heard && now - heard.at < HEARD_FRESH_MS ? heard : null;
    const text = this.session.composer.text;
    this.predictor.update({
      text,
      partialWord: currentPartialWord(text),
      heard: fresh?.text ?? null,
      heardAt: fresh?.at ?? null,
      previous: [...suggestions],
      highlighted: this.session.composer.highlight,
    });
  }

  private publish(): void {
    const s = this.session;
    const view: SessionView = {
      tape: tapeOf(s),
      text: s.composer.text,
      highlight: s.composer.highlight,
      yesNo: s.yesNo !== null,
      alarm: s.alarm !== null,
      asleep: s.engine.asleep,
      keyDown: s.keyDown,
      lastUnknownAt: s.lastUnknownAt,
      lastCommit: s.lastCommit,
    };
    const prev = useApp.getState().session;
    if (!shallowEqual(view, prev)) useApp.setState({ session: view });
  }
}

function isRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function shallowEqual(a: SessionView, b: SessionView): boolean {
  return (Object.keys(a) as (keyof SessionView)[]).every((k) => a[k] === b[k]);
}

let instance: Controller | null = null;

export function controller(): Controller {
  instance ??= new Controller();
  return instance;
}
