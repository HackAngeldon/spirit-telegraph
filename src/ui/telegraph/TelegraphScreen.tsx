import { useApp } from '../../store/app-store.ts';
import { BrassKey } from './BrassKey.tsx';
import {
  CaregiverPanel,
  CheatSheet,
  HistoryList,
  SpiritSuggestions,
  YesNoBanner,
} from './Panels.tsx';
import { PaperTape, Telegram } from './Telegram.tsx';

function keyName(key: string | undefined): string {
  if (!key || key === ' ') return 'Space';
  return key.length === 1 ? key.toUpperCase() : key;
}

export function TelegraphScreen() {
  const input = useApp((s) => s.settings.input);
  const yesNo = useApp((s) => s.session.yesNo);
  const twoSwitch = input.mode === 'two-switch';

  const hint = (() => {
    const p = input.primary;
    if (p.source === 'keyboard')
      return (
        <>
          Or use the <kbd>{keyName(p.key)}</kbd> key: tap for a dot, hold for a dash.
        </>
      );
    if (p.source === 'face')
      return (
        <>
          Or use your{' '}
          {p.gesture === 'blink' ? 'blink' : p.gesture === 'mouth' ? 'mouth' : 'eyebrows'}: short
          for a dot, long for a dash.
        </>
      );
    if (p.source === 'gamepad') return <>Or use your switch: short for a dot, long for a dash.</>;
    return <>Tap for a dot, hold for a dash.</>;
  })();

  return (
    <div className="telegraph">
      <CaregiverPanel />

      <div className="telegram-wrap">
        <Telegram />
        <PaperTape />
        <SpiritSuggestions />
      </div>

      <section className="panel key-area" aria-label="Telegraph key">
        {yesNo && <YesNoBanner />}
        <div className="key-row">
          {twoSwitch ? (
            <>
              <BrassKey role="primary" label="Dot" small />
              <BrassKey role="secondary" label="Dash" small />
            </>
          ) : (
            <BrassKey role="primary" label="Telegraph key" />
          )}
        </div>
        <p className="key-hint">
          {twoSwitch ? 'One key sends dots, the other sends dashes.' : hint}
        </p>
      </section>

      <div className="side">
        <CheatSheet />
        <HistoryList />
      </div>
    </div>
  );
}
