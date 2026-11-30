// Text-to-speech with the Web Speech API (communicator-app Req 2).

export interface VoiceSettings {
  readonly name?: string;
  readonly rate: number;
  readonly pitch: number;
}

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function listVoices(): SpeechSynthesisVoice[] {
  return speechSupported() ? window.speechSynthesis.getVoices() : [];
}

/** Calls back whenever the browser's voice list changes (it loads asynchronously). */
export function onVoicesChanged(cb: () => void): () => void {
  if (!speechSupported()) return () => {};
  window.speechSynthesis.addEventListener('voiceschanged', cb);
  return () => window.speechSynthesis.removeEventListener('voiceschanged', cb);
}

/**
 * Speaks the text. Returns false when the browser can't speak at all; calls `onError` if speaking
 * fails later. Either way the caller shows the text full-screen instead (Req 2.3).
 * The voice list loads asynchronously, so an empty list just means "use the default voice".
 */
export function speak(
  text: string,
  voice: VoiceSettings,
  { interrupt = false, onError }: { interrupt?: boolean; onError?: () => void } = {},
): boolean {
  if (!speechSupported()) return false;
  const utterance = new SpeechSynthesisUtterance(text);
  const voices = listVoices();
  const chosen = voices.find((v) => v.name === voice.name) ?? voices.find((v) => v.default);
  if (chosen) {
    utterance.voice = chosen;
    utterance.lang = chosen.lang;
  }
  utterance.rate = voice.rate;
  utterance.pitch = voice.pitch;
  utterance.onerror = (e) => {
    // Cancelling our own earlier utterance is not a failure.
    if (e.error !== 'interrupted' && e.error !== 'canceled') onError?.();
  };
  if (interrupt) window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeaking(): void {
  if (speechSupported()) window.speechSynthesis.cancel();
}
