// Face adapter (switch-input tasks 4.1–4.3): camera → MediaPipe FaceLandmarker → pure detector.
// Privacy (Req 2.2): frames go from the camera to the on-device model and nowhere else. This file
// never draws a frame to a canvas, never calls toDataURL or toBlob, and never sends anything.
import type {
  FaceLandmarker,
  FaceLandmarkerOptions,
  FaceLandmarkerResult,
} from '@mediapipe/tasks-vision';
import type { EngineInput } from '../engine/index.ts';
import { watchHidden } from './browser.ts';
import {
  FACE_LOST_MS,
  gestureScore,
  initialFaceState,
  stepFace,
  type FaceDetectorState,
} from './face-detector.ts';
import { initialFrameRate, stepFrameRate } from './frame-rate.ts';
import { DEFAULT_WASM_BASE_URL, resolveModelUrl } from './model-source.ts';
import { createSwitchEmitter, monotonic, type SwitchEmitter } from './switch-emitter.ts';
import {
  DEFAULT_GESTURE_THRESHOLDS,
  type Gesture,
  type GestureThresholds,
  type InputSink,
  type InputSource,
  type InputStatus,
  type SwitchProfile,
  type SwitchRole,
} from './types.ts';

export type ScoresListener = (
  scores: Record<Gesture, number>,
  faceFound: boolean,
  t: number,
) => void;

export interface FaceSourceOptions {
  video: HTMLVideoElement;
  /** In timed mode only the primary gesture is used. */
  gestures: { primary: Gesture; secondary?: Gesture };
  thresholds: Partial<Record<Gesture, GestureThresholds>>;
  mode: SwitchProfile['mode'];
  sink: InputSink;
  /** Called on every processed frame, for live meters and calibration. */
  onScores?: ScoresListener;
  modelUrl?: string;
  wasmBaseUrl?: string;
}

/** Why the face source could not start. The status has already been sent to the sink. */
export class FaceSourceError extends Error {
  readonly status: InputStatus;
  constructor(status: InputStatus, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'FaceSourceError';
    this.status = status;
  }
}

/** Consecutive detectForVideo failures before giving up with 'model-error'. */
const MAX_DETECT_ERRORS = 10;
/** HTMLMediaElement.HAVE_CURRENT_DATA */
const HAVE_CURRENT_DATA = 2;

/**
 * Starts the camera and face model and turns gestures into engine inputs. Resolves once both are
 * ready and the detection loop is running. Rejects with a FaceSourceError after reporting
 * 'camera-denied' or 'model-error'. Reports 'loading-model' first, then 'ready', 'no-face' or 'slow'.
 */
export function startFaceSource(opts: FaceSourceOptions): Promise<InputSource> {
  const { gestures, ...rest } = opts;
  const roles: Partial<Record<SwitchRole, Gesture>> = { primary: gestures.primary };
  if (opts.mode === 'two-switch' && gestures.secondary !== undefined) {
    roles.secondary = gestures.secondary; // Req 2.7
  }
  return startFaceRoles({ ...rest, roles });
}

export interface FaceRolesOptions extends Omit<FaceSourceOptions, 'gestures'> {
  /** Which gesture drives each switch role. A role may be left out (another source drives it). */
  roles: Partial<Record<SwitchRole, Gesture>>;
}

/** Like startFaceSource, but any role may be the face (used by startSwitches). */
export async function startFaceRoles(opts: FaceRolesOptions): Promise<InputSource> {
  const { sink } = opts;
  sink.status('loading-model');
  // Load the model while the permission prompt is up.
  const landmarkerPromise = loadLandmarker(
    opts.wasmBaseUrl ?? DEFAULT_WASM_BASE_URL,
    opts.modelUrl,
  );
  landmarkerPromise.catch(() => {}); // Handled below; avoids an unhandled rejection if the camera fails first.

  let stream: MediaStream;
  try {
    stream = await openCamera();
  } catch (cause) {
    landmarkerPromise.then((l) => l.close()).catch(() => {});
    sink.status('camera-denied');
    throw new FaceSourceError('camera-denied', 'The camera is unavailable or was not allowed', {
      cause,
    });
  }

  let landmarker: FaceLandmarker;
  try {
    landmarker = await landmarkerPromise;
  } catch (cause) {
    stopTracks(stream);
    sink.status('model-error');
    throw new FaceSourceError('model-error', 'The face model could not be loaded', { cause });
  }

  attachStream(opts.video, stream);
  return runDetection(opts, stream, landmarker);
}

async function loadLandmarker(wasmBaseUrl: string, modelUrl?: string): Promise<FaceLandmarker> {
  // Req 5.4: MediaPipe is only downloaded once a face gesture is selected.
  const [{ FaceLandmarker, FilesetResolver }, modelAssetPath] = await Promise.all([
    import('@mediapipe/tasks-vision'),
    modelUrl ?? resolveModelUrl(),
  ]);
  const fileset = await FilesetResolver.forVisionTasks(wasmBaseUrl.replace(/\/+$/, ''));
  const options = (delegate: 'GPU' | 'CPU'): FaceLandmarkerOptions => ({
    baseOptions: { modelAssetPath, delegate },
    runningMode: 'VIDEO',
    outputFaceBlendshapes: true,
    numFaces: 1,
  });
  try {
    return await FaceLandmarker.createFromOptions(fileset, options('GPU'));
  } catch {
    // No usable WebGL: the CPU path is slower but works everywhere.
    return FaceLandmarker.createFromOptions(fileset, options('CPU'));
  }
}

async function openCamera(): Promise<MediaStream> {
  const devices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
  if (devices === undefined || typeof devices.getUserMedia !== 'function') {
    throw new Error('getUserMedia is not available (it needs a secure context)');
  }
  return devices.getUserMedia({
    video: { width: 640, height: 480, facingMode: 'user' },
    audio: false,
  });
}

