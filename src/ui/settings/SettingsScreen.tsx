import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { controller } from '../../app/controller.ts';
import {
  FACE_TIMING,
  KEYBOARD_TIMING,
  validateSettings,
  type TimingSettings,
} from '../../engine/index.ts';
import type { Gesture, SourceKind, SwitchBinding, SwitchProfile } from '../../input/index.ts';
import { listVoices, onVoicesChanged, speak } from '../../services/speech.ts';
import { setRoute, updateSettings, useApp } from '../../store/app-store.ts';
import { reviveSettings, TELEGRAM_PX_RANGE, type ThemeName } from '../../store/model.ts';
import { parseImport, serializeExport } from '../../store/storage.ts';

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="panel settings-section" id={id} aria-labelledby={`${id}-title`}>
      <div className="panel-title">
        <h2 id={`${id}-title`}>{title}</h2>
      </div>
      {children}
    </section>
  );
}

function Toggle({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  return (
    <div className="field-row">
      <input
        type="checkbox"
        id={label}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <label htmlFor={label}>
        {label}
        {hint && <span className="hint"> · {hint}</span>}
      </label>
    </div>
  );
}

function Slider(props: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="field">
      <label htmlFor={props.id}>
        {props.label}:{' '}
        <strong>
          {props.value}
          {props.unit}
        </strong>
      </label>
      <input
        id={props.id}
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </div>
  );
}

const SOURCE_LABELS: Record<SourceKind, string> = {
  keyboard: 'A keyboard key',
  pointer: 'The on-screen key only (touch or mouse)',
  gamepad: 'A switch or gamepad button',
  face: 'A face gesture (webcam)',
};
const GESTURE_LABELS: Record<Gesture, string> = {
  brow: 'Eyebrow raise',
  blink: 'Long blink',
  mouth: 'Open mouth',
};

function keyLabel(key: string | undefined) {
  return !key || key === ' ' ? 'Space' : key;
}

function KeyCapture({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (key: string) => void;
}) {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key !== 'Escape') onChange(e.key);
      setWaiting(false);
    };
    window.addEventListener('keydown', onKey, { capture: true, once: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [waiting, onChange]);
  return (
    <button type="button" className="btn" onClick={() => setWaiting(true)} aria-live="polite">
      {waiting ? 'Press any key… (Esc cancels)' : `Key: ${keyLabel(value)} · change`}
    </button>
  );
}

function BindingEditor({
  binding,
  onChange,
  other,
}: {
  binding: SwitchBinding;
  onChange: (b: SwitchBinding) => void;
  other?: SwitchBinding;
}) {
  if (binding.source === 'keyboard')
    return <KeyCapture value={binding.key} onChange={(key) => onChange({ ...binding, key })} />;
  if (binding.source === 'gamepad') {
    return (
      <div className="field">
        <label htmlFor="gp-button">Button number</label>
        <select
          id="gp-button"
          value={binding.button ?? 0}
          onChange={(e) => onChange({ ...binding, button: Number(e.target.value) })}
        >
          {Array.from({ length: 16 }, (_, i) => (
            <option key={i} value={i}>
              Button {i}
            </option>
          ))}
        </select>
      </div>
    );
  }
  if (binding.source === 'face') {
    return (
      <div className="field">
        <label htmlFor={`gesture-${other ? 'b' : 'a'}`}>Gesture</label>
        <select
          id={`gesture-${other ? 'b' : 'a'}`}
          value={binding.gesture ?? 'brow'}
          onChange={(e) => onChange({ ...binding, gesture: e.target.value as Gesture })}
        >
          {(Object.keys(GESTURE_LABELS) as Gesture[]).map((g) => (
            <option key={g} value={g} disabled={other?.gesture === g}>
              {GESTURE_LABELS[g]}
            </option>
          ))}
        </select>
      </div>
    );
  }
  return null;
}

function defaultBinding(source: SourceKind, secondary = false): SwitchBinding {
  switch (source) {
    case 'keyboard':
      return { source, key: secondary ? 'Enter' : ' ' };
    case 'gamepad':
      return { source, button: secondary ? 1 : 0 };
    case 'face':
      return { source, gesture: secondary ? 'mouth' : 'brow' };
    case 'pointer':
      return { source };
  }
}

