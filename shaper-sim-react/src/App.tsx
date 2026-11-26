import { lazy, Suspense, useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Sidebar } from './components/Sidebar';
import { ChartDisplay } from './components/ChartDisplay';
import { DraggableOverlay } from './components/DraggableOverlay';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CSVOverlayLoader } from './components/CSVOverlayLoader';
import { CORNER_MOTION_DEFAULTS, runCornerSimulation } from './lib/cornerMotion';
import type { CornerScenario } from './lib/cornerSimulator';
import { defaultState } from './types';
import type { AppState } from './types';
import type { CsvOverlay } from './lib/csvOverlay';
import type { ShaperScore, ShaperScoringMode } from './lib/shaperLogic';
import { getMotorPreset } from './lib/motorPresets';
import { sanitizeAppState, sanitizeProfiles } from './lib/stateSanitizer';
import { safeStorageGet, safeStorageSet } from './lib/browserStorage';
import { Info, WarningCircle, Camera, XCircle } from '@phosphor-icons/react';

const CornerRingingSimulator = lazy(() =>
  import('./components/CornerRingingSimulator').then((module) => ({ default: module.CornerRingingSimulator }))
);
const SurfaceTexturePreview = lazy(() =>
  import('./components/SurfaceTexturePreview').then((module) => ({ default: module.SurfaceTexturePreview }))
);

type GraphMode = 'psd' | 'step';
type ViewAxis = 'x' | 'y';
type ShaperScoreTarget = 'adxl' | 'nozzle';
type ShaperScoreSet = { results: Record<string, ShaperScore>; best_shaper: string };

type BreakdownData = {
  movingMass: number;
  beltStiffness: number;
  motorStiffness: number;
  frameStiffness: number;
  totalStiffness: number;
  resonanceFreq: number;
  motorTorqueScale: number;
};

type WorkerResult = {
  predX: number;
  predY: number;
  staticPredX: number;
  staticPredY: number;
  compX: { belt: number; frame: number; motor: number };
  compY: { belt: number; frame: number; motor: number };
  breakdownX?: BreakdownData;
  breakdownY?: BreakdownData;
  freqs: Float64Array;
  psdX: Float64Array;
  psdY: Float64Array;
  psdX_nozzle: Float64Array;
  psdY_nozzle: Float64Array;
  psdX_nozzle_structural: Float64Array;
  psdY_nozzle_structural: Float64Array;
  scoreX: ShaperScoreSet;
  scoreY: ShaperScoreSet;
  scoringMode: ShaperScoringMode;
  nozzleScoreX?: ShaperScoreSet;
  nozzleScoreY?: ShaperScoreSet;
  nozzleScoringMode?: ShaperScoringMode;
};

type WorkerMessage =
  | {
      type: 'PSD';
      requestId: number;
      predX: number;
      predY: number;
      staticPredX: number;
      staticPredY: number;
      compX: { belt: number; frame: number; motor: number };
      compY: { belt: number; frame: number; motor: number };
      breakdownX: BreakdownData;
      breakdownY: BreakdownData;
      freqs: Float64Array;
      psdX: Float64Array;
      psdY: Float64Array;
      psdX_nozzle: Float64Array;
      psdY_nozzle: Float64Array;
      psdX_nozzle_structural: Float64Array;
      psdY_nozzle_structural: Float64Array;
    }
  | {
      type: 'SHAPERS';
      requestId: number;
      scoringMode: ShaperScoringMode;
      scoreTarget: ShaperScoreTarget;
      psdRequestId: number;
      scoreX: ShaperScoreSet;
      scoreY: ShaperScoreSet;
    };
type ShaperWorkerMessage = Extract<WorkerMessage, { type: 'SHAPERS' }>;

const emptyScoreSet = (): ShaperScoreSet => ({ results: {}, best_shaper: '' });

const shaperNames: Record<string, string> = {
  zv: 'ZV',
  mzv: 'MZV',
  ei: 'EI',
  '2hump_ei': '2HUMP_EI',
  '3hump_ei': '3HUMP_EI'
};

const SHAPER_SELECT_OPTIONS = (
  <>
    <option value="recommended">Recommended Best</option>
    <option value="zv">ZV</option>
    <option value="mzv">MZV</option>
    <option value="ei">EI</option>
    <option value="2hump_ei">2HUMP_EI</option>
    <option value="3hump_ei">3HUMP_EI</option>
  </>
);

function formatAccelLimit(maxAccel: number): string {
  return `${(Math.round(maxAccel / 100.0) * 100.0).toLocaleString()} mm/s²`;
}

function renderShaperDetail(scoreSet: ShaperScoreSet) {
  const shaper = scoreSet.best_shaper;
  const result = shaper ? scoreSet.results[shaper] : undefined;

  if (!result) {
    return <div className="shaper-detail">Calculating...</div>;
  }

  return (
    <div className="shaper-detail shaper-detail-card">
      <div className="shaper-detail-primary">
        {shaperNames[shaper] ?? shaper.toUpperCase()} @ {result.freq.toFixed(1)} Hz
      </div>
      <div className="shaper-detail-metrics">
        <span className="shaper-metric-label">Smooth limit</span>
        <span className="shaper-metric-value">{formatAccelLimit(result.max_accel)}</span>
        <span className="shaper-metric-label">Residual vib</span>
        <span className="shaper-metric-value">{result.vibrations.toFixed(1)}%</span>
      </div>
    </div>
  );
}



