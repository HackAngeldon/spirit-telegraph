import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startSwitches } from './start-switches.ts';
import { FakeWindow, fakeAnimationFrames, keyEvent, recordingSink } from './test-fakes.ts';
import { DEFAULT_SWITCH_PROFILE, type SwitchProfile } from './types.ts';

vi.mock('@mediapipe/tasks-vision', () => ({
  FaceLandmarker: { createFromOptions: vi.fn(async () => ({ close() {} })) },
  FilesetResolver: { forVisionTasks: vi.fn(async () => ({})) },
}));

let win: FakeWindow;

beforeEach(() => {
  win = new FakeWindow();
  const raf = fakeAnimationFrames();
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', win.document);
  vi.stubGlobal('navigator', { getGamepads: () => [] }); // no camera here
  vi.stubGlobal('requestAnimationFrame', raf.requestAnimationFrame);
  vi.stubGlobal('cancelAnimationFrame', raf.cancelAnimationFrame);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const tap = (key: string, t: number) => {
  win.dispatchEvent(keyEvent('keydown', { t, key, code: key }));
  win.dispatchEvent(keyEvent('keyup', { t: t + 50, key, code: key }));
};

describe('startSwitches', () => {
  it('starts the Space bar in timed mode by default and reports ready', async () => {
    const sink = recordingSink();
    const source = await startSwitches(DEFAULT_SWITCH_PROFILE, sink);
    tap(' ', 10);
    source.stop();
    tap(' ', 100);
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 10 },
      { kind: 'up', t: 60 },
    ]);
    expect(sink.statuses).toEqual(['ready']);
  });

  it('starts both switches in two-switch mode, and only the primary in timed mode', async () => {
    const twoSwitch: SwitchProfile = {
      mode: 'two-switch',
      primary: { source: 'keyboard', key: 'j' },
      secondary: { source: 'keyboard', key: 'k' },
    };
    const sink = recordingSink();
    const source = await startSwitches(twoSwitch, sink);
    tap('j', 10);
    tap('k', 100);
    source.stop();
    expect(sink.inputs).toEqual([
      { kind: 'symbol', symbol: '.', t: 10 },
      { kind: 'symbol', symbol: '-', t: 100 },
    ]);

    const timedSink = recordingSink();
    const timed = await startSwitches({ ...twoSwitch, mode: 'timed' }, timedSink);
    tap('k', 200);
    timed.stop();
    expect(timedSink.inputs).toEqual([]);
  });

  it('leaves the pointer to the UI', async () => {
    const sink = recordingSink();
    const source = await startSwitches({ mode: 'timed', primary: { source: 'pointer' } }, sink);
    tap(' ', 10);
    source.stop();
    expect(sink.inputs).toEqual([]);
  });

  it('keeps the other switch working when the camera is unavailable', async () => {
    const profile: SwitchProfile = {
      mode: 'two-switch',
      primary: { source: 'face', gesture: 'brow' },
      secondary: { source: 'keyboard', key: 'k' },
    };
    const sink = recordingSink();
    const video = {} as HTMLVideoElement;
    const source = await startSwitches(profile, sink, { video });
    tap('k', 10);
    source.stop();
    expect(sink.statuses).toEqual(['loading-model', 'camera-denied']);
    expect(sink.inputs).toEqual([{ kind: 'symbol', symbol: '-', t: 10 }]);
  });
});
