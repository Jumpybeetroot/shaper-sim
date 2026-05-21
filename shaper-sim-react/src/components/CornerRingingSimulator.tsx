import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { MagnifyingGlassPlusIcon, InfoIcon } from '@phosphor-icons/react';
import type { CornerSimResult } from '../lib/cornerSimulator';
import {
  CORNER_VIEW_BOX,
  buildCornerTracePaths,
  computeCornerPathWindow,
  cornerTimeAtMerge,
  type CornerSimStatus,
} from '../lib/cornerMotion';
import { CornerSimPlaceholder } from './CornerSimPlaceholder';

interface CornerRingingSimulatorProps {
  predX: number;
  predY: number;
  dampingRatio: number;
  scv: number;
  selectedShaper: string;
  activeScoreX: { best_shaper: string };
  activeScoreY: { best_shaper: string };
  simResult: CornerSimResult | null;
  simStatus: CornerSimStatus;
  statusMessage: string;
  speed: number;
  accel: number;
  speedSynced: boolean;
  onSpeedChange: (speed: number) => void;
  onAccelChange: (accel: number) => void;
}

function getErrorColor(dev: number): string {
  if (dev < 0.01) return '#00f0ff';
  if (dev < 0.03) return '#a0ff33';
  if (dev < 0.08) return '#ffcc00';
  return '#ff3366';
}

