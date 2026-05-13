/**
 * SignalClassifier — Component 22 (Signal Discovery)
 *
 * Classifies discovered signals based on statistical analysis of value
 * distributions. Given a sequence of extracted signal values, determines
 * whether the signal is a counter, boolean/state, continuous, constant,
 * or checksum/CRC.
 *
 * Requirement 29.4: classify each discovered signal into one of the
 * following types based on statistical analysis of value distributions.
 */

import type { TimestampedFrame } from '@/types/frames';
import type { SignalType } from './types';

/** Minimum number of samples required for meaningful classification. */
const MIN_SAMPLES = 2;

/** Maximum unique values for a signal to be considered boolean/state. */
const BOOLEAN_MAX_UNIQUE = 2;

/** Maximum bit length for a signal to be considered boolean. */
const BOOLEAN_MAX_BITS = 2;

/** Number of bits per byte. */
const BITS_PER_BYTE = 8;

/**
 * Threshold for counter detection: fraction of consecutive pairs that
 * must be monotonically incrementing (allowing wraparound).
 */
const COUNTER_MONOTONIC_THRESHOLD = 0.85;

/**
 * Threshold for checksum detection: minimum correlation score (0–1)
 * between the signal values and a simple XOR/sum of other bytes.
 */
const CHECKSUM_CORRELATION_THRESHOLD = 0.8;

/**
 * Classifies discovered signals based on statistical analysis of value
 * distributions extracted from CAN frame streams.
 */
export class SignalClassifier {
  /**
   * Classify a signal from pre-extracted values.
   *
   * This is the core classification method matching the design interface.
   * It analyzes the statistical properties of the value sequence to
   * determine the signal type.
   *
   * @param values - Array of raw signal values extracted across frames
   * @param bitLength - Optional bit length hint for boolean detection
   * @returns The classified signal type
   */
  classify(values: number[], bitLength?: number): SignalType {
    if (values.length < MIN_SAMPLES) {
      return 'constant';
    }

    const unique = new Set(values);

    // Constant: all values identical
    if (unique.size === 1) {
      return 'constant';
    }

    // Boolean/state: exactly 2 unique values and short bit length
    if (
      unique.size <= BOOLEAN_MAX_UNIQUE &&
      (bitLength === undefined || bitLength <= BOOLEAN_MAX_BITS)
    ) {
      return 'boolean';
    }

    // Counter: monotonically incrementing with wraparound
    if (this.isCounter(values, bitLength)) {
      return 'counter';
    }

    // Default: continuous (smooth variation, many unique values)
    return 'continuous';
  }

  /**
   * Classify a signal by extracting values from frames at a given
   * bit position. Convenience method that combines extraction + classification.
   *
   * @param frames - Array of timestamped frames
   * @param canId - The CAN ID to filter on
   * @param startBit - Start bit position (little-endian)
   * @param bitLength - Signal bit length
   * @returns The classified signal type
   */
  classifyFromFrames(
    frames: TimestampedFrame[],
    canId: number,
    startBit: number,
    bitLength: number,
  ): SignalType {
    const values = this.extractValues(frames, canId, startBit, bitLength);

    if (values.length < MIN_SAMPLES) {
      return 'constant';
    }

    // Check constant and boolean first — these are unambiguous
    const unique = new Set(values);
    if (unique.size === 1) {
      return 'constant';
    }
    if (
      unique.size <= BOOLEAN_MAX_UNIQUE &&
      bitLength <= BOOLEAN_MAX_BITS
    ) {
      return 'boolean';
    }

    // Check checksum — requires access to full frame data
    const frameData = this.extractFrameData(frames, canId);
    if (this.isChecksum(values, frameData, startBit, bitLength)) {
      return 'checksum';
    }

    return this.classify(values, bitLength);
  }

  // ---------------------------------------------------------------------------
  // Value extraction
  // ---------------------------------------------------------------------------

  /**
   * Extract raw signal values from frames at a given bit position
   * using little-endian byte order.
   */
  private extractValues(
    frames: TimestampedFrame[],
    canId: number,
    startBit: number,
    bitLength: number,
  ): number[] {
    const values: number[] = [];

    for (const frame of frames) {
      if (frame.type !== 'can' && frame.type !== 'canfd') continue;
      if (frame.id !== canId) continue;

      values.push(this.extractRawValue(frame.data, startBit, bitLength));
    }

    return values;
  }

