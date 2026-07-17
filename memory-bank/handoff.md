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

1. Move the surface texture deviation/VFA math into a tested helper and tie VFA amplitude to the same speed-ramped motor forcing model used by `generate_psd_curve()`.
2. Make the surface preview wall length derive from the simulated Y range or extend the simulation settle window so low-speed previews do not clamp most of the wall to the final sample.
3. Create the real Klipper CSV-output golden fixture described in `VALIDATION_PLAN.md`; the current scorer tests use synthetic PSD fixtures and do not close that parity gap.

## Critical Gotchas (from AGENT.md)

1. **Damping separation** — shaper construction uses 0.1, UI slider affects display only. Do NOT unify.
2. **Peak width** — primary peak uses HWHM `w = center_freq * damping_ratio`. Do NOT revert to FWHM.
3. **Step response normalization** — impulse amplitudes must be normalized by sum.
4. **Float array loops** — use integer index iteration, never floating-point accumulation.
5. **Non-null assertions** — `best_res` and `best_shaper_obj` use `!` intentionally in `scoreShapers`.
6. **Phosphor icons** — use `*Icon` suffix forms, bare names are deprecated.
7. **Chart.js types** — use `as const` on union-typed option literals.
8. **Junction half-angle** — this simulator uses the direct direction dot product, so Klipper's negated-dot formula becomes `sqrt(0.5 * (1 + dot))`. Gentle turns must permit more speed than 90° turns; sharp turns must permit less.
9. **Corner damping** — use base-excited relative damping `x'' = -2ζω(x' - r') - ω²(x - r)`. Do not restore absolute-velocity damping or use along-track lag as printed-path error.

## Latest Change — 2026-07-17

- Replaced absolute nozzle-velocity damping with relative/base-excited damping and exact planner/shaped-command velocities.
- Removed the artificial steady-ramp initialization offset that inflated tracking error by `2ζv/ω`.
- Split same-time response into cross-track and along-track components while retaining geometric planner-path distance as the printed-path metric.
- Changed the corner verdict to warn on geometric printed-path deviation, not travel timing lag.
- Documented unity modal participation as an explicit absolute-magnitude limitation.

**Verification:** `npm test` (75), `npm run lint`, `npm run build`, and `npm run test:e2e` (9) pass. `python -m graphify update .` rebuilt 184 nodes, 253 edges, and 20 communities.

## Latest CI Fix — 2026-07-17

The GitHub Pages build failed in the Playwright surface-canvas resize check because the test read canvas dimensions before `ResizeObserver` completed. Production behavior was correct and converged; the test now uses `expect.poll` while retaining the 1 px tolerance. The isolated fresh-server test passed 20/20 after previously reproducing 2 failures in 10 runs.
