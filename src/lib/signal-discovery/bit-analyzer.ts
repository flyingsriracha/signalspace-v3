/**
 * BitAnalyzer — Component 22 (Signal Discovery)
 *
 * Drills down to individual bit change patterns within a byte.
 * Classifies each bit as toggle, increment, decrement, periodic,
 * random, or constant.
 *
 * Requirement 29.2: bit-level change detection view highlighting
 * individual bits that toggle, increment, decrement, or follow
 * periodic patterns within a byte.
 */

import type { TimestampedFrame } from '@/types/frames';
import type { BitPattern } from './types';

/** Number of bits in a byte. */
const BITS_PER_BYTE = 8;

/**
 * Minimum number of transitions required to classify a pattern
 * as anything other than constant. With fewer transitions the
 * statistical evidence is too weak.
 */
const MIN_TRANSITIONS_FOR_PATTERN = 2;

/**
 * Tolerance for periodicity detection. A bit's change intervals
 * are considered periodic when the coefficient of variation
 * (stddev / mean) of the inter-toggle gaps is below this threshold.
 */
const PERIODICITY_CV_THRESHOLD = 0.3;

/**
 * Minimum ratio of alternating transitions (0→1→0 or 1→0→1) to
 * total transitions for a bit to be classified as "toggle".
 */
const TOGGLE_RATIO_THRESHOLD = 0.8;

/**
 * Analyzes CAN frame streams to produce per-bit change pattern data
 * for a specific byte within a CAN message.
 */
