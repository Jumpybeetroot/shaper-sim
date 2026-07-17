# Active Context

Last updated: 2026-07-17

## Current Focus

The 2D corner model now uses base-excited relative damping, reports geometric printed-path error separately from cross-track response and along-track timing lag, and bases its warning on geometric path deviation. Corner-planner and rendering hardening remain complete.

## Project State

- All core features implemented: physics-based frequency prediction, shaper scoring, PSD/step response modes, CSV overlay, snapshots, speed simulation.
- UI layer fully modularized: `App.tsx` serves as the coordinator of state; individual rendering concerns are delegated to standalone components (`Sidebar`, `ChartDisplay`, `BreakdownPanel`, `CSVOverlayLoader`).
- High-fidelity telemetry: Breakdown data is computed by the physics logic inside `shaperLogic.ts`, carried by the worker result, and visualised in real-time.
- Playwright end-to-end integration and native TypeScript unit tests are fully operational and passing on Node 24.
- Deployed to GitHub Pages at https://jumpybeetroot.github.io/shaper-sim/
- Current validation: `npm test` (75 tests), `npm run lint`, `npm run build`, and `npm run test:e2e` (9 Chromium tests) pass. The main production chunk is 477.65 kB, down from 508.84 kB.

## Important Blockers

- No current blockers.

## Next Steps

1. Keep Memory Bank files updated as simulator behavior, docs, validation, or workflow state changes.
2. Create a Klipper output parity golden fixture by running `shaper_calibrate.py` on the same CSV inputs and asserting the simulator's exact scorer matches the expected recommendation.
3. Re-tune secondary peak widths only after collecting reference data from printers with known twist/sway/hose/racking modes.
4. Integrate further UI/UX improvements such as the Clean Speed Zone Optimizer.
