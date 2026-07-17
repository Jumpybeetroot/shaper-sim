import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { SunIcon, PaletteIcon, InfoIcon } from '@phosphor-icons/react';
import type { CornerSimResult, CornerScenario } from '../lib/cornerSimulator';
import type { CornerSimStatus } from '../lib/cornerMotion';
import type { AppState } from '../types';
import { CornerSimPlaceholder } from './CornerSimPlaceholder';

interface SurfaceTexturePreviewProps {
  state: AppState;
  predX: number;
  predY: number;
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
  scenario: CornerScenario;
}

interface FilamentPreset {
  id: string;
  name: string;
  baseColor: { r: number; g: number; b: number };
  highlightColor: { r: number; g: number; b: number };
  shadowColor: { r: number; g: number; b: number };
}

const FILAMENT_PRESETS: FilamentPreset[] = [
  { id: 'silver', name: 'Silk Silver', baseColor: { r: 130, g: 136, b: 146 }, highlightColor: { r: 245, g: 250, b: 255 }, shadowColor: { r: 50, g: 52, b: 56 } },
  { id: 'charcoal', name: 'Matte Charcoal', baseColor: { r: 40, g: 42, b: 48 }, highlightColor: { r: 100, g: 105, b: 115 }, shadowColor: { r: 15, g: 16, b: 18 } },
  { id: 'orange', name: 'Matte Orange', baseColor: { r: 230, g: 92, b: 0 }, highlightColor: { r: 255, g: 180, b: 110 }, shadowColor: { r: 100, g: 40, b: 0 } },
  { id: 'green', name: 'Matte Green', baseColor: { r: 0, g: 168, b: 89 }, highlightColor: { r: 102, g: 255, b: 153 }, shadowColor: { r: 0, g: 51, b: 17 } },
  { id: 'gold', name: 'Silk Gold', baseColor: { r: 204, g: 164, b: 59 }, highlightColor: { r: 255, g: 238, b: 150 }, shadowColor: { r: 80, g: 60, b: 10 } },
  { id: 'cyan', name: 'Neon Cyan', baseColor: { r: 0, g: 180, b: 216 }, highlightColor: { r: 144, g: 224, b: 239 }, shadowColor: { r: 0, g: 48, b: 73 } },
];

