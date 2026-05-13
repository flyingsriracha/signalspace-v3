/**
 * Multi-file Signal Comparison — Component 19 (Report Generation & Data Export)
 *
 * Overlay signals from multiple MDF4 recordings with configurable time offsets.
 * Compute statistical comparison between signal pairs.
 *
 * Requirements: 19.5
 */

import type { SignalData, ComparisonFile, SignalComparisonResult } from './types';

/**
 * Merge signals from multiple files with time offsets applied.
 *
 * Each file's signals have the corresponding timeOffset added to their
 * timestamps. Signal names are prefixed with the source filename to
 * avoid collisions (e.g., "file1.mf4:EngineSpeed").
 *
 * Returns a new array of SignalData with adjusted timestamps.
 */
export function alignSignals(
  files: ComparisonFile[],
  timeOffsets: number[],
): SignalData[] {
  if (files.length !== timeOffsets.length) {
    throw new RangeError(
      `files.length (${files.length}) must equal timeOffsets.length (${timeOffsets.length})`
    );
  }

  const result: SignalData[] = [];

  for (let fi = 0; fi < files.length; fi++) {
    const file = files[fi];
    const offset = timeOffsets[fi];

    for (const signal of file.signals) {
      const adjustedTimestamps = new Float64Array(signal.timestamps.length);
      for (let i = 0; i < signal.timestamps.length; i++) {
        adjustedTimestamps[i] = signal.timestamps[i] + offset;
      }

      result.push({
        name: `${file.filename}:${signal.name}`,
        unit: signal.unit,
        timestamps: adjustedTimestamps,
        values: new Float32Array(signal.values),
      });
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Statistics helpers
// ---------------------------------------------------------------------------

function computeMin(values: Float32Array): number {
  if (values.length === 0) return NaN;
  let min = values[0];
  for (let i = 1; i < values.length; i++) {
    if (values[i] < min) min = values[i];
  }
  return min;
}

function computeMax(values: Float32Array): number {
  if (values.length === 0) return NaN;
  let max = values[0];
  for (let i = 1; i < values.length; i++) {
    if (values[i] > max) max = values[i];
  }
  return max;
}

function computeMean(values: Float32Array): number {
  if (values.length === 0) return NaN;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
  }
  return sum / values.length;
}

function computeStddev(values: Float32Array, mean: number): number {
  if (values.length < 2) return 0;
  let sumSq = 0;
  for (let i = 0; i < values.length; i++) {
    const diff = values[i] - mean;
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq / values.length);
}

/**
 * Compute Pearson correlation coefficient between two equal-length arrays.
 * Returns NaN if either array has zero variance or arrays are empty.
 */
function computeCorrelation(
  a: Float32Array,
  b: Float32Array,
  meanA: number,
  meanB: number,
): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return NaN;

  let sumAB = 0;
  let sumA2 = 0;
  let sumB2 = 0;

  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    sumAB += da * db;
    sumA2 += da * da;
    sumB2 += db * db;
  }

  const denom = Math.sqrt(sumA2 * sumB2);
  if (denom === 0) return NaN;
  return sumAB / denom;
}

/**
 * Compare two signals and compute statistics.
 *
 * Computes min, max, mean, stddev for each signal, and Pearson correlation
 * between them. Correlation is computed over the shorter of the two arrays.
 */
export function compareSignals(
  a: SignalData,
  b: SignalData,
): SignalComparisonResult {
  const meanA = computeMean(a.values);
  const meanB = computeMean(b.values);

  return {
    signalA: a.name,
    signalB: b.name,
    minA: computeMin(a.values),
    maxA: computeMax(a.values),
    meanA,
    stddevA: computeStddev(a.values, meanA),
    minB: computeMin(b.values),
    maxB: computeMax(b.values),
    meanB,
    stddevB: computeStddev(b.values, meanB),
    correlation: computeCorrelation(a.values, b.values, meanA, meanB),
  };
}