  /**
   * Extract full frame data arrays for checksum analysis.
   */
  private extractFrameData(
    frames: TimestampedFrame[],
    canId: number,
  ): Uint8Array[] {
    const data: Uint8Array[] = [];

    for (const frame of frames) {
      if (frame.type !== 'can' && frame.type !== 'canfd') continue;
      if (frame.id !== canId) continue;

      data.push(frame.data);
    }

    return data;
  }

  /**
   * Extract a raw value from CAN frame data at a given bit position
   * using little-endian byte order.
   */
  private extractRawValue(
    data: Uint8Array,
    startBit: number,
    bitLength: number,
  ): number {
    let value = 0;
    for (let i = 0; i < bitLength; i++) {
      const absoluteBit = startBit + i;
      const byteIdx = Math.floor(absoluteBit / BITS_PER_BYTE);
      const bitIdx = absoluteBit % BITS_PER_BYTE;

      if (byteIdx < data.length) {
        const bitValue = (data[byteIdx] >> bitIdx) & 1;
        value |= bitValue << i;
      }
    }
    return value;
  }

  // ---------------------------------------------------------------------------
  // Counter detection
  // ---------------------------------------------------------------------------

  /**
   * Determine if a value sequence represents a counter signal.
   *
   * A counter is monotonically incrementing (by 1) with allowed
   * wraparound when the value reaches the maximum for the bit width.
   * At least COUNTER_MONOTONIC_THRESHOLD of consecutive pairs must
   * satisfy the increment-or-wraparound condition.
   */
  private isCounter(values: number[], bitLength?: number): boolean {
    if (values.length < 3) {
      return false;
    }

    const maxValue = bitLength !== undefined ? (1 << bitLength) - 1 : Math.max(...values);
    let monotonicCount = 0;
    const totalPairs = values.length - 1;

    for (let i = 0; i < totalPairs; i++) {
      const curr = values[i];
      const next = values[i + 1];

      // Normal increment by 1
      if (next === curr + 1) {
        monotonicCount++;
      }
      // Wraparound: current is at max, next is 0
      else if (bitLength !== undefined && curr === maxValue && next === 0) {
        monotonicCount++;
      }
    }

    return monotonicCount / totalPairs >= COUNTER_MONOTONIC_THRESHOLD;
  }

  // ---------------------------------------------------------------------------
  // Checksum detection
  // ---------------------------------------------------------------------------

  /**
   * Determine if a signal is a checksum/CRC by checking correlation
   * with simple computed relationships over other bytes in the frame.
   *
   * Tests two common checksum algorithms:
   * 1. XOR of all other bytes in the frame
   * 2. Sum (mod 256) of all other bytes in the frame
   *
   * If the signal values match either computed checksum for a high
   * fraction of frames, it's classified as a checksum.
   */
  private isChecksum(
    values: number[],
    frameData: Uint8Array[],
    startBit: number,
    bitLength: number,
  ): boolean {
    // Checksum signals are typically byte-aligned and 8 bits
    if (bitLength !== 8 || startBit % 8 !== 0) {
      return false;
    }

    if (values.length < MIN_SAMPLES || frameData.length !== values.length) {
      return false;
    }

    const signalByteIndex = startBit / BITS_PER_BYTE;

    let xorMatches = 0;
    let sumMatches = 0;

    for (let i = 0; i < frameData.length; i++) {
      const data = frameData[i];
      let xorChecksum = 0;
      let sumChecksum = 0;

      for (let b = 0; b < data.length; b++) {
        if (b === signalByteIndex) continue;
        xorChecksum ^= data[b];
        sumChecksum = (sumChecksum + data[b]) & 0xff;
      }

      if (values[i] === xorChecksum) xorMatches++;
      if (values[i] === sumChecksum) sumMatches++;
    }

    const total = values.length;
    return (
      xorMatches / total >= CHECKSUM_CORRELATION_THRESHOLD ||
      sumMatches / total >= CHECKSUM_CORRELATION_THRESHOLD
    );
  }
}
