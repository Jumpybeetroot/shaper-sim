# Active Context

Last updated: 2026-05-04

## Current Focus

Maintenance hardening is in progress after a recommendation pass: CI runtime alignment, Playwright artifact ignores, and worker failure surfacing were added.

## Project State

- All core features implemented: physics-based frequency prediction, shaper scoring, PSD/step response modes, CSV overlay, snapshots, speed simulation
- Deployed to GitHub Pages at https://jumpybeetroot.github.io/shaper-sim/
- WIP branch: `wip-local-testing`
- React 19 + Vite 8 + TypeScript 6 + Chart.js 4
- Web Worker handles heavy computation off main thread

## Important Blockers

- OpenCode CLI commands such as `opencode --version` and `opencode models` currently fail on this machine with `EEXIST: file already exists, mkdir 'C:\Users\Beetroot\.config\opencode'`. Project-local agent markdown was created directly instead of using `opencode agent create`.

## Next Steps

1. Keep Memory Bank files updated as simulator behavior, docs, validation, or workflow state changes.
2. Use the global bootstrap guide for future memory-stack repairs or installs.
3. In OpenCode, switch to `orchestrator-gpt55` for GPT-5.5-led orchestration; use `@mimo` for broad read-heavy or draft-synthesis subagent work once the OpenRouter model provider is configured.
4. Continue prioritizing real Klipper CSV/output parity fixtures before retuning secondary resonance constants.