function peakInfo(freqs: Float64Array, values: Float64Array): { freq: number; value: number } {
  let peakValue = 0;
  let peakFreq = 0;
  for (let i = 0; i < values.length; i++) {
    if (values[i] > peakValue) {
      peakValue = values[i];
      peakFreq = freqs[i] ?? 0;
    }
  }
  return { freq: peakFreq, value: peakValue };
}

function secondaryDeltaInfo(
  freqs: Float64Array,
  baseValues: Float64Array,
  measuredValues: Float64Array,
  centerFreq: number
): { freq: number; ratio: number } {
  let basePeak = 0;
  for (let i = 0; i < baseValues.length; i++) {
    if (baseValues[i] > basePeak) basePeak = baseValues[i];
  }
  if (basePeak <= 0 || centerFreq <= 0) return { freq: 0, ratio: 0 };

  let maxDelta = 0;
  let maxDeltaFreq = 0;
  const low = centerFreq * 1.08;
  const high = centerFreq * 1.55;
  for (let i = 0; i < measuredValues.length; i++) {
    const f = freqs[i];
    if (f < low || f > high) continue;
    const delta = measuredValues[i] - baseValues[i];
    if (delta > maxDelta) {
      maxDelta = delta;
      maxDeltaFreq = f;
    }
  }
  return { freq: maxDeltaFreq, ratio: maxDelta / basePeak };
}

function loadSavedState(): AppState {
  const saved = safeStorageGet('shaperSim_state');
  if (!saved) return sanitizeAppState(defaultState);
  try {
    return sanitizeAppState(JSON.parse(saved));
  } catch {
    return sanitizeAppState(defaultState);
  }
}

function loadSavedProfiles(): Record<string, AppState> {
  const saved = safeStorageGet('shaperSim_profiles');
  if (!saved) return {};
  try {
    return sanitizeProfiles(JSON.parse(saved));
  } catch {
    return {};
  }
}

