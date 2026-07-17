import { simulateCornerRinging, type CornerSimParams, type CornerSimResult, type CornerScenario } from './cornerSimulator.ts';
import { DEFAULT_DAMPING_RATIO, SHAPERS, type Shaper, type ShaperScore } from './shaperLogic.ts';

/**
 * Display scale for path traces. 1 = true nozzle position (mm), no exaggeration.
 */
export const DISPLAY_WIGGLE_SCALE = 1;

/** @deprecated Use DISPLAY_WIGGLE_SCALE; kept for tests that referenced the old name. */
export const DISPLAY_VIBRATION_SCALE = DISPLAY_WIGGLE_SCALE;

export function getCornerViewBox(scenario: CornerScenario) {
    if (scenario === 'x_to_y') {
        return {
            minX: -0.08,
            maxX: 0.02,
            minY: -0.02,
            maxY: 0.08,
        };
    } else if (scenario === 'y_to_x') {
        return {
            minX: -0.02,
            maxX: 0.08,
            minY: -0.08,
            maxY: 0.02,
        };
    } else if (scenario === 'moderate_zigzag') {
        return {
            minX: -1.0,
            maxX: 34.0,
            minY: -2.5,
            maxY: 2.5,
        };
    } else { // zigzag
        return {
            minX: -1.0,
            maxX: 12.0,
            minY: -3.0,
            maxY: 3.0,
        };
    }
}

/** @deprecated Use getCornerViewBox instead; kept for reference */
export const CORNER_VIEW_BOX = getCornerViewBox('x_to_y');

/** Spatial extent of the drawn trace (mm), not time — so framing stays constant vs speed. */
export const CORNER_TRACE_X_MIN = -6;
export const CORNER_TRACE_Y_MAX = 6;

function isZigzagScenario(scenario: CornerScenario): boolean {
    return scenario === 'moderate_zigzag' || scenario === 'zigzag';
}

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

export interface CornerQualityMetrics {
    residualRinging: number;
    shaperPathSmoothing: number;
    sameTimeFollowingError: number;
    crossTrackError: number;
    alongTrackLag: number;
    cornerPathError: number;
    shapedSettleDist: number;
}

/**
 * Index range for the path trace: fixed mm window around the corner, not a fixed duration.
 */
export function computeCornerPathWindow(
    simResult: CornerSimResult,
    cornerMergeTime: number,
    scenario: CornerScenario = 'x_to_y'
): CornerPathWindow {
    const len = simResult.times.length;
    const dt = len > 1 ? simResult.times[1] - simResult.times[0] : 0.0005;

    if (isZigzagScenario(scenario)) {
        return {
            start: 0,
            end: len - 1,
            cornerIdx: Math.floor(len / 2),
            dt
        };
    }

    let cornerIdx = 0;
    for (let i = 0; i < len; i++) {
        if (simResult.times[i] >= cornerMergeTime) {
            cornerIdx = i;
            break;
        }
    }

    let start = cornerIdx;
    let end = cornerIdx;

    if (scenario === 'x_to_y') {
        for (let i = cornerIdx; i >= 0; i--) {
            start = i;
            if (simResult.cmdX[i] <= CORNER_TRACE_X_MIN) {
                break;
            }
        }
        const minLeadSteps = Math.max(1, Math.floor(0.012 / dt));
        start = Math.max(0, Math.min(start, cornerIdx - minLeadSteps));

        for (let i = cornerIdx; i < len; i++) {
            end = i;
            if (simResult.cmdY[i] >= CORNER_TRACE_Y_MAX) {
                break;
            }
        }
        const minTailSteps = Math.max(1, Math.floor(0.035 / dt));
        end = Math.max(end, Math.min(len - 1, cornerIdx + minTailSteps));
    } else if (scenario === 'y_to_x') {
        for (let i = cornerIdx; i >= 0; i--) {
            start = i;
            if (simResult.cmdY[i] <= CORNER_TRACE_X_MIN) {
                break;
            }
        }
        const minLeadSteps = Math.max(1, Math.floor(0.012 / dt));
        start = Math.max(0, Math.min(start, cornerIdx - minLeadSteps));

        for (let i = cornerIdx; i < len; i++) {
            end = i;
            if (simResult.cmdX[i] >= CORNER_TRACE_Y_MAX) {
                break;
            }
        }
        const minTailSteps = Math.max(1, Math.floor(0.035 / dt));
        end = Math.max(end, Math.min(len - 1, cornerIdx + minTailSteps));
    }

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

function distanceToSegment(
    x: number,
    y: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    clampStart: boolean,
    clampEnd: boolean
): number {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) {
        return Math.hypot(x - x1, y - y1);
    }
    let t = ((x - x1) * dx + (y - y1) * dy) / lenSq;
    if (clampStart) {
        t = Math.max(0, t);
    }
    if (clampEnd) {
        t = Math.min(1, t);
    }
    const closestX = x1 + t * dx;
    const closestY = y1 + t * dy;
    return Math.hypot(x - closestX, y - closestY);
}

