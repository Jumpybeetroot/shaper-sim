import { simulateCornerRinging, type CornerSimParams, type CornerSimResult } from './cornerSimulator.ts';
import { DEFAULT_DAMPING_RATIO, SHAPERS, type Shaper, type ShaperScore } from './shaperLogic.ts';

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
