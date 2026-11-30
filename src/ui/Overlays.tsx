import { useEffect, useRef } from 'react';
import { controller } from '../app/controller.ts';
import { SOS_PHRASE } from '../app/session.ts';
import { alarmPulseHz } from '../services/alarm.ts';
import { useApp } from '../store/app-store.ts';

/** SOS alarm (Req 5.2, 5.3): pulses at most twice a second; one big button ends it. */
export function AlarmOverlay() {
  const reduceMotion = useApp((s) => s.settings.reduceMotion);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  const periodS = 1 / alarmPulseHz(reduceMotion);
  return (
    <div
      className="overlay alarm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="alarm-title"
      aria-describedby="alarm-desc"
      style={{ ['--pulse-period' as string]: `${periodS}s` }}
    >
      <div>
        <h2 id="alarm-title">SOS</h2>
        <p id="alarm-desc" aria-live="assertive">
          {SOS_PHRASE}.
        </p>
        <button ref={button} type="button" className="btn" onClick={() => controller().alarmOff()}>
          I&rsquo;m here
        </button>
      </div>
    </div>
  );
}

/** Full-screen text when the browser has no speech voice (Req 2.3). Closes after 8 s or on tap. */
export function FallbackSpeech({ text }: { text: string }) {
  useEffect(() => {
    const id = window.setTimeout(() => controller().dismissFallback(), 8000);
    return () => window.clearTimeout(id);
  }, [text]);
  return (
    <div
      className="overlay fallback-speech"
      role="dialog"
      aria-label="Message"
      onClick={() => controller().dismissFallback()}
    >
      <p>{text}</p>
    </div>
  );
}