export function distanceToWaypoints(x: number, y: number, waypoints: [number, number][]): number {
    if (!waypoints || waypoints.length === 0) return 0;
    if (waypoints.length === 1) {
        return Math.hypot(x - waypoints[0][0], y - waypoints[0][1]);
    }
    let minDistance = Infinity;
    for (let i = 0; i < waypoints.length - 1; i++) {
        const clampStart = (i > 0);
        const clampEnd = (i < waypoints.length - 2);
        const d = distanceToSegment(
            x,
            y,
            waypoints[i][0],
            waypoints[i][1],
            waypoints[i+1][0],
            waypoints[i+1][1],
            clampStart,
            clampEnd
        );
        if (d < minDistance) {
            minDistance = d;
        }
    }
    return minDistance;
}

function maxShaperTime(shaper: Shaper | null): number {
    if (!shaper?.T?.length) return 0;
    let maxTime = 0;
    for (let i = 0; i < shaper.T.length; i++) {
        if (shaper.T[i] > maxTime) maxTime = shaper.T[i];
    }
    return maxTime;
}

function firstIndexAtOrAfter(times: Float64Array, targetTime: number): number {
    for (let i = 0; i < times.length; i++) {
        if (times[i] >= targetTime) return i;
    }
    return times.length;
}

function computePathMetrics(
    simResult: CornerSimResult,
    start: number,
    end: number
): Pick<CornerQualityMetrics, 'shaperPathSmoothing' | 'sameTimeFollowingError' | 'crossTrackError' | 'alongTrackLag' | 'cornerPathError'> {
    const len = simResult.times.length;
    if (len === 0) {
        return {
            shaperPathSmoothing: 0,
            sameTimeFollowingError: 0,
            crossTrackError: 0,
            alongTrackLag: 0,
            cornerPathError: 0,
        };
    }

    const boundedStart = Math.max(0, Math.min(start, len - 1));
    const boundedEnd = Math.max(boundedStart, Math.min(end, len - 1));
    let shaperPathSmoothing = 0;
    let sameTimeFollowingError = 0;
    let crossTrackError = 0;
    let alongTrackLag = 0;
    let cornerPathError = 0;

    for (let i = boundedStart; i <= boundedEnd; i++) {
        const commandDistance = distanceToWaypoints(
            simResult.cmdXShaped[i],
            simResult.cmdYShaped[i],
            simResult.waypoints
        );
        if (commandDistance > shaperPathSmoothing) shaperPathSmoothing = commandDistance;

        const errorX = simResult.shapedX[i] - simResult.cmdXShaped[i];
        const errorY = simResult.shapedY[i] - simResult.cmdYShaped[i];
        const followingDistance = Math.hypot(errorX, errorY);
        if (followingDistance > sameTimeFollowingError) sameTimeFollowingError = followingDistance;

        const prev = Math.max(boundedStart, i - 1);
        const next = Math.min(boundedEnd, i + 1);
        const tangentX = simResult.cmdXShaped[next] - simResult.cmdXShaped[prev];
        const tangentY = simResult.cmdYShaped[next] - simResult.cmdYShaped[prev];
        const tangentLength = Math.hypot(tangentX, tangentY);
        if (tangentLength > 1e-12) {
            const along = Math.abs((errorX * tangentX + errorY * tangentY) / tangentLength);
            const cross = Math.abs((errorX * tangentY - errorY * tangentX) / tangentLength);
            if (along > alongTrackLag) alongTrackLag = along;
            if (cross > crossTrackError) crossTrackError = cross;
        }

        const nozzleDistance = distanceToWaypoints(
            simResult.shapedX[i],
            simResult.shapedY[i],
            simResult.waypoints
        );
        if (nozzleDistance > cornerPathError) cornerPathError = nozzleDistance;
    }

    return {
        shaperPathSmoothing,
        sameTimeFollowingError,
        crossTrackError,
        alongTrackLag,
        cornerPathError,
    };
}

