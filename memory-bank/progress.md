# Progress

Last updated: 2026-07-17

## Completed

- [x] CoreXY Belt Tension Asymmetry Peak Bifurcation (splits primary resonance into low and high modes)
- [x] Multi-Harmonic Stepper Motor Forcing (simulates rotational unbalance, belt meshing, VFA electrical and step ripple)
- [x] Physics-based frequency prediction (mass-spring model with belt stiffness, motor magnetic stiffness, frame rigidity in series)
- [x] Stepper motor presets (LDO, Moons, StepperOnline with datasheet-backed parameters)
- [x] Stressed-skin frame stiffness model
- [x] Belt physics (6/9/10/12 mm Gates GT2 linear densities, Hz-to-Newton tension conversion)
- [x] 2WD vs AWD belt segment isolation
- [x] Klipper shaper scoring (ZV, MZV, EI, 2HUMP_EI, 3HUMP_EI)
- [x] Damping slider (affects display, not scoring — matches Klipper behavior)
- [x] Mechanical imperfections (3D COM offsets, ADXL/nozzle offsets, toolhead flex, bearing preload, hose drag, gantry racking, external sway, squishy feet, belt tension asymmetry)
- [x] Nozzle diagnostics (explicit Nozzle Recs control)
- [x] Toolhead presets (StealthBurner with COM/nozzle offsets and stiffness)
- [x] PSD mode (all five shapers as toggleable legend items)
- [x] Step response mode (2nd-order underdamped time-domain view)
- [x] Snapshot (ghost graphs) — lock baseline, observe delta
- [x] CSV import (Klipper `calibration_data_*.csv` overlay, normalized to simulated peak)
- [x] Speed simulation (torque drop-off + GT2 belt tooth meshing at f = v/2 Hz)
- [x] Memory stack bootstrap (Memory Bank + wiki + raw scaffold)
- [x] Legacy external memory tool cleanup from repo/global agent state
- [x] AI-agent docs cleaned up: project memory stack kept repo-local; reusable/tool-specific agent rules moved out of repo-local files
- [x] CI Node runtime aligned with native TypeScript test runner (`node --experimental-strip-types`) by using Node 24
- [x] Worker calculation/message failures now surface in the UI instead of leaving recommendations stuck on `Calculating...`
- [x] Playwright `test-results/` and `playwright-report/` artifacts ignored
- [x] Speed-induced motor forcing ramps with print speed instead of jumping to full amplitude at any nonzero speed
- [x] Decoupled monolithic App.tsx by extracting ChartDisplay.tsx, BreakdownPanel.tsx, and CSVOverlayLoader.tsx
- [x] Configured rich Vanilla CSS styling and animations in index.css matching the variable-based theme
- [x] Fixed all TypeScript compiler errors and unclosed layout tags in App.tsx and verified full E2E parity on Node 24
- [x] Added bundled real-resonance CSV parser regression coverage (`resonances_x.csv` peak 48.5 Hz, `resonances_y.csv` peak 38.2 Hz)
- [x] Replaced stale app-local Vite template README with project-specific commands and context links
- [x] Removed dead `_bisect` NaN guard and lint-only `any` usage in the extracted CSV overlay component
- [x] Reset the 2D corner simulator display to practical overlays and HUD metrics: planner path, nozzle traces, optional shaped command path overlay, residual ringing, corner path error, shaper smoothing/accel limit, settle distance, and a short tradeoff verdict
- [x] Corner simulator now builds visualized shapers from the fitted `ShaperScore.freq` for the selected/recommended shaper type, falling back to predicted resonance only when no fitted score is available
- [x] Corrected corner HUD metric semantics so shaper time delay and travel-axis acceleration lag are not reported as printed corner error/ringing; residual ringing is now wall-normal X ripple after the shaped X command has settled, and corner path error is geometric distance to the ideal L path
- [x] Split 2D corner metrics into geometric printed-path error, cross-track response, along-track lag, same-time following error, shaper path smoothing, and residual ringing; warnings use geometric path error rather than timing lag
- [x] Added a moderate zig-zag / feature-path scenario between the normal 90° corner and the existing worst-case tiny-feature zig-zag stress path
- [x] Corrected multi-segment junction half-angle math to match Klipper's negated direction-dot convention; direct tests cover straight, gentle, 90°, sharp, and reversal junctions
- [x] Added low/default/high speed and acceleration coverage for corner metrics across normal, moderate zig-zag, and stress zig-zag scenarios
- [x] Fixed conditional surface-canvas initialization so its backing bitmap matches CSS size immediately and after resize
- [x] Lazy-loaded the corner and surface visualization components, reducing the main production chunk from 508.84 kB to 476.90 kB
- [x] Removed temporary `scratch/debug_distance.ts` and `shaper-sim-react/test_ringing.ts` probes after promoting the useful cases into regression tests
- [x] Replaced absolute-velocity corner damping with a base-excited relative-damping plant, eliminating the artificial `2ζv/ω` constant-speed offset
- [x] Added corner-physics invariants for zero constant-speed offset, axis symmetry, acceleration/frequency scaling, and timestep convergence

