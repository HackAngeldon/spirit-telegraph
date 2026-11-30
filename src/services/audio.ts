// Sound effects with Web Audio: no audio files, so everything works offline.

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
  ctx ??= new AudioContext();
  return ctx;
}

/** Browsers start audio suspended until a user gesture. Call this from any press or click. */
export function unlockAudio(): void {
  const a = audio();
  if (a && a.state === 'suspended') void a.resume();
}

function tone(
  freq: number,
  durationS: number,
  volume: number,
  type: OscillatorType = 'sine',
): void {
  const a = audio();
  if (!a) return;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const now = a.currentTime;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.005);
  gain.gain.setValueAtTime(volume, now + Math.max(0.005, durationS - 0.01));
  gain.gain.linearRampToValueAtTime(0, now + durationS);
  osc.connect(gain).connect(a.destination);
  osc.start(now);
  osc.stop(now + durationS + 0.02);
}

// --- Sidetone: a steady 600 Hz tone while the key is down ------------------

let sidetone: { osc: OscillatorNode; gain: GainNode } | null = null;

export function sidetoneOn(): void {
  const a = audio();
  if (!a || sidetone) return;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.frequency.value = 600;
  gain.gain.setValueAtTime(0, a.currentTime);
  gain.gain.linearRampToValueAtTime(0.12, a.currentTime + 0.005);
  osc.connect(gain).connect(a.destination);
  osc.start();
  sidetone = { osc, gain };
}

export function sidetoneOff(): void {
  const a = audio();
  if (!a || !sidetone) return;
  const { osc, gain } = sidetone;
  sidetone = null;
  gain.gain.cancelScheduledValues(a.currentTime);
  gain.gain.setValueAtTime(gain.gain.value, a.currentTime);
  gain.gain.linearRampToValueAtTime(0, a.currentTime + 0.008);
  osc.stop(a.currentTime + 0.02);
}

/** A short click when a letter is stamped onto the telegram. */
export function stampSound(): void {
  tone(1400, 0.03, 0.08, 'square');
}

/** A soft low tone for "not a letter". */
export function unknownSound(): void {
  tone(196, 0.25, 0.1, 'triangle');
}

/** Plays a Morse code (e.g. ".-") at the given dot length, for the trainer. Returns its duration in ms. */
export function playCode(code: string, unitMs = 90): number {
  const a = audio();
  if (!a) return 0;
  let t = a.currentTime + 0.05;
  for (const symbol of code) {
    const length = (symbol === '.' ? 1 : 3) * (unitMs / 1000);
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.frequency.value = 600;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.12, t + 0.005);
    gain.gain.setValueAtTime(0.12, t + length - 0.005);
    gain.gain.linearRampToValueAtTime(0, t + length);
    osc.connect(gain).connect(a.destination);
    osc.start(t);
    osc.stop(t + length + 0.01);
    t += length + unitMs / 1000;
  }
  return Math.round((t - a.currentTime) * 1000);
}

// --- Alarm siren ------------------------------------------------------------

let siren: { osc: OscillatorNode; gain: GainNode; timer: number } | null = null;

/** A loud two-tone siren that ignores the mute settings (communicator-app Req 5.2). */
export function sirenOn(): void {
  const a = audio();
  if (!a || siren) return;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = 'sawtooth';
  osc.frequency.value = 880;
  gain.gain.value = 0.25;
  osc.connect(gain).connect(a.destination);
  osc.start();
  let high = true;
  const timer = window.setInterval(() => {
    high = !high;
    osc.frequency.setValueAtTime(high ? 880 : 660, a.currentTime);
  }, 500);
  siren = { osc, gain, timer };
}

export function sirenOff(): void {
  if (!siren) return;
  window.clearInterval(siren.timer);
  siren.osc.stop();
  siren = null;
}
