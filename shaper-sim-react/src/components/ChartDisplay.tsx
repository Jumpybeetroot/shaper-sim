import React, { useMemo, useRef, useLayoutEffect } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import type { ChartOptions, ChartData, Plugin, TooltipItem } from 'chart.js';
import { Line } from 'react-chartjs-2';
import type { AppState } from '../types';
import type { CsvOverlay } from '../lib/csvOverlay';
import { SHAPERS, DEFAULT_DAMPING_RATIO, estimate_shaper, generate_step_responses } from '../lib/shaperLogic';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

type ChartPoint = { x: number; y: number };
type LineChartData = ChartData<'line', ChartPoint[], unknown>;

interface ShaperScore {
  freq: number;
  vibrations: number;
  max_accel: number;
}

interface ShaperScoreSet {
  results: Record<string, ShaperScore>;
  best_shaper: string;
}

interface ChartDisplayProps {
  graphMode: 'psd' | 'step';
  viewAxis: 'x' | 'y';
  state: AppState;

  // Simulation results
  predX: number;
  predY: number;
  freqs: Float64Array;
  psdX: Float64Array;
  psdY: Float64Array;
  psdX_nozzle: Float64Array;
  psdY_nozzle: Float64Array;
  psdX_nozzle_structural: Float64Array;
  psdY_nozzle_structural: Float64Array;

  // Shaper scoring results
  activeScoreX: ShaperScoreSet;
  activeScoreY: ShaperScoreSet;
  selectedShaper: string;
  recommendationSource: 'adxl' | 'nozzle';

  // Snapshots and overlays
  snapshotData: { psdX: Float64Array; psdY: Float64Array; freqs: Float64Array } | null;
  csvOverlays: CsvOverlay[];
  children?: React.ReactNode;
}

const MAX_CHART_POINTS = 1200;

const colors: Record<string, string> = {
  zv: '#ff3366',
  mzv: '#00f0ff',
  ei: '#00ff66',
  '2hump_ei': '#ffaa00',
  '3hump_ei': '#9d00ff'
};

const shaperNames: Record<string, string> = {
  zv: 'ZV',
  mzv: 'MZV',
  ei: 'EI',
  '2hump_ei': '2HUMP_EI',
  '3hump_ei': '3HUMP_EI'
};

const CSV_COLORS = ['#ff9900', '#ff44aa', '#44ffcc', '#bb44ff', '#ffff44', '#44aaff'];

