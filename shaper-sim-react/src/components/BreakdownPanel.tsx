import React from 'react';

interface BreakdownPanelProps {
  breakdown: {
    movingMass: number;
    beltStiffness: number;
    motorStiffness: number;
    frameStiffness: number;
    totalStiffness: number;
    resonanceFreq: number;
    motorTorqueScale: number;
  } | null;
  axis: 'x' | 'y';
}

export const BreakdownPanel: React.FC<BreakdownPanelProps> = ({ breakdown, axis }) => {
  if (!breakdown) {
    return (
      <div className="breakdown-panel-empty">
        Awaiting simulation telemetry...
      </div>
    );
  }

  const {
    movingMass,
    beltStiffness,
    motorStiffness,
    frameStiffness,
    totalStiffness,
    resonanceFreq,
    motorTorqueScale,
  } = breakdown;

  const fmt = (num: number, decimals = 1) => num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  // Calculate percentage contributions to total compliance (1 / stiffness)
  // Compliance sums in series: C_total = C_belt + C_motor + C_frame
  const cBelt = 1.0 / Math.max(beltStiffness, 1e-9);
  const cMotor = 1.0 / Math.max(motorStiffness, 1e-9);
  const cFrame = 1.0 / Math.max(frameStiffness, 1e-9);
  const cTotal = cBelt + cMotor + cFrame;

  const beltPct = (cBelt / cTotal) * 100.0;
  const motorPct = (cMotor / cTotal) * 100.0;
  const framePct = (cFrame / cTotal) * 100.0;

  return (
    <div className="breakdown-panel">
      <div className="breakdown-panel-header">
        <h3>
          <span>{axis.toUpperCase()} Axis Mechanical Breakdown</span>
          <span className={`status-dot dot-${axis}`} />
        </h3>
      </div>

      <div className="breakdown-grid">
        <div className="breakdown-card">
          <div className="card-label">Effective Mass</div>
          <div className="card-value font-mono">{fmt(movingMass * 1000, 0)} g</div>
          <div className="card-subtext">
            {axis === 'x' ? 'Toolhead only' : 'Toolhead + Gantry'}
          </div>
        </div>

        <div className="breakdown-card">
          <div className="card-label">Resonance Freq</div>
          <div className="card-value value-accent font-mono">{fmt(resonanceFreq, 1)} Hz</div>
          <div className="card-subtext">Predicted primary mode</div>
        </div>

        <div className="breakdown-card">
          <div className="card-label">Series Stiffness</div>
          <div className="card-value value-green font-mono">{fmt(totalStiffness / 1000, 2)} kN/m</div>
          <div className="card-subtext">Combined structural rate</div>
        </div>

        <div className="breakdown-card">
          <div className="card-label">Dynamic Torque</div>
          <div className="card-value value-yellow font-mono">{fmt(motorTorqueScale * 100, 0)}%</div>
          <div className="card-subtext">Back-EMF load scaling</div>
        </div>
      </div>

      <div className="attribution-section">
        <div className="attribution-header">
          <span>Stiffness Contributor Attribution</span>
          <span className="attribution-subtext">(Relative Compliance Impact)</span>
        </div>
        
        <div className="attribution-bar">
          <div 
            style={{ width: `${beltPct}%` }} 
            className="bar-segment segment-belt"
            title={`Belts: ${fmt(beltPct, 1)}%`}
          />
          <div 
            style={{ width: `${motorPct}%` }} 
            className="bar-segment segment-motor"
            title={`Motors: ${fmt(motorPct, 1)}%`}
          />
          <div 
            style={{ width: `${framePct}%` }} 
            className="bar-segment segment-frame"
            title={`Frame: ${fmt(framePct, 1)}%`}
          />
        </div>

        <div className="attribution-legend font-mono">
          <div className="legend-item">
            <span className="legend-color color-belt" />
            <span>Belts: {fmt(beltStiffness / 1000, 1)} kN/m ({fmt(beltPct, 0)}%)</span>
          </div>
          <div className="legend-item">
            <span className="legend-color color-motor" />
            <span>Motors: {fmt(motorStiffness / 1000, 1)} kN/m ({fmt(motorPct, 0)}%)</span>
          </div>
          <div className="legend-item">
            <span className="legend-color color-frame" />
            <span>Frame: {fmt(frameStiffness / 1000, 1)} kN/m ({fmt(framePct, 0)}%)</span>
          </div>
        </div>
      </div>
    </div>
  );
};
