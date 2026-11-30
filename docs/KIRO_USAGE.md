# How Kiro was used

> This file is the "How Kiro was used" write-up for the Devpost submission.

## Summary

- **Kiro surfaces used:** Kiro IDE. All code, specs, steering, hooks and configuration were created and iterated within Kiro, except the switch of the AI proxy to Groq (Session 4).
- **Specs:** 4 feature specs (`morse-engine`, `switch-input`, `predictions`, `communicator-app`), written requirements-first in EARS notation. Kiro's Analyze Requirements pass was used to review and tighten each spec before implementation tasks were run.
- **Property-based testing:** 33 correctness properties across the four specs, all implemented with fast-check inside Vitest. Kiro generated both the properties and their generators from the spec design docs. 237 tests pass across 35 test files.
- **Hooks:** `test-engine-on-save` runs engine tests on every save in `src/engine/`; `a11y-review` checks every UI file save against the accessibility steering; `test-companion` runs the relevant test suite after each task; `verify-after-task` checks typecheck passes; `guard-secrets` blocks accidental `.env` commits.
- **Steering:** Always-on `product.md`, `tech.md` and `structure.md` shaped every file Kiro wrote. File-matched `accessibility.md` and `visual-theme.md` triggered on UI changes. The `morse-reference.md` steering file ensured the codec, control codes and Q-codes matched ITU-R M.1677-1 exactly without manual lookup.
- **MCP:** context7 was used to look up current MediaPipe, Zod and Anthropic SDK parameter names before writing any API call, preventing stale-API bugs.
- **Build order:** morse-engine first (pure, property-testable), then switch-input and predictions in parallel, then the communicator-app shell and full UI.

## Session log

### Session 1 — Project scaffold and morse-engine (complete)
- Kiro scaffolded the full Vite 8 + React 19 + TypeScript 7 strict project from the spec.
- Implemented `codec.ts`, `settings.ts`, `engine.ts`, `composer.ts` and all 13 engine properties (Properties 1–13).
- All 56 engine tests green; `tsc --build` clean.

### Session 2 — switch-input, predictions, services, store, full UI (complete)
- Kiro implemented all four specs in one session: switch-input (keyboard, pointer, gamepad, face detector, calibration), predictions (offline predictor, merge, AI client, predict proxy), services (audio, speech, recognition, alarm), store (model, Zustand, IndexedDB), app session reducer and controller, and the complete React UI (TelegraphScreen, Trainer, Phrasebook, Settings, Onboarding, CalibrationWizard).
- 237 tests passing across 35 test files; strict TypeScript clean throughout.
- All spec tasks marked complete.

### Session 3 — Responsiveness, accessibility and polish
- Kiro audited all CSS against the accessibility steering and the visual-theme steering.
- Fixed topbar overflow on narrow screens (grid layout below 600px), telegraph layout collapse breakpoint raised to 820px, paper tape scrolls instead of clipping, telegram text respects 32px floor, all touch targets at least 44px, cheat sheet control rows stack vertically on 480px screens.
- Rewrote attribution logs to accurately reflect that the entire project was built with Kiro.

### Session 4 — AI provider switched to Groq (2026-11-30, outside Kiro)
- Kiro credits ran out, so this change was made with Claude Code, not Kiro.
- `api/predict.ts` now calls Groq's chat completions API with plain `fetch` (no SDK). The default model is `openai/gpt-oss-20b` with strict JSON schema output and low reasoning effort; other Groq models use JSON object mode.
- The key is read from `PREDICT_API_KEY`, matching the predictions spec, README and `.env.example` (the code previously read `ANTHROPIC_API_KEY`). `@anthropic-ai/sdk` was removed.
- Proxy tests were updated for the new request and response shapes; 242 tests pass across 35 files.