function hexToRgba(hex: string, alpha: number): string {
  const cleanHex = hex.replace('#', '');
  const r = parseInt(cleanHex.substring(0, 2), 16);
  const g = parseInt(cleanHex.substring(2, 4), 16);
  const b = parseInt(cleanHex.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function toChartPoints(freqs: Float64Array, values: ArrayLike<number>, maxPoints = MAX_CHART_POINTS): { x: number; y: number }[] {
  if (freqs.length <= maxPoints || maxPoints < 6) {
    return Array.from(freqs, (f, i) => ({ x: f, y: values[i] }));
  }

  const targetBuckets = Math.max(1, Math.floor(maxPoints / 3));
  const bucketSize = Math.ceil(freqs.length / targetBuckets);
  const points: { x: number; y: number }[] = [];

  for (let start = 0; start < freqs.length; start += bucketSize) {
    const end = Math.min(freqs.length, start + bucketSize);
    let maxIndex = start;
    for (let i = start + 1; i < end; i++) {
      if (values[i] > values[maxIndex]) maxIndex = i;
    }

    for (const idx of [start, maxIndex, end - 1]) {
      const lastPoint = points[points.length - 1];
      if (!lastPoint || lastPoint.x !== freqs[idx]) {
        points.push({ x: freqs[idx], y: values[idx] });
      }
    }
  }

  return points;
}

export const ChartDisplay: React.FC<ChartDisplayProps> = ({
  graphMode,
  viewAxis,
  state,
  predX,
  predY,
  freqs,
  psdX,
  psdY,
  psdX_nozzle,
  psdY_nozzle,
  psdX_nozzle_structural,
  psdY_nozzle_structural,
  activeScoreX,
  activeScoreY,
  selectedShaper,
  recommendationSource,
  snapshotData,
  csvOverlays,
  children,
}) => {
  const isStep = graphMode === 'step';
  const centerFreq = viewAxis === 'x' ? predX : predY;
  const psd = viewAxis === 'x' ? psdX : psdY;
  const psdNozzle = viewAxis === 'x' ? psdX_nozzle : psdY_nozzle;
  const psdNozzleStructural = viewAxis === 'x' ? psdX_nozzle_structural : psdY_nozzle_structural;
  const recommendedShaper = viewAxis === 'x' ? activeScoreX.best_shaper : activeScoreY.best_shaper;
  const activeShaper = selectedShaper === 'recommended' ? recommendedShaper : selectedShaper;

  // 1. Build Datasets
  const chartData = useMemo(() => {
    if (isStep) {
      const score = viewAxis === 'x' ? activeScoreX : activeScoreY;
      const shaperFunc = SHAPERS[activeShaper];
      const shaperFreq = score?.results?.[activeShaper]?.freq ?? centerFreq;
      const shaper = shaperFunc ? shaperFunc(shaperFreq, DEFAULT_DAMPING_RATIO) : null;
      const { times, unshaped, shaped: shapedResponse } = generate_step_responses(centerFreq, state.dampingRatio, shaper, 0.250, 0.0005);
      const timeMs = Array.from(times, t => t * 1000);

      const datasets: LineChartData['datasets'] = [
        {
          label: 'Unshaped Step Response',
          data: timeMs.map((t, i) => ({ x: t, y: unshaped[i] })),
          borderColor: '#ffffff',
          borderWidth: 2,
          borderDash: [5, 5],
          fill: false,
          pointRadius: 0,
        }
      ];

      datasets.push({
        label: `Shaped (${shaperNames[activeShaper] || activeShaper})`,
        data: timeMs.map((t, i) => ({ x: t, y: shapedResponse[i] })),
        borderColor: colors[activeShaper] || '#00ff66',
        borderWidth: 3,
        borderDash: [],
        fill: false,
        pointRadius: 0,
      });

      return { labels: [], datasets };
    } else {
      const datasets: LineChartData['datasets'] = [
        {
          label: `ADXL PSD (${viewAxis.toUpperCase()})`,
          data: toChartPoints(freqs, psd),
          borderColor: 'rgba(255, 255, 255, 0.4)',
          backgroundColor: 'rgba(255, 255, 255, 0.05)',
          fill: true,
          pointRadius: 0,
          borderWidth: 1,
          borderDash: [2, 2],
        },
        {
          label: `Actual Nozzle PSD (${viewAxis.toUpperCase()})`,
          data: toChartPoints(freqs, psdNozzle),
          borderColor: '#ffffff',
          fill: false,
          pointRadius: 0,
          borderWidth: 2,
        }
      ];

      if (snapshotData) {
        const snapPsd = viewAxis === 'x' ? snapshotData.psdX : snapshotData.psdY;
        datasets.push({
          label: `Snapshot (${viewAxis.toUpperCase()})`,
          data: toChartPoints(snapshotData.freqs, snapPsd),
          borderColor: '#888888',
          borderWidth: 1.5,
          borderDash: [5, 5],
          fill: false,
          pointRadius: 0,
        });
      }

      // CSV overlays
      let simMax = 0;
      for (let i = 0; i < psd.length; i++) if (psd[i] > simMax) simMax = psd[i];

      csvOverlays
        .filter(o => (o.axis === 'both' || o.axis === viewAxis) && o.visible !== false)
        .forEach((overlay, idx) => {
          let csvMax = 0;
          for (let i = 0; i < overlay.psd.length; i++) if (overlay.psd[i] > csvMax) csvMax = overlay.psd[i];
          const scale = simMax > 0 && csvMax > 0 ? simMax / csvMax : 1;
          const scaledPsd = new Float64Array(overlay.psd.length);
          for (let i = 0; i < overlay.psd.length; i++) scaledPsd[i] = overlay.psd[i] * scale;

          const hexColor = CSV_COLORS[idx % CSV_COLORS.length];
          const opacity = overlay.opacity ?? 0.8;

          datasets.push({
            label: overlay.label,
            data: toChartPoints(overlay.freqs, scaledPsd),
            borderColor: hexToRgba(hexColor, opacity),
            borderWidth: 2,
            borderDash: [],
            fill: false,
            pointRadius: 0,
          });
        });

      const score = viewAxis === 'x' ? activeScoreX : activeScoreY;
      if (score.best_shaper) {
        Object.keys(SHAPERS).forEach(shaperName => {
          const isActive = shaperName === activeShaper;
          const shaperFunc = SHAPERS[shaperName];
          const shaperFreq = score.results[shaperName]?.freq ?? centerFreq;
          const shaper = shaperFunc(shaperFreq, DEFAULT_DAMPING_RATIO);
          const response = estimate_shaper(shaper, state.dampingRatio, freqs);
          const smoothedPsd = new Float64Array(psdNozzle.length);
          for (let i = 0; i < psdNozzle.length; i++) {
            const structural = psdNozzleStructural[i] ?? 0;
            const operating = psdNozzle[i] ?? 0;
            const speedOnly = Math.max(0, operating - structural);
            smoothedPsd[i] = structural * response[i] + speedOnly;
          }

          datasets.push({
            label: `After ${recommendationSource === 'nozzle' ? 'nozzle diagnostic' : 'Klipper'} shaper (${shaperNames[shaperName]}) — nozzle`,
            data: toChartPoints(freqs, smoothedPsd),
            borderColor: isActive ? '#00ffff' : colors[shaperName],
            borderWidth: isActive ? 2.5 : 1.5,
            borderDash: isActive ? [5, 5] : [3, 3],
            fill: false,
            pointRadius: 0,
            hidden: !isActive,
          });
        });
      }

      return { labels: [], datasets };
    }
  }, [
    isStep,
    state.dampingRatio,
    viewAxis,
    activeScoreX,
    activeScoreY,
    activeShaper,
    centerFreq,
    freqs,
    psd,
    psdNozzle,
    psdNozzleStructural,
    snapshotData,
    csvOverlays,
    recommendationSource
  ]);

  // 2. Build Options (including Scientific Exponent Calculations)
  const chartOptions = useMemo<ChartOptions<'line'>>(() => {
    let psdExponent = 0;
    if (!isStep) {
      const activePsd = viewAxis === 'x' ? psdX : psdY;
      let maxVal = 0;
      for (let i = 0; i < activePsd.length; i++) {
        if (activePsd[i] > maxVal) maxVal = activePsd[i] as number;
      }
      if (maxVal > 0) {
        psdExponent = Math.floor(Math.log10(maxVal));
      }
    }

    return {
      responsive: true,
      maintainAspectRatio: false,
      parsing: false,
      normalized: true,
      animation: { duration: 0 },
      interaction: {
        mode: 'index' as const,
        intersect: false,
      },
      plugins: {
        legend: {
          position: 'top' as const,
          labels: {
            color: 'rgba(255, 255, 255, 0.9)',
            usePointStyle: true,
            padding: 20,
            font: { size: 13, weight: 500 }
          }
        },
        tooltip: {
          callbacks: {
            label: function(context: TooltipItem<'line'>) {
              const yVal = context.parsed.y;
              if (yVal === null) return `${context.dataset.label}: n/a`;
              if (isStep) return `${context.dataset.label}: ${yVal.toFixed(3)}`;
              return `${context.dataset.label}: ${yVal.toExponential(2)}`;
            }
          }
        }
      },
      scales: {
        x: {
          type: 'linear' as const,
          title: { display: true, text: isStep ? 'Time (ms)' : 'Frequency (Hz)', color: 'rgba(255, 255, 255, 0.9)', font: { weight: 'bold' as const } },
          max: isStep ? undefined : state.maxX,
          ticks: { maxTicksLimit: isStep ? 20 : undefined, color: 'rgba(255, 255, 255, 0.7)' },
          grid: { color: 'rgba(255, 255, 255, 0.05)' }
        },
        y: {
          title: {
              display: true,
              text: isStep ? 'Position (Step Response)' : `Power spectral density (1e${psdExponent})`,
              color: 'rgba(255, 255, 255, 0.9)', font: { weight: 'bold' as const }
          },
          beginAtZero: true,
          grid: { color: 'rgba(255, 255, 255, 0.05)' },
          ticks: {
            color: 'rgba(255, 255, 255, 0.7)',
            callback: function(value: string | number) {
              const numericValue = typeof value === 'number' ? value : Number(value);
              if (!Number.isFinite(numericValue)) return String(value);
              if (isStep) return numericValue.toFixed(2);
              if (numericValue === 0) return '0.0';

              // Matplotlib style: value divided by the global axis exponent
              return (numericValue / Math.pow(10, psdExponent)).toFixed(1);
            }
          }
        }
      }
    };
  }, [state.maxX, isStep, viewAxis, psdX, psdY]);

  // 3. Keep Refs for Custom Plugins drawing
  const chartParamsRef = useRef({ predX, predY, viewAxis, psdX, psdY, graphMode });
  useLayoutEffect(() => {
    chartParamsRef.current = { predX, predY, viewAxis, psdX, psdY, graphMode };
  }, [predX, predY, viewAxis, psdX, psdY, graphMode]);

  // 4. Custom Drawing Plugins
  const chartPlugins = useMemo<Plugin<'line'>[]>(() => {
    return [{
      id: 'verticalLines',
      beforeDraw: (chart) => {
        const { predX, predY, viewAxis, psdX, psdY, graphMode } = chartParamsRef.current;
        if (graphMode === 'step') return;
        const ctx = chart.ctx;
        const xAxis = chart.scales.x;
        const yAxis = chart.scales.y;

        const drawLine = (val: number, color: string, text: string) => {
            const xPos = xAxis.getPixelForValue(val);
            if (xPos < xAxis.left || xPos > xAxis.right) return;

            ctx.save();
            ctx.beginPath();
            ctx.moveTo(xPos, yAxis.top);
            ctx.lineTo(xPos, yAxis.bottom);
            ctx.lineWidth = 2;
            ctx.strokeStyle = color;
            ctx.setLineDash([5, 5]);
            ctx.stroke();

            ctx.fillStyle = color;
            ctx.font = '12px Inter';
            ctx.fillText(`${text} (${val.toFixed(1)} Hz)`, xPos + 5, yAxis.top + 15);
            ctx.restore();
        };

        const drawHorizontalLine = (yValue: number, color: string, text: string) => {
            const yPos = yAxis.getPixelForValue(yValue);
            if (yPos < yAxis.top || yPos > yAxis.bottom) return;

            ctx.save();
            ctx.beginPath();
            ctx.moveTo(xAxis.left, yPos);
            ctx.lineTo(xAxis.right, yPos);
            ctx.lineWidth = 1;
            ctx.strokeStyle = color;
            ctx.setLineDash([4, 4]);
            ctx.stroke();

            ctx.fillStyle = color;
            ctx.font = '11px Inter';
            ctx.fillText(text, xAxis.right - 110, yPos - 6);
            ctx.restore();
        };

        if (viewAxis === 'x') {
            drawLine(predX, '#ff3366', 'Pred X');
        } else {
            drawLine(predY, '#00f0ff', 'Pred Y');
        }

        let maxPsd = 0;
        const psdData = viewAxis === 'x' ? psdX : psdY;
        if (psdData) {
            for (let i = 0; i < psdData.length; i++) {
                if (psdData[i] > maxPsd) maxPsd = psdData[i];
            }
        }
        const threshold = maxPsd > 0 ? maxPsd / 20.0 : 5000;
        drawHorizontalLine(threshold, 'rgba(255, 60, 60, 0.6)', 'Vibration Threshold');
      }
    }];
  }, []);

  return (
    <div className="chart-container">
      <Line data={chartData} options={chartOptions} plugins={chartPlugins} />
      {children}
    </div>
  );
};
