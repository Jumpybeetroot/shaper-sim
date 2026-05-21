import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { PlayIcon, PauseIcon, MagnifyingGlassPlusIcon, InfoIcon } from '@phosphor-icons/react';
import type { CornerSimResult } from '../lib/cornerSimulator';
import type { CornerSimStatus } from '../lib/cornerMotion';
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
  const animationIndexRef = useRef(0);
  const lastTimeRef = useRef(0);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });

  const [isPlaying, setIsPlaying] = useState(true);
  const [vibrationZoom, setVibrationZoom] = useState(15);
  const [zoom, setZoom] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });

  useEffect(() => {
    animationIndexRef.current = 0;
    lastTimeRef.current = performance.now();
  }, [simResult, predX, predY, speed, accel, selectedShaper, vibrationZoom]);

  const exaggeratedPaths = useMemo(() => {
    if (!simResult) return null;
    const len = simResult.times.length;
    const unshapedX_exag = new Float64Array(len);
    const unshapedY_exag = new Float64Array(len);
    const shapedX_exag = new Float64Array(len);
    const shapedY_exag = new Float64Array(len);

    for (let i = 0; i < len; i++) {
      const dx_u = simResult.unshapedX[i] - simResult.cmdX[i];
      const dy_u = simResult.unshapedY[i] - simResult.cmdY[i];
      unshapedX_exag[i] = simResult.cmdX[i] + dx_u * vibrationZoom;
      unshapedY_exag[i] = simResult.cmdY[i] + dy_u * vibrationZoom;

      const dx_s = simResult.shapedX[i] - simResult.cmdXShaped[i];
      const dy_s = simResult.shapedY[i] - simResult.cmdYShaped[i];
      shapedX_exag[i] = simResult.cmdXShaped[i] + dx_s * vibrationZoom;
      shapedY_exag[i] = simResult.cmdYShaped[i] + dy_s * vibrationZoom;
    }

    return { unshapedX_exag, unshapedY_exag, shapedX_exag, shapedY_exag };
  }, [simResult, vibrationZoom]);

  const bounds = useMemo(() => {
    if (!simResult || !exaggeratedPaths) return null;
    const len = simResult.times.length;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    const updateBounds = (x: number, y: number) => {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    };

    for (let i = 0; i < len; i++) {
      updateBounds(simResult.cmdX[i], simResult.cmdY[i]);
      updateBounds(simResult.cmdXShaped[i], simResult.cmdYShaped[i]);
      updateBounds(exaggeratedPaths.unshapedX_exag[i], exaggeratedPaths.unshapedY_exag[i]);
      updateBounds(exaggeratedPaths.shapedX_exag[i], exaggeratedPaths.shapedY_exag[i]);
    }

    return { minX, maxX, minY, maxY };
  }, [simResult, exaggeratedPaths]);

  const metrics = useMemo(() => {
    if (!simResult) return null;
    const len = simResult.times.length;
    let peakUnshapedDev = 0;
    let peakShapedDev = 0;

    for (let i = 0; i < len; i++) {
      const dx_u = simResult.unshapedX[i] - simResult.cmdX[i];
      const dy_u = simResult.unshapedY[i] - simResult.cmdY[i];
      const d_u = Math.sqrt(dx_u * dx_u + dy_u * dy_u);
      if (d_u > peakUnshapedDev) peakUnshapedDev = d_u;

      const dx_s = simResult.shapedX[i] - simResult.cmdXShaped[i];
      const dy_s = simResult.shapedY[i] - simResult.cmdYShaped[i];
      const d_s = Math.sqrt(dx_s * dx_s + dy_s * dy_s);
      if (d_s > peakShapedDev) peakShapedDev = d_s;
    }

    let minShapedCornerDist = Infinity;
    for (let i = 0; i < len; i++) {
      const dist = Math.sqrt(simResult.shapedX[i] * simResult.shapedX[i] + simResult.shapedY[i] * simResult.shapedY[i]);
      if (dist < minShapedCornerDist) minShapedCornerDist = dist;
    }

    const v_scv = Math.min(scv, speed);
    const t_dec = Math.max(0, (speed - v_scv) / accel);
    const t_corner = 0.05 + t_dec;
    const threshold = 0.01;

    let cornerIdx = 0;
    for (let i = 0; i < len; i++) {
      if (simResult.times[i] >= t_corner) {
        cornerIdx = i;
        break;
      }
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

    return { peakUnshapedDev, peakShapedDev, cornerCuttingRad: minShapedCornerDist, unshapedSettleDist, shapedSettleDist };
  }, [simResult, scv, speed, accel]);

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
      if (!bounds) return null;
      const { minX, maxX, minY, maxY } = bounds;
      const bWidth = maxX - minX || 1;
      const bHeight = maxY - minY || 1;
      const margin = 0.15;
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
    [bounds, panOffset, zoom]
  );

  const renderStaticLayer = useCallback(() => {
    if (!simResult || !exaggeratedPaths || !bounds) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;
    const projectors = buildProjectors(width, height);
    if (!projectors) return;

    const { projectX, projectY, effectiveScale } = projectors;
    const len = simResult.times.length;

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
    for (let x = Math.floor(bounds.minX / gridSpacing) * gridSpacing; x <= bounds.maxX; x += gridSpacing) {
      const sx = projectX(x);
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
      ctx.stroke();
    }
    for (let y = Math.floor(bounds.minY / gridSpacing) * gridSpacing; y <= bounds.maxY; y += gridSpacing) {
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
    ctx.moveTo(projectX(simResult.cmdX[0]), projectY(simResult.cmdY[0]));
    for (let i = 1; i < len; i++) {
      ctx.lineTo(projectX(simResult.cmdX[i]), projectY(simResult.cmdY[i]));
    }
    ctx.stroke();
    ctx.setLineDash([]);

    const drawHeatmapPath = (
      xArr: Float64Array,
      yArr: Float64Array,
      cmdX: Float64Array,
      cmdY: Float64Array,
      faintColor: string
    ) => {
      ctx.strokeStyle = faintColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(projectX(xArr[0]), projectY(yArr[0]));
      for (let i = 1; i < len; i++) {
        ctx.lineTo(projectX(xArr[i]), projectY(yArr[i]));
      }
      ctx.stroke();

      ctx.lineWidth = 2.5;
      for (let i = 1; i < len; i++) {
        const dx = xArr[i] - cmdX[i];
        const dy = yArr[i] - cmdY[i];
        const dev = Math.sqrt(dx * dx + dy * dy);
        ctx.strokeStyle = getErrorColor(dev);
        ctx.beginPath();
        ctx.moveTo(projectX(xArr[i - 1]), projectY(yArr[i - 1]));
        ctx.lineTo(projectX(xArr[i]), projectY(yArr[i]));
        ctx.stroke();
      }
    };

    drawHeatmapPath(
      exaggeratedPaths.unshapedX_exag,
      exaggeratedPaths.unshapedY_exag,
      simResult.cmdX,
      simResult.cmdY,
      'rgba(255, 51, 102, 0.15)'
    );
    drawHeatmapPath(
      exaggeratedPaths.shapedX_exag,
      exaggeratedPaths.shapedY_exag,
      simResult.cmdXShaped,
      simResult.cmdYShaped,
      'rgba(0, 240, 255, 0.15)'
    );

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
  }, [simResult, exaggeratedPaths, bounds, buildProjectors]);

  useEffect(() => {
    renderStaticLayer();
  }, [renderStaticLayer, canvasSize]);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !simResult || !exaggeratedPaths || !bounds) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;
    const projectors = buildProjectors(width, height);
    if (!projectors) return;

    const { projectX, projectY } = projectors;
    const len = simResult.times.length;

    ctx.save();
    ctx.scale(dpr, dpr);
    if (staticLayerRef.current) {
      ctx.drawImage(staticLayerRef.current, 0, 0, width, height);
    } else {
      ctx.fillStyle = '#0f111a';
      ctx.fillRect(0, 0, width, height);
    }

    const currentIndex = Math.floor(animationIndexRef.current) % len;
    const cx = projectX(simResult.cmdX[currentIndex]);
    const cy = projectY(simResult.cmdY[currentIndex]);
    const ux = projectX(exaggeratedPaths.unshapedX_exag[currentIndex]);
    const uy = projectY(exaggeratedPaths.unshapedY_exag[currentIndex]);
    const sx = projectX(exaggeratedPaths.shapedX_exag[currentIndex]);
    const sy = projectY(exaggeratedPaths.shapedY_exag[currentIndex]);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ff3366';
    ctx.lineWidth = 1.5;
    ctx.shadowBlur = 8;
    ctx.shadowColor = '#ff3366';
    ctx.beginPath();
    ctx.arc(ux, uy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#00f0ff';
    ctx.shadowColor = '#00f0ff';
    ctx.beginPath();
    ctx.arc(sx, sy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.restore();
  }, [simResult, exaggeratedPaths, bounds, buildProjectors]);

  useEffect(() => {
    if (!simResult || simStatus !== 'ready') return;

    if (!isPlaying) {
      drawFrame();
      return;
    }

    let animationId = 0;
    lastTimeRef.current = performance.now();

    const renderLoop = () => {
      const now = performance.now();
      const elapsed = (now - lastTimeRef.current) / 1000;
      lastTimeRef.current = now;

      const len = simResult.times.length;
      const deltaIndex = elapsed / 0.0005;
      animationIndexRef.current = (animationIndexRef.current + deltaIndex) % len;
      drawFrame();
      animationId = requestAnimationFrame(renderLoop);
    };

    animationId = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(animationId);
  }, [simResult, simStatus, isPlaying, drawFrame, zoom, panOffset, vibrationZoom]);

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
        Observe structural toolhead ringing and smoothing at a 90° corner. The ideal path is dashed. Trajectories are
        color-coded by their deviation (vibration error) relative to their commanded coordinates.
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
                  <span className="corner-legend-dot corner-legend-dot-unshaped" />
                  <span>{unshapedLegend}</span>
                </div>
                <div className="corner-legend-row">
                  <span className="corner-legend-dot corner-legend-dot-shaped" />
                  <span>
                    Shaped (X: {activeShaperNameX?.toUpperCase() || 'NONE'}, Y: {activeShaperNameY?.toUpperCase() || 'NONE'})
                  </span>
                </div>
              </div>

              {metrics && (
                <div className="corner-canvas-hud" aria-hidden>
                  <div className="corner-hud-title">Simulation HUD Metrics</div>
                  <div className="corner-hud-block">
                    <div className="corner-hud-label">PEAK OVERSHOOT</div>
                    <div className="corner-hud-metric">
                      <span>Unshaped:</span>
                      <span className="corner-hud-val-unshaped">{metrics.peakUnshapedDev.toFixed(3)} mm</span>
                    </div>
                    <div className="corner-hud-metric">
                      <span>Shaped:</span>
                      <span className="corner-hud-val-shaped">{metrics.peakShapedDev.toFixed(3)} mm</span>
                    </div>
                  </div>
                  <div className="corner-hud-block">
                    <div className="corner-hud-label">SETTLING DISTANCE</div>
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
          <button
            type="button"
            className="corner-play-btn"
            onClick={() => setIsPlaying(!isPlaying)}
            aria-pressed={isPlaying}
            aria-label={isPlaying ? 'Pause corner trace playback' : 'Play corner trace playback'}
          >
            {isPlaying ? (
              <>
                <PauseIcon size={18} weight="bold" aria-hidden /> Pause Trace
              </>
            ) : (
              <>
                <PlayIcon size={18} weight="bold" aria-hidden /> Play Trace
              </>
            )}
          </button>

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

          <div className="control-group corner-control-group">
            <label htmlFor="corner-vibration-zoom">
              <span>Vibration Zoom</span>
              <span className="corner-control-value">{vibrationZoom}x</span>
            </label>
            <input
              id="corner-vibration-zoom"
              type="range"
              min="1"
              max="100"
              step="1"
              value={vibrationZoom}
              onChange={(e) => setVibrationZoom(Number(e.target.value))}
            />
          </div>

          <div className="corner-info-note">
            <InfoIcon size={16} aria-hidden />
            <span>
              Resonance frequencies: <strong>X: {predX.toFixed(1)} Hz</strong>, <strong>Y: {predY.toFixed(1)} Hz</strong>.
              Shapers use Klipper deployment damping (ζ=0.1); the damping slider affects structural ringing only.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