function attachStream(video: HTMLVideoElement, stream: MediaStream): void {
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  // Not awaited: the loop waits until the video has a frame to read. Autoplay rules may refuse.
  Promise.resolve()
    .then(() => video.play())
    .catch(() => {});
}

function stopTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

interface FaceSwitch {
  readonly gesture: Gesture;
  readonly th: GestureThresholds;
  readonly sw: SwitchEmitter;
  state: FaceDetectorState;
}

const NO_SCORES: Record<Gesture, number> = Object.freeze({ blink: 0, brow: 0, mouth: 0 });

function runDetection(
  opts: FaceRolesOptions,
  stream: MediaStream,
  landmarker: FaceLandmarker,
): InputSource {
  const { video, sink } = opts;
  // Two gestures each back-date their own presses, so keep the combined stream in order.
  const emit = monotonic((e) => sink.input(e));
  const switches: FaceSwitch[] = (['primary', 'secondary'] as const).flatMap((role) => {
    const gesture = opts.roles[role];
    if (gesture === undefined) return [];
    const th = opts.thresholds[gesture] ?? DEFAULT_GESTURE_THRESHOLDS[gesture];
    const sw = createSwitchEmitter(opts.mode, role, emit);
    return [{ gesture, th, sw, state: initialFaceState() }];
  });

  let frameRate = initialFrameRate();
  let reported: InputStatus = 'loading-model';
  let faceStatus: 'ready' | 'no-face' | null = null;
  let lastVideoTime = -1;
  /** Time of the last frame given to the model (detectForVideo needs strictly increasing times). */
  let lastFrameAt = Number.NEGATIVE_INFINITY;
  /** Last time a frame arrived, or the loop (re)started looking for one. */
  let quietSince = performance.now();
  let lastLoopAt = quietSince;
  let errors = 0;
  let frame: number | null = null;
  let stopped = false;

  const report = (s: InputStatus) => {
    if (s === reported) return;
    reported = s;
    sink.status(s);
  };

  // Req 3.2: hidden page, nothing stuck. Frames stop while hidden, so restart the rate window too.
  const unwatch = watchHidden(video.ownerDocument, (t) => {
    for (const s of switches) {
      s.sw.cancel(t);
      s.state = { ...s.state, phase: 'idle', armedAt: null };
    }
    frameRate = initialFrameRate();
  });

  const shutdown = (t: number) => {
    if (stopped) return;
    stopped = true;
    if (frame !== null) cancelAnimationFrame(frame);
    unwatch();
    for (const track of stream.getTracks()) track.removeEventListener('ended', onTrackEnded);
    for (const s of switches) s.sw.cancel(t);
    stopTracks(stream);
    if (video.srcObject === stream) video.srcObject = null;
    try {
      landmarker.close();
    } catch {
      // Already closed.
    }
  };

  // The camera was unplugged or permission was revoked mid-session.
  const onTrackEnded = () => {
    report('camera-denied');
    shutdown(performance.now());
  };
  for (const track of stream.getTracks()) track.addEventListener('ended', onTrackEnded);

  const step = (t: number, faceFound: boolean, scores: Record<Gesture, number>) => {
    for (const s of switches) {
      const result = stepFace(s.state, { t, faceFound, scores }, s.gesture, s.th);
      s.state = result.state;
      if (result.status === 'ready' || result.status === 'no-face') faceStatus = result.status;
      for (const input of result.inputs) apply(s.sw, input);
    }
    if (switches.length === 0) faceStatus = faceFound ? 'ready' : 'no-face';
  };

  const processFrame = () => {
    const now = performance.now();
    // The loop itself was paused (hidden tab), so a missing frame is not the camera's fault.
    if (now - lastLoopAt > 1000) quietSince = now;
    lastLoopAt = now;
    if (video.readyState < HAVE_CURRENT_DATA || video.currentTime === lastVideoTime) {
      // No new frame. If the video has stalled, treat it like a lost face so nothing stays down.
      if (now - quietSince > FACE_LOST_MS) {
        step(now, false, NO_SCORES);
        if (faceStatus === 'no-face') report('no-face');
      }
      return;
    }
    lastVideoTime = video.currentTime;
    const t = Math.max(now, lastFrameAt + 1);
    lastFrameAt = t;
    quietSince = t;

    let result: FaceLandmarkerResult;
    try {
      result = landmarker.detectForVideo(video, t);
      errors = 0;
    } catch {
      errors += 1;
      if (errors >= MAX_DETECT_ERRORS) {
        report('model-error');
        shutdown(t);
      }
      return;
    }

    const categories = result.faceBlendshapes[0]?.categories ?? [];
    const faceFound = categories.length > 0;
    const scores = gestureScore(categories);
    step(t, faceFound, scores);
    frameRate = stepFrameRate(frameRate, t); // Req 5.3
    opts.onScores?.(scores, faceFound, t);
    if (faceStatus === 'no-face')
      report('no-face'); // Req 3.3
    else if (faceStatus === 'ready') report(frameRate.slow ? 'slow' : 'ready');
  };

  const loop = () => {
    if (stopped) return;
    processFrame();
    // A sink or listener may have stopped the source during processFrame().
    if (!stopped) frame = requestAnimationFrame(loop);
  };

  frame = requestAnimationFrame(loop);
  return { stop: () => shutdown(performance.now()) };
}

function apply(sw: SwitchEmitter, input: EngineInput): void {
  if (input.kind === 'down') sw.press(input.t);
  else if (input.kind === 'up') sw.release(input.t);
  else if (input.kind === 'cancel') sw.cancel(input.t);
}
