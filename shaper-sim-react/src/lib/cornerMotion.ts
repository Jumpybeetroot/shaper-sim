import { simulateCornerRinging, type CornerSimParams, type CornerSimResult } from './cornerSimulator.ts';
import { DEFAULT_DAMPING_RATIO, SHAPERS, type Shaper, type ShaperScore } from './shaperLogic.ts';

/**
 * Display scale for path traces. 1 = true nozzle position (mm), no exaggeration.
 */
export const DISPLAY_WIGGLE_SCALE = 1;

/** @deprecated Use DISPLAY_WIGGLE_SCALE; kept for tests that referenced the old name. */
export const DISPLAY_VIBRATION_SCALE = DISPLAY_WIGGLE_SCALE;

/**
 * Fixed camera frustum (mm) around the 90° corner at the origin.
 */
export const CORNER_VIEW_BOX = {
    minX: -7,
    maxX: 2,
    minY: -0.5,
    maxY: 8,
} as const;

/** Spatial extent of the drawn trace (mm), not time — so framing stays constant vs speed. */
export const CORNER_TRACE_X_MIN = -6;
export const CORNER_TRACE_Y_MAX = 6;

export interface CornerPathWindow {
    start: number;
    end: number;
    cornerIdx: number;
    dt: number;
}

export interface CornerTracePaths {
    unshapedX: Float64Array;
    unshapedY: Float64Array;
    shapedX: Float64Array;
    shapedY: Float64Array;
}

/**
 * Index range for the path trace: fixed mm window around the corner, not a fixed duration.
 */
export function computeCornerPathWindow(
    simResult: CornerSimResult,
    cornerMergeTime: number
): CornerPathWindow {
    const len = simResult.times.length;
    const dt = len > 1 ? simResult.times[1] - simResult.times[0] : 0.0005;
    let cornerIdx = 0;
    for (let i = 0; i < len; i++) {
        if (simResult.times[i] >= cornerMergeTime) {
            cornerIdx = i;
            break;
        }
    }

    let start = cornerIdx;
    for (let i = cornerIdx; i >= 0; i--) {
        start = i;
        if (simResult.cmdX[i] <= CORNER_TRACE_X_MIN) {
            break;
        }
    }
    const minLeadSteps = Math.max(1, Math.floor(0.012 / dt));
    start = Math.max(0, Math.min(start, cornerIdx - minLeadSteps));

    let end = cornerIdx;
    for (let i = cornerIdx; i < len; i++) {
        end = i;
        if (simResult.cmdY[i] >= CORNER_TRACE_Y_MAX) {
            break;
        }
    }
    const minTailSteps = Math.max(1, Math.floor(0.035 / dt));
    end = Math.max(end, Math.min(len - 1, cornerIdx + minTailSteps));

    return { start, end, cornerIdx, dt };
}

/**
 * Canvas trace coordinates at true scale (mm).
 */
export function buildCornerTracePaths(simResult: CornerSimResult): CornerTracePaths {
    const len = simResult.times.length;
    const unshapedX = new Float64Array(len);
    const unshapedY = new Float64Array(len);
    const shapedX = new Float64Array(len);
    const shapedY = new Float64Array(len);

    for (let i = 0; i < len; i++) {
        unshapedX[i] = simResult.unshapedX[i];
        unshapedY[i] = simResult.unshapedY[i];
        shapedX[i] = simResult.shapedX[i];
        shapedY[i] = simResult.shapedY[i];
    }

    return { unshapedX, unshapedY, shapedX, shapedY };
}

export function cornerTimeAtMerge(printSpeed: number, accel: number, scv: number): number {
    const V = Math.max(printSpeed, 1);
    const a = Math.max(accel, 100);
    const v_scv = Math.min(scv, V);
    const t_dec = Math.max(0, (V - v_scv) / a);
    return CORNER_MOTION_DEFAULTS.t_cruise + t_dec;
}

type ShaperScoreSet = { results: Record<string, ShaperScore>; best_shaper: string };

export const CORNER_MOTION_DEFAULTS = {
  speed: 150,
  accel: 5000,
  t_cruise: 0.05,
  t_settle: 0.15,
  dt: 0.0005,
} as const;

export type CornerSimStatus = 'loading' | 'ready' | 'invalid' | 'error';

export interface CornerSimulationInput {
  predX: number;
  predY: number;
  dampingRatio: number;
  scv: number;
  printSpeed: number;
  accel: number;
  selectedShaper: string;
  activeScoreX: ShaperScoreSet;
  activeScoreY: ShaperScoreSet;
  workerReady: boolean;
  simulationError: string | null;
}

export interface CornerSimulationOutput {
  status: CornerSimStatus;
  statusMessage: string;
  simResult: CornerSimResult | null;
  simError: string | null;
  shaperX: Shaper | null;
  shaperY: Shaper | null;
  effectivePredX: number;
  effectivePredY: number;
}

export function resolveAxisShaper(
  selectedShaper: string,
  bestShaper: string,
  predHz: number
): Shaper | null {
  if (selectedShaper === 'none' || predHz <= 0) return null;
  const type = selectedShaper === 'recommended' ? bestShaper : selectedShaper;
  if (!type || type === 'none' || !SHAPERS[type]) return null;
  return SHAPERS[type](predHz, DEFAULT_DAMPING_RATIO);
}

export function runCornerSimulation(input: CornerSimulationInput): CornerSimulationOutput {
  const {
    predX,
    predY,
    dampingRatio,
    scv,
    printSpeed,
    accel,
    selectedShaper,
    activeScoreX,
    activeScoreY,
    workerReady,
    simulationError,
  } = input;

  const effectivePredX = predX;
  const effectivePredY = predY;

  if (simulationError) {
    return {
      status: 'error',
      statusMessage: simulationError,
      simResult: null,
      simError: simulationError,
      shaperX: null,
      shaperY: null,
      effectivePredX,
      effectivePredY,
    };
  }

  if (!workerReady) {
    return {
      status: 'loading',
      statusMessage: 'Waiting for resonance prediction…',
      simResult: null,
      simError: null,
      shaperX: null,
      shaperY: null,
      effectivePredX,
      effectivePredY,
    };
  }

  if (effectivePredX <= 0 || effectivePredY <= 0) {
    return {
      status: 'invalid',
      statusMessage: 'Resonance frequencies are not ready yet.',
      simResult: null,
      simError: null,
      shaperX: null,
      shaperY: null,
      effectivePredX,
      effectivePredY,
    };
  }

  const shaperX = resolveAxisShaper(selectedShaper, activeScoreX.best_shaper, effectivePredX);
  const shaperY = resolveAxisShaper(selectedShaper, activeScoreY.best_shaper, effectivePredY);

  const params: CornerSimParams = {
    f_x: effectivePredX,
    f_y: effectivePredY,
    damping_ratio: dampingRatio,
    print_speed: printSpeed,
    accel,
    scv,
    shaper_x: shaperX,
    shaper_y: shaperY,
    t_cruise: CORNER_MOTION_DEFAULTS.t_cruise,
    t_settle: CORNER_MOTION_DEFAULTS.t_settle,
    dt: CORNER_MOTION_DEFAULTS.dt,
  };

  try {
    const simResult = simulateCornerRinging(params);
    return {
      status: 'ready',
      statusMessage: '',
      simResult,
      simError: null,
      shaperX,
      shaperY,
      effectivePredX,
      effectivePredY,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Corner simulation failed.';
    return {
      status: 'error',
      statusMessage: message,
      simResult: null,
      simError: message,
      shaperX,
      shaperY,
      effectivePredX,
      effectivePredY,
    };
  }
}
