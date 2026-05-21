# Progress

Last updated: 2026-05-20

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

## Remaining

- [ ] Klipper output parity test: golden fixture with known input CSV + expected `shaper_calibrate.py` output
- [ ] Re-tune secondary peak width constants (requires reference data from printers with known twist/sway/hose modes)

## Known Issues

- Secondary resonance peaks (twist, sway, hose, racking) still use old `width / Q` convention; primary peak uses HWHM `w = center_freq * damping_ratio`. Porting HWHM fix requires re-tuning empirical constants. See `VALIDATION_PLAN.md`.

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

## Verification Limits

- No visual regression testing
- Speed simulation not verified against physical measurements
- Secondary peak widths not validated against reference data
