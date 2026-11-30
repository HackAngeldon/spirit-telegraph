// Starts every adapter a switch profile needs. The pointer (brass key) is wired by the UI.
import { globalDocument } from './browser.ts';
import { FaceSourceError, startFaceRoles, type ScoresListener } from './face-adapter.ts';
import { startGamepadSource } from './gamepad-adapter.ts';
import { startKeyboardSource } from './keyboard-adapter.ts';
import type {
  Gesture,
  InputSink,
  InputSource,
  SwitchBinding,
  SwitchProfile,
  SwitchRole,
} from './types.ts';

export interface StartSwitchesOptions {
  /** Where the camera preview plays. If left out, an off-screen video element is used. */
  video?: HTMLVideoElement;
  onScores?: ScoresListener;
}

/**
 * Starts the keyboard, gamepad and face sources for a profile. In timed mode only the primary
 * binding is used. If the face source cannot start, its status ('camera-denied' or 'model-error')
 * has already gone to the sink and the other switches keep working.
 */
export async function startSwitches(
  profile: SwitchProfile,
  sink: InputSink,
  opts: StartSwitchesOptions = {},
): Promise<InputSource> {
  const { mode } = profile;
  const bindings: [SwitchRole, SwitchBinding][] = [['primary', profile.primary]];
  if (mode === 'two-switch' && profile.secondary !== undefined) {
    bindings.push(['secondary', profile.secondary]);
  }

  const sources: InputSource[] = [];
  const stopAll = () => {
    for (const s of sources) s.stop();
  };
  const faceRoles: Partial<Record<SwitchRole, Gesture>> = {};

  try {
    for (const [role, b] of bindings) {
      switch (b.source) {
        case 'keyboard':
          sources.push(startKeyboardSource({ key: b.key ?? ' ', role, mode, sink }));
          break;
        case 'gamepad':
          sources.push(startGamepadSource({ button: b.button ?? 0, role, mode, sink }));
          break;
        case 'face':
          faceRoles[role] = b.gesture ?? 'blink';
          break;
        case 'pointer':
          break; // The BrassKey component uses createPointerSwitch.
      }
    }
  } catch (err) {
    stopAll();
    throw err;
  }

  if (Object.keys(faceRoles).length === 0) {
    sink.status('ready');
  } else {
    const video = opts.video ?? globalDocument()?.createElement('video');
    if (video === undefined) {
      sink.status('camera-denied');
    } else {
      try {
        const face = await startFaceRoles({
          video,
          roles: faceRoles,
          thresholds: profile.face ?? {},
          mode,
          sink,
          onScores: opts.onScores,
        });
        sources.push(face);
      } catch (err) {
        if (!(err instanceof FaceSourceError)) {
          stopAll();
          throw err;
        }
      }
    }
  }

  return { stop: stopAll };
}