## Remaining

- [ ] Klipper output parity test: golden fixture with known input CSV + expected `shaper_calibrate.py` output
- [ ] Re-tune secondary peak width constants (requires reference data from printers with known twist/sway/hose modes)

## Known Issues

- Secondary resonance peaks (twist, sway, hose, racking) still use old `width / Q` convention; primary peak uses HWHM `w = center_freq * damping_ratio`. Porting HWHM fix requires re-tuning empirical constants. See `VALIDATION_PLAN.md`.
- 2026-05-21 surface preview review found VFA texture amplitude is a fixed visual overlay when Speed Simulation is enabled; it does not yet reuse the speed-ramped motor forcing model from `generate_psd_curve()`.
- 2026-05-21 surface preview review found the 20 mm wall preview clamps to the last simulated sample at low speeds because the corner simulation only runs a fixed 0.15 s settle tail.

## Last Verified

- `npm run test` — passes (appHelpers, shaperLogic, cornerSimulator, cornerMotion — 52 tests)
- `npm run test:e2e` — passes (6 Playwright smoke tests)
- `npm run build` — passes (TypeScript check + Vite build)
- Deployed and accessible at https://jumpybeetroot.github.io/shaper-sim/
- CI gate: lint → test → e2e → build before deploy
- Safe localStorage wrappers integrated (browserStorage.ts)
- AGENT.md now explicitly forbids auto-commit/auto-push unless requested
- Global `C:\Users\Beetroot\.agents\AGENTS.md` points to the memory-stack bootstrap guide
- `npm run lint` — passes after maintenance hardening
- `python -m graphify update .` — rebuilt graph (140 nodes, 193 edges, 16 communities)
- 2026-05-20 review pass: fixed lint failure in `CSVOverlayLoader.tsx`, removed stale `ChartDisplay.tsx` hook dependency, added bundled CSV peak regression, and reran lint/test/e2e/build successfully
- 2026-05-21 corner/texture review: `npm test`, `npm run lint`, `npm run build`, and escalated `npm run test:e2e` pass.
- 2026-05-21 UI cleanup: removed the filled settle-marker dots from `shaper-sim-react/src/components/CornerRingingSimulator.tsx`; `git diff --check`, `npm run lint`, and `npm run build` pass.
- 2026-05-21 corner HUD reset and fitted shaper-frequency fix: `git diff --check`, `npm test` (59 tests), `npm run lint`, `npm run build`, and escalated `npm run test:e2e` (8 tests) pass.
- 2026-05-21 corner metric semantics fix: `git diff --check`, `npm test` (60 tests), `npm run lint`, `npm run build`, and escalated `npm run test:e2e` (8 tests) pass.
- 2026-05-22 zig-zag corner metric split: `git diff --check`, `npm test` (64 tests), `npm run lint`, and `npm run build` pass.
- 2026-05-22 moderate zig-zag scenario: `git diff --check`, `npm test` (66 tests), `npm run lint`, and `npm run build` pass.
- 2026-07-17 junction/canvas hardening: `npm test` (71 tests), `npm run lint`, `npm run build`, and `npm run test:e2e` (9 tests) pass. Live browser inspection confirmed a 903×180 surface bitmap at a 903×180 CSS size, scenario switching works, and the console has no errors.
- 2026-07-17 Graphify refresh: `python -m graphify update .` rebuilt `graph.json`, `graph.html`, and `GRAPH_REPORT.md` with 183 nodes, 248 edges, and 20 communities.
- 2026-07-17 corner response correction: `npm test` (75 tests), `npm run lint`, `npm run build`, and `npm run test:e2e` (9 tests) pass. Default HUD semantics now distinguish geometric printed-path error from lateral response and along-track timing lag.
- 2026-07-17 Graphify refresh after the corner-model update: 184 nodes, 253 edges, and 20 communities.
- 2026-07-17 deployment CI fix: the surface-canvas resize assertion now polls for the asynchronous `ResizeObserver` update instead of sampling in the same viewport-resize tick. The original loop failed 2/10 times with a transient 60 px width mismatch; the fixed isolated test passed 20/20, followed by 75 unit tests, lint, build, and all 9 browser tests.

## Verification Limits

- No visual regression testing
- Speed simulation not verified against physical measurements
- Secondary peak widths not validated against reference data
- Absolute corner displacement uses unity modal participation and is not calibrated against printer-specific motion or dimensional measurements
