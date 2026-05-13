/**
 * Bus Statistics Collector — Component 13
 *
 * Computes per-channel bus load %, frame rate, error count,
 * tx/rx split, and total frame counts.
 *
 * Invariants:
 *   - totalFrames === txFrames + rxFrames  (always)
 *   - busLoadPercent in [0, 100]           (clamped)
 *   - frameRate >= 0
 *
 * Requirements: 2.8
 */

import type { TimestampedFrame, BusError } from '@/types/frames';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface BusStatistics {
  channel: number;
  totalFrames: number;
  txFrames: number;
  rxFrames: number;
  errorCount: number;
  busLoadPercent: number; // [0, 100]
  frameRate: number;      // frames per second
}

export interface ChannelStatistics {
  channels: Map<number, BusStatistics>;
}

// ---------------------------------------------------------------------------
// Internal per-channel accumulator
// ---------------------------------------------------------------------------

interface ChannelAccumulator {
  totalFrames: number;
  txFrames: number;
  rxFrames: number;
  errorCount: number;
  /** Timestamps (ms) of frames received in the sliding window. */
  frameTimestamps: number[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Sliding window duration in milliseconds for frame-rate computation. */
const RATE_WINDOW_MS = 1_000;

/**
 * Default configured baud rate (bits/s) used for bus-load estimation.
 * A standard CAN frame at 500 kbit/s with 8 data bytes ≈ 111 bits on the wire.
 * Bus load = (frames/s × bitsPerFrame) / baudRate × 100.
 */
const DEFAULT_BAUD_RATE = 500_000;

/** Approximate average bits-on-wire per CAN frame (worst-case standard 8-byte). */
const DEFAULT_BITS_PER_FRAME = 111;

// ---------------------------------------------------------------------------
// Collector
// ---------------------------------------------------------------------------

export class BusStatisticsCollector {
  private accumulators = new Map<number, ChannelAccumulator>();
  private baudRate: number;
  private bitsPerFrame: number;

  constructor(options?: { baudRate?: number; bitsPerFrame?: number }) {
    this.baudRate = options?.baudRate ?? DEFAULT_BAUD_RATE;
    this.bitsPerFrame = options?.bitsPerFrame ?? DEFAULT_BITS_PER_FRAME;
  }

  // -----------------------------------------------------------------------
  // Mutation
  // -----------------------------------------------------------------------

  /** Record a received or transmitted frame. */
  recordFrame(frame: TimestampedFrame): void {
    const acc = this.getOrCreate(frame.channel);

    if (frame.direction === 'tx') {
      acc.txFrames += 1;
    } else {
      acc.rxFrames += 1;
    }
    acc.totalFrames = acc.txFrames + acc.rxFrames; // enforce invariant

    acc.frameTimestamps.push(frame.timestamp);
  }

  /** Record a bus error on a channel. */
  recordError(error: BusError): void {
    const acc = this.getOrCreate(error.channel);
    acc.errorCount += 1;
  }

  /** Clear all counters, or a specific channel. */
  reset(channel?: number): void {
    if (channel !== undefined) {
      this.accumulators.delete(channel);
    } else {
      this.accumulators.clear();
    }
  }

  // -----------------------------------------------------------------------
  // Queries
  // -----------------------------------------------------------------------

  /** Return statistics for all known channels. */
  getStatistics(): Map<number, BusStatistics> {
    const result = new Map<number, BusStatistics>();
    for (const [ch] of this.accumulators) {
      result.set(ch, this.getChannelStatistics(ch));
    }
    return result;
  }

  /** Return statistics for a specific channel. */
  getChannelStatistics(channel: number): BusStatistics {
    const acc = this.accumulators.get(channel);
    if (!acc) {
      return {
        channel,
        totalFrames: 0,
        txFrames: 0,
        rxFrames: 0,
        errorCount: 0,
        busLoadPercent: 0,
        frameRate: 0,
      };
    }

    const frameRate = this.computeFrameRate(acc);
    const busLoadPercent = this.computeBusLoad(frameRate);

    return {
      channel,
      totalFrames: acc.totalFrames,
      txFrames: acc.txFrames,
      rxFrames: acc.rxFrames,
      errorCount: acc.errorCount,
      busLoadPercent,
      frameRate,
    };
  }

  // -----------------------------------------------------------------------
  // Internals
  // -----------------------------------------------------------------------

  private getOrCreate(channel: number): ChannelAccumulator {
    let acc = this.accumulators.get(channel);
    if (!acc) {
      acc = {
        totalFrames: 0,
        txFrames: 0,
        rxFrames: 0,
        errorCount: 0,
        frameTimestamps: [],
      };
      this.accumulators.set(channel, acc);
    }
    return acc;
  }

  /**
   * Compute frame rate from the sliding window of timestamps.
   * Prunes timestamps older than RATE_WINDOW_MS from the most recent.
   */
  private computeFrameRate(acc: ChannelAccumulator): number {
    if (acc.frameTimestamps.length === 0) return 0;

    const now = acc.frameTimestamps[acc.frameTimestamps.length - 1];
    const cutoff = now - RATE_WINDOW_MS;

    // Prune old timestamps
    const startIdx = acc.frameTimestamps.findIndex((t) => t > cutoff);
    if (startIdx > 0) {
      acc.frameTimestamps = acc.frameTimestamps.slice(startIdx);
    } else if (startIdx === -1) {
      // All timestamps are at or before cutoff — keep only the last one
      acc.frameTimestamps = [now];
    }

    const windowCount = acc.frameTimestamps.length;
    const windowSpan = now - acc.frameTimestamps[0];

    // If all frames have the same timestamp or span is non-positive
    // (e.g. out-of-order timestamps), rate = count per second
    if (windowSpan <= 0) {
      return windowCount;
    }

    return (windowCount / windowSpan) * 1_000;
  }

  /**
   * Compute bus load percentage from frame rate and configured baud rate.
   * Clamped to [0, 100].
   */
  private computeBusLoad(frameRate: number): number {
    if (this.baudRate <= 0) return 0;
    const load = (frameRate * this.bitsPerFrame) / this.baudRate * 100;
    return Math.min(100, Math.max(0, load));
  }
}
