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

For project context, math guardrails, and deployment notes, read the root [`README.md`](../README.md) and [`AGENT.md`](../AGENT.md).
