import { useEffect } from 'react';
import type { InputStatus } from '../input/index.ts';
import { setRoute, useApp, type Route } from '../store/app-store.ts';
import { Candle } from '../ui/common.tsx';
import { CalibrationWizard } from '../ui/onboarding/CalibrationWizard.tsx';
import { Onboarding } from '../ui/onboarding/Onboarding.tsx';
import { AlarmOverlay, FallbackSpeech } from '../ui/Overlays.tsx';
import { Phrasebook } from '../ui/phrasebook/Phrasebook.tsx';
import { SettingsScreen } from '../ui/settings/SettingsScreen.tsx';
import { TelegraphScreen } from '../ui/telegraph/TelegraphScreen.tsx';
import { Trainer } from '../ui/trainer/Trainer.tsx';
import { controller } from './controller.ts';

const NAV: { route: Route; label: string }[] = [
  { route: 'telegraph', label: 'Telegraph' },
  { route: 'trainer', label: 'Trainer' },
  { route: 'phrasebook', label: 'Phrasebook' },
  { route: 'settings', label: 'Settings' },
];

const INPUT_STATUS: Record<InputStatus, { text: string; tone: 'ok' | 'warn' }> = {
  ready: { text: 'Listening', tone: 'ok' },
  'no-face': { text: "I can't see you: check the lighting", tone: 'warn' },
  slow: { text: 'Camera running slowly', tone: 'warn' },
  'camera-denied': { text: 'Camera blocked', tone: 'warn' },
  'loading-model': { text: 'Loading face model…', tone: 'warn' },
  'model-error': { text: "Face model didn't load", tone: 'warn' },
};

export function App() {
  const ready = useApp((s) => s.ready);
  const route = useApp((s) => s.route);
  const theme = useApp((s) => s.settings.theme);
  const reduceMotion = useApp((s) => s.settings.reduceMotion);
  const alarm = useApp((s) => s.session.alarm);
  const fallbackText = useApp((s) => s.fallbackText);
  const persistent = useApp((s) => s.persistent);

  useEffect(() => {
    void controller().start();
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle('reduce-motion', reduceMotion);
  }, [theme, reduceMotion]);

  if (!ready) {
    return (
      <main className="page" aria-busy="true">
        <p>Lighting the candles…</p>
      </main>
    );
  }

  const fullScreen = route === 'onboarding' || route === 'calibrate';

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <StatusCandle />
          <h1>Spirit Telegraph</h1>
        </div>
        {!fullScreen && (
          <>
            <StatusChips />
            <nav className="nav" aria-label="Main">
              {NAV.map((n) => (
                <button
                  key={n.route}
                  type="button"
                  className="btn btn-small"
                  aria-current={route === n.route ? 'page' : undefined}
                  onClick={() => setRoute(n.route)}
                >
                  {n.label}
                </button>
              ))}
            </nav>
          </>
        )}
      </header>

      <main className="page" id="main">
        {!persistent && (
          <p className="banner" role="status">
            Settings won&rsquo;t be saved in this window (browser storage is unavailable).
          </p>
        )}
        {route === 'telegraph' && <TelegraphScreen />}
        {route === 'trainer' && <Trainer />}
        {route === 'phrasebook' && <Phrasebook />}
        {route === 'settings' && <SettingsScreen />}
        {route === 'onboarding' && <Onboarding />}
        {route === 'calibrate' && <CalibrationWizard onDone={() => setRoute('settings')} />}
      </main>

      {alarm && <AlarmOverlay />}
      {fallbackText && !alarm && <FallbackSpeech text={fallbackText} />}
    </div>
  );
}

function StatusCandle() {
  const asleep = useApp((s) => s.session.asleep);
  return <Candle lit={!asleep} />;
}

function StatusChips() {
  const asleep = useApp((s) => s.session.asleep);
  const inputStatus = useApp((s) => s.inputStatus);
  const aiStatus = useApp((s) => s.aiStatus);
  const aiEnabled = useApp((s) => s.settings.ai.enabled);
  const online = useApp((s) => s.online);
  const status = asleep
    ? { text: 'Paused: hold 3 s to resume', tone: 'warn' as const }
    : INPUT_STATUS[inputStatus];

  const ai = !aiEnabled
    ? { text: 'AI off', tone: undefined }
    : !online || aiStatus === 'unavailable'
      ? { text: 'AI unavailable offline', tone: 'warn' as const }
      : aiStatus === 'backoff'
        ? { text: 'AI resting', tone: 'warn' as const }
        : { text: 'AI on', tone: 'ghost' as const };

  return (
    <div className="status" role="status" aria-live="polite">
      <span className="chip" data-tone={status.tone}>
        <span className="chip-dot" aria-hidden="true" />
        {status.text}
      </span>
      <span className="chip" data-tone={ai.tone}>
        <span className="chip-dot" aria-hidden="true" />
        {ai.text}
      </span>
      {!online && (
        <span className="chip" data-tone="warn">
          <span className="chip-dot" aria-hidden="true" />
          Offline
        </span>
      )}
    </div>
  );
}
