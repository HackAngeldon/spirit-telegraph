# Camera test checklist (switch-input task 4.4)

The face detector is property-tested with synthetic score streams, but only a real camera shows how MediaPipe's blendshape scores behave on real faces in real rooms. Run this checklist before a release, and after any change to `src/input/face-*.ts` or the default thresholds in `src/input/types.ts`.

Write down the browser, the laptop, the camera and the date. Mark each row **Pass**, **Fail** or **N/A**, and add notes (the scores you saw are the most useful part).

## Before you start

- [ ] `node scripts/copy-mediapipe.mjs` has put the WASM files in `public/models/wasm/`.
- [ ] Optional, for offline use: `public/models/face_landmarker.task` is there. Without it, the model comes from Google's CDN, so the first load needs a network connection.
- [ ] The page is served over `https://` or from `localhost` (browsers only allow the camera in a secure context).
- [ ] DevTools is open on the Network tab, filtered to Fetch/XHR, so you can watch what gets sent.

## 1. Permission and loading

| # | Step | Expected | Result |
|---|---|---|---|
| 1.1 | Pick a face gesture for the first time | The browser asks for the camera; the status reads "loading model" | |
| 1.2 | Allow the camera | A live preview appears, then status "ready" once a face is in view | |
| 1.3 | Reload and **block** the camera | Status "camera denied", with a way to allow it and the offer of keyboard or touch instead. Keyboard and touch still work | |
| 1.4 | Start with the camera already in use by another app | Status "camera denied"; no crash | |
| 1.5 | Go offline with no self-hosted model and clear the cache, then pick a face gesture | Status "model error"; other switches still work | |
| 1.6 | Keyboard-only profile | No MediaPipe files are downloaded (Network tab) (Req 5.4) | |

## 2. Privacy (Req 2.2)

| # | Step | Expected | Result |
|---|---|---|---|
| 2.1 | Use the face switch for 2 minutes with the Network tab open | Nothing is uploaded: no requests carry image data. Only the model and WASM downloads appear | |
| 2.2 | Search the Elements panel for `<canvas>` while the face switch runs | No canvas in the page holds a camera frame (MediaPipe's own work canvas is off-screen) | |
| 2.3 | Turn the face switch off | The camera light goes off within a second | |

## 3. Gestures in good light

Sit 50 to 70 cm from the camera, face lit from the front. Watch the meter for the gesture you are testing.

| # | Gesture | Step | Expected | Result |
|---|---|---|---|---|
| 3.1 | Blink | Sit still for 30 s, blinking naturally | No dots or dashes. Natural blinks (about 100 to 150 ms) are filtered by the 250 ms minimum hold | |
| 3.2 | Blink | Close both eyes for about half a second, 5 times | 5 presses, each shown on the tape | |
| 3.3 | Blink | Wink with one eye | Nothing: blink uses the lower of the two eyes | |
| 3.4 | Brow | Raise both eyebrows for about half a second, 5 times | 5 presses | |
| 3.5 | Mouth | Open your mouth as if saying "ah", 5 times | 5 presses | |
| 3.6 | Any | Talk, smile and nod for 30 s | Few or no false presses (note how many) | |
| 3.7 | Any | Send `SOS`, then `HELLO`, with the face only | Decoded correctly. Note the dash threshold you needed | |
| 3.8 | Two-switch | Brow as dot and mouth as dash; send `SOS` | Correct, with no crossed signals (note if one gesture sets off the other) | |

## 4. Hard conditions

| # | Condition | Expected | Result |
|---|---|---|---|
| 4.1 | Dim room (one lamp behind the screen) | Still detects; calibration may be needed. Note the resting and peak scores | |
| 4.2 | Strong backlight (window behind you) | Either detects or shows "I can't see you" with the lighting tip, never random presses | |
| 4.3 | Glasses (clear lenses) | Blink and brow still work. Note any change in resting blink score | |
| 4.4 | Glasses with glare or tinted lenses | Note whether blink still works; brow and mouth should | |
| 4.5 | Head turned about 30 degrees, or lying back on a pillow | Note which gestures still work | |
| 4.6 | Someone who **can't fully close their eyes** (or simulate: close them only halfway) | Blink calibration sets a lower threshold, or says the gesture isn't distinct enough and suggests brow or mouth | |
| 4.7 | Face partly covered (hand, oxygen mask, beard) | Note which gestures still work | |

## 5. Never stuck (Req 3)

| # | Step | Expected | Result |
|---|---|---|---|
| 5.1 | Hold a gesture, then move out of frame | Within about half a second the press is cancelled (nothing is sent) and the status reads "I can't see you" | |
| 5.2 | Hold a gesture and switch to another tab | The press is cancelled. Coming back doesn't send anything | |
| 5.3 | Hold a gesture and cover the camera | Cancelled, status "I can't see you" | |
| 5.4 | Unplug a USB camera mid-session | Any press is cancelled; status "camera denied" | |

## 6. Speed (Req 5.1, 5.3)

| # | Step | Expected | Result |
|---|---|---|---|
| 6.1 | Use the face switch on a mid-range laptop (2022 or later) | At least 15 processed frames per second (DevTools Performance panel, or log the `onScores` rate) | |
| 6.2 | Open several heavy tabs, or throttle the CPU 6x in DevTools | Below 10 fps for 3 s, status "slow" with the tip to close tabs; detection keeps working | |

## 7. Calibration (Req 4)

| # | Step | Expected | Result |
|---|---|---|---|
| 7.1 | Calibrate blink: 5 s rest, then 5 deliberate blinks | Thresholds saved; the practice ("E, then T, then SOS") works | |
| 7.2 | Calibrate with a barely visible gesture | Told the gesture isn't distinct enough, with a suggestion to try another | |
| 7.3 | Calibrate timing with 5 short and 5 long presses | Dash threshold sits between your short and long presses; the letter pause feels right | |

## Notes

Record anything you had to tune by hand (thresholds, minimum holds, timing) in `docs/KIRO_USAGE.md`, so it can feed back into the spec.
