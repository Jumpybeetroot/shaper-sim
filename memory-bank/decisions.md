# Decisions

## [2026-05-04] CI Uses Node 24

**Decision:** Run the GitHub Pages CI/build workflow on Node 24.

**Rationale:** The unit test command uses Node's native TypeScript stripping (`node --experimental-strip-types`), and local validation runs on Node 24. Aligning CI with the local/runtime expectation avoids deploying with an older Node version that may not support the test path reliably.

**Implementation:** `.github/workflows/deploy.yml` sets `actions/setup-node` to `node-version: 24`.

---

## [2026-05-05] Agent Rules Stay Global, Memory Stack Stays Project-Local

**Decision:** Keep the Memory Bank + Graphify + wiki/raw files in the project, but remove repo-local tool-specific agent rules such as `.opencode/`, `.codex/`, `.agents/`, `CLAUDE.md`, `.cursorrules`, `.windsurfrules`, and Copilot instructions.

**Rationale:** The project needs durable local memory, while reusable workflows, bootstraps, and tool-specific behavior should be maintained globally to avoid duplicated or conflicting agent instructions.

**Implementation:** `AGENTS.md` points agents to `AGENT.md`; `AGENT.md` contains project-specific gotchas and Git safety. Global `C:\Users\Beetroot\.agents\AGENTS.md` records the bootstrap guide location.

---

## [2026-05-04] Memory Stack Bootstrap

**Decision:** Initialize Memory Bank + Graphify + llm-wiki style memory stack per global bootstrap guide.

**Rationale:** Provides structured, layered project memory that persists across sessions. Separates current state (memory-bank), codebase structure (graphify-out), and durable knowledge (wiki).

**Implementation:** Created scaffold directories and files populated from actual project evidence.

---

## [2026-05-04] Speed Simulation Architecture

**Decision:** Separate `SpeedParams` interface instead of extending `Imperfections`.

**Rationale:** Print speed is an operating condition, not a mechanical defect. Mixing them creates conceptual confusion and makes call sites harder to read.

**Implementation:** Optional `speed?: SpeedParams` parameter on `generate_psd_curve`; `print_speed: number = 0` on `predict_resonance`.

---

## [Date Unknown] Damping Ratio Separation

**Decision:** Shaper construction always uses `DEFAULT_DAMPING_RATIO = 0.1` regardless of UI slider.

**Rationale:** Matches Klipper's real behavior. UI slider affects display only, not scoring. Klipper always uses 0.1 when scoring shapers.

**Implementation:** `SHAPERS[s](freq, DEFAULT_DAMPING_RATIO)` in scoring; `state.dampingRatio` in display.

**Critical:** Do not unify these. The slider affects the graph; the scoring stays Klipper-compatible.

---

## [Date Unknown] Worker Message Protocol

**Decision:** Two separate message types: `PSD` and `SHAPERS`.

**Rationale:** PSD fires on every state change for responsive curves. SHAPERS debounced 600ms for live interactive path to avoid lag during slider movement.

**Implementation:** Shaper results only applied when `psdRequestId` matches latest rendered PSD generation.

---

## [Date Unknown] CSV Overlay Normalization

**Decision:** Normalize real ADXL data to simulated peak at render time.

**Rationale:** Units differ (simulated: arbitrary `1e5 × Q²`; real ADXL: `(mm/s²)²/Hz`). Normalization makes frequency shapes visually comparable without unit conversion.

**Implementation:** `simMax / csvMax` scaling at render time.

---

## [Date Unknown] Float Array Loop Pattern

**Decision:** Always use integer index iteration for physics arrays.

**Rationale:** `for (let t = 0; t <= duration; t += dt)` causes off-by-one errors and artifacts (lines returning to origin). Floating-point accumulation is unreliable for loop bounds.

**Implementation:** `for (let i = 0; i < N; i++) { const t = i * dt; }`

---

## [Date Unknown] Two Scoring Modes

**Decision:** Fast interactive scoring + exact Klipper-style scoring.

**Rationale:** Live slider movement needs fast response (2 Hz coarse → 0.2 Hz fine pass). Exact comparison against Klipper needs exhaustive 0.2 Hz scan + Klipper's final ZV override.

**Implementation:** Fast mode for interactive UI; exact mode from `Exact Klipper` button.

---

## [2026-05-19] CoreXY Bifurcation and Multi-Harmonic VFAs

**Decision:** Implement belt tension asymmetry via peak bifurcation (mode splitting) and speed forcing via multi-harmonic stepping motor peaks.

**Rationale:** CoreXY gantries under unequal belt tension split the primary translation peak into low/high modes rather than adding a secondary resonance. Stepper motor forcing (VFAs) spans belt meshing, rotational unbalance, rotor tooth electrical frequency, and step ripple.

**Implementation:** Mode splitting uses square-root bifurcation formulas: $f_{\text{low/high}} = f_{\text{center}} \sqrt{1.0 \mp 0.55 \cdot \delta}$. VFA harmonics simulate 1x RPS, electrical ($f_{\text{rps}} \times \text{rotor\_teeth}$), and step ripple ($4\text{x}$ electrical). Harmonic amplitudes ramp with print speed instead of appearing at full strength for any nonzero speed. Dynamic parameters are supplied from the worker to the PSD generator.

---

## [2026-05-20] Monolithic App.tsx Decoupling & Modularization

**Decision:** Extract UI sub-panels and plots from the monolithic `App.tsx` into standalone components: `ChartDisplay`, `BreakdownPanel`, and `CSVOverlayLoader`.

**Rationale:** The main entry point `App.tsx` grew excessively complex, managing direct Chart.js instance options, dataset building, styling details, custom graph plugins, and physical data rendering inline. Moving these into self-contained components improves maintainability, separates business/physics flow from presentation, and makes the layout cleaner and more responsive.

**Implementation:**
- `ChartDisplay.tsx` contains the entire Chart.js setup, Matplotlib-style scientific exponent formatting, snapshot handling, and custom plugins.
- `BreakdownPanel.tsx` visualises the absolute physical parameters (mass, stiffness, dynamic torque, and relative compliance chart).
- `CSVOverlayLoader.tsx` manages drag-and-drop file inputs, visibility selectors, and opacity sliders.
- Typed dataset inputs explicitly using `LineChartData['datasets']` to avoid TypeScript array inference conflicts.
- Applied Vanilla CSS styles in `index.css` scoped to class names of these components.

---

## [2026-07-17] Corner Response Uses Relative Damping and Geometric Warnings

**Decision:** Model each corner axis as a base-excited structural mode, `x'' = -2ζω(x' - r') - ω²(x - r)`, and base user-facing print warnings on geometric nozzle distance from the raw planner path.

**Rationale:** Absolute-velocity damping creates a false constant-speed offset of `2ζv/ω`. A full same-time response vector also mixes lateral displacement with along-path timing lag, overstating likely wall error.

**Implementation:** `cornerSimulator.ts` supplies exact planner and shaped-command velocity to the relative-damping ODE. `cornerMotion.ts` reports geometric printed-path error, cross-track response, along-track lag, same-time following error, shaper smoothing, and residual ringing separately. Absolute dynamic magnitude assumes unity modal participation and is documented as comparative until calibrated against measurements.
