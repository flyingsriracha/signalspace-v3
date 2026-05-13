/**
 * Data Export Types — Component 19 (Report Generation & Data Export)
 *
 * Type definitions for exporting measurement data and visualization graphs.
 *
 * Requirements: 19.1, 19.4, 19.5
 */

// ---------------------------------------------------------------------------
// Export Format & Configuration
// ---------------------------------------------------------------------------

/** Supported export formats. */
export type ExportFormat = 'csv' | 'parquet' | 'mdf4' | 'png' | 'svg';

/** Configuration for a data export operation. */
export interface ExportConfig {
  format: ExportFormat;
  filename: string;
  signals: string[];
  timeRange?: { start: number; end: number };
  includeHeaders: boolean;
}

// ---------------------------------------------------------------------------
// Signal Data
// ---------------------------------------------------------------------------

/** A single signal's time-series data for export. */
export interface SignalData {
  name: string;
  unit: string;
  timestamps: Float64Array;
  values: Float32Array;
}

// ---------------------------------------------------------------------------
// Multi-file Signal Comparison (Req 19.5)
// ---------------------------------------------------------------------------

/** A file entry for multi-file signal comparison. */
export interface ComparisonFile {
  filename: string;
  signals: SignalData[];
}

/** Configuration for overlaying signals from multiple MDF4 recordings. */
export interface ComparisonConfig {
  files: ComparisonFile[];
  timeOffsets: number[];
}

// ---------------------------------------------------------------------------
// Signal Comparison Result
// ---------------------------------------------------------------------------

/** Statistical comparison result between two signals. */
export interface SignalComparisonResult {
  signalA: string;
  signalB: string;
  minA: number;
  maxA: number;
  meanA: number;
  stddevA: number;
  minB: number;
  maxB: number;
  meanB: number;
  stddevB: number;
  correlation: number;
}
