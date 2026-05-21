import React, { useRef, useState } from 'react';
import { parseKlipperCsv } from '../lib/csvOverlay';
import type { CsvOverlay } from '../lib/csvOverlay';
import { Trash, Eye, EyeSlash, FileCsv, UploadSimple } from '@phosphor-icons/react';

interface CSVOverlayLoaderProps {
  csvOverlays: CsvOverlay[];
  onAddOverlay: (overlay: CsvOverlay) => void;
  onRemoveOverlay: (id: string) => void;
  onToggleVisibility: (id: string) => void;
  onUpdateOpacity: (id: string, opacity: number) => void;
}

export const CSVOverlayLoader: React.FC<CSVOverlayLoaderProps> = ({
  csvOverlays,
  onAddOverlay,
  onRemoveOverlay,
  onToggleVisibility,
  onUpdateOpacity,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const processFile = (file: File) => {
    setError(null);
    const reader = new FileReader();

    reader.onload = (e) => {
      const text = e.target?.result as string;
      try {
        const dataset = parseKlipperCsv(text, file.name);
        if (!dataset) {
          setError('Failed to parse CSV. Make sure it contains "freq" and "psd" columns.');
          return;
        }
        onAddOverlay(dataset);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        setError(`Failed to parse CSV: ${message}`);
      }
    };

    reader.onerror = () => {
      setError('Error reading file.');
    };

    reader.readAsText(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFile(e.target.files[0]);
    }
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFile(e.dataTransfer.files[0]);
    }
  };

  return (
    <div className="csv-overlay-loader">
      <div className="loader-title-section">
        <h3>Klipper ADXL CSV Overlays</h3>
        <p>
          Upload Klipper-generated <code>resonance_tester</code> CSV files to overlay actual physical accelerations onto the model prediction.
        </p>
      </div>

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`drag-drop-zone ${isDragOver ? 'drag-over' : ''}`}
      >
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          accept=".csv"
          className="hidden-file-input"
        />
        <UploadSimple size={32} className="upload-icon" />
        <div className="drag-drop-text">
          {isDragOver ? 'Drop files here!' : 'Click or Drag & Drop Klipper ADXL CSV'}
        </div>
        <div className="drag-drop-subtext">Supports standard Klipper freq/PSD output format</div>
      </div>

      {error && (
        <div className="loader-error-box">
          ⚠️ {error}
        </div>
      )}

      {csvOverlays.length > 0 && (
        <div className="loaded-overlays-section">
          <div className="loaded-overlays-header">
            Loaded Overlays ({csvOverlays.length})
          </div>
          <div className="loaded-overlays-list">
            {csvOverlays.map((overlay, idx) => {
              const visible = overlay.visible !== false;
              const opacity = overlay.opacity ?? 0.8;
              const accentColors = ['#ff9900', '#ff44aa', '#44ffcc', '#bb44ff', '#ffff44', '#44aaff'];
              const color = accentColors[idx % accentColors.length];

              return (
                <div key={overlay.id} className="overlay-item">
                  <div className="overlay-info">
                    <span
                      className="color-indicator"
                      style={{ backgroundColor: color }}
                    />
                    <FileCsv size={16} className="file-icon" />
                    <span className="file-name" title={overlay.label}>
                      {overlay.label}
                    </span>
                    <span className="axis-badge">{overlay.axis.toUpperCase()}</span>
                  </div>

                  <div className="overlay-controls">
                    <div className="opacity-slider-group">
                      <span className="control-label">Opacity</span>
                      <input
                        type="range"
                        min="0.1"
                        max="1.0"
                        step="0.05"
                        value={opacity}
                        onChange={(e) => onUpdateOpacity(overlay.id, parseFloat(e.target.value))}
                        className="opacity-slider"
                      />
                      <span className="opacity-val">{Math.round(opacity * 100)}%</span>
                    </div>

                    <button
                      onClick={() => onToggleVisibility(overlay.id)}
                      className={`btn-visibility ${visible ? 'active' : ''}`}
                      title={visible ? 'Hide overlay' : 'Show overlay'}
                    >
                      {visible ? <Eye size={16} /> : <EyeSlash size={16} />}
                    </button>

                    <button
                      onClick={() => onRemoveOverlay(overlay.id)}
                      className="btn-delete"
                      title="Remove overlay"
                    >
                      <Trash size={16} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
