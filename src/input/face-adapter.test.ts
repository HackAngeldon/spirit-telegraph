// Wiring tests for the face adapter with MediaPipe, the camera, the video element and animation
// frames all faked. Real camera behaviour is checked by hand: docs/CAMERA_TEST.md.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FaceSourceError, startFaceSource, type FaceSourceOptions } from './face-adapter.ts';
import { FakeDocument, fakeAnimationFrames, recordingSink } from './test-fakes.ts';
import type { Gesture } from './types.ts';

const mp = vi.hoisted(() => ({
  createFromOptions: vi.fn(),
  forVisionTasks: vi.fn(async (base: string) => ({
    wasmLoaderPath: `${base}/vision_wasm_internal.js`,
    wasmBinaryPath: `${base}/vision_wasm_internal.wasm`,
  })),
}));
vi.mock('@mediapipe/tasks-vision', () => ({
  FaceLandmarker: { createFromOptions: mp.createFromOptions },
  FilesetResolver: { forVisionTasks: mp.forVisionTasks },
}));

class FakeTrack extends EventTarget {
  stop = vi.fn();
}

/** What the fake model sees on the next frame: gesture scores, or null for no face. */
type Frame = Partial<Record<Gesture, number>> | null;

function fakeLandmarker() {
  let next: Frame = {};
  const landmarker = {
    detectForVideo: vi.fn((_video: unknown, _t: number) => {
      const categories =
        next === null
          ? []
          : [
              { categoryName: 'eyeBlinkLeft', score: next.blink ?? 0 },
              { categoryName: 'eyeBlinkRight', score: next.blink ?? 0 },
              { categoryName: 'browInnerUp', score: next.brow ?? 0 },
              { categoryName: 'jawOpen', score: next.mouth ?? 0 },
            ].map((c, index) => ({ ...c, index, displayName: '' }));
      return {
        faceLandmarks: [],
        faceBlendshapes: next === null ? [] : [{ categories, headIndex: 0, headName: '' }],
        facialTransformationMatrixes: [],
      };
    }),
    close: vi.fn(),
    show(frame: Frame) {
      next = frame;
    },
  };
  return landmarker;
}

let now = 0;
let raf: ReturnType<typeof fakeAnimationFrames>;
let doc: FakeDocument;
let track: FakeTrack;
let getUserMedia: ReturnType<typeof vi.fn>;
let landmarker: ReturnType<typeof fakeLandmarker>;
let video: {
  muted: boolean;
  playsInline: boolean;
  srcObject: unknown;
  readyState: number;
  currentTime: number;
  play: ReturnType<typeof vi.fn>;
  ownerDocument: FakeDocument;
};

