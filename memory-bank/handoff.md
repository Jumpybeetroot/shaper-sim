# Handoff

## Read Order

For a new agent session, read in this order:

1. `memory-bank/projectbrief.md` — what is this project?
2. `memory-bank/activeContext.md` — what's happening now?
3. `memory-bank/progress.md` — what's done, what's remaining?
4. `AGENT.md` — project-specific agent instructions and critical gotchas
5. `memory-bank/systemPatterns.md` — architecture patterns and data flow
6. `memory-bank/techContext.md` — tech stack and commands
7. `memory-bank/decisions.md` — why things are built this way

## Current Safety/Operational Posture

- **Git workflow:** Do not auto-commit or auto-push; commit/push only when explicitly requested
- **Deployment:** Auto-deploy on push to `main` via GitHub Actions
- **State management:** All state mutations through `sanitizeAppState`
- **Worker isolation:** Heavy computation off main thread

## Immediate Next Action

1. The refactoring and modularization of the UI components (`ChartDisplay`, `BreakdownPanel`, and `CSVOverlayLoader`) is fully complete, tested, and passing.
2. Bundled real CSV parser coverage now verifies stable peak frequencies: X at 48.5 Hz and Y at 38.2 Hz.
3. Next action is to create a Klipper output parity golden fixture from `shaper_calibrate_klipper.py`, then re-tune secondary peaks only with reference data from printers with known sway/twist/hose/racking modes.

## Critical Gotchas (from AGENT.md)

1. **Damping separation** — shaper construction uses 0.1, UI slider affects display only. Do NOT unify.
2. **Peak width** — primary peak uses HWHM `w = center_freq * damping_ratio`. Do NOT revert to FWHM.
3. **Step response normalization** — impulse amplitudes must be normalized by sum.
4. **Float array loops** — use integer index iteration, never floating-point accumulation.
5. **Non-null assertions** — `best_res` and `best_shaper_obj` use `!` intentionally in `scoreShapers`.
6. **Phosphor icons** — use `*Icon` suffix forms, bare names are deprecated.
7. **Chart.js types** — use `as const` on union-typed option literals.
