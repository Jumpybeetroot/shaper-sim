# System Patterns

## Architecture Overview

```
shaper-sim-react/src/
  App.tsx              — main component: state, charts, worker orchestration, top nav
  components/
    Sidebar.tsx        — sliders, selects, section controls
    ChartDisplay.tsx   — Chart.js wrapper
    CornerRingingSimulator.tsx — interactive 2D corner/feature path visualization
    SurfaceTexturePreview.tsx — wall-texture visualization
    DraggableOverlay.tsx — draggable overlay component
    ErrorBoundary.tsx  — error boundary
  lib/
    stateSanitizer.ts  — AppState/profile migration, validation, UI-safe ranges
    csvOverlay.ts      — Klipper CSV parser
    shaperLogic.ts     — ALL physics & math (core engine)
    cornerSimulator.ts — path planning + base-excited structural integration
    cornerMotion.ts    — corner trace windows, shaper resolution, and quality metrics
    shaper.worker.ts   — Web Worker: receives AppState, caches results, posts back
    motorPresets.ts    — stepper motor preset data
    beltUtils.ts       — belt-related utilities
  types.ts             — AppState interface and defaultState
```

## Data Flow

1. User interacts with Sidebar sliders/selects
2. `updateState(key, value)` updates AppState
3. State passes through `sanitizeAppState` before reaching worker
4. Worker receives sanitized state, computes PSD and shaper scores
5. Worker posts results back (two message types: `PSD` and `SHAPERS`)
6. `useMemo` in App.tsx renders Chart.js data from worker results

## Key Patterns

### Worker Message Protocol
- `PSD` — fired on every sanitized state change. Returns predX, predY, freqs, psdX, psdY, nozzle PSDs
- `SHAPERS` — fired separately, debounced 600ms. Returns scoreX, scoreY, scoreTarget, scoringMode, psdRequestId
- Shaper results only applied when `psdRequestId` matches latest rendered PSD

### Damping Separation (CRITICAL)
- Shaper construction: always uses `DEFAULT_DAMPING_RATIO = 0.1` (matches Klipper)
- Shaper scoring: evaluates over Klipper's `[0.075, 0.1, 0.15]` test damping ratios
- UI display: uses `state.dampingRatio` (user's slider)
- Do NOT unify these

### State Sanitization
- All state mutations pass through `sanitizeAppState` / `sanitizeProfiles`
- Never post unsanitized state to worker

### Float Array Loops
- Always use integer index iteration: `for (let i = 0; i < N; i++) { const t = i * dt; }`
- Never use floating-point accumulation for loop bounds

### Corner Response Semantics
- Per-axis plant: `x'' = -2ζω(x' - r') - ω²(x - r)`; damping is relative to the planner/shaped-command base
- Constant-velocity motion must begin with zero modal offset
- `cornerPathError` is geometric nozzle distance from the raw planner polyline and drives print-path warnings
- `crossTrackError` is lateral to shaped-command travel; `alongTrackLag` is timing lag along travel
- Absolute displacement assumes unity modal participation and needs printer measurements for calibration

## Naming Conventions

- Components: PascalCase (`Sidebar.tsx`, `ChartDisplay.tsx`)
- Lib modules: camelCase (`shaperLogic.ts`, `csvOverlay.ts`)
- Types: PascalCase interfaces (`AppState`, `SpeedParams`, `Imperfections`)
- Constants: UPPER_SNAKE_CASE (`DEFAULT_DAMPING_RATIO`)

## Safety Patterns

- ErrorBoundary wraps main UI for graceful failure
- State sanitization prevents invalid values reaching physics engine
- Worker isolation prevents computation from blocking UI thread
