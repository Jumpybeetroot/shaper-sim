# Progress

Last updated: 2026-05-04

## Completed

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
- [x] Project-local OpenCode roles: `orchestrator-gpt55` primary agent and `mimo` subagent
- [x] CI Node runtime aligned with native TypeScript test runner (`node --experimental-strip-types`) by using Node 24
- [x] Worker calculation/message failures now surface in the UI instead of leaving recommendations stuck on `Calculating...`
- [x] Playwright `test-results/` and `playwright-report/` artifacts ignored

## Remaining

- [ ] Import real `resonances_x.csv` / `resonances_y.csv` for CSV parity tests with stable peak frequencies
- [ ] Klipper output parity test: golden fixture with known input CSV + expected `shaper_calibrate.py` output
- [ ] Re-tune secondary peak width constants (requires reference data from printers with known twist/sway/hose modes)

## Known Issues

- Secondary resonance peaks (twist, sway, hose, racking) still use old `width / Q` convention; primary peak uses HWHM `w = center_freq * damping_ratio`. Porting HWHM fix requires re-tuning empirical constants. See `VALIDATION_PLAN.md`.

## Last Verified

- `npm run test` — passes (appHelpers.test.ts, shaperLogic.test.ts — 42 tests)
- `npm run test:e2e` — passes (6 Playwright smoke tests)
- `npm run build` — passes (TypeScript check + Vite build)
- Deployed and accessible at https://jumpybeetroot.github.io/shaper-sim/
- CI gate: lint → test → e2e → build before deploy
- Safe localStorage wrappers integrated (browserStorage.ts)
- AGENT.md checkpoint protocol replaces unsafe auto-push rule
- OpenCode role files added under `.opencode/agents/`. OpenCode CLI validation is blocked by `EEXIST: file already exists, mkdir 'C:\Users\Beetroot\.config\opencode'`.
- `npm run lint` — passes after maintenance hardening
- `npm run test` — passes (42 tests)
- `npm run test:e2e` — passes (6 Playwright smoke tests)
- `npm run build` — passes (TypeScript check + Vite build)
- `python -m graphify update .` — rebuilt graph (128 nodes, 181 edges, 15 communities)

## Verification Limits

- No visual regression testing
- Speed simulation not verified against physical measurements
- Secondary peak widths not validated against reference data
