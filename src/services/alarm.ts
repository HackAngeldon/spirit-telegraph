// SOS alarm (communicator-app Req 5): siren, spoken phrase every 10 s, and a safe visual pulse.
import { SOS_PHRASE } from '../app/session.ts';
import { sirenOff, sirenOn } from './audio.ts';
import { speak, type VoiceSettings } from './speech.ts';

/** The overlay pulses once per second: well under WCAG's 3-flashes-per-second limit. */
export const ALARM_PULSE_HZ = 1;
export const ALARM_SPEAK_INTERVAL_MS = 10_000;

/** Pulse frequency for any settings. Reduced motion slows it further; it never exceeds 2 Hz. */
export function alarmPulseHz(reduceMotion: boolean): number {
  return reduceMotion ? ALARM_PULSE_HZ / 2 : ALARM_PULSE_HZ;
}

let speakTimer: number | null = null;

export function startAlarm(voice: VoiceSettings): void {
  sirenOn();
  const say = () => speak(SOS_PHRASE, voice);
  say();
  if (speakTimer === null) speakTimer = window.setInterval(say, ALARM_SPEAK_INTERVAL_MS);
}

export function stopAlarm(): void {
  sirenOff();
  if (speakTimer !== null) window.clearInterval(speakTimer);
  speakTimer = null;
}