function InputSection() {
  const input = useApp((s) => s.settings.input);
  const timing = useApp((s) => s.settings.timing);
  const setInput = (next: SwitchProfile) => updateSettings({ input: next });

  const chooseSource = (source: SourceKind) => {
    const next: SwitchProfile = {
      ...input,
      primary: defaultBinding(source),
      secondary: input.mode === 'two-switch' ? defaultBinding(source, true) : input.secondary,
    };
    // Faces are slower than fingers: start from the face timing preset.
    const preset = source === 'face' ? FACE_TIMING : KEYBOARD_TIMING;
    updateSettings({
      input: next,
      timing: {
        ...timing,
        dashThresholdMs: preset.dashThresholdMs,
        letterPauseMs: preset.letterPauseMs,
      },
    });
    controller().resetEngine();
  };

  return (
    <Section id="input" title="Input">
      <fieldset style={{ border: 'none', padding: 0, margin: '0 0 1rem' }}>
        <legend className="hint">What does this person use as a switch?</legend>
        {(Object.keys(SOURCE_LABELS) as SourceKind[]).map((source) => (
          <div className="field-row" key={source}>
            <input
              type="radio"
              id={`src-${source}`}
              name="source"
              checked={input.primary.source === source}
              onChange={() => chooseSource(source)}
            />
            <label htmlFor={`src-${source}`}>{SOURCE_LABELS[source]}</label>
          </div>
        ))}
      </fieldset>
      <BindingEditor
        binding={input.primary}
        onChange={(primary) => setInput({ ...input, primary })}
        other={undefined}
      />
      <Toggle
        label="Two switches (one for dots, one for dashes)"
        hint="less timing, less tiring"
        checked={input.mode === 'two-switch'}
        onChange={(on) =>
          setInput({
            ...input,
            mode: on ? 'two-switch' : 'timed',
            secondary: on
              ? (input.secondary ?? defaultBinding(input.primary.source, true))
              : input.secondary,
          })
        }
      />
      {input.mode === 'two-switch' && input.secondary && input.primary.source !== 'pointer' && (
        <>
          <p className="hint">Dash switch:</p>
          <BindingEditor
            binding={input.secondary}
            onChange={(secondary) => setInput({ ...input, secondary })}
            other={input.primary}
          />
        </>
      )}
      <div className="field-row">
        <button type="button" className="btn btn-primary" onClick={() => setRoute('calibrate')}>
          Calibrate {input.primary.source === 'face' ? 'gesture and timing' : 'timing'}
        </button>
      </div>
    </Section>
  );
}

