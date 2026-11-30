# Spirit Telegraph

**Give the living a voice.** A single-switch Morse communicator for people who can't speak or type. It works with a blink, an eyebrow raise, a key or a tap, predicts what you mean, and speaks it aloud. It runs in the browser, works offline, and camera frames never leave the device.

Built for **Kiroween 2026** (Resurrection category) with the Kiro IDE. In 1848 the "spiritual telegraph" claimed to talk with the dead; we bring back the telegraph key so the living can be heard.

> **Built with Kiro.** The engine, input, predictions, UI, tests, specs, steering and hooks were created inside the Kiro IDE. One exception: after Kiro credits ran out, the AI proxy (`api/predict.ts`) was switched to Groq with Claude Code. See `docs/KIRO_USAGE.md` for the full write-up.

---

## What's in this repo

```
src/
  engine/     Pure Morse engine: codec, timing, adaptive learning, composer
  input/      Switch sources: keyboard, pointer, gamepad, face gestures (MediaPipe)
  predict/    Offline predictor, AI client, merge and ranking
  services/   Audio (sidetone, siren), speech synthesis, speech recognition, alarm
  store/      Zustand state, IndexedDB persistence, export/import
  app/        Session reducer (pure) + controller (wires everything together)
  ui/         React components: Telegraph, Trainer, Phrasebook, Settings, Onboarding
api/
  predict.ts  Vercel serverless function: LLM proxy (key never reaches the browser)
.kiro/
  steering/   product, tech, structure, accessibility, visual-theme, morse-reference
  specs/      morse-engine · switch-input · predictions · communicator-app
  hooks/      test-engine-on-save · a11y-review · test-companion · verify-after-task · guard-secrets
```

**33 correctness properties** across the four specs — all implemented and green.  
**242 tests, 35 test files** — all passing.

## Running locally

```bash
npm install
npm run dev        # http://localhost:5173
```

Copy `.env.example` to `.env` for local AI predictions. The app works fully without it; AI suggestions are optional and opt-in.

```bash
npm test           # all 242 unit + property tests
npm run typecheck  # tsc --build, no errors
```

## What it does

1. **Single-switch Morse input** — keyboard, touch, gamepad or webcam face gestures (blink, eyebrow raise, mouth open). No special hardware needed.
2. **Adaptive timing** — the engine learns your dot/dash rhythm and follows you as you tire or speed up.
3. **Word predictions** — offline completions from a bundled word list, ranked by your personal history. Instant, no network needed.
4. **AI reply suggestions** — opt-in. Sends only your message text and the caregiver's question to an LLM; camera and audio never leave the device.
5. **Speech output** — speaks your finished message aloud using the Web Speech API.
6. **SOS alarm** — a loud siren + spoken phrase every 10 s, triggered by the SOS Morse code.
7. **Morse trainer** — lesson progression from E/T through the full alphabet, with audio and accuracy tracking.
8. **Three themes** — Séance (candlelit), High contrast dark, High contrast light.
9. **PWA** — installable, works fully offline.

## Deployment

The app is designed for **Vercel** — the `api/predict.ts` serverless function runs natively there with no extra configuration.

```bash
vercel --prod
```

For AI suggestions, set `PREDICT_API_KEY` to a [Groq](https://console.groq.com) API key in the Vercel project environment. `PREDICT_MODEL` is optional and defaults to `openai/gpt-oss-20b`. Redeploy after changing either.

## Important

Spirit Telegraph is **not a medical device**. The SOS alarm supplements, and never replaces, a nurse-call or emergency system.

## License

MIT. See `LICENSE`. Third-party libraries are credited in `THIRD_PARTY_NOTICES.md`.
