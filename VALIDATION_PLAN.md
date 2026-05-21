# Validation Plan

Last updated: 2026-05-04

## Purpose

Track known physics model limitations and plan for reference-data-driven validation.

## Current Known Issues

### Secondary Peak Width Convention

- **Primary resonance** uses HWHM: `w = center_freq * damping_ratio`
- **Secondary peaks** (twist, sway, hose, racking) still use `width / Q`
- The empirical multipliers for secondary peaks were tuned against the old `/Q` convention
- Porting the HWHM fix to secondary peaks requires re-tuning those constants against reference data
- **Decision: Do not retune until reference data is available**

### What Would Fix This Require

1. Real ADXL calibration CSVs from printers with known secondary resonances
2. Comparison of simulated secondary peak widths vs measured
3. Re-tuning of empirical amplitude and width multipliers per secondary mode
4. Regression tests against the new golden outputs

## Validation Tiers

### Tier 1: Synthetic Golden Tests (implemented)

- Clean single-peak PSD → scorer recommends ZV/MZV
- Dual-peak PSD → scorer recommends wider shaper (EI/2HUMP_EI)
- Belt mesh peak appears at v/2 Hz
- Shaper impulse coefficients normalize to ~1.0
- All-zero offsets produce base peak identical to base target

### Tier 2: CSV Parity Tests (implemented for bundled references)

- `parseKlipperCsv` handles Klipper `calibration_data_*.csv` format
- Axis detection from filename (`_x_`/`_y_`)
- Column preference: `psd_xyz` → `psd_x` → first `psd_*`
- Bundled real CSV references are covered by unit tests:
  - `resonances_x.csv` peak frequency: 48.5 Hz
  - `resonances_y.csv` peak frequency: 38.2 Hz

### Tier 3: Klipper Output Parity (planned)

- Given the same ADXL CSV input, the simulator's `scoreShapers` output should match Klipper's `shaper_calibrate.py` recommendations
- Requires: golden test fixture with known input CSV + expected Klipper output
- **Status:** Reference Python source available at `shaper_calibrate_klipper.py`

### Tier 4: Browser Integration Tests (implemented)

- Playwright smoke tests cover: app load, worker completion, graph rendering, axis/mode switching, reset flow
- **Status:** 6 smoke tests passing in CI

## Reference Data Needed

| Data | Source | Use |
|------|--------|-----|
| `resonances_x.csv` | Bundled real ADXL run | CSV import + peak frequency validation at 48.5 Hz |
| `resonances_y.csv` | Bundled real ADXL run | CSV import + peak frequency validation at 38.2 Hz |
| Klipper golden output | `shaper_calibrate.py` on same CSV | Scorer parity test |
| Secondary peak measurements | Printers with known twist/sway/hose modes | Re-tune secondary peak constants |

## CI Gate

All of these must pass before deploy:

1. `npm run lint` — zero errors
2. `npm run test` — all unit tests (including golden parity)
3. `npm run test:e2e` — all browser smoke tests
4. `npm run build` — TypeScript check + Vite build