function computeResidualMetrics(
    simResult: CornerSimResult,
    residualStartIdx: number,
    axis: 'x' | 'y',
    threshold: number,
    settleDistanceAt: (index: number) => number
): Pick<CornerQualityMetrics, 'residualRinging' | 'shapedSettleDist'> {
    const len = simResult.times.length;
    let residualRinging = 0;
    let lastShapedUnsettledIdx = -1;

    for (let i = residualStartIdx; i < len; i++) {
        const error = axis === 'x'
            ? Math.abs(simResult.shapedX[i] - simResult.cmdXShaped[i])
            : Math.abs(simResult.shapedY[i] - simResult.cmdYShaped[i]);
        if (error > residualRinging) residualRinging = error;
        if (error > threshold) lastShapedUnsettledIdx = i;
    }

    return {
        residualRinging,
        shapedSettleDist: lastShapedUnsettledIdx === -1
            ? 0
            : Math.max(0, settleDistanceAt(lastShapedUnsettledIdx)),
    };
}

function finalStraightStartX(simResult: CornerSimResult): number {
    const finalStart = simResult.waypoints[simResult.waypoints.length - 2];
    return finalStart ? finalStart[0] : 0;
}

export function computeCornerQualityMetrics(
    simResult: CornerSimResult,
    cornerMergeTime: number,
    shaperX: Shaper | null,
    shaperY: Shaper | null,
    scenario: CornerScenario = 'x_to_y',
    threshold = 0.01
): CornerQualityMetrics {
    const len = simResult.times.length;
    const dt = len > 1 ? simResult.times[1] - simResult.times[0] : CORNER_MOTION_DEFAULTS.dt;
    if (len === 0) {
        return {
            residualRinging: 0,
            shaperPathSmoothing: 0,
            sameTimeFollowingError: 0,
            crossTrackError: 0,
            alongTrackLag: 0,
            cornerPathError: 0,
            shapedSettleDist: 0,
        };
    }

    const pathWindow = computeCornerPathWindow(simResult, cornerMergeTime, scenario);
    const pathMetrics = computePathMetrics(simResult, pathWindow.start, pathWindow.end);

    if (scenario === 'x_to_y') {
        const residualStartTime = cornerMergeTime + maxShaperTime(shaperX) + dt;
        const residualMetrics = computeResidualMetrics(
            simResult,
            firstIndexAtOrAfter(simResult.times, residualStartTime),
            'x',
            threshold,
            (index) => simResult.cmdY[index]
        );
        return { ...residualMetrics, ...pathMetrics };
    } else if (scenario === 'y_to_x') {
        const residualStartTime = cornerMergeTime + maxShaperTime(shaperY) + dt;
        const residualMetrics = computeResidualMetrics(
            simResult,
            firstIndexAtOrAfter(simResult.times, residualStartTime),
            'y',
            threshold,
            (index) => simResult.cmdX[index]
        );
        return { ...residualMetrics, ...pathMetrics };
    } else { // zigzag-style paths end with a straight +X wall
        const finalLegStartX = finalStraightStartX(simResult);
        let finalLegIdx = -1;
        for (let i = 0; i < len; i++) {
            if (simResult.cmdX[i] >= finalLegStartX - 1e-5) {
                finalLegIdx = i;
                break;
            }
        }
        const residualStartIdx = finalLegIdx === -1
            ? len
            : firstIndexAtOrAfter(
                simResult.times,
                simResult.times[finalLegIdx] + maxShaperTime(shaperY) + dt
            );
        const residualMetrics = computeResidualMetrics(
            simResult,
            residualStartIdx,
            'y',
            threshold,
            (index) => simResult.cmdX[index] - finalLegStartX
        );
        return { ...residualMetrics, ...pathMetrics };
    }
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
  scenario?: CornerScenario;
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
  scoreSet: ShaperScoreSet,
  predHz: number
): Shaper | null {
  if (selectedShaper === 'none' || predHz <= 0) return null;
  const type = selectedShaper === 'recommended' ? scoreSet.best_shaper : selectedShaper;
  if (!type || type === 'none' || !SHAPERS[type]) return null;
  const scoreFreq = scoreSet.results[type]?.freq;
  const shaperFreq = scoreFreq && scoreFreq > 0 ? scoreFreq : predHz;
  return SHAPERS[type](shaperFreq, DEFAULT_DAMPING_RATIO);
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
    scenario = 'x_to_y',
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

  const shaperX = resolveAxisShaper(selectedShaper, activeScoreX, effectivePredX);
  const shaperY = resolveAxisShaper(selectedShaper, activeScoreY, effectivePredY);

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
    scenario,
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