beforeEach(() => {
  now = 0;
  raf = fakeAnimationFrames();
  doc = new FakeDocument();
  track = new FakeTrack();
  const stream = { getTracks: () => [track] };
  getUserMedia = vi.fn(async () => stream);
  landmarker = fakeLandmarker();
  mp.createFromOptions.mockReset();
  mp.createFromOptions.mockResolvedValue(landmarker);
  video = {
    muted: false,
    playsInline: false,
    srcObject: null,
    readyState: 4,
    currentTime: 0,
    play: vi.fn(async () => {}),
    ownerDocument: doc,
  };
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('requestAnimationFrame', raf.requestAnimationFrame);
  vi.stubGlobal('cancelAnimationFrame', raf.cancelAnimationFrame);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function start(overrides: Partial<FaceSourceOptions> = {}) {
  const sink = recordingSink();
  const onScores = vi.fn();
  const promise = startFaceSource({
    video: video as unknown as HTMLVideoElement,
    gestures: { primary: 'blink' },
    thresholds: {},
    mode: 'timed',
    sink,
    onScores,
    modelUrl: '/test/face.task',
    ...overrides,
  });
  return { sink, onScores, promise };
}

/** Shows `frame` to the model on a new video frame at time t. */
function frameAt(t: number, frame: Frame) {
  now = t;
  video.currentTime += 1 / 30;
  landmarker.show(frame);
  raf.frame(t);
}

describe('face source', () => {
  it('opens the camera, loads the model for video with blendshapes, and reports ready', async () => {
    const { sink, promise } = start();
    await promise;
    expect(getUserMedia).toHaveBeenCalledWith({
      video: { width: 640, height: 480, facingMode: 'user' },
      audio: false,
    });
    expect(mp.forVisionTasks).toHaveBeenCalledWith('/models/wasm');
    expect(mp.createFromOptions).toHaveBeenCalledWith(expect.anything(), {
      baseOptions: { modelAssetPath: '/test/face.task', delegate: 'GPU' },
      runningMode: 'VIDEO',
      outputFaceBlendshapes: true,
      numFaces: 1,
    });
    expect(video.srcObject).not.toBeNull();
    expect(video.muted).toBe(true);
    frameAt(100, { blink: 0.1 });
    expect(sink.statuses).toEqual(['loading-model', 'ready']);
  });

  it('turns a deliberate blink into a back-dated down and an up, and feeds the meters', async () => {
    const { sink, onScores, promise } = start();
    await promise;
    frameAt(1000, { blink: 0.1 });
    frameAt(1033, { blink: 0.8 }); // crosses on
    for (let t = 1066; t <= 1300; t += 33) frameAt(t, { blink: 0.8 });
    frameAt(1400, { blink: 0.1 });
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 1033 },
      { kind: 'up', t: 1400 },
    ]);
    expect(onScores).toHaveBeenCalledWith({ blink: 0.8, brow: 0, mouth: 0 }, true, 1033);
    expect(onScores).toHaveBeenCalledTimes(landmarker.detectForVideo.mock.calls.length);
  });

  it('skips animation frames without a new video frame', async () => {
    const { promise } = start();
    await promise;
    frameAt(100, {});
    now = 110;
    raf.frame(110); // same video frame
    expect(landmarker.detectForVideo).toHaveBeenCalledTimes(1);
  });

  it('uses two gestures as dot and dash in two-switch mode (Req 2.7)', async () => {
    const { sink, promise } = start({
      gestures: { primary: 'brow', secondary: 'mouth' },
      mode: 'two-switch',
    });
    await promise;
    frameAt(0, { brow: 0.9 });
    frameAt(150, { brow: 0.9 });
    frameAt(200, {});
    frameAt(300, { mouth: 0.9 });
    frameAt(450, { mouth: 0.9 });
    frameAt(500, {});
    expect(sink.inputs).toEqual([
      { kind: 'symbol', symbol: '.', t: 0 },
      { kind: 'symbol', symbol: '-', t: 300 },
    ]);
  });

  it('ignores the secondary gesture in timed mode', async () => {
    const { sink, promise } = start({ gestures: { primary: 'brow', secondary: 'mouth' } });
    await promise;
    frameAt(0, { mouth: 0.9 });
    frameAt(200, { mouth: 0.9 });
    frameAt(300, {});
    expect(sink.inputs).toEqual([]);
  });

  it('cancels when the face is lost mid-press and reports no-face (Req 3.1, 3.3)', async () => {
    const { sink, promise } = start();
    await promise;
    frameAt(0, { blink: 0.9 });
    frameAt(300, { blink: 0.9 });
    frameAt(600, null);
    frameAt(900, null);
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 0 },
      { kind: 'cancel', t: 900 },
    ]);
    expect(sink.statuses).toEqual(['loading-model', 'ready', 'no-face']);
    frameAt(1000, { blink: 0.1 });
    expect(sink.statuses.at(-1)).toBe('ready');
  });

  it('cancels when the video stalls mid-press', async () => {
    const { sink, promise } = start();
    await promise;
    frameAt(0, { blink: 0.9 });
    frameAt(300, { blink: 0.9 });
    now = 700;
    raf.frame(700); // no new video frame for 400 ms: keep waiting
    now = 900;
    raf.frame(900); // 600 ms: treat as lost
    expect(sink.inputs.map((i) => i.kind)).toEqual(['down', 'cancel']);
  });

  it('cancels a press when the page becomes hidden (Req 3.2)', async () => {
    const { sink, promise } = start();
    await promise;
    frameAt(0, { blink: 0.9 });
    frameAt(300, { blink: 0.9 });
    doc.setHidden(true, 350);
    frameAt(5000, { blink: 0.9 }); // back, still blinking: a new excursion, not the old press
    expect(sink.inputs).toEqual([
      { kind: 'down', t: 0 },
      { kind: 'cancel', t: 350 },
    ]);
  });

  it('reports slow below 10 fps for 3 s (Req 5.3)', async () => {
    const { sink, promise } = start();
    await promise;
    for (let t = 0; t <= 4000; t += 150) frameAt(t, { blink: 0.1 });
    expect(sink.statuses.at(-1)).toBe('slow');
  });

  it('releases the camera and the model on stop, cancelling a press', async () => {
    const { sink, promise } = start();
    const source = await promise;
    frameAt(0, { blink: 0.9 });
    frameAt(300, { blink: 0.9 });
    now = 400;
    source.stop();
    source.stop();
    expect(sink.inputs.at(-1)).toEqual({ kind: 'cancel', t: 400 });
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(landmarker.close).toHaveBeenCalledTimes(1);
    expect(video.srcObject).toBeNull();
    expect(raf.pending()).toBe(0);
    expect(doc.listeners).toBe(0);
  });

  it('reports camera-denied and rejects when permission is refused', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    const { sink, promise } = start();
    await expect(promise).rejects.toBeInstanceOf(FaceSourceError);
    await expect(promise).rejects.toMatchObject({ status: 'camera-denied' });
    expect(sink.statuses).toEqual(['loading-model', 'camera-denied']);
    await vi.waitFor(() => expect(landmarker.close).toHaveBeenCalled());
  });

  it('reports model-error and frees the camera when the model cannot load', async () => {
    mp.createFromOptions.mockReset();
    mp.createFromOptions.mockRejectedValue(new Error('404'));
    const { sink, promise } = start();
    await expect(promise).rejects.toMatchObject({ status: 'model-error' });
    expect(sink.statuses).toEqual(['loading-model', 'model-error']);
    expect(track.stop).toHaveBeenCalled();
  });

  it('falls back to the CPU when the GPU delegate fails', async () => {
    mp.createFromOptions.mockReset();
    mp.createFromOptions.mockRejectedValueOnce(new Error('no WebGL'));
    mp.createFromOptions.mockResolvedValueOnce(landmarker);
    const { promise } = start();
    await promise;
    expect(mp.createFromOptions).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        baseOptions: { modelAssetPath: '/test/face.task', delegate: 'CPU' },
      }),
    );
  });

  it('reports camera-denied and shuts down if the camera goes away mid-session', async () => {
    const { sink, promise } = start();
    await promise;
    frameAt(0, { blink: 0.9 });
    frameAt(300, { blink: 0.9 });
    track.dispatchEvent(new Event('ended'));
    expect(sink.inputs.map((i) => i.kind)).toEqual(['down', 'cancel']);
    expect(sink.statuses.at(-1)).toBe('camera-denied');
    expect(raf.pending()).toBe(0);
  });
});
