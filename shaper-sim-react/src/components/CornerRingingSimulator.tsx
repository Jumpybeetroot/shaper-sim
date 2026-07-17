import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { MagnifyingGlassPlusIcon, InfoIcon } from '@phosphor-icons/react';
import type { CornerSimResult, CornerScenario } from '../lib/cornerSimulator';
import type { Shaper, ShaperScore } from '../lib/shaperLogic';
import { get_shaper_smoothing } from '../lib/shaperLogic';
import {
  getCornerViewBox,
  buildCornerTracePaths,
  computeCornerQualityMetrics,
  computeCornerPathWindow,
  cornerTimeAtMerge,
  type CornerSimStatus,
} from '../lib/cornerMotion';
import { CornerSimPlaceholder } from './CornerSimPlaceholder';

type ShaperScoreSet = { best_shaper: string; results: Record<string, ShaperScore> };

interface CornerRingingSimulatorProps {
  predX: number;
  predY: number;
  dampingRatio: number;
  scv: number;
  selectedShaper: string;
  activeScoreX: ShaperScoreSet;
  activeScoreY: ShaperScoreSet;
  shaperX: Shaper | null;
  shaperY: Shaper | null;
  simResult: CornerSimResult | null;
  simStatus: CornerSimStatus;
  statusMessage: string;
  speed: number;
  accel: number;
  speedSynced: boolean;
  onSpeedChange: (speed: number) => void;
  onAccelChange: (accel: number) => void;
  scenario: CornerScenario;
  onScenarioChange: (scenario: CornerScenario) => void;
}

function formatMm(value: number): string {
  return `${value.toFixed(3)} mm`;
}

function formatSettleDistance(value: number): string {
  if (value <= 0) return '0.00 mm';
  if (value >= 5.8) return '> 6.00 mm';
  return `${value.toFixed(2)} mm`;
}

function formatAccelLimit(value: number): string {
  return `${Math.round(value / 100) * 100} mm/s²`;
}

function activeShaperType(selectedShaper: string, scoreSet: ShaperScoreSet): string {
  return selectedShaper === 'recommended' ? scoreSet.best_shaper : selectedShaper;
}

function activeShaperScore(selectedShaper: string, scoreSet: ShaperScoreSet): ShaperScore | null {
  const type = activeShaperType(selectedShaper, scoreSet);
  return type && type !== 'none' ? scoreSet.results[type] ?? null : null;
}

function tradeoffVerdict(
  selectedShaper: string,
  residual: number,
  smoothing: number | null,
  shaperPathSmoothing: number,
  printedPathError: number,
  scenario: CornerScenario
): string {
  if (selectedShaper === 'none') {
    return 'No shaper: fastest command path, highest ghosting risk.';
  }
  if (residual > 0.075) {
    return 'High residual ringing: reduce speed/accel or revisit the shaper choice.';
  }
  if (printedPathError > 0.15) {
    return 'High predicted printed-path deviation: reduce speed/accel for this path.';
  }
  if (scenario === 'zigzag' && shaperPathSmoothing > 0.12) {
    return 'Low ringing, but the shaper is rounding this tight S path.';
  }
  if (scenario === 'moderate_zigzag' && shaperPathSmoothing > 0.12) {
    return 'Low ringing, with visible smoothing on this feature path.';
  }
  if (smoothing !== null && smoothing > 0.12) {
    return 'Smoothing-heavy tradeoff: ringing is controlled, but corners may soften.';
  }
  if (residual <= 0.015) {
    return 'Good shaper tradeoff: low ringing with controlled smoothing.';
  }
  return 'Balanced tradeoff: some residual texture remains, but the path is controlled.';
}

