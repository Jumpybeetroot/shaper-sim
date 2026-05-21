# Active Context

Last updated: 2026-05-20

## Current Focus

Post-modularization review and hardening completed: the extracted chart/CSV components now pass lint cleanly, bundled real resonance CSVs are covered by regression tests, and the app-local README no longer contains the stock Vite template.

## Project State

- All core features implemented: physics-based frequency prediction, shaper scoring, PSD/step response modes, CSV overlay, snapshots, speed simulation.
- UI layer fully modularized: `App.tsx` serves as the coordinator of state; individual rendering concerns are delegated to standalone components (`Sidebar`, `ChartDisplay`, `BreakdownPanel`, `CSVOverlayLoader`).
- High-fidelity telemetry: Breakdown data is computed by the physics logic inside `shaperLogic.ts`, carried by the worker result, and visualised in real-time.
- Playwright end-to-end integration and native TypeScript unit tests are fully operational and passing on Node 24.
- Deployed to GitHub Pages at https://jumpybeetroot.github.io/shaper-sim/
- Current validation: `npm run lint`, `npm test` (46 tests), `npm run test:e2e` (6 Chromium smoke tests), and `npm run build` all pass.

## Important Blockers

- No current blockers.

## Next Steps

1. Keep Memory Bank files updated as simulator behavior, docs, validation, or workflow state changes.
2. Create a Klipper output parity golden fixture by running `shaper_calibrate.py` on the same CSV inputs and asserting the simulator's exact scorer matches the expected recommendation.
3. Re-tune secondary peak widths only after collecting reference data from printers with known twist/sway/hose/racking modes.
4. Integrate further UI/UX improvements such as the Clean Speed Zone Optimizer.