export function CornerRingingSimulator({
  predX,
  predY,
  scv,
  selectedShaper,
  activeScoreX,
  activeScoreY,
  simResult,
  simStatus,
  statusMessage,
  speed,
  accel,
  speedSynced,
  onSpeedChange,
  onAccelChange,
}: CornerRingingSimulatorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticLayerRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });

  const [showUnshaped, setShowUnshaped] = useState(true);
  const [showShaped, setShowShaped] = useState(true);
  const [colorByError, setColorByError] = useState(false);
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
    return computeCornerPathWindow(simResult, cornerMergeTime);
  }, [simResult, cornerMergeTime]);

  const tracePaths = useMemo(
    () => (simResult ? buildCornerTracePaths(simResult) : null),
    [simResult]
  );

  const metrics = useMemo(() => {
    if (!simResult) return null;
    const len = simResult.times.length;
    const threshold = 0.01;

    let cornerIdx = 0;
    for (let i = 0; i < len; i++) {
      if (simResult.times[i] >= cornerMergeTime) {
        cornerIdx = i;
        break;
      }
    }

    let peakUnshapedDev = 0;
    let peakUnshapedAbsX = 0;
    let peakUnshapedAbsY = 0;
    let peakShapedDev = 0;
    let peakShapedAbsX = 0;
    let peakShapedAbsY = 0;

    for (let i = cornerIdx; i < len; i++) {
      const dx_u = simResult.unshapedX[i] - simResult.cmdX[i];
      const dy_u = simResult.unshapedY[i] - simResult.cmdY[i];
      peakUnshapedAbsX = Math.max(peakUnshapedAbsX, Math.abs(dx_u));
      peakUnshapedAbsY = Math.max(peakUnshapedAbsY, Math.abs(dy_u));
      const d_u = Math.sqrt(dx_u * dx_u + dy_u * dy_u);
      if (d_u > peakUnshapedDev) peakUnshapedDev = d_u;

      const dx_s = simResult.shapedX[i] - simResult.cmdXShaped[i];
      const dy_s = simResult.shapedY[i] - simResult.cmdYShaped[i];
      peakShapedAbsX = Math.max(peakShapedAbsX, Math.abs(dx_s));
      peakShapedAbsY = Math.max(peakShapedAbsY, Math.abs(dy_s));
      const d_s = Math.sqrt(dx_s * dx_s + dy_s * dy_s);
      if (d_s > peakShapedDev) peakShapedDev = d_s;
    }

    let minShapedCornerDist = Infinity;
    for (let i = cornerIdx; i < len; i++) {
      const dist = Math.sqrt(simResult.shapedX[i] * simResult.shapedX[i] + simResult.shapedY[i] * simResult.shapedY[i]);
      if (dist < minShapedCornerDist) minShapedCornerDist = dist;
    }

    let lastUnshapedUnsettledIdx = -1;
    for (let i = cornerIdx; i < len; i++) {
      if (Math.abs(simResult.unshapedX[i] - simResult.cmdX[i]) > threshold) {
        lastUnshapedUnsettledIdx = i;
      }
    }
    const unshapedSettleDist = lastUnshapedUnsettledIdx === -1 ? 0 : simResult.cmdY[lastUnshapedUnsettledIdx];

    let lastShapedUnsettledIdx = -1;
    for (let i = cornerIdx; i < len; i++) {
      if (Math.abs(simResult.shapedX[i] - simResult.cmdXShaped[i]) > threshold) {
        lastShapedUnsettledIdx = i;
      }
    }
    const shapedSettleDist = lastShapedUnsettledIdx === -1 ? 0 : simResult.cmdY[lastShapedUnsettledIdx];

    return {
      peakUnshapedDev,
      peakUnshapedAbsX,
      peakUnshapedAbsY,
      peakShapedDev,
      peakShapedAbsX,
      peakShapedAbsY,
      cornerCuttingRad: minShapedCornerDist,
      unshapedSettleDist,
      shapedSettleDist,
    };
  }, [simResult, cornerMergeTime]);

  const syncCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(rect.width * dpr));
    const h = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      setCanvasSize({ width: w, height: h });
    }
  }, []);

  useEffect(() => {
    if (simStatus !== 'ready') return;

    syncCanvasSize();
    window.addEventListener('resize', syncCanvasSize);
    const canvas = canvasRef.current;
    if (!canvas?.parentElement) {
      return () => window.removeEventListener('resize', syncCanvasSize);
    }

    const observer = new ResizeObserver(() => syncCanvasSize());
    observer.observe(canvas.parentElement);
    return () => {
      window.removeEventListener('resize', syncCanvasSize);
      observer.disconnect();
    };
  }, [syncCanvasSize, simStatus]);

  const buildProjectors = useCallback(
    (width: number, height: number) => {
      const { minX, maxX, minY, maxY } = CORNER_VIEW_BOX;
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
    [panOffset, zoom]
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

    const gridSpacing = 2.0;
    ctx.strokeStyle = '#1d2030';
    ctx.lineWidth = 1;
    for (let x = Math.floor(CORNER_VIEW_BOX.minX / gridSpacing) * gridSpacing; x <= CORNER_VIEW_BOX.maxX; x += gridSpacing) {
      const sx = projectX(x);
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
      ctx.stroke();
    }
    for (let y = Math.floor(CORNER_VIEW_BOX.minY / gridSpacing) * gridSpacing; y <= CORNER_VIEW_BOX.maxY; y += gridSpacing) {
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

    if (showShaped) {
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

    const drawHeatmapPath = (
      xArr: Float64Array,
      yArr: Float64Array,
      cmdX: Float64Array,
      cmdY: Float64Array
    ) => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      for (let i = pathStart + 1; i <= pathEnd; i++) {
        const dx = xArr[i] - cmdX[i];
        const dy = yArr[i] - cmdY[i];
        const dev = Math.sqrt(dx * dx + dy * dy);
        ctx.strokeStyle = getErrorColor(dev);
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.moveTo(projectX(xArr[i - 1]), projectY(yArr[i - 1]));
        ctx.lineTo(projectX(xArr[i]), projectY(yArr[i]));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    if (showUnshaped) {
      if (colorByError) {
        drawHeatmapPath(
          tracePaths.unshapedX,
          tracePaths.unshapedY,
          simResult.cmdX,
          simResult.cmdY
        );
      }
      strokePath(tracePaths.unshapedX, tracePaths.unshapedY, {
        color: '#ff5c8a',
        lineWidth: 3.5,
        dash: [10, 7],
        haloColor: 'rgba(8, 10, 18, 0.92)',
        haloWidth: 8,
      });
    }

    if (showShaped) {
      if (colorByError) {
        drawHeatmapPath(
          tracePaths.shapedX,
          tracePaths.shapedY,
          simResult.cmdXShaped,
          simResult.cmdYShaped
        );
      }
      strokePath(tracePaths.shapedX, tracePaths.shapedY, {
        color: '#00f0ff',
        lineWidth: 4,
        haloColor: 'rgba(8, 10, 18, 0.92)',
        haloWidth: 8.5,
      });
    }

    let scaleBarMm = 1;
    if (effectiveScale * 10 >= 40) scaleBarMm = 10;
    else if (effectiveScale * 5 >= 40) scaleBarMm = 5;
    else if (effectiveScale * 2 >= 40) scaleBarMm = 2;
    else if (effectiveScale * 1 >= 40) scaleBarMm = 1;
    else if (effectiveScale * 0.5 >= 40) scaleBarMm = 0.5;
    else if (effectiveScale * 0.2 >= 40) scaleBarMm = 0.2;
    else if (effectiveScale * 0.1 >= 40) scaleBarMm = 0.1;
    else if (effectiveScale * 0.05 >= 40) scaleBarMm = 0.05;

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
  }, [simResult, tracePaths, pathWindow, buildProjectors, showUnshaped, showShaped, colorByError]);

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

  useEffect(() => {
    if (simStatus !== 'ready') return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheelRaw = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 0.85;
      setZoom((z) => Math.max(0.5, Math.min(30, z * factor)));
    };

    canvas.addEventListener('wheel', handleWheelRaw, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheelRaw);
  }, [simStatus]);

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
      </p>

      <div className="corner-sim-layout">
        <div className="canvas-container corner-canvas-container">
          {simStatus !== 'ready' ? (
            <CornerSimPlaceholder status={simStatus} message={statusMessage} />
          ) : (
            <canvas
              ref={canvasRef}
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
                <div className="corner-legend-row">
                  <span className="corner-legend-line corner-legend-line-shaped-cmd" />
                  <span>Shaped command — faint cyan dash</span>
                </div>
                <div className="corner-legend-row">
                  <span className="corner-legend-line corner-legend-line-command" />
                  <span>Planner path — gray dash</span>
                </div>
              </div>

              {metrics && (
                <div className="corner-canvas-hud" aria-hidden>
                  <div className="corner-hud-title">Simulation HUD Metrics</div>
                  <div className="corner-hud-block">
                    <div className="corner-hud-label">PEAK TRACKING ERROR (after corner)</div>
                    <div className="corner-hud-metric">
                      <span>Unshaped:</span>
                      <span className="corner-hud-val-unshaped">{metrics.peakUnshapedDev.toFixed(3)} mm</span>
                    </div>
                    <div className="corner-hud-detail">
                      X {metrics.peakUnshapedAbsX.toFixed(3)}, Y {metrics.peakUnshapedAbsY.toFixed(3)} vs planner
                    </div>
                    <div className="corner-hud-metric">
                      <span>Shaped:</span>
                      <span className="corner-hud-val-shaped">{metrics.peakShapedDev.toFixed(3)} mm</span>
                    </div>
                    <div className="corner-hud-detail">X {metrics.peakShapedAbsX.toFixed(3)}, Y {metrics.peakShapedAbsY.toFixed(3)} vs shaped cmd</div>
                  </div>
                  <div className="corner-hud-block">
                    <div className="corner-hud-label">X RINGING SETTLE (along wall)</div>
                    <div className="corner-hud-metric">
                      <span>Unshaped:</span>
                      <span className="corner-hud-val-warn">
                        {metrics.unshapedSettleDist === 0
                          ? '0.00 mm'
                          : metrics.unshapedSettleDist >= 19.5
                            ? '> 20 mm'
                            : `${metrics.unshapedSettleDist.toFixed(2)} mm`}
                      </span>
                    </div>
                    <div className="corner-hud-metric">
                      <span>Shaped:</span>
                      <span className="corner-hud-val-good">
                        {metrics.shapedSettleDist === 0 ? '0.00 mm' : `${metrics.shapedSettleDist.toFixed(2)} mm`}
                      </span>
                    </div>
                  </div>
                  <div className="corner-hud-block">
                    <div className="corner-hud-label">CORNER DEVIATION</div>
                    <div className="corner-hud-metric">
                      <span>Corner Cut:</span>
                      <span className="corner-hud-val-shaped">{metrics.cornerCuttingRad.toFixed(3)} mm</span>
                    </div>
                  </div>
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
                checked={colorByError}
                onChange={(e) => setColorByError(e.target.checked)}
              />
              Color by vibration error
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