function TimingSection() {
  const timing = useApp((s) => s.settings.timing);
  const [errors, setErrors] = useState<string[]>([]);
  const set = (patch: Partial<TimingSettings>) => {
    const next = { ...timing, ...patch };
    const problems = validateSettings(next);
    setErrors(
      problems.map((p) =>
        p.kind === 'range' ? `${p.field} ${p.message}` : `Control ${p.problem.kind}`,
      ),
    );
    if (problems.length === 0) {
      updateSettings({ timing: next });
      controller().resetEngine();
    }
  };
  const [dMin, dMax] = timing.dashThresholdBounds;
  const [lMin, lMax] = timing.letterPauseBounds;
  return (
    <Section id="timing" title="Timing">
      <Slider
        id="dash"
        label="Dash starts at"
        value={Math.round(timing.dashThresholdMs)}
        min={dMin}
        max={dMax}
        step={10}
        unit=" ms"
        onChange={(v) => set({ dashThresholdMs: v })}
      />
      <Slider
        id="letter"
        label="Letter ends after a pause of"
        value={Math.round(timing.letterPauseMs)}
        min={lMin}
        max={lMax}
        step={50}
        unit=" ms"
        onChange={(v) => set({ letterPauseMs: v })}
      />
      <Toggle
        label="Adapt to my rhythm"
        hint="follows you as you speed up or tire"
        checked={timing.adaptive}
        onChange={(adaptive) => set({ adaptive })}
      />
      <Toggle
        label="Add a space after a long pause"
        hint="off: send SPACE yourself"
        checked={timing.autoWordSpace}
        onChange={(autoWordSpace) => set({ autoWordSpace })}
      />
      {timing.autoWordSpace && (
        <Slider
          id="word"
          label="Word ends after"
          value={timing.wordPauseMs}
          min={1000}
          max={8000}
          step={100}
          unit=" ms"
          onChange={(v) => set({ wordPauseMs: v })}
        />
      )}
      <Slider
        id="sleep"
        label="Hold to pause or resume input"
        value={timing.sleepHoldMs}
        min={dMax + 100}
        max={8000}
        step={100}
        unit=" ms"
        onChange={(v) => set({ sleepHoldMs: v })}
      />
      <Slider
        id="minpress"
        label="Ignore presses shorter than"
        value={timing.minPressMs}
        min={10}
        max={dMin - 10}
        step={5}
        unit=" ms"
        onChange={(v) => set({ minPressMs: v })}
      />
      {errors.length > 0 && (
        <ul className="error-text" role="alert">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function VoiceSection() {
  const voice = useApp((s) => s.settings.voice);
  const [voices, setVoices] = useState(() => listVoices());
  useEffect(() => onVoicesChanged(() => setVoices(listVoices())), []);
  const set = (patch: Partial<typeof voice>) => updateSettings({ voice: { ...voice, ...patch } });
  return (
    <Section id="voice" title="Voice">
      {voices.length === 0 ? (
        <p className="hint">
          This browser has no speech voices, so messages will be shown full-screen instead.
        </p>
      ) : (
        <div className="field">
          <label htmlFor="voice-name">Voice</label>
          <select
            id="voice-name"
            value={voice.name ?? ''}
            onChange={(e) => set({ name: e.target.value || undefined })}
          >
            <option value="">Browser default</option>
            {voices.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        </div>
      )}
      <Slider
        id="rate"
        label="Speed"
        value={voice.rate}
        min={0.5}
        max={2}
        step={0.1}
        unit="×"
        onChange={(rate) => set({ rate })}
      />
      <Slider
        id="pitch"
        label="Pitch"
        value={voice.pitch}
        min={0}
        max={2}
        step={0.1}
        unit=""
        onChange={(pitch) => set({ pitch })}
      />
      <button
        type="button"
        className="btn"
        onClick={() => speak('Hello. This is my voice.', voice, { interrupt: true })}
      >
        Test the voice
      </button>
    </Section>
  );
}

function DisplaySection() {
  const settings = useApp((s) => s.settings);
  const themes: { id: ThemeName; label: string }[] = [
    { id: 'seance', label: 'Séance (candlelit)' },
    { id: 'contrast-dark', label: 'High contrast, dark' },
    { id: 'contrast-light', label: 'High contrast, light' },
  ];
  return (
    <Section id="display" title="Display and sound">
      <fieldset style={{ border: 'none', padding: 0, margin: '0 0 1rem' }}>
        <legend className="hint">Theme</legend>
        {themes.map((t) => (
          <div className="field-row" key={t.id}>
            <input
              type="radio"
              id={`theme-${t.id}`}
              name="theme"
              checked={settings.theme === t.id}
              onChange={() => updateSettings({ theme: t.id })}
            />
            <label htmlFor={`theme-${t.id}`}>{t.label}</label>
          </div>
        ))}
      </fieldset>
      <Slider
        id="telegram-size"
        label="Message text size"
        value={settings.telegramPx}
        min={TELEGRAM_PX_RANGE[0]}
        max={TELEGRAM_PX_RANGE[1]}
        step={2}
        unit=" px"
        onChange={(telegramPx) => updateSettings({ telegramPx })}
      />
      <Toggle
        label="Reduce motion"
        checked={settings.reduceMotion}
        onChange={(reduceMotion) => updateSettings({ reduceMotion })}
      />
      <Toggle
        label="Key tone (sidetone)"
        checked={settings.sounds.sidetone}
        onChange={(sidetone) => updateSettings({ sounds: { ...settings.sounds, sidetone } })}
      />
      <Toggle
        label="Stamp click for each letter"
        checked={settings.sounds.stamp}
        onChange={(stamp) => updateSettings({ sounds: { ...settings.sounds, stamp } })}
      />
      <Toggle
        label="Low tone for “not a letter”"
        checked={settings.sounds.unknown}
        onChange={(unknown) => updateSettings({ sounds: { ...settings.sounds, unknown } })}
      />
      <p className="hint">The SOS alarm always sounds, whatever these settings say.</p>
    </Section>
  );
}

function AiSection() {
  const ai = useApp((s) => s.settings.ai);
  const [confirming, setConfirming] = useState(false);
  const [forgotten, setForgotten] = useState(false);
  return (
    <Section id="ai" title="AI suggestions">
      <p>
        Off by default. When on, Spirit Telegraph sends <strong>only</strong> the message being
        written and the caregiver&rsquo;s last question (from the last minute) to an AI model to
        suggest replies. Camera images and audio are never sent. Suggestions are never spoken unless
        chosen.
      </p>
      {ai.enabled ? (
        <div className="field-row">
          <button
            type="button"
            className="btn"
            onClick={() => updateSettings({ ai: { ...ai, enabled: false } })}
          >
            Turn AI suggestions off
          </button>
          <span className="chip" data-tone="ghost">
            <span className="chip-dot" aria-hidden="true" /> AI on
          </span>
        </div>
      ) : confirming ? (
        <div className="notice">
          <p>
            Turn on AI suggestions? Message text and the caregiver&rsquo;s question will be sent to
            the AI service over the internet.
          </p>
          <div className="field-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                updateSettings({ ai: { ...ai, enabled: true } });
                setConfirming(false);
              }}
            >
              Yes, turn on
            </button>
            <button type="button" className="btn" onClick={() => setConfirming(false)}>
              Not now
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => setConfirming(true)}>
          Turn AI suggestions on…
        </button>
      )}
      <Toggle
        label="Also share my phrasebook phrases"
        hint="helps the AI suggest things you often say"
        checked={ai.sharePhrases}
        onChange={(sharePhrases) => updateSettings({ ai: { ...ai, sharePhrases } })}
      />
      <div className="field-row">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() =>
            void controller()
              .forgetHistory()
              .then(() => setForgotten(true))
          }
        >
          Forget my word history
        </button>
        {forgotten && <span role="status">Done. Learned words were deleted.</span>}
      </div>
    </Section>
  );
}

function DataSection() {
  const [message, setMessage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const exportData = async () => {
    const { phrasebook, history } = useApp.getState();
    const { settings, learned } = await controller().readAll();
    const blob = new Blob(
      [serializeExport({ version: 1, settings, phrasebook, history, learned })],
      { type: 'application/json' },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spirit-telegraph-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage('Exported. Keep the file somewhere safe.');
  };

  const importData = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const result = parseImport(await file.text());
    if (!result.ok) {
      setMessage(result.reason);
      return;
    }
    const { data } = result;
    useApp.setState({
      settings: reviveSettings(data.settings),
      phrasebook: data.phrasebook,
      history: [...data.history],
    });
    await controller().writeLearned(data.learned);
    controller().resetEngine();
    setMessage('Imported. Everything was restored.');
  };

  return (
    <Section id="data" title="Your data">
      <p className="hint">Everything stays in this browser. Nothing is stored on a server.</p>
      <div className="field-row" style={{ flexWrap: 'wrap' }}>
        <button type="button" className="btn" onClick={() => void exportData()}>
          Export my data
        </button>
        <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
          Import from a file…
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => void importData(e)}
        />
      </div>
      {message && <p role="status">{message}</p>}
      {confirmDelete ? (
        <div className="notice">
          <p>
            Delete all settings, shortcuts, history and learned words from this browser? This
            can&rsquo;t be undone.
          </p>
          <div className="field-row">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void controller().deleteEverything()}
            >
              Delete everything
            </button>
            <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>
              Keep my data
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(true)}>
          Delete all data…
        </button>
      )}
    </Section>
  );
}

export function SettingsScreen() {
  return (
    <div className="two-col">
      <div className="stack">
        <InputSection />
        <TimingSection />
        <AiSection />
      </div>
      <div className="stack">
        <VoiceSection />
        <DisplaySection />
        <DataSection />
        <Section id="about" title="About">
          <p className="notice">
            Spirit Telegraph is <strong>not a medical device</strong>. The SOS alarm adds to, and
            never replaces, a nurse-call or emergency system.
          </p>
          <button type="button" className="btn" onClick={() => setRoute('onboarding')}>
            Run the setup again
          </button>
        </Section>
      </div>
    </div>
  );
}
