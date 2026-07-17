# shaper-sim-react

React 19 + Vite 8 frontend for the Klipper Input Shaper Simulator.

## Commands

```bash
npm install
npm run dev
npm run lint
npm test
npm run test:e2e
npm run build
```

The app is browser-only. Heavy resonance and shaper calculations run in a Vite-bundled Web Worker at `src/lib/shaper.worker.ts`.

The lower analysis panels are lazy-loaded:

- `src/components/CornerRingingSimulator.tsx` renders the interactive 2D planner, shaped-command, and nozzle traces.
- `src/lib/cornerSimulator.ts` plans the path and integrates a base-excited relative-damping structural model.
- `src/lib/cornerMotion.ts` derives residual ringing, shaper path smoothing, geometric printed-path error, cross-track response, and along-track lag.
- `src/components/SurfaceTexturePreview.tsx` renders the corresponding wall-texture preview.

Printed-path warnings use geometric nozzle distance from the raw planner path. Along-track error is reported separately because it is principally timing lag, not direct wall displacement. Absolute dynamic values use unity modal participation and remain comparative until calibrated against printer measurements.

Unit coverage includes constant-speed initialization, X/Y symmetry, acceleration and resonance-frequency scaling, timestep convergence, Klipper junction geometry, and metric bounds. Playwright smoke coverage verifies the corrected HUD labels and warning semantics in Chromium.

For project context, math guardrails, validation limits, and deployment notes, read the root [`README.md`](../README.md), [`PHYSICS_REFERENCE.md`](../PHYSICS_REFERENCE.md), [`VALIDATION_PLAN.md`](../VALIDATION_PLAN.md), and [`AGENT.md`](../AGENT.md).
