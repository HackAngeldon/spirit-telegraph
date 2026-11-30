// Switch input: keyboard, pointer, gamepad and face sources in, engine inputs and status out.
// Spec: .kiro/specs/switch-input
export {
  DEFAULT_GESTURE_THRESHOLDS,
  DEFAULT_SWITCH_PROFILE,
  type Gesture,
  type GestureThresholds,
  type InputSink,
  type InputSource,
  type InputStatus,
  type SourceKind,
  type SwitchBinding,
  type SwitchProfile,
  type SwitchRole,
} from './types.ts';
export { createInputBus, type InputBus } from './input-bus.ts';
export { startKeyboardSource, type KeyboardSourceOptions } from './keyboard-adapter.ts';
export {
  createPointerSwitch,
  type PointerSwitch,
  type PointerSwitchOptions,
} from './pointer-adapter.ts';
export { startGamepadSource, type GamepadSourceOptions } from './gamepad-adapter.ts';
export {
  FaceSourceError,
  startFaceSource,
  type FaceSourceOptions,
  type ScoresListener,
} from './face-adapter.ts';
export { startSwitches, type StartSwitchesOptions } from './start-switches.ts';
export {
  FACE_LOST_MS,
  gestureScore,
  initialFaceState,
  stepFace,
  type FaceDetectorState,
  type FaceSample,
} from './face-detector.ts';
export { thresholdsFromSamples, timingFromPresses } from './calibration.ts';