export class BitAnalyzer {
  /**
   * Analyze bit-level patterns for a specific byte of a CAN ID.
   *
   * Filters frames to the given CAN ID, extracts the target byte,
   * then classifies each of the 8 bit positions.
   *
   * @param frames    - Array of timestamped frames (non-CAN frames are ignored)
   * @param canId     - The CAN ID to analyze
   * @param byteIndex - Byte position within the CAN data (0–7)
   * @returns Array of 8 BitPattern objects, one per bit position (LSB = index 0)
   */
  analyzeByte(
    frames: TimestampedFrame[],
    canId: number,
    byteIndex: number,
  ): BitPattern[] {
    const filtered = this.filterFrames(frames, canId);
    const byteValues = this.extractByteValues(filtered, byteIndex);
    return this.classifyAllBits(byteValues);
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private filterFrames(
    frames: TimestampedFrame[],
    canId: number,
  ): TimestampedFrame[] {
    return frames.filter(
      (f) => (f.type === 'can' || f.type === 'canfd') && f.id === canId,
    );
  }

  private extractByteValues(
    frames: TimestampedFrame[],
    byteIndex: number,
  ): number[] {
    return frames.map((f) => {
      if (f.type !== 'can' && f.type !== 'canfd') return 0;
      return byteIndex < f.data.length ? f.data[byteIndex] : 0;
    });
  }

  private classifyAllBits(byteValues: number[]): BitPattern[] {
    const patterns: BitPattern[] = [];
    for (let bit = 0; bit < BITS_PER_BYTE; bit++) {
      const bitValues = byteValues.map((v) => (v >> bit) & 1);
      patterns.push(this.classifyBit(bit, bitValues));
    }
    return patterns;
  }

  private classifyBit(bitIndex: number, values: number[]): BitPattern {
    const toggleCount = this.countToggles(values);

    if (toggleCount === 0) {
      return { bitIndex, toggleCount, pattern: 'constant' };
    }

    if (toggleCount < MIN_TRANSITIONS_FOR_PATTERN) {
      // Too few transitions to classify reliably — call it random
      return { bitIndex, toggleCount, pattern: 'random' };
    }

    // Check toggle pattern: bit alternates 0→1→0→1 or 1→0→1→0
    if (this.isToggle(values, toggleCount)) {
      return { bitIndex, toggleCount, pattern: 'toggle' };
    }

    // Check increment / decrement by looking at the run-length pattern
    const incrementScore = this.scoreIncrement(values);
    if (incrementScore > 0.7) {
      return { bitIndex, toggleCount, pattern: 'increment' };
    }

    const decrementScore = this.scoreDecrement(values);
    if (decrementScore > 0.7) {
      return { bitIndex, toggleCount, pattern: 'decrement' };
    }

    // Check periodicity: bit changes at regular intervals
    if (this.isPeriodic(values)) {
      return { bitIndex, toggleCount, pattern: 'periodic' };
    }

    return { bitIndex, toggleCount, pattern: 'random' };
  }

  /** Count the number of 0↔1 transitions in the bit sequence. */
  private countToggles(values: number[]): number {
    let count = 0;
    for (let i = 1; i < values.length; i++) {
      if (values[i] !== values[i - 1]) {
        count++;
      }
    }
    return count;
  }

  /**
   * A bit is a "toggle" if it alternates between 0 and 1 with high
   * regularity — nearly every transition flips the value back.
   */
  private isToggle(values: number[], toggleCount: number): boolean {
    if (values.length < 3) return false;

    // Count how many transitions are part of an alternating sequence
    let alternatingCount = 0;
    for (let i = 2; i < values.length; i++) {
      if (values[i] !== values[i - 1] && values[i - 1] !== values[i - 2]) {
        alternatingCount++;
      }
    }

    const ratio = toggleCount > 1 ? alternatingCount / (toggleCount - 1) : 0;
    return ratio >= TOGGLE_RATIO_THRESHOLD;
  }

  /**
   * Score how well the bit sequence matches an incrementing counter pattern.
   *
   * In a monotonically incrementing byte counter, each bit position has
   * a characteristic run-length pattern: bit 0 toggles every sample,
   * bit 1 toggles every 2 samples, bit N toggles every 2^N samples.
   *
   * We measure consistency of run lengths (consecutive same-value stretches).
   * A perfect counter bit has uniform run lengths.
   */
  private scoreIncrement(values: number[]): number {
    return this.scoreCounterPattern(values, 'increment');
  }

  private scoreDecrement(values: number[]): number {
    return this.scoreCounterPattern(values, 'decrement');
  }

  private scoreCounterPattern(
    values: number[],
    direction: 'increment' | 'decrement',
  ): number {
    const runs = this.computeRunLengths(values);
    if (runs.length < 3) return 0;

    // For a counter bit, interior run lengths should be very consistent
    // Exclude first and last runs since they may be partial.
    const interiorRuns = runs.length > 2 ? runs.slice(1, -1) : runs;
    if (interiorRuns.length < 2) return 0;

    const avgRun =
      interiorRuns.reduce((a, b) => a + b, 0) / interiorRuns.length;
    if (avgRun < 1) return 0;

    const variance =
      interiorRuns.reduce((sum, r) => sum + (r - avgRun) ** 2, 0) /
      interiorRuns.length;
    const stddev = Math.sqrt(variance);
    const cv = stddev / avgRun;

    // Low CV means consistent run lengths → counter-like
    // Also check that the run length is approximately a power of two
    const isPow2 = this.isApproxPowerOfTwo(avgRun);
    if (cv > 0.3 || !isPow2) return 0;

    // Verify direction: for an incrementing counter, the first complete
    // run of 0s should precede the first complete run of 1s (bit goes
    // 0...0, 1...1, 0...0 as the counter increments). For decrementing,
    // the first complete run of 1s precedes the first complete run of 0s.
    const firstTransitionIdx = values.findIndex(
      (v, i) => i > 0 && v !== values[i - 1],
    );
    if (firstTransitionIdx < 0) return 0;

    // The value BEFORE the first transition tells us the starting bit.
    // Increment: counter starts low, so bit starts at 0 → first run is 0s
    // Decrement: counter starts high, so bit starts at 1 → first run is 1s
    const startsWithZero = values[0] === 0;
    const matchesDirection =
      direction === 'increment' ? startsWithZero : !startsWithZero;

    if (!matchesDirection) return 0;

    if (cv < 0.2) return 0.9;
    return 0.75;
  }

  /** Check if a value is approximately a power of 2 (1, 2, 4, 8, 16, ...). */
  private isApproxPowerOfTwo(value: number): boolean {
    if (value < 0.5) return false;
    const log2 = Math.log2(value);
    const rounded = Math.round(log2);
    const reconstructed = Math.pow(2, rounded);
    // Tight tolerance: 15% — avoids false positives (e.g., 3 ≈ 2 or 5 ≈ 4)
    return Math.abs(value - reconstructed) / reconstructed < 0.15;
  }

  /** Compute run lengths: consecutive stretches of the same bit value. */
  private computeRunLengths(values: number[]): number[] {
    if (values.length === 0) return [];
    const runs: number[] = [];
    let currentRun = 1;
    for (let i = 1; i < values.length; i++) {
      if (values[i] === values[i - 1]) {
        currentRun++;
      } else {
        runs.push(currentRun);
        currentRun = 1;
      }
    }
    runs.push(currentRun);
    return runs;
  }

  /**
   * A bit is "periodic" if it changes at regular intervals.
   * We measure the gaps between transitions and check if they
   * have low variance (coefficient of variation < threshold).
   */
  private isPeriodic(values: number[]): boolean {
    const gaps = this.computeTransitionGaps(values);
    if (gaps.length < 2) return false;

    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    if (mean === 0) return false;

    const variance =
      gaps.reduce((sum, g) => sum + (g - mean) ** 2, 0) / gaps.length;
    const cv = Math.sqrt(variance) / mean;

    return cv < PERIODICITY_CV_THRESHOLD;
  }

  /** Compute the sample-index gaps between consecutive transitions. */
  private computeTransitionGaps(values: number[]): number[] {
    const gaps: number[] = [];
    let lastTransition = -1;
    for (let i = 1; i < values.length; i++) {
      if (values[i] !== values[i - 1]) {
        if (lastTransition >= 0) {
          gaps.push(i - lastTransition);
        }
        lastTransition = i;
      }
    }
    return gaps;
  }
}
