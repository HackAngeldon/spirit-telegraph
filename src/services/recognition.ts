// One-utterance speech recognition for the caregiver panel (communicator-app Req 3).
// Audio is never stored; only the transcript text is returned and kept in memory.

interface RecognitionResultEvent {
  readonly results: ArrayLike<ArrayLike<{ readonly transcript: string }>>;
}
interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
type RecognitionCtor = new () => RecognitionLike;

function ctor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function recognitionSupported(): boolean {
  return ctor() !== null;
}

export type ListenResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'unsupported' | 'denied' | 'no-speech' | 'error' };

export interface Listening {
  readonly result: Promise<ListenResult>;
  cancel(): void;
}

export function listenOnce(lang = navigator.language || 'en-US'): Listening {
  const Ctor = ctor();
  if (!Ctor)
    return { result: Promise.resolve({ ok: false, reason: 'unsupported' }), cancel: () => {} };
  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.continuous = false;

  let settled = false;
  const result = new Promise<ListenResult>((resolve) => {
    const finish = (r: ListenResult) => {
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };
    rec.onresult = (e) => {
      const text = e.results[0]?.[0]?.transcript.trim() ?? '';
      finish(text ? { ok: true, text } : { ok: false, reason: 'no-speech' });
    };
    rec.onerror = (e) =>
      finish({
        ok: false,
        reason:
          e.error === 'not-allowed' || e.error === 'service-not-allowed'
            ? 'denied'
            : e.error === 'no-speech'
              ? 'no-speech'
              : 'error',
      });
    rec.onend = () => finish({ ok: false, reason: 'no-speech' });
  });
  rec.start();
  return { result, cancel: () => rec.abort() };
}