export function SurfaceTexturePreview({
  state,
  predX,
  predY,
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
  scenario,
}: SurfaceTexturePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [lightAngle, setLightAngle] = useState(75);
  const [rippleScale, setRippleScale] = useState(25);
  const [filamentPreset, setFilamentPreset] = useState('silver');
  const [dividerRatio, setDividerRatio] = useState(0.5);
  const [isDragging, setIsDragging] = useState(false);

  const activePreset = useMemo(
    () => FILAMENT_PRESETS.find((p) => p.id === filamentPreset) || FILAMENT_PRESETS[0],
    [filamentPreset]
  );

  const activeShaperNameX = selectedShaper === 'recommended' ? activeScoreX.best_shaper : selectedShaper;
  const activeShaperNameY = selectedShaper === 'recommended' ? activeScoreY.best_shaper : selectedShaper;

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

  const setCanvasRef = useCallback((canvas: HTMLCanvasElement | null) => {
    resizeObserverRef.current?.disconnect();
    resizeObserverRef.current = null;
    canvasRef.current = canvas;
    if (!canvas) return;

    syncCanvasSize();
    if (canvas.parentElement) {
      const observer = new ResizeObserver(syncCanvasSize);
      observer.observe(canvas.parentElement);
      resizeObserverRef.current = observer;
    }
  }, [syncCanvasSize]);

  useEffect(() => {
    window.addEventListener('resize', syncCanvasSize);
    return () => {
      window.removeEventListener('resize', syncCanvasSize);
      resizeObserverRef.current?.disconnect();
      resizeObserverRef.current = null;
    };
  }, [syncCanvasSize]);

  const getRingingDeviation = useCallback(
    (cmdYArray: Float64Array, devXArray: Float64Array, yTarget: number): number => {
      let low = 0;
      let high = cmdYArray.length - 1;
      if (yTarget <= cmdYArray[low]) return devXArray[low];
      if (yTarget >= cmdYArray[high]) return devXArray[high];

      while (low < high - 1) {
        const mid = (low + high) >> 1;
        if (cmdYArray[mid] < yTarget) low = mid;
        else high = mid;
      }

      const y0 = cmdYArray[low];
      const y1 = cmdYArray[high];
      const d0 = devXArray[low];
      const d1 = devXArray[high];
      if (y1 === y0) return d0;
      const t = (yTarget - y0) / (y1 - y0);
      return d0 + t * (d1 - d0);
    },
    []
  );

  const drawSurface = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !simResult) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;

    ctx.save();
    ctx.scale(dpr, dpr);

    const wallLengthMm = 20.0;
    const cmdY = simResult.cmdY;
    const unshapedX = simResult.unshapedX;
    const unshapedY = simResult.unshapedY;
    const cmdX = simResult.cmdX;
    const cmdYShaped = simResult.cmdYShaped;
    const shapedX = simResult.shapedX;
    const shapedY = simResult.shapedY;
    const cmdXShaped = simResult.cmdXShaped;

    const theta = (lightAngle * Math.PI) / 180;
    const cosTheta = Math.cos(theta);
    const sinTheta = Math.sin(theta);

    let vfaWavelengthMotor = 1.0;
    const hasVfa = state.enableDynamicSpeed;
    if (hasVfa) {
      vfaWavelengthMotor = (2.0 * state.pulleyTeeth) / state.motorRotorTeeth;
    }

    const zigzagPath = scenario === 'moderate_zigzag' || scenario === 'zigzag';
    const finalLegAlongX = scenario === 'y_to_x' || zigzagPath;
    const finalLegStart = simResult.waypoints[simResult.waypoints.length - 2];
    const finalLegStartX = finalLegStart ? finalLegStart[0] : 0;

    const getSurfaceDeviation = (dist: number, isShaped: boolean): number => {
      let ringingDev: number;
      if (zigzagPath) {
        const queryDist = finalLegStartX + dist;
        ringingDev = isShaped
          ? (getRingingDeviation(cmdXShaped, shapedY, queryDist) - getRingingDeviation(cmdXShaped, cmdYShaped, queryDist)) * rippleScale
          : (getRingingDeviation(cmdX, unshapedY, queryDist) - getRingingDeviation(cmdX, cmdY, queryDist)) * rippleScale;
      } else if (finalLegAlongX) {
        ringingDev = isShaped
          ? (getRingingDeviation(cmdXShaped, shapedY, dist) - getRingingDeviation(cmdXShaped, cmdYShaped, dist)) * rippleScale
          : (getRingingDeviation(cmdX, unshapedY, dist) - getRingingDeviation(cmdX, cmdY, dist)) * rippleScale;
      } else {
        ringingDev = isShaped
          ? (getRingingDeviation(cmdYShaped, shapedX, dist) - getRingingDeviation(cmdYShaped, cmdXShaped, dist)) * rippleScale
          : (getRingingDeviation(cmdY, unshapedX, dist) - getRingingDeviation(cmdY, cmdX, dist)) * rippleScale;
      }

      let vfaDev = 0;
      if (hasVfa) {
        vfaDev += 0.003 * Math.sin((2 * Math.PI * dist) / 2.0);
        vfaDev += 0.005 * Math.sin((2 * Math.PI * dist) / vfaWavelengthMotor);
      }
      return ringingDev + vfaDev;
    };

    const getIntensity = (px: number, isShaped: boolean): number => {
      const stepMm = wallLengthMm / width;
      const distCurrent = px * stepMm;
      const distPrev = Math.max(0, distCurrent - 0.05);
      const distNext = Math.min(wallLengthMm, distCurrent + 0.05);
      const devPrev = getSurfaceDeviation(distPrev, isShaped);
      const devNext = getSurfaceDeviation(distNext, isShaped);
      const slope = (devNext - devPrev) / (distNext - distPrev);
      const dot = (sinTheta - slope * cosTheta) / Math.sqrt(1 + slope * slope);
      return 0.25 + 0.75 * Math.max(0, dot);
    };

    const splitCol = Math.round(dividerRatio * width);
    const { baseColor, highlightColor, shadowColor } = activePreset;

    for (let px = 0; px < width; px++) {
      const isShapedSide = px >= splitCol;
      const intensity = getIntensity(px, isShapedSide);
      let r: number;
      let g: number;
      let b: number;

      if (intensity > 0.5) {
        const factor = (intensity - 0.5) * 2;
        r = Math.round(baseColor.r + (highlightColor.r - baseColor.r) * factor * 0.7);
        g = Math.round(baseColor.g + (highlightColor.g - baseColor.g) * factor * 0.7);
        b = Math.round(baseColor.b + (highlightColor.b - baseColor.b) * factor * 0.7);
      } else {
        const factor = (0.5 - intensity) * 2;
        r = Math.round(baseColor.r - (baseColor.r - shadowColor.r) * factor);
        g = Math.round(baseColor.g - (baseColor.g - shadowColor.g) * factor);
        b = Math.round(baseColor.b - (baseColor.b - shadowColor.b) * factor);
      }

      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(px, 0, 1, height);
    }

    ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
    for (let pz = 0; pz < height; pz += 5) {
      ctx.fillRect(0, pz, width, 1.5);
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    for (let pz = 2; pz < height; pz += 5) {
      ctx.fillRect(0, pz, width, 1.0);
    }

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(splitCol, 0);
    ctx.lineTo(splitCol, height);
    ctx.stroke();

    ctx.font = 'bold 11px sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(15, 17, 26, 0.8)';
    ctx.fillRect(12, 12, 130, 24);
    ctx.strokeStyle = 'rgba(255, 51, 102, 0.3)';
    ctx.lineWidth = 1;
    ctx.strokeRect(12, 12, 130, 24);
    ctx.fillStyle = '#ff3366';
    ctx.textAlign = 'center';
    ctx.fillText('UNSHAPED (RINGING)', 12 + 65, 18);

    const rightLabelWidth = 120;
    const rightLabelX = width - 12 - rightLabelWidth;
    ctx.fillStyle = 'rgba(15, 17, 26, 0.8)';
    ctx.fillRect(rightLabelX, 12, rightLabelWidth, 24);
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.3)';
    ctx.strokeRect(rightLabelX, 12, rightLabelWidth, 24);
    ctx.fillStyle = '#00f0ff';
    ctx.fillText('SHAPED (SMOOTH)', rightLabelX + rightLabelWidth / 2, 18);

    const handleY = height / 2;
    ctx.fillStyle = '#0f111a';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(splitCol, handleY, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('◀ ▶', splitCol, handleY);

    ctx.restore();
  }, [
    simResult,
    lightAngle,
    rippleScale,
    dividerRatio,
    activePreset,
    state.enableDynamicSpeed,
    state.pulleyTeeth,
    state.motorRotorTeeth,
    getRingingDeviation,
    scenario,
  ]);

  useEffect(() => {
    if (simStatus === 'ready') {
      drawSurface();
    }
  }, [simStatus, drawSurface, canvasSize]);

  useEffect(() => {
    if (!isDragging) return;
    const endDrag = () => setIsDragging(false);
    window.addEventListener('mouseup', endDrag);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('touchend', endDrag);
    return () => {
      window.removeEventListener('mouseup', endDrag);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('touchend', endDrag);
    };
  }, [isDragging]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDragging || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    setDividerRatio(Math.max(0.02, Math.min(0.98, x / rect.width)));
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || e.touches.length === 0) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.touches[0].clientX - rect.left;
    setDividerRatio(Math.max(0.02, Math.min(0.98, x / rect.width)));
  };

  return (
    <div className="surface-texture-container card">
      <h3 className="card-title corner-card-title">
        <PaletteIcon size={20} aria-hidden /> Printed Surface Texture Preview
      </h3>
      <p className="corner-card-desc">
        Simulated FDM layer texture after the corner. Drag the center divider to compare unshaped ghosting (left) vs
        shaped surface (right).
      </p>

      <div className={`surface-canvas-wrap${isDragging ? ' is-dragging' : ''}`}>
        {simStatus !== 'ready' ? (
          <CornerSimPlaceholder status={simStatus} message={statusMessage} minHeight={180} />
        ) : (
          <canvas
            ref={setCanvasRef}
            role="img"
            aria-label="Surface texture preview with draggable before and after divider"
            onMouseDown={() => setIsDragging(true)}
            onMouseMove={handleMouseMove}
            onTouchStart={() => setIsDragging(true)}
            onTouchMove={handleTouchMove}
            className="surface-texture-canvas"
          />
        )}
      </div>

      <div className="corner-sim-controls surface-texture-controls">
        <div className="surface-controls-col">
          <div className="control-group corner-control-group">
            <label htmlFor="surface-speed">
              <span>Print Speed</span>
              <span className="corner-control-value">{speed} mm/s</span>
            </label>
            <input
              id="surface-speed"
              type="range"
              min="20"
              max="1000"
              step="10"
              value={speed}
              disabled={speedSynced}
              onChange={(e) => onSpeedChange(Number(e.target.value))}
            />
            {speedSynced && <span className="corner-sync-note">Synced with global speed slider.</span>}
          </div>

          <div className="control-group corner-control-group">
            <label htmlFor="surface-accel">
              <span>Acceleration</span>
              <span className="corner-control-value">{accel.toLocaleString()} mm/s²</span>
            </label>
            <input
              id="surface-accel"
              type="range"
              min="1000"
              max="100000"
              step="500"
              value={accel}
              onChange={(e) => onAccelChange(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="surface-controls-col">
          <div className="control-group corner-control-group">
            <label htmlFor="surface-light">
              <span className="corner-label-with-icon">
                <SunIcon size={16} aria-hidden /> Glancing Light Angle
              </span>
              <span className="corner-control-value">{lightAngle}°</span>
            </label>
            <input
              id="surface-light"
              type="range"
              min="5"
              max="88"
              step="1"
              value={lightAngle}
              onChange={(e) => setLightAngle(Number(e.target.value))}
            />
          </div>

          <div className="control-group corner-control-group">
            <label htmlFor="surface-ripple">
              <span>Ripple Zoom Factor</span>
              <span className="corner-control-value">{rippleScale}x</span>
            </label>
            <input
              id="surface-ripple"
              type="range"
              min="1"
              max="100"
              step="1"
              value={rippleScale}
              onChange={(e) => setRippleScale(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="surface-controls-col">
          <div className="control-group corner-control-group">
            <label htmlFor="surface-filament" className="corner-label-with-icon">
              <PaletteIcon size={16} aria-hidden /> Filament Material
            </label>
            <select
              id="surface-filament"
              value={filamentPreset}
              onChange={(e) => setFilamentPreset(e.target.value)}
              className="surface-filament-select"
            >
              {FILAMENT_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
            </select>
          </div>

          <div className="corner-info-note">
            <InfoIcon size={16} aria-hidden />
            {state.enableDynamicSpeed ? (
              <span>
                Speed simulation active at {speed} mm/s (structural freqs X {predX.toFixed(1)} / Y {predY.toFixed(1)} Hz).
                Shaped side: X {activeShaperNameX?.toUpperCase() || 'NONE'}, Y {activeShaperNameY?.toUpperCase() || 'NONE'}.
              </span>
            ) : (
              <span>
                Enable <strong>Speed Simulation</strong> in the sidebar for VFA belt-mesh textures.
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