function App() {
  const [state, setState] = useState<AppState>(loadSavedState);
  const [graphMode, setGraphMode] = useState<GraphMode>('psd');
  const [viewAxis, setViewAxis] = useState<ViewAxis>('x');
  const [selectedShaper, setSelectedShaper] = useState<string>('recommended');
  const [recommendationSource, setRecommendationSource] = useState<ShaperScoreTarget>('adxl');
  const [exactPending, setExactPending] = useState(false);
  const [nozzlePending, setNozzlePending] = useState(false);
  const [simulationError, setSimulationError] = useState<string | null>(null);
  const [workerGeneration, setWorkerGeneration] = useState(0);
  const [cornerSpeed, setCornerSpeed] = useState<number>(CORNER_MOTION_DEFAULTS.speed);
  const [cornerAccel, setCornerAccel] = useState<number>(CORNER_MOTION_DEFAULTS.accel);
  const [cornerScenario, setCornerScenario] = useState<CornerScenario>('x_to_y');

  const [snapshotData, setSnapshotData] = useState<{psdX: Float64Array, psdY: Float64Array, freqs: Float64Array} | null>(null);
  const [csvOverlays, setCsvOverlays] = useState<CsvOverlay[]>([]);

  const handleAddCsvOverlay = useCallback((overlay: CsvOverlay) => {
    setCsvOverlays(prev => {
      if (prev.some(o => o.id === overlay.id)) {
        return prev;
      }
      return [...prev, overlay];
    });
  }, []);

  const handleRemoveCsvOverlay = useCallback((id: string) => {
    setCsvOverlays(prev => prev.filter(o => o.id !== id));
  }, []);

  const handleToggleCsvOverlay = useCallback((id: string) => {
    setCsvOverlays(prev => prev.map(o => o.id === id ? { ...o, visible: o.visible === false } : o));
  }, []);

  const handleUpdateCsvOverlayOpacity = useCallback((id: string, opacity: number) => {
    setCsvOverlays(prev => prev.map(o => o.id === id ? { ...o, opacity } : o));
  }, []);;

  useEffect(() => {
    const handler = setTimeout(() => {
      safeStorageSet('shaperSim_state', JSON.stringify(state));
    }, 300);
    return () => clearTimeout(handler);
  }, [state]);

  const [profiles, setProfiles] = useState<Record<string, AppState>>(loadSavedProfiles);

  const saveProfile = useCallback((name: string) => {
    setProfiles(prev => {
        const newProfiles = sanitizeProfiles({ ...prev, [name]: state });
        safeStorageSet('shaperSim_profiles', JSON.stringify(newProfiles));
        return newProfiles;
    });
  }, [state]);

  const deleteProfile = useCallback((name: string) => {
    setProfiles(prev => {
        const newProfiles = { ...prev };
        delete newProfiles[name];
        safeStorageSet('shaperSim_profiles', JSON.stringify(newProfiles));
        return newProfiles;
    });
  }, []);

  const loadProfile = useCallback((name: string) => {
    if (profiles[name]) {
        setState(sanitizeAppState(profiles[name]));
    }
  }, [profiles]);

  const updateState = useCallback((key: keyof AppState, value: number | boolean | string) => {
    setState(prev => sanitizeAppState({ ...prev, [key]: value }));
  }, []);

  const applyMotorPreset = useCallback((id: string) => {
    const preset = getMotorPreset(id);
    setState((prev) => {
      if (!preset) {
        return sanitizeAppState({ ...prev, motorPreset: id });
      }
      return sanitizeAppState({
        ...prev,
        motorPreset: id,
        motorTorque: preset.torque,
        motorInertia: preset.inertia,
        motorRatedCurrent: preset.ratedCurrent,
        motorResistance: preset.resistance,
        motorInductance: preset.inductance,
        motorRotorTeeth: preset.rotorTeeth,
        motorCurrent: preset.runCurrent,
      });
    });
  }, []);

  const resetToDefault = useCallback(() => {
    if (window.confirm('Reset all simulation parameters to defaults?')) {
      setState(sanitizeAppState(defaultState));
    }
  }, []);

  const [workerResult, setWorkerResult] = useState<WorkerResult | null>(null);

  const getSafeState = useCallback((): AppState => {
    return sanitizeAppState(state);
  }, [state]);

  const workerRef = useRef<Worker | null>(null);
  const psdRequestIdRef = useRef(0);
  const latestPsdResultIdRef = useRef(0);
  const shaperRequestIdRef = useRef(0);
  const pendingShaperMessageRef = useRef<ShaperWorkerMessage | null>(null);
  const getSafeStateRef = useRef(getSafeState);

  useEffect(() => {
    getSafeStateRef.current = getSafeState;
  });

  const recoverWorker = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = null;
    pendingShaperMessageRef.current = null;
    setExactPending(false);
    setNozzlePending(false);
    setWorkerGeneration((g) => g + 1);
  }, []);

  useEffect(() => {
    const worker = new Worker(new URL('./lib/shaper.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;

    const failWorker = (message: string) => {
      setExactPending(false);
      setNozzlePending(false);
      pendingShaperMessageRef.current = null;
      setSimulationError(message);
      worker.terminate();
      if (workerRef.current === worker) {
        workerRef.current = null;
      }
    };

    worker.onerror = (event) => {
      failWorker(event.message || 'Worker failed while calculating the simulation.');
    };
    worker.onmessageerror = () => {
      failWorker('Worker returned an unreadable simulation message.');
    };
    worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
      const data = e.data;
      const applyShaperMessage = (message: ShaperWorkerMessage) => {
        setExactPending(false);
        setNozzlePending(false);
        if (message.scoreTarget === 'nozzle') setRecommendationSource('nozzle');
        setWorkerResult(prev => {
          if (!prev) return null;
          if (message.scoreTarget === 'nozzle') {
            return {
              ...prev,
              nozzleScoreX: message.scoreX,
              nozzleScoreY: message.scoreY,
              nozzleScoringMode: message.scoringMode
            };
          }
          return {
            ...prev,
            scoreX: message.scoreX,
            scoreY: message.scoreY,
            scoringMode: message.scoringMode
          };
        });
      };

      if (data.type === 'PSD') {
        if (data.requestId !== psdRequestIdRef.current) return;
        setSimulationError(null);
        latestPsdResultIdRef.current = data.requestId;
        setWorkerResult(prev => ({
          ...prev,
          predX: data.predX,
          predY: data.predY,
          staticPredX: data.staticPredX,
          staticPredY: data.staticPredY,
          compX: data.compX,
          compY: data.compY,
          breakdownX: data.breakdownX,
          breakdownY: data.breakdownY,
          freqs: data.freqs,
          psdX: data.psdX,
          psdY: data.psdY,
          psdX_nozzle: data.psdX_nozzle,
          psdY_nozzle: data.psdY_nozzle,
          psdX_nozzle_structural: data.psdX_nozzle_structural,
          psdY_nozzle_structural: data.psdY_nozzle_structural,
          scoreX: emptyScoreSet(),
          scoreY: emptyScoreSet(),
          scoringMode: 'interactive',
          nozzleScoreX: undefined,
          nozzleScoreY: undefined,
          nozzleScoringMode: undefined
        }));
        const pending = pendingShaperMessageRef.current;
        if (pending && pending.psdRequestId === data.requestId && pending.requestId === shaperRequestIdRef.current) {
          pendingShaperMessageRef.current = null;
          applyShaperMessage(pending);
        }
      } else if (data.type === 'SHAPERS') {
        if (data.requestId !== shaperRequestIdRef.current) return;
        if (data.psdRequestId !== latestPsdResultIdRef.current) {
          if (data.psdRequestId === psdRequestIdRef.current) {
            pendingShaperMessageRef.current = data;
          }
          return;
        }
        applyShaperMessage(data);
      }
    };

    return () => {
      worker.terminate();
      if (workerRef.current === worker) {
        workerRef.current = null;
      }
    };
  }, [workerGeneration]);

  // Instant PSD update for smooth graph interaction
  useEffect(() => {
    const worker = workerRef.current;
    if (!worker) return;

    const requestId = ++psdRequestIdRef.current;
    shaperRequestIdRef.current += 1;
    pendingShaperMessageRef.current = null;
    setExactPending(false);
    setNozzlePending(false);
    setRecommendationSource('adxl');
    setWorkerResult(prev => prev ? {
      ...prev,
      scoreX: emptyScoreSet(),
      scoreY: emptyScoreSet(),
      scoringMode: 'interactive',
      nozzleScoreX: undefined,
      nozzleScoreY: undefined,
      nozzleScoringMode: undefined
    } : prev);
    setSimulationError(null);
    worker.postMessage({ type: 'PSD', requestId, state: getSafeState() });
  }, [getSafeState, workerGeneration]);

  // Debounced SHAPERS update for heavy math. Keep this long enough that
  // slider drags update PSD immediately without queueing repeated rescoring.
  useEffect(() => {
    if (!workerRef.current) return;
    const handler = setTimeout(() => {
      const worker = workerRef.current;
      if (!worker) return;
      const requestId = ++shaperRequestIdRef.current;
      setExactPending(false);
      setNozzlePending(false);
      worker.postMessage({ type: 'SHAPERS', requestId, psdRequestId: psdRequestIdRef.current, state: getSafeState(), scoringMode: 'interactive', scoreTarget: 'adxl' });
    }, 600);
    return () => clearTimeout(handler);
  }, [getSafeState, workerGeneration]);

  const runExactScoring = useCallback(() => {
    if (!workerRef.current) return;
    const requestId = ++shaperRequestIdRef.current;
    setExactPending(true);
    setNozzlePending(false);
    setRecommendationSource('adxl');
    workerRef.current.postMessage({ type: 'SHAPERS', requestId, psdRequestId: psdRequestIdRef.current, state: getSafeState(), scoringMode: 'exact', scoreTarget: 'adxl' });
  }, [getSafeState]);

  const runNozzleScoring = useCallback(() => {
    if (!workerRef.current) return;
    const requestId = ++shaperRequestIdRef.current;
    setNozzlePending(true);
    setExactPending(false);
    workerRef.current.postMessage({ type: 'SHAPERS', requestId, psdRequestId: psdRequestIdRef.current, state: getSafeState(), scoringMode: 'interactive', scoreTarget: 'nozzle' });
  }, [getSafeState]);

  const {
    predX = 0,
    predY = 0,
    staticPredX = predX,
    staticPredY = predY,
    compX = { belt: 0, frame: 0, motor: 0 },
    compY = { belt: 0, frame: 0, motor: 0 },
    freqs = new Float64Array(0),
    psdX = new Float64Array(0),
    psdY = new Float64Array(0),
    psdX_nozzle = new Float64Array(0),
    psdY_nozzle = new Float64Array(0),
    psdX_nozzle_structural = psdX_nozzle,
    psdY_nozzle_structural = psdY_nozzle,
    scoreX = emptyScoreSet(),
    scoreY = emptyScoreSet(),
    scoringMode = 'interactive',
    nozzleScoreX,
    nozzleScoreY,
    nozzleScoringMode = 'interactive'
  } = workerResult || {};
  const hasNozzleScores = !!nozzleScoreX?.best_shaper && !!nozzleScoreY?.best_shaper;
  const activeScoreX = recommendationSource === 'nozzle' && nozzleScoreX ? nozzleScoreX : scoreX;
  const activeScoreY = recommendationSource === 'nozzle' && nozzleScoreY ? nozzleScoreY : scoreY;
  const activeScoringMode = recommendationSource === 'nozzle' ? nozzleScoringMode : scoringMode;
  const hasActiveScores = !!activeScoreX.best_shaper && !!activeScoreY.best_shaper;

  const cornerPredX = state.enableDynamicSpeed ? staticPredX : predX;
  const cornerPredY = state.enableDynamicSpeed ? staticPredY : predY;
  const cornerMotionSpeed = state.enableDynamicSpeed ? state.printSpeed : cornerSpeed;
  const cornerMotionAccel = cornerAccel;

  const cornerSimulation = useMemo(
    () =>
      runCornerSimulation({
        predX: cornerPredX,
        predY: cornerPredY,
        dampingRatio: state.dampingRatio,
        scv: state.scv,
        printSpeed: cornerMotionSpeed,
        accel: cornerMotionAccel,
        selectedShaper,
        activeScoreX,
        activeScoreY,
        workerReady: workerResult !== null && !simulationError,
        simulationError,
        scenario: cornerScenario,
      }),
    [
      cornerPredX,
      cornerPredY,
      state.dampingRatio,
      state.scv,
      cornerMotionSpeed,
      cornerMotionAccel,
      selectedShaper,
      activeScoreX,
      activeScoreY,
      workerResult,
      simulationError,
      cornerScenario,
    ]
  );

  const nozzleDiagnostics = useMemo(() => {
    if (!workerResult) return null;
    const xAdxl = peakInfo(freqs, psdX);
    const xNozzle = peakInfo(freqs, psdX_nozzle);
    const yAdxl = peakInfo(freqs, psdY);
    const yNozzle = peakInfo(freqs, psdY_nozzle);
    const xSecondary = secondaryDeltaInfo(freqs, psdX, psdX_nozzle, predX);
    const ySecondary = secondaryDeltaInfo(freqs, psdY, psdY_nozzle, predY);
    const ratio = (nozzle: number, adxl: number) => adxl > 0 ? nozzle / adxl : 0;
    return {
      xRatio: ratio(xNozzle.value, xAdxl.value),
      yRatio: ratio(yNozzle.value, yAdxl.value),
      xAdxlFreq: xAdxl.freq,
      xNozzleFreq: xNozzle.freq,
      yAdxlFreq: yAdxl.freq,
      yNozzleFreq: yNozzle.freq,
      xSecondaryRatio: xSecondary.ratio,
      xSecondaryFreq: xSecondary.freq,
      ySecondaryRatio: ySecondary.ratio,
      ySecondaryFreq: ySecondary.freq
    };
  }, [workerResult, freqs, predX, predY, psdX, psdY, psdX_nozzle, psdY_nozzle]);

  const klipperConsoleOutput = useMemo(() => {
    if (simulationError) return `Simulation error: ${simulationError}`;
    if (!workerResult || !hasActiveScores) return 'Calculating shaper recommendations...';
    const displayAccel = (a: number) => Math.round(a / 100.0) * 100.0;
    const modeLabel = activeScoringMode === 'exact'
      ? 'Exact Klipper-style exhaustive scan'
      : 'Fast interactive scan';
    const speedSuffix = state.enableDynamicSpeed ? ' standstill structural' : '';
    const sourceLabel = recommendationSource === 'nozzle'
      ? `NOZZLE DIAGNOSTIC${speedSuffix} PSD (not Klipper default)`
      : `ADXL${speedSuffix} PSD (Klipper default)`;
    
    let out = `${modeLabel} based on ${sourceLabel}.\nThe 'After shaper' graph overlay shows predicted nozzle vibration after shaping.\n`;
    if (state.enableDynamicSpeed) {
      out += `Speed simulation is displayed on the graph at ${state.printSpeed} mm/s; shaper scoring ignores belt-mesh forcing.\n`;
    }
    if (recommendationSource === 'nozzle') {
      out += `Klipper's default ADXL recommendations remain available; this output is an explicit nozzle what-if analysis.\n`;
    }
    const consolePredX = state.enableDynamicSpeed ? staticPredX : predX;
    const consolePredY = state.enableDynamicSpeed ? staticPredY : predY;
    out += `\n`;
    out += `========== X AXIS (${consolePredX.toFixed(1)} Hz) ==========\n`;
    for (const s of Object.keys(shaperNames)) {
        const r = activeScoreX.results[s];
        out += `Fitted shaper '${s}' frequency = ${r.freq.toFixed(1)} Hz (vibrations = ${r.vibrations.toFixed(1)}%, smoothing ~= ${r.smoothing.toFixed(3)})\n`;
        out += `To avoid too much smoothing with '${s}', suggested max_accel <= ${displayAccel(r.max_accel)} mm/sec^2\n`;
    }
    const recX = activeScoreX.results[activeScoreX.best_shaper];
    out += `\nRecommended shaper is ${activeScoreX.best_shaper} @ ${recX.freq.toFixed(1)} Hz (Max Accel: ${displayAccel(recX.max_accel)} mm/s²)\n`;
    if (recommendationSource === 'nozzle' && scoreX.best_shaper) {
      const adxlRecX = scoreX.results[scoreX.best_shaper];
      out += `Klipper ADXL baseline: ${scoreX.best_shaper} @ ${adxlRecX.freq.toFixed(1)} Hz\n`;
    }
    out += `\n`;

    out += `========== Y AXIS (${consolePredY.toFixed(1)} Hz) ==========\n`;
    for (const s of Object.keys(shaperNames)) {
        const r = activeScoreY.results[s];
        out += `Fitted shaper '${s}' frequency = ${r.freq.toFixed(1)} Hz (vibrations = ${r.vibrations.toFixed(1)}%, smoothing ~= ${r.smoothing.toFixed(3)})\n`;
        out += `To avoid too much smoothing with '${s}', suggested max_accel <= ${displayAccel(r.max_accel)} mm/sec^2\n`;
    }
    const recY = activeScoreY.results[activeScoreY.best_shaper];
    out += `\nRecommended shaper is ${activeScoreY.best_shaper} @ ${recY.freq.toFixed(1)} Hz (Max Accel: ${displayAccel(recY.max_accel)} mm/s²)\n`;
    if (recommendationSource === 'nozzle' && scoreY.best_shaper) {
      const adxlRecY = scoreY.results[scoreY.best_shaper];
      out += `Klipper ADXL baseline: ${scoreY.best_shaper} @ ${adxlRecY.freq.toFixed(1)} Hz\n`;
    }
    
    return out;
  }, [simulationError, workerResult, hasActiveScores, predX, predY, staticPredX, staticPredY, scoreX, scoreY, activeScoreX, activeScoreY, activeScoringMode, recommendationSource, state.enableDynamicSpeed, state.printSpeed]);

  return (
    <div className="app-container">
      <Sidebar
        state={state}
        updateState={updateState}
        applyMotorPreset={applyMotorPreset}
        resetToDefault={resetToDefault}
        profiles={Object.keys(profiles)}
        saveProfile={saveProfile}
        loadProfile={loadProfile}
        deleteProfile={deleteProfile}
      />
      
      <main className="main-content">
        <div className="deprecation-banner" role="note">
          <WarningCircle size={18} weight="bold" aria-hidden />
          <span>
            <strong>No longer updated:</strong> This tool has been superseded by{' '}
            <a href="https://github.com/Jumpybeetroot/PrintSim" target="_blank" rel="noreferrer">
              PrintSim
            </a>
            , a better and more complete multiphysics 3D printer simulator (full 3D FEA, modal &amp; input-shaper PSDs, ADXL calibration, time-domain ringing, and thermal physics).
          </span>
        </div>
        <header className="top-nav">
          <div className="top-nav-title">
            <h1>Predicted ADXL Resonance</h1>
            <p>Power Spectral Density Simulation</p>
          </div>
          <div className="top-nav-controls">
            <div className="toggle-group small-padding">
              {snapshotData ? (
                <button className="nav-btn nav-btn-clear" onClick={() => setSnapshotData(null)}>
                  <XCircle weight="bold" /> Clear
                </button>
              ) : (
                <button className="nav-btn nav-btn-snapshot" onClick={() => {
                  if (workerResult) {
                    setSnapshotData({
                      psdX: new Float64Array(workerResult.psdX),
                      psdY: new Float64Array(workerResult.psdY),
                      freqs: new Float64Array(workerResult.freqs)
                    });


                  }
                }}>
                  <Camera weight="bold" /> Snapshot
                </button>
              )}
            </div>            <div className="toggle-group small-padding">
              <button
                className="nav-btn nav-btn-snapshot"
                onClick={runExactScoring}
                disabled={exactPending}
                title="Run exhaustive Klipper-style shaper scan"
              >
                <WarningCircle weight="bold" /> {exactPending ? 'Exact...' : 'Exact Klipper'}
              </button>
              <button
                className="nav-btn nav-btn-snapshot"
                onClick={runNozzleScoring}
                disabled={nozzlePending}
                title="Run an explicit nozzle-based what-if recommendation"
              >
                <WarningCircle weight="bold" /> {nozzlePending ? 'Nozzle...' : 'Nozzle Recs'}
              </button>
              {recommendationSource === 'nozzle' && hasNozzleScores && (
                <button
                  className="nav-btn nav-btn-clear"
                  onClick={() => setRecommendationSource('adxl')}
                  title="Return to Klipper's default ADXL-based recommendations"
                >
                  <XCircle weight="bold" /> Use ADXL
                </button>
              )}
            </div>

            <div className="toggle-group">
              <span className="toggle-label">Graph Mode:</span>
              <select className="toggle-select" value={graphMode} onChange={e => setGraphMode(e.target.value as GraphMode)}>
                <option value="psd">Frequency (PSD)</option>
                <option value="step">Time (Step Response)</option>
              </select>
            </div>

            <div className="toggle-group">
              <span className="toggle-label">Shaper:</span>
              <select className="toggle-select" value={selectedShaper} onChange={e => setSelectedShaper(e.target.value)}>
                {SHAPER_SELECT_OPTIONS}
              </select>
            </div>

            {simulationError && (
              <div className="toggle-group">
                <button
                  type="button"
                  className="nav-btn nav-btn-clear"
                  onClick={recoverWorker}
                  title="Restart the simulation worker after an error"
                >
                  <WarningCircle weight="bold" /> Retry Simulation
                </button>
              </div>
            )}

            <div className="toggle-group">
              <span className="toggle-label">View Axis:</span>
              <select className="toggle-select" value={viewAxis} onChange={e => setViewAxis(e.target.value as ViewAxis)}>
                <option value="x">X Axis</option>
                <option value="y">Y Axis</option>
              </select>
            </div>

            <a
              href="https://ko-fi.com/jumpybeetroot"
              target="_blank"
              rel="noreferrer"
              className="kofi-pill"
              title="Support my 3D printing projects on Ko-fi"
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="#FF5E5B" aria-hidden="true">
                <path d="M23.881 8.948c-.773-4.085-4.859-4.593-4.859-4.593H.723c-.604 0-.679.798-.679.798s-.082 7.324-.022 11.822c.164 2.424 2.586 2.672 2.586 2.672s8.267-.023 11.966-.049c2.438-.426 2.683-2.566 2.658-3.734 4.352.24 7.422-2.831 6.649-6.916zm-11.062 3.511c-1.246 1.453-4.011 3.976-4.011 3.976s-.121.119-.31.023c-.076-.057-.108-.09-.108-.09-.443-.441-3.368-3.049-4.034-3.954-.709-.965-1.041-2.7-.091-3.71.951-1.01 3.005-1.086 4.363.407 0 0 1.565-1.782 3.468-.963 1.904.82 1.832 3.011.723 4.311zm6.173.478c-.928.116-1.682.028-1.682.028V7.284h1.77s1.971.551 1.971 2.638c0 1.913-.985 2.667-2.059 3.015z" />
              </svg>
              <span>Support on Ko-fi</span>
            </a>
          </div>
        </header>
        
        <ChartDisplay
          graphMode={graphMode}
          viewAxis={viewAxis}
          state={state}
          predX={predX}
          predY={predY}
          freqs={freqs}
          psdX={psdX}
          psdY={psdY}
          psdX_nozzle={psdX_nozzle}
          psdY_nozzle={psdY_nozzle}
          psdX_nozzle_structural={psdX_nozzle_structural}
          psdY_nozzle_structural={psdY_nozzle_structural}
          activeScoreX={activeScoreX}
          activeScoreY={activeScoreY}
          selectedShaper={selectedShaper}
          recommendationSource={recommendationSource}
          snapshotData={snapshotData}
          csvOverlays={csvOverlays}
        >
          <DraggableOverlay defaultPosition={{ top: 24, right: 24 }}>
            <div className="prediction-box mt-0">
              <h4>{recommendationSource === 'nozzle' ? 'Nozzle Diagnostic Recs' : 'Klipper ADXL Recs'}</h4>
              <div className="prediction-freq-list">
                <div className="prediction-item">
                  <span className="axis-label">X Axis</span>
                  <span className="freq-val">{predX.toFixed(1)} Hz</span>
                  {compX && compX.belt > 0 && (
                    <div className="compliance-bar-container">
                      <div className="compliance-bar">
                        <div className="compliance-segment belt" style={{ width: `${compX.belt}%` }} title={`Belt: ${compX.belt.toFixed(1)}%`}></div>
                        <div className="compliance-segment motor" style={{ width: `${compX.motor}%` }} title={`Motor: ${compX.motor.toFixed(1)}%`}></div>
                        <div className="compliance-segment frame" style={{ width: `${compX.frame}%` }} title={`Frame: ${compX.frame.toFixed(1)}%`}></div>
                      </div>
                      <div className="compliance-labels">
                        <span className="label-belt">Belt {Math.round(compX.belt)}%</span>
                        <span className="label-motor">Motor {Math.round(compX.motor)}%</span>
                        <span className="label-frame">Frame {Math.round(compX.frame)}%</span>
                      </div>
                    </div>
                  )}
                  {simulationError ? <div className="shaper-detail shaper-detail-error">Simulation error</div> : hasActiveScores ? renderShaperDetail(activeScoreX) : <div className="shaper-detail">Calculating...</div>}
                </div>
                <div className="prediction-item">
                  <span className="axis-label">Y Axis</span>
                  <span className="freq-val">{(predY || 0).toFixed(1)} Hz</span>
                  {compY && compY.belt > 0 && (
                    <div className="compliance-bar-container">
                      <div className="compliance-bar">
                        <div className="compliance-segment belt" style={{ width: `${compY.belt}%` }} title={`Belt: ${compY.belt.toFixed(1)}%`}></div>
                        <div className="compliance-segment motor" style={{ width: `${compY.motor}%` }} title={`Motor: ${compY.motor.toFixed(1)}%`}></div>
                        <div className="compliance-segment frame" style={{ width: `${compY.frame}%` }} title={`Frame: ${compY.frame.toFixed(1)}%`}></div>
                      </div>
                      <div className="compliance-labels">
                        <span className="label-belt">Belt {Math.round(compY.belt)}%</span>
                        <span className="label-motor">Motor {Math.round(compY.motor)}%</span>
                        <span className="label-frame">Frame {Math.round(compY.frame)}%</span>
                      </div>
                    </div>
                  )}
                  {simulationError ? <div className="shaper-detail shaper-detail-error">Simulation error</div> : hasActiveScores ? renderShaperDetail(activeScoreY) : <div className="shaper-detail">Calculating...</div>}
                </div>
              </div>
            </div>
          </DraggableOverlay>
        </ChartDisplay>

        <Suspense fallback={<div className="card simulator-loading-card">Loading motion visualizations…</div>}>
          <CornerRingingSimulator
            predX={cornerSimulation.effectivePredX}
            predY={cornerSimulation.effectivePredY}
            dampingRatio={state.dampingRatio}
            scv={state.scv}
            selectedShaper={selectedShaper}
            activeScoreX={activeScoreX}
            activeScoreY={activeScoreY}
            shaperX={cornerSimulation.shaperX}
            shaperY={cornerSimulation.shaperY}
            simResult={cornerSimulation.simResult}
            simStatus={cornerSimulation.status}
            statusMessage={cornerSimulation.statusMessage}
            speed={cornerMotionSpeed}
            accel={cornerMotionAccel}
            speedSynced={state.enableDynamicSpeed}
            onSpeedChange={setCornerSpeed}
            onAccelChange={setCornerAccel}
            scenario={cornerScenario}
            onScenarioChange={setCornerScenario}
          />

          <SurfaceTexturePreview
            state={state}
            predX={cornerSimulation.effectivePredX}
            predY={cornerSimulation.effectivePredY}
            selectedShaper={selectedShaper}
            activeScoreX={activeScoreX}
            activeScoreY={activeScoreY}
            simResult={cornerSimulation.simResult}
            simStatus={cornerSimulation.status}
            statusMessage={cornerSimulation.statusMessage}
            speed={cornerMotionSpeed}
            accel={cornerMotionAccel}
            speedSynced={state.enableDynamicSpeed}
            onSpeedChange={setCornerSpeed}
            onAccelChange={setCornerAccel}
            scenario={cornerScenario}
          />
        </Suspense>

        <div className="bottom-panels">
          <div className="panel">
            <h3><Info /> About the Math & Attribution</h3>
            <p>This simulator runs a Javascript port of Klipper's internal <code>shaper_calibrate.py</code> math in real-time. The chart shows the maximum acceleration each shaper can sustain before it introduces too much smoothing (defined by the Smoothing Threshold) into your prints.</p>
            <p className="license-text">
              <strong>License & Attribution:</strong> This simulator is open-source and licensed under the <a href="https://github.com/Jumpybeetroot/shaper-sim/blob/main/LICENSE" target="_blank" rel="noreferrer">GNU GPLv3 License</a>. The Input Shaper frequency response and scoring algorithms are mathematically ported directly from the source code of <a href="https://github.com/Klipper3d/klipper" target="_blank" rel="noreferrer">Klipper3d</a>.
            </p>
            <p className="license-text">
              <strong>Support:</strong> If you find this simulator useful, you can <a href="https://ko-fi.com/jumpybeetroot" target="_blank" rel="noreferrer">support my 3D printing projects on Ko-fi</a>.
            </p>
          </div>
          <div className="panel">
            <h3><WarningCircle /> Predictive Mode</h3>
            <p>The mechanical predictions are rough estimates based on a simplified mass-spring system <em>f = 1/(2π) √(K/M)</em>. Actual results will vary. Always use an ADXL345 accelerometer for precise tuning.</p>
          </div>
          <div className="panel">
            <h3><WarningCircle /> Nozzle Diagnostic</h3>
            {nozzleDiagnostics ? (
              <p>
                Klipper recommendations use ADXL PSD by default. Nozzle PSD peak ratios are X {nozzleDiagnostics.xRatio.toFixed(2)}x
                {' '}({nozzleDiagnostics.xNozzleFreq.toFixed(1)} Hz nozzle vs {nozzleDiagnostics.xAdxlFreq.toFixed(1)} Hz ADXL)
                and Y {nozzleDiagnostics.yRatio.toFixed(2)}x ({nozzleDiagnostics.yNozzleFreq.toFixed(1)} Hz nozzle vs {nozzleDiagnostics.yAdxlFreq.toFixed(1)} Hz ADXL).
                Secondary nozzle humps add X {(nozzleDiagnostics.xSecondaryRatio * 100).toFixed(0)}% near {nozzleDiagnostics.xSecondaryFreq.toFixed(1)} Hz
                and Y {(nozzleDiagnostics.ySecondaryRatio * 100).toFixed(0)}% near {nozzleDiagnostics.ySecondaryFreq.toFixed(1)} Hz relative to the ADXL primary peak.
                Use <strong>Nozzle Recs</strong> only as an explicit print-quality what-if.
              </p>
            ) : (
              <p>Nozzle diagnostics will appear after the first PSD calculation.</p>
            )}
          </div>
          <CSVOverlayLoader
            csvOverlays={csvOverlays}
            onAddOverlay={handleAddCsvOverlay}
            onRemoveOverlay={handleRemoveCsvOverlay}
            onToggleVisibility={handleToggleCsvOverlay}
            onUpdateOpacity={handleUpdateCsvOverlayOpacity}
          />
        </div>

        <div className="card">
          <h2 className="card-title">{recommendationSource === 'nozzle' ? 'Nozzle Diagnostic Output' : 'Simulated Klipper Output'}</h2>
          <pre className="klipper-console">{klipperConsoleOutput}</pre>
        </div>
      </main>
    </div>
  );
}

function AppWrapper() {
  return (
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}

export default AppWrapper;