export function CornerRingingSimulator({
  predX,
  predY,
  scv,
  selectedShaper,
  activeScoreX,
  activeScoreY,
  shaperX,
  shaperY,
  simResult,
  simStatus,
  statusMessage,
  speed,
  accel,
  speedSynced,
  onSpeedChange,
  onAccelChange,
  scenario,
  onScenarioChange,
}: CornerRingingSimulatorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticLayerRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });

  const [showUnshaped, setShowUnshaped] = useState(true);
  const [showShaped, setShowShaped] = useState(true);
  const [showShapedCommand, setShowShapedCommand] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });

  const cornerMergeTime = useMemo(
    () => cornerTimeAtMerge(speed, accel, scv),
    [speed, accel, scv]
  );

  const pathWindow = useMemo(() => {
    if (!simResult) return null;
    return computeCornerPathWindow(simResult, cornerMergeTime, scenario);
  }, [simResult, cornerMergeTime, scenario]);

  const tracePaths = useMemo(
    () => (simResult ? buildCornerTracePaths(simResult) : null),
    [simResult]
  );

  const metrics = useMemo(() => {
    if (!simResult) return null;
    return computeCornerQualityMetrics(simResult, cornerMergeTime, shaperX, shaperY, scenario);
  }, [simResult, cornerMergeTime, shaperX, shaperY, scenario]);

  const canvasCleanupRef = useRef<(() => void) | null>(null);

  const setCanvasRef = useCallback((canvas: HTMLCanvasElement | null) => {
    if (canvasCleanupRef.current) {
      canvasCleanupRef.current();
      canvasCleanupRef.current = null;
    }

    canvasRef.current = canvas;

    if (canvas) {
      // 1. Non-passive wheel event listener for zooming
      const handleWheelRaw = (e: WheelEvent) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : 0.85;
        setZoom((z) => Math.max(0.001, Math.min(500, z * factor)));
      };
      canvas.addEventListener('wheel', handleWheelRaw, { passive: false });

      // 2. Initial size synchronization
      const syncSize = () => {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const w = Math.max(1, Math.floor(rect.width * dpr));
        const h = Math.max(1, Math.floor(rect.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
          setCanvasSize({ width: w, height: h });
        }
      };

      syncSize();

      // 3. Resize event and ResizeObserver
      window.addEventListener('resize', syncSize);
      let observer: ResizeObserver | null = null;
      if (canvas.parentElement) {
        observer = new ResizeObserver(() => syncSize());
        observer.observe(canvas.parentElement);
      }

      canvasCleanupRef.current = () => {
        canvas.removeEventListener('wheel', handleWheelRaw);
        window.removeEventListener('resize', syncSize);
        if (observer) {
          observer.disconnect();
        }
      };
    }
  }, []);

  const buildProjectors = useCallback(
    (width: number, height: number) => {
      const { minX, maxX, minY, maxY } = getCornerViewBox(scenario);
      const bWidth = maxX - minX || 1;
      const bHeight = maxY - minY || 1;
      const margin = 0.12;
      const drawW = width * (1.0 - margin * 2);
      const drawH = height * (1.0 - margin * 2);
      const scale = Math.min(drawW / bWidth, drawH / bHeight);
      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;
      return {
        projectX: (x: number) => width / 2 + panOffset.x + (x - centerX) * scale * zoom,
        projectY: (y: number) => height / 2 + panOffset.y - (y - centerY) * scale * zoom,
        effectiveScale: scale * zoom,
      };
    },
    [panOffset, zoom, scenario]
  );

  const renderStaticLayer = useCallback(() => {
    if (!simResult || !tracePaths) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;
    const projectors = buildProjectors(width, height);
    if (!projectors) return;

    const { projectX, projectY, effectiveScale } = projectors;
    const len = simResult.times.length;
    const pathStart = pathWindow?.start ?? 0;
    const pathEnd = pathWindow?.end ?? len - 1;

    if (!staticLayerRef.current) {
      staticLayerRef.current = document.createElement('canvas');
    }
    const layer = staticLayerRef.current;
    layer.width = canvas.width;
    layer.height = canvas.height;
    const ctx = layer.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#0f111a';
    ctx.fillRect(0, 0, width, height);

    // Calculate visible coordinate limits
    const { minX: baseMinX, maxX: baseMaxX, minY: baseMinY, maxY: baseMaxY } = getCornerViewBox(scenario);
    const centerX = (baseMinX + baseMaxX) / 2;
    const centerY = (baseMinY + baseMaxY) / 2;

    const xMinVisible = centerX - (width / 2 + panOffset.x) / effectiveScale;
    const xMaxVisible = centerX + (width / 2 - panOffset.x) / effectiveScale;
    const yMinVisible = centerY - (height / 2 - panOffset.y) / effectiveScale;
    const yMaxVisible = centerY + (height / 2 + panOffset.y) / effectiveScale;

    // Dynamically choose grid spacing (in mm) based on effectiveScale (pixels per mm)
    // We want the grid lines to be spaced between 40 and 120 pixels apart.
    const candidates = [10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001];
    let gridSpacing = 0.1;
    for (const cand of candidates) {
      const pixels = cand * effectiveScale;
      if (pixels >= 40 && pixels <= 120) {
        gridSpacing = cand;
        break;
      }
    }
    // If no candidate was in the [40, 120] range, choose the one closest to 60 pixels
    if (!gridSpacing) {
      let bestDist = Infinity;
      for (const cand of candidates) {
        const pixels = cand * effectiveScale;
        const dist = Math.abs(pixels - 60);
        if (dist < bestDist) {
          bestDist = dist;
          gridSpacing = cand;
        }
      }
    }

    // Grid rendering
    ctx.strokeStyle = '#1d2030';
    ctx.lineWidth = 1;

    // Draw vertical grid lines
    const startX = Math.floor(xMinVisible / gridSpacing) * gridSpacing;
    for (let x = startX; x <= xMaxVisible; x += gridSpacing) {
      const sx = projectX(x);
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
      ctx.stroke();
    }
    // Draw horizontal grid lines
    const startY = Math.floor(yMinVisible / gridSpacing) * gridSpacing;
    for (let y = startY; y <= yMaxVisible; y += gridSpacing) {
      const sy = projectY(y);
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
      ctx.stroke();
    }

    ctx.strokeStyle = '#2e344e';
    ctx.lineWidth = 1.5;
    const ox = projectX(0);
    ctx.beginPath();
    ctx.moveTo(ox, 0);
    ctx.lineTo(ox, height);
    ctx.stroke();
    const oy = projectY(0);
    ctx.beginPath();
    ctx.moveTo(0, oy);
    ctx.lineTo(width, oy);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(projectX(simResult.cmdX[pathStart]), projectY(simResult.cmdY[pathStart]));
    for (let i = pathStart + 1; i <= pathEnd; i++) {
      ctx.lineTo(projectX(simResult.cmdX[i]), projectY(simResult.cmdY[i]));
    }
    ctx.stroke();
    ctx.setLineDash([]);

    if (showShaped && showShapedCommand) {
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.22)';
      ctx.setLineDash([4, 5]);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(projectX(simResult.cmdXShaped[pathStart]), projectY(simResult.cmdYShaped[pathStart]));
      for (let i = pathStart + 1; i <= pathEnd; i++) {
        ctx.lineTo(projectX(simResult.cmdXShaped[i]), projectY(simResult.cmdYShaped[i]));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const strokePath = (
      xArr: Float64Array,
      yArr: Float64Array,
      style: {
        color: string;
        lineWidth: number;
        dash?: number[];
        haloColor?: string;
        haloWidth?: number;
      }
    ) => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const plotPath = () => {
        ctx.beginPath();
        ctx.moveTo(projectX(xArr[pathStart]), projectY(yArr[pathStart]));
        for (let i = pathStart + 1; i <= pathEnd; i++) {
          ctx.lineTo(projectX(xArr[i]), projectY(yArr[i]));
        }
        ctx.stroke();
      };

      if (style.haloColor) {
        ctx.strokeStyle = style.haloColor;
        ctx.lineWidth = style.haloWidth ?? style.lineWidth + 4;
        ctx.setLineDash(style.dash ?? []);
        plotPath();
      }

      ctx.strokeStyle = style.color;
      ctx.lineWidth = style.lineWidth;
      ctx.setLineDash(style.dash ?? []);
      plotPath();
      ctx.setLineDash([]);
    };

    if (showUnshaped) {
      strokePath(tracePaths.unshapedX, tracePaths.unshapedY, {
        color: '#ff5c8a',
        lineWidth: 3.5,
        dash: [10, 7],
        haloColor: 'rgba(8, 10, 18, 0.92)',
        haloWidth: 8,
      });
    }

    if (showShaped) {
      strokePath(tracePaths.shapedX, tracePaths.shapedY, {
        color: '#00f0ff',
        lineWidth: 4,
        haloColor: 'rgba(8, 10, 18, 0.92)',
        haloWidth: 8.5,
      });
    }

    let scaleBarMm = gridSpacing;
    for (const cand of candidates) {
      const pixels = cand * effectiveScale;
      if (pixels >= 40 && pixels <= 150) {
        scaleBarMm = cand;
        break;
      }
    }

    const barWidthPx = effectiveScale * scaleBarMm;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.lineWidth = 1.5;
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    const bx = width - 30 - barWidthPx;
    const by = height - 25;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + barWidthPx, by);
    ctx.moveTo(bx, by - 3);
    ctx.lineTo(bx, by + 3);
    ctx.moveTo(bx + barWidthPx, by - 3);
    ctx.lineTo(bx + barWidthPx, by + 3);
    ctx.stroke();
    ctx.fillText(`${scaleBarMm} mm`, bx + barWidthPx / 2, by - 6);
    ctx.restore();
  }, [simResult, tracePaths, pathWindow, buildProjectors, showUnshaped, showShaped, showShapedCommand, scenario, panOffset]);

  const presentCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || simStatus !== 'ready') return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;

    ctx.save();
    ctx.scale(dpr, dpr);
    if (staticLayerRef.current) {
      ctx.drawImage(staticLayerRef.current, 0, 0, width, height);
    } else {
      ctx.fillStyle = '#0f111a';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();
  }, [simStatus]);

  useEffect(() => {
    renderStaticLayer();
    presentCanvas();
  }, [renderStaticLayer, presentCanvas, canvasSize]);

  // Wheel and resize listeners are managed dynamically inside setCanvasRef

  useEffect(() => {
    if (!isPanning) return;
    const endPan = () => setIsPanning(false);
    window.addEventListener('mouseup', endPan);
    window.addEventListener('pointerup', endPan);
    window.addEventListener('touchend', endPan);
    return () => {
      window.removeEventListener('mouseup', endPan);
      window.removeEventListener('pointerup', endPan);
      window.removeEventListener('touchend', endPan);
    };
  }, [isPanning]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setIsPanning(true);
    setPanStart({ x: e.clientX - panOffset.x, y: e.clientY - panOffset.y });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isPanning) return;
    setPanOffset({ x: e.clientX - panStart.x, y: e.clientY - panStart.y });
  };

  const handleDoubleClick = () => {
    setZoom(1);
    setPanOffset({ x: 0, y: 0 });
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 1) {
      setIsPanning(true);
      const touch = e.touches[0];
      setPanStart({ x: touch.clientX - panOffset.x, y: touch.clientY - panOffset.y });
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (!isPanning || e.touches.length !== 1) return;
    const touch = e.touches[0];
    setPanOffset({ x: touch.clientX - panStart.x, y: touch.clientY - panStart.y });
  };

  const activeShaperNameX = selectedShaper === 'recommended' ? activeScoreX.best_shaper : selectedShaper;
  const activeShaperNameY = selectedShaper === 'recommended' ? activeScoreY.best_shaper : selectedShaper;
  const selectedScoreX = activeShaperScore(selectedShaper, activeScoreX);
  const selectedScoreY = activeShaperScore(selectedShaper, activeScoreY);
  const limitingScore = [selectedScoreX, selectedScoreY]
    .filter((score): score is ShaperScore => !!score)
    .reduce<ShaperScore | null>(
      (lowest, score) => (!lowest || score.max_accel < lowest.max_accel ? score : lowest),
      null
    );
  const currentSmoothingX = useMemo(() => {
    return shaperX ? get_shaper_smoothing(shaperX, accel, scv) : 0;
  }, [shaperX, accel, scv]);

  const currentSmoothingY = useMemo(() => {
    return shaperY ? get_shaper_smoothing(shaperY, accel, scv) : 0;
  }, [shaperY, accel, scv]);

  const smoothingText = (shaperX || shaperY)
    ? `X ${currentSmoothingX.toFixed(3)} / Y ${currentSmoothingY.toFixed(3)}`
    : 'Not available';
  const smoothingDetail = limitingScore
    ? `Accel limit ${formatAccelLimit(limitingScore.max_accel)}`
    : selectedShaper === 'none'
      ? 'No shaper smoothing applied'
      : 'Waiting for shaper scores';
  const activeSmoothing = (shaperX || shaperY) ? Math.max(currentSmoothingX, currentSmoothingY) : null;
  const verdict = metrics
    ? tradeoffVerdict(
      selectedShaper,
      metrics.residualRinging,
      activeSmoothing,
      metrics.shaperPathSmoothing,
      metrics.cornerPathError,
      scenario
    )
    : '';
  const residualDetail = scenario === 'x_to_y'
    ? 'Final wall X ripple after shaping delay'
    : scenario === 'y_to_x'
      ? 'Final wall Y ripple after shaping delay'
      : 'Final straight Y ripple after shaping delay';
  const pathSmoothingDetail = scenario === 'zigzag'
    ? 'Worst-case tiny-feature S path; use as a stress test'
    : scenario === 'moderate_zigzag'
      ? 'Moderate feature S path; shaped command vs raw path'
      : 'Shaped command deviation from the raw L path';
  const printedPathDetail = 'Nozzle deviation from the raw planner path (geometric)';
  const crossTrackDetail = 'Lateral response relative to the shaped motion';
  const alongTrackDetail = 'Timing lag along travel; not direct wall displacement';
  const settleDetail = scenario === 'x_to_y'
    ? 'Distance until X ringing is below 0.01 mm'
    : scenario === 'y_to_x'
      ? 'Distance until Y ringing is below 0.01 mm'
      : 'Final straight distance until Y ringing is below 0.01 mm';
  const unshapedLegend =
    activeShaperNameX || activeShaperNameY
      ? `Unshaped (no shaper on X/Y)`
      : 'Unshaped (no shaper)';

  return (
    <div className="corner-ringing-container card">
      <h3 className="card-title corner-card-title">
        <MagnifyingGlassPlusIcon size={20} aria-hidden /> 2D Corner Ringing & Smoothing Simulation
      </h3>
      <p className="corner-card-desc">
        Observe ringing and input-shaper smoothing at a 90° corner. Zoom and trace length stay fixed in mm when you
        change speed. Paths are 1:1 mm. Gray = planner, faint cyan dash = shaped command, solid lines = nozzle position.
        Dynamic displacement is a unity-mode estimate; calibrate absolute values against measured printer response.
      </p>

      <div className="corner-sim-layout">
        <div className="canvas-container corner-canvas-container">
          {simStatus !== 'ready' ? (
            <CornerSimPlaceholder status={simStatus} message={statusMessage} />
          ) : (
            <canvas
              ref={setCanvasRef}
              role="img"
              aria-label="Corner ringing simulation canvas. Scroll to zoom, drag to pan, double-click to reset."
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onDoubleClick={handleDoubleClick}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              className={`corner-sim-canvas${isPanning ? ' is-panning' : ''}`}
            />
          )}

          {simStatus === 'ready' && (
            <>
              <div className="corner-canvas-legend" aria-hidden>
                <div className="corner-legend-row">
                  <span className="corner-legend-line corner-legend-line-unshaped" />
                  <span>{unshapedLegend} — dashed pink</span>
                </div>
                <div className="corner-legend-row">
                  <span className="corner-legend-line corner-legend-line-shaped" />
                  <span>
                    Shaped nozzle (X: {activeShaperNameX?.toUpperCase() || 'NONE'}, Y:{' '}
                    {activeShaperNameY?.toUpperCase() || 'NONE'}) — solid cyan
                  </span>
                </div>
                {showShapedCommand && (
                  <div className="corner-legend-row">
                    <span className="corner-legend-line corner-legend-line-shaped-cmd" />
                    <span>Shaped command — faint cyan dash</span>
                  </div>
                )}
                <div className="corner-legend-row">
                  <span className="corner-legend-line corner-legend-line-command" />
                  <span>Planner path — gray dash</span>
                </div>
              </div>

              {metrics && (
                <div className="corner-canvas-hud" aria-hidden>
                  <div className="corner-hud-title">Corner Metrics</div>
                  <div className="corner-hud-row">
                    <span className="corner-hud-label">Residual ringing</span>
                    <span className="corner-hud-value corner-hud-val-shaped">{formatMm(metrics.residualRinging)}</span>
                  </div>
                  <div className="corner-hud-detail">{residualDetail}</div>

                  <div className="corner-hud-row">
                    <span className="corner-hud-label">Shaper path smoothing</span>
                    <span className="corner-hud-value corner-hud-val-shaped">
                      {formatMm(metrics.shaperPathSmoothing)}
                    </span>
                  </div>
                  <div className="corner-hud-detail">{pathSmoothingDetail}</div>

                  <div className="corner-hud-row">
                    <span className="corner-hud-label">Printed path error</span>
                    <span className="corner-hud-value corner-hud-val-shaped">
                      {formatMm(metrics.cornerPathError)}
                    </span>
                  </div>
                  <div className="corner-hud-detail">{printedPathDetail}</div>

                  <div className="corner-hud-row">
                    <span className="corner-hud-label">Cross-track response</span>
                    <span className="corner-hud-value corner-hud-val-shaped">
                      {formatMm(metrics.crossTrackError)}
                    </span>
                  </div>
                  <div className="corner-hud-detail">{crossTrackDetail}</div>

                  <div className="corner-hud-row">
                    <span className="corner-hud-label">Along-track lag</span>
                    <span className="corner-hud-value corner-hud-val-shaped">
                      {formatMm(metrics.alongTrackLag)}
                    </span>
                  </div>
                  <div className="corner-hud-detail">{alongTrackDetail}</div>

                  <div className="corner-hud-row">
                    <span className="corner-hud-label">Klipper smoothing</span>
                    <span className="corner-hud-value">{smoothingText}</span>
                  </div>
                  <div className="corner-hud-detail">{smoothingDetail}</div>

                  <div className="corner-hud-row">
                    <span className="corner-hud-label">Settle distance</span>
                    <span className="corner-hud-value corner-hud-val-good">
                      {formatSettleDistance(metrics.shapedSettleDist)}
                    </span>
                  </div>
                  <div className="corner-hud-detail">{settleDetail}</div>

                  <div className="corner-hud-verdict">{verdict}</div>
                </div>
              )}

              <div className="corner-canvas-hint" aria-hidden>
                Scroll to Zoom • Drag to Pan • Double-click to Reset
              </div>
            </>
          )}
        </div>

        <div className="corner-sim-controls">
          <div className="control-group corner-control-group">
            <label htmlFor="corner-scenario">
              <span>Scenario</span>
            </label>
            <select
              id="corner-scenario"
              value={scenario}
              onChange={(e) => onScenarioChange(e.target.value as CornerScenario)}
            >
              <option value="x_to_y">90° Corner (X to Y)</option>
              <option value="y_to_x">90° Corner (Y to X)</option>
              <option value="moderate_zigzag">Moderate Zig-zag / Feature Path</option>
              <option value="zigzag">Worst-case Zig-zag / Tiny S-Curve</option>
            </select>
          </div>

          <div className="control-group corner-control-group">
            <label htmlFor="corner-speed">
              <span>Print Speed</span>
              <span className="corner-control-value">{speed} mm/s</span>
            </label>
            <input
              id="corner-speed"
              type="range"
              min="20"
              max="1000"
              step="10"
              value={speed}
              disabled={speedSynced}
              onChange={(e) => onSpeedChange(Number(e.target.value))}
            />
            {speedSynced && (
              <span className="corner-sync-note">Synced with global speed slider.</span>
            )}
          </div>

          <div className="control-group corner-control-group">
            <label htmlFor="corner-accel">
              <span>Acceleration</span>
              <span className="corner-control-value">{accel.toLocaleString()} mm/s²</span>
            </label>
            <input
              id="corner-accel"
              type="range"
              min="1000"
              max="100000"
              step="500"
              value={accel}
              onChange={(e) => onAccelChange(Number(e.target.value))}
            />
          </div>

          <div className="corner-visibility-toggles">
            <span className="corner-visibility-label">Show paths</span>
            <label className="corner-toggle">
              <input
                type="checkbox"
                checked={showUnshaped}
                onChange={(e) => setShowUnshaped(e.target.checked)}
              />
              <span className="corner-toggle-swatch corner-toggle-swatch-unshaped" aria-hidden />
              Unshaped (dashed)
            </label>
            <label className="corner-toggle">
              <input
                type="checkbox"
                checked={showShaped}
                onChange={(e) => setShowShaped(e.target.checked)}
              />
              <span className="corner-toggle-swatch corner-toggle-swatch-shaped" aria-hidden />
              Shaped (solid)
            </label>
            <label className="corner-toggle">
              <input
                type="checkbox"
                checked={showShapedCommand}
                onChange={(e) => setShowShapedCommand(e.target.checked)}
              />
              <span className="corner-toggle-swatch corner-toggle-swatch-shaped-cmd" aria-hidden />
              Shaped command
            </label>
          </div>

          <div className="corner-info-note">
            <InfoIcon size={16} aria-hidden />
            <span>
              Resonance: <strong>X {predX.toFixed(1)} Hz</strong>, <strong>Y {predY.toFixed(1)} Hz</strong>.
              Fixed zoom on the corner (same mm window at every speed). Pink and cyan are true nozzle paths (1:1 mm).
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
