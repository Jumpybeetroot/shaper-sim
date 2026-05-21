import type { CornerSimStatus } from '../lib/cornerMotion';

interface CornerSimPlaceholderProps {
  status: CornerSimStatus;
  message: string;
  minHeight?: number;
}

export function CornerSimPlaceholder({ status, message, minHeight = 320 }: CornerSimPlaceholderProps) {
  const title =
    status === 'loading'
      ? 'Calculating…'
      : status === 'error'
        ? 'Simulation error'
        : 'Simulation unavailable';

  return (
    <div
      className="corner-sim-placeholder"
      style={{ minHeight }}
      role="status"
      aria-live="polite"
    >
      <p className="corner-sim-placeholder-title">{title}</p>
      <p className="corner-sim-placeholder-message">{message}</p>
    </div>
  );
}
