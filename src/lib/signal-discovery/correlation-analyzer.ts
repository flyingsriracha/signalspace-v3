/**
 * CorrelationAnalyzer — Component 22 (Signal Discovery)
 *
 * Identifies CAN IDs and byte positions that changed significantly during
 * a user-marked time window compared to a baseline range. Supports
 * "what changed when I turned the steering wheel?" style queries.
 *
 * Requirement 29.5: correlation analysis to identify CAN IDs and signal
 * candidates whose values changed significantly during a marked window
 * compared to the surrounding baseline.
 */

import type { TimestampedFrame } from '@/types/frames';
import type { TimeRange } from './types';

/** Small constant to avoid division by zero when baseline frequency is 0. */
const EPSILON = 1e-6;

/** Maximum CAN data bytes (standard CAN = 8). */
const CAN_DATA_BYTES = 8;

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

/** Per-CAN-ID correlation result with byte-level change frequencies. */
export interface CorrelationResult {
  canId: number;
  significanceScore: number;
  eventChangeFreq: number[];
  baselineChangeFreq: number[];
}

/** Per-byte correlation result (design doc interface). */
export interface ByteCorrelation {
  canId: number;
  byteIndex: number;
  correlationScore: number;
}

// ---------------------------------------------------------------------------
// CorrelationAnalyzer
// ---------------------------------------------------------------------------

export class CorrelationAnalyzer {
  /**
   * Analyze all CAN IDs and return per-ID correlation results sorted by
   * significance score (highest first).
   *
   * Algorithm:
   * 1. Group frames by CAN ID
   * 2. For each CAN ID, compute byte-level change frequency in event vs baseline
   * 3. Significance score = max across bytes of per-byte significance
   * 4. Per-byte significance = (eventFreq - baselineFreq) / max(baselineFreq, ε)
   */
  analyze(
    frames: TimestampedFrame[],
    eventWindow: TimeRange,
    baselineWindow: TimeRange,
  ): CorrelationResult[] {
    const grouped = this.groupByCanId(frames);
    const results: CorrelationResult[] = [];

    for (const [canId, idFrames] of grouped) {
      const eventFreqs = this.computeChangeFrequencies(idFrames, eventWindow);
      const baselineFreqs = this.computeChangeFrequencies(idFrames, baselineWindow);

      let maxSignificance = 0;
      for (let i = 0; i < CAN_DATA_BYTES; i++) {
        const score = this.computeByteSignificance(eventFreqs[i], baselineFreqs[i]);
        if (score > maxSignificance) {
          maxSignificance = score;
        }
      }

      results.push({
        canId,
        significanceScore: maxSignificance,
        eventChangeFreq: eventFreqs,
        baselineChangeFreq: baselineFreqs,
      });
    }

    results.sort((a, b) => b.significanceScore - a.significanceScore);
    return results;
  }

  /**
   * Find per-byte correlated signals (design doc interface).
   * Returns flat array of per-byte results sorted by correlationScore descending.
   */
  findCorrelatedSignals(
    frames: TimestampedFrame[],
    markedRange: TimeRange,
    baselineRange: TimeRange,
  ): ByteCorrelation[] {
    const grouped = this.groupByCanId(frames);
    const results: ByteCorrelation[] = [];

    for (const [canId, idFrames] of grouped) {
      const eventFreqs = this.computeChangeFrequencies(idFrames, markedRange);
      const baselineFreqs = this.computeChangeFrequencies(idFrames, baselineRange);

      for (let byteIndex = 0; byteIndex < CAN_DATA_BYTES; byteIndex++) {
        const score = this.computeByteSignificance(eventFreqs[byteIndex], baselineFreqs[byteIndex]);
        if (score > 0) {
          results.push({ canId, byteIndex, correlationScore: score });
        }
      }
    }

    results.sort((a, b) => b.correlationScore - a.correlationScore);
    return results;
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  /**
   * Compute per-byte significance: how much more a byte changed in the event
   * window compared to the baseline.
   */
  private computeByteSignificance(eventFreq: number, baselineFreq: number): number {
    return (eventFreq - baselineFreq) / Math.max(baselineFreq, EPSILON);
  }

  /**
   * Compute per-byte change frequency (0–1) for frames within a time range.
   * Returns an array of 8 frequencies, one per byte position.
   */
  private computeChangeFrequencies(
    frames: TimestampedFrame[],
    timeRange: TimeRange,
  ): number[] {
    const filtered = frames.filter(
      (f) => f.timestamp >= timeRange.start && f.timestamp <= timeRange.end,
    );

    const freqs = new Array<number>(CAN_DATA_BYTES).fill(0);

    if (filtered.length < 2) {
      return freqs;
    }

    const transitions = filtered.length - 1;

    for (let byteIdx = 0; byteIdx < CAN_DATA_BYTES; byteIdx++) {
      let changeCount = 0;
      let prevValue = this.getByte(filtered[0], byteIdx);

      for (let i = 1; i < filtered.length; i++) {
        const currentValue = this.getByte(filtered[i], byteIdx);
        if (currentValue !== prevValue) {
          changeCount++;
        }
        prevValue = currentValue;
      }

      freqs[byteIdx] = changeCount / transitions;
    }

    return freqs;
  }

  /** Extract a byte value from a CAN/CAN FD frame, defaulting to 0 if out of range. */
  private getByte(frame: TimestampedFrame, byteIndex: number): number {
    if (frame.type !== 'can' && frame.type !== 'canfd') return 0;
    return byteIndex < frame.data.length ? frame.data[byteIndex] : 0;
  }

  /** Group CAN/CAN FD frames by their CAN ID. */
  private groupByCanId(frames: TimestampedFrame[]): Map<number, TimestampedFrame[]> {
    const map = new Map<number, TimestampedFrame[]>();
    for (const f of frames) {
      if (f.type !== 'can' && f.type !== 'canfd') continue;
      const id = f.id;
      let list = map.get(id);
      if (!list) {
        list = [];
        map.set(id, list);
      }
      list.push(f);
    }
    return map;
  }
}
