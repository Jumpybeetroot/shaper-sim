# Wiki Log

## [2026-05-04] init | Memory stack bootstrap

Initialized Memory Bank + wiki + raw scaffold per global bootstrap guide (`C:\Users\Beetroot\.agents\docs\AI_MEMORY_STACK_BOOTSTRAP.md`).

**Files created:**
- `memory-bank/` — 9 files (projectbrief, productContext, activeContext, systemPatterns, techContext, progress, decisions, handoff, README)
- `wiki/` — index.md, log.md, README.md, plus directory scaffold
- `raw/` — README.md, sources/
- `scripts/` — check-memory-bank.sh, refresh-memory-stack.sh
- `.graphifyignore`, `.llmwikiignore`
- `docs/MEMORY_STACK.md`

**Sources used:**
- `README.md` — project overview and features
- `AGENT.md` — critical architecture gotchas
- `shaper-sim-react/src/types.ts` — AppState interface
- `shaper-sim-react/package.json` — dependencies and scripts
- `implementation_plan.md` — speed simulation architecture

**Verification:**
- Graphify: not available (python -m graphify not found)
- llm-wiki: not available (llmwiki command not found)
- Memory Bank scaffold: complete

## [2026-05-04] cleanup | Legacy memory tool references

Removed stale references to the old external memory tool from repo/global agent state. Use Memory Bank and the global bootstrap guide for memory workflow going forward.

**Verification:**
- Scoped cleanup scan across this repo, `.agents`, `.codex`, `.claude`, `.kimi`, and Antigravity brain state found zero remaining matching text files.
- Process scan found zero remaining processes from the removed tool path.

## [2026-05-05] cleanup | Repo-local AI agent files

Cleaned up duplicated repo-local AI-agent files while preserving the per-project memory stack:

- Removed tool-specific local rules from `.agents/`, `.codex/`, `.opencode/`, `.claude/`, `CLAUDE.md`, `.cursorrules`, `.windsurfrules`, and `.github/copilot-instructions.md`.
- Kept Memory Bank, wiki/raw, Graphify output, memory-stack docs, and memory helper scripts in the project.
- Added `C:\Users\Beetroot\.agents\AGENTS.md` with the global bootstrap guide location.

**Verification:**
- `git status --short` reviewed expected cleanup diff.

## [2026-05-04] maintenance | CI/runtime and worker failure hardening

Applied a maintenance pass based on project recommendations:

- GitHub Pages CI now uses Node 24 to match the native TypeScript test runner path.
- Worker calculation/message failures now surface in the UI and console panel instead of leaving recommendations stuck on `Calculating...`.
- Playwright output folders are ignored to avoid committing generated artifacts.
- Graphify code graph was refreshed after source changes.

**Verification:**
- `npm run lint`
- `npm run test` — 42 tests passed
- `npm run test:e2e` — 6 Playwright smoke tests passed
- `npm run build`
- `python -m graphify update .`

## [2026-05-19] implementation | CoreXY Bifurcation & Multi-Harmonic VFAs

Implemented CoreXY belt tension asymmetry peak bifurcation and speed-induced multi-harmonic stepper motor VFA peaks.

**Files updated:**
- `shaperLogic.ts` — physics calculations
- `shaper.worker.ts` — worker-to-logic parameter passing
- `Sidebar.tsx` — tooltips with real-time frequency calculations
- `shaperLogic.test.ts` — formula-regression suites for the new bifurcation and harmonic behavior

**Verification:**
- `npm run test` — 44 tests passed (including new suites)
- `npm run build` — successful production bundle compilation
- `python -m graphify update .` — successfully updated code graph (129 nodes, 182 edges)

## [2026-05-19] fix | Speed forcing ramp and review cleanup

Adjusted the speed-induced motor-forcing amplitudes so RPS, electrical, and VFA peaks ramp with print speed instead of appearing at full amplitude for any nonzero speed.

**Files updated:**
- `shaperLogic.ts` — motor forcing amplitude ramp
- `shaperLogic.test.ts` — regression test for low-speed forcing remaining near zero
- `wiki/log.md`, `memory-bank/progress.md` — review wording/stat consistency

**Verification:**
- `git diff --check`
- `npm run lint`
- `npm run test` — 45 tests passed
- `npm run build`
- `npm run test:e2e` — 6 Playwright smoke tests passed
- `python -m graphify update .` — refreshed graph (130 nodes, 183 edges, 16 raw communities; 9 multi-node communities listed in `GRAPH_REPORT.md`)

## [2026-07-17] fix | Corner planner, canvas lifecycle, and bundle hardening

- Corrected the multi-segment corner planner's half-angle convention to match Klipper when using a direct direction dot product.
- Added junction regression tests plus low/default/high motion checks across the normal and zig-zag scenarios.
- Fixed the surface preview's conditional canvas lifecycle so the backing bitmap matches its rendered size immediately and after resize.
- Lazy-loaded the corner and surface visualization components; the main production chunk dropped from 508.84 kB to 476.90 kB.
- Updated `VALIDATION_PLAN.md` to distinguish implemented synthetic scorer tests from the still-planned real Klipper CSV-output fixture.
- Removed two temporary debug scripts after promoting useful coverage into the test suite.

**Verification:**
- `npm test` — 71 tests passed
- `npm run lint`
- `npm run build`
- `npm run test:e2e` — 9 Chromium tests passed
- Live browser check — surface canvas bitmap/CSS size matched at 903×180, scenario switching worked, and no console errors were reported
- `python -m graphify update .` — refreshed generated graph surfaces (183 nodes, 248 edges, 20 communities)

## 2026-07-17 — Realistic 2D corner response and reporting

- Changed the corner ODE to a base-excited relative-damping model so constant-speed travel has no artificial structural lag.
- Initialized nozzle position and velocity directly from the exact planner or shaped-command state.
- Replaced the ambiguous HUD tracking metric with printed-path error, cross-track response, and along-track lag.
- Based the speed/acceleration warning on geometric printed-path error and added the unity modal-participation caveat.
- Added physical-invariant regressions for startup offset, axis symmetry, acceleration/frequency scaling, and timestep convergence.

**Verification:** `npm test` (75), `npm run lint`, `npm run build`, and `npm run test:e2e` (9) pass. Graphify rebuilt 184 nodes, 253 edges, and 20 communities.

## 2026-07-17 — Stabilize deployment browser check

- Reproduced the failed GitHub Pages build as an intermittent surface-canvas resize assertion: 2 failures in 10 repeated runs, each with a transient 60 px width mismatch.
- Confirmed the production `ResizeObserver` converges correctly; the test was sampling before its asynchronous callback.
- Changed the assertion to poll for convergence while preserving the strict 1 px bitmap/CSS tolerance.
- Verified the isolated check 20/20, then passed 75 unit tests, lint, build, and all 9 Playwright smoke tests.
