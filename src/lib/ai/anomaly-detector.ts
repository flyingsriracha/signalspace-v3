/**
 * Anomaly Detector — Component 17 (AI Copilot)
 *
 * Local signal analysis algorithms for detecting anomalies in time-series
 * data. No AI/network calls needed — all detection runs in-browser.
 *
 * Requirements: 24.3
 */

import type { SignalData } from '../export/types';
import type { AnomalyReport } from './types';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Tunable thresholds for each anomaly detection algorithm. */
export interface AnomalyDetectorConfig {
  /** Spike: value deviates > N stddev from rolling mean (default 3). */
  readonly spikeThresholdStddev: number;
  /** Dropout: value drops to 0 or NaN for > M seconds (default 0.5). */
  readonly dropoutMinDuration: number;
  /** Drift: signal mean shifts > P% between first and second half (default 20). */
  readonly driftThresholdPercent: number;
  /** Flatline: value unchanged for > D seconds (default 2). */
  readonly flatlineMinDuration: number;
  /** Out of range: lower bound (optional). */
  readonly outOfRangeMin?: number;
  /** Out of range: upper bound (optional). */
  readonly outOfRangeMax?: number;
}

const DEFAULT_CONFIG: AnomalyDetectorConfig = {
  spikeThresholdStddev: 3,
  dropoutMinDuration: 0.5,
  driftThresholdPercent: 20,
  flatlineMinDuration: 2,
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Analyze signal data and return detected anomalies.
 * All algorithms run locally — no network calls.
 */
export function detectAnomalies(
  signalData: SignalData,
  config?: Partial<AnomalyDetectorConfig>,
): AnomalyReport[] {
  const cfg: AnomalyDetectorConfig = { ...DEFAULT_CONFIG, ...config };
  const { timestamps, values, name } = signalData;

  if (timestamps.length === 0 || values.length === 0) {
    return [];
  }

  const reports: AnomalyReport[] = [];

  reports.push(...detectSpikes(name, timestamps, values, cfg));
  reports.push(...detectDropouts(name, timestamps, values, cfg));
  reports.push(...detectDrift(name, timestamps, values, cfg));
  reports.push(...detectFlatlines(name, timestamps, values, cfg));
  reports.push(...detectOutOfRange(name, timestamps, values, cfg));

  return reports;
}

// ---------------------------------------------------------------------------
// Detection Algorithms (internal)
// ---------------------------------------------------------------------------

/** Spike: value deviates > N stddev from the global mean. */
function detectSpikes(
  signalName: string,
  timestamps: Float64Array,
  values: Float32Array,
  cfg: AnomalyDetectorConfig,
): AnomalyReport[] {
  const len = values.length;
  if (len < 2) return [];

  const { mean, stddev } = computeStats(values);
  if (stddev === 0) return [];

  const threshold = cfg.spikeThresholdStddev * stddev;
  const reports: AnomalyReport[] = [];

  for (let i = 0; i < len; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (Math.abs(v - mean) > threshold) {
      reports.push({
        signalName,
        type: 'spike',
        startTime: timestamps[i],
        endTime: timestamps[i],
        description: `Value ${v.toFixed(3)} deviates ${((Math.abs(v - mean)) / stddev).toFixed(1)} stddev from mean ${mean.toFixed(3)}`,
      });
    }
  }

  return reports;
}

/** Dropout: value is 0 or NaN for > M seconds. */
function detectDropouts(
  signalName: string,
  timestamps: Float64Array,
  values: Float32Array,
  cfg: AnomalyDetectorConfig,
): AnomalyReport[] {
  const len = values.length;
  if (len < 2) return [];

  const reports: AnomalyReport[] = [];
  let dropStart = -1;

  for (let i = 0; i < len; i++) {
    const isDropout = !Number.isFinite(values[i]) || values[i] === 0;

    if (isDropout && dropStart === -1) {
      dropStart = i;
    } else if (!isDropout && dropStart !== -1) {
      const duration = timestamps[i - 1] - timestamps[dropStart];
      if (duration >= cfg.dropoutMinDuration) {
        reports.push({
          signalName,
          type: 'dropout',
          startTime: timestamps[dropStart],
          endTime: timestamps[i - 1],
          description: `Signal dropped out for ${duration.toFixed(3)}s`,
        });
      }
      dropStart = -1;
    }
  }

  // Handle trailing dropout
  if (dropStart !== -1) {
    const duration = timestamps[len - 1] - timestamps[dropStart];
    if (duration >= cfg.dropoutMinDuration) {
      reports.push({
        signalName,
        type: 'dropout',
        startTime: timestamps[dropStart],
        endTime: timestamps[len - 1],
        description: `Signal dropped out for ${duration.toFixed(3)}s`,
      });
    }
  }

  return reports;
}

/** Drift: signal mean shifts > P% between first and second half. */
function detectDrift(
  signalName: string,
  timestamps: Float64Array,
  values: Float32Array,
  cfg: AnomalyDetectorConfig,
): AnomalyReport[] {
  const len = values.length;
  if (len < 4) return [];

  const mid = Math.floor(len / 2);
  const firstHalf = values.subarray(0, mid);
  const secondHalf = values.subarray(mid);

  const meanFirst = computeStats(firstHalf).mean;
  const meanSecond = computeStats(secondHalf).mean;

  // Avoid division by zero — use absolute difference if mean is near zero
  const baseMean = Math.abs(meanFirst);
  const shift = Math.abs(meanSecond - meanFirst);

  let driftPercent: number;
  if (baseMean < 1e-9) {
    // If first half mean is ~0, check if second half is significantly non-zero
    if (shift < 1e-9) return [];
    driftPercent = 100; // Any shift from zero is 100%+
  } else {
    driftPercent = (shift / baseMean) * 100;
  }

  if (driftPercent >= cfg.driftThresholdPercent) {
    return [
      {
        signalName,
        type: 'drift',
        startTime: timestamps[0],
        endTime: timestamps[len - 1],
        description: `Mean shifted ${driftPercent.toFixed(1)}% from ${meanFirst.toFixed(3)} to ${meanSecond.toFixed(3)}`,
      },
    ];
  }

  return [];
}

/** Flatline: value unchanged for > D seconds. */
function detectFlatlines(
  signalName: string,
  timestamps: Float64Array,
  values: Float32Array,
  cfg: AnomalyDetectorConfig,
): AnomalyReport[] {
  const len = values.length;
  if (len < 2) return [];

  const reports: AnomalyReport[] = [];
  let runStart = 0;

  for (let i = 1; i < len; i++) {
    if (values[i] !== values[runStart] || !Number.isFinite(values[i])) {
      const duration = timestamps[i - 1] - timestamps[runStart];
      if (duration >= cfg.flatlineMinDuration) {
        reports.push({
          signalName,
          type: 'flatline',
          startTime: timestamps[runStart],
          endTime: timestamps[i - 1],
          description: `Value stuck at ${values[runStart].toFixed(3)} for ${duration.toFixed(3)}s`,
        });
      }
      runStart = i;
    }
  }

  // Handle trailing flatline
  const duration = timestamps[len - 1] - timestamps[runStart];
  if (duration >= cfg.flatlineMinDuration && Number.isFinite(values[runStart])) {
    reports.push({
      signalName,
      type: 'flatline',
      startTime: timestamps[runStart],
      endTime: timestamps[len - 1],
      description: `Value stuck at ${values[runStart].toFixed(3)} for ${duration.toFixed(3)}s`,
    });
  }

  return reports;
}

/** Out of range: value outside [min, max] bounds if configured. */
function detectOutOfRange(
  signalName: string,
  timestamps: Float64Array,
  values: Float32Array,
  cfg: AnomalyDetectorConfig,
): AnomalyReport[] {
  if (cfg.outOfRangeMin === undefined && cfg.outOfRangeMax === undefined) {
    return [];
  }

  const reports: AnomalyReport[] = [];

  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;

    const belowMin = cfg.outOfRangeMin !== undefined && v < cfg.outOfRangeMin;
    const aboveMax = cfg.outOfRangeMax !== undefined && v > cfg.outOfRangeMax;

    if (belowMin || aboveMax) {
      const bound = belowMin
        ? `below min ${cfg.outOfRangeMin}`
        : `above max ${cfg.outOfRangeMax}`;
      reports.push({
        signalName,
        type: 'out_of_range',
        startTime: timestamps[i],
        endTime: timestamps[i],
        description: `Value ${v.toFixed(3)} is ${bound}`,
      });
    }
  }

  return reports;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function computeStats(values: Float32Array): { mean: number; stddev: number } {
  let sum = 0;
  let count = 0;

  for (let i = 0; i < values.length; i++) {
    if (Number.isFinite(values[i])) {
      sum += values[i];
      count++;
    }
  }

  if (count === 0) return { mean: 0, stddev: 0 };

  const mean = sum / count;

  let sumSqDiff = 0;
  for (let i = 0; i < values.length; i++) {
    if (Number.isFinite(values[i])) {
      const diff = values[i] - mean;
      sumSqDiff += diff * diff;
    }
  }

  const stddev = Math.sqrt(sumSqDiff / count);
  return { mean, stddev };
}
