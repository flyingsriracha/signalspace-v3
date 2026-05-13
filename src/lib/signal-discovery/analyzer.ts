/**
 * ByteHeatmapAnalyzer — Component 22 (Signal Discovery)
 *
 * Computes per-byte change frequency for each CAN ID over a time range.
 * Color intensity in the heatmap UI is proportional to changeFrequency (0–1).
 *
 * Requirement 29.1: byte-level change heatmap view showing which bytes change
 * over a user-selected time range, with color intensity proportional to
 * change frequency.
 */

import type { TimestampedFrame } from '@/types/frames';
import type { ByteHeatmapEntry, TimeRange } from './types';

/** Maximum CAN data bytes (standard CAN = 8). */
const CAN_DATA_BYTES = 8;

/**
 * Analyzes CAN frame streams to produce per-byte change frequency data
 * for rendering byte-level heatmaps in the Signal Discovery UI.
 */
export class ByteHeatmapAnalyzer {
  /**
   * Compute per-byte change frequency for a specific CAN ID.
   *
   * Groups frames by CAN ID, then for each byte position (0–7) counts
   * how many times the byte value changed between consecutive frames.
   * The changeFrequency is the ratio of changes to possible transitions
   * (frameCount - 1), clamped to [0, 1].
   *
   * @param frames - Array of timestamped CAN/CAN FD frames (non-CAN frames are ignored)
   * @param canId  - The CAN ID to analyze
   * @param timeRange - Optional time range filter (inclusive bounds)
   * @returns Array of 8 ByteHeatmapEntry objects, one per byte position
   */
  analyze(
    frames: TimestampedFrame[],
    canId: number,
    timeRange?: TimeRange,
  ): ByteHeatmapEntry[] {
    const filtered = this.filterFrames(frames, canId, timeRange);
    return this.computeHeatmap(filtered, canId);
  }

  /**
   * Analyze all CAN IDs present in the frame set.
   *
   * @returns Map of CAN ID → array of 8 ByteHeatmapEntry objects
   */
  analyzeAll(
    frames: TimestampedFrame[],
    timeRange?: TimeRange,
  ): Map<number, ByteHeatmapEntry[]> {
    const canFrames = this.filterCanFrames(frames, timeRange);
    const grouped = this.groupByCanId(canFrames);
    const result = new Map<number, ByteHeatmapEntry[]>();

    for (const [canId, idFrames] of grouped) {
      result.set(canId, this.computeHeatmap(idFrames, canId));
    }

    return result;
  }

  /**
   * Convenience wrapper: filter to a time range first, then analyze a single CAN ID.
   */
  analyzeTimeRange(
    frames: TimestampedFrame[],
    canId: number,
    startTime: number,
    endTime: number,
  ): ByteHeatmapEntry[] {
    return this.analyze(frames, canId, { start: startTime, end: endTime });
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private filterFrames(
    frames: TimestampedFrame[],
    canId: number,
    timeRange?: TimeRange,
  ): TimestampedFrame[] {
    return frames.filter((f) => {
      if (f.type !== 'can' && f.type !== 'canfd') return false;
      if (f.id !== canId) return false;
      if (timeRange) {
        if (f.timestamp < timeRange.start || f.timestamp > timeRange.end) return false;
      }
      return true;
    });
  }

  private filterCanFrames(
    frames: TimestampedFrame[],
    timeRange?: TimeRange,
  ): TimestampedFrame[] {
    return frames.filter((f) => {
      if (f.type !== 'can' && f.type !== 'canfd') return false;
      if (timeRange) {
        if (f.timestamp < timeRange.start || f.timestamp > timeRange.end) return false;
      }
      return true;
    });
  }

  private groupByCanId(
    frames: TimestampedFrame[],
  ): Map<number, TimestampedFrame[]> {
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

  private computeHeatmap(
    sortedFrames: TimestampedFrame[],
    canId: number,
  ): ByteHeatmapEntry[] {
    const entries: ByteHeatmapEntry[] = [];
    for (let byteIdx = 0; byteIdx < CAN_DATA_BYTES; byteIdx++) {
      entries.push(this.computeByteEntry(sortedFrames, canId, byteIdx));
    }
    return entries;
  }

  private computeByteEntry(
    frames: TimestampedFrame[],
    canId: number,
    byteIndex: number,
  ): ByteHeatmapEntry {
    if (frames.length === 0) {
      return { canId, byteIndex, changeCount: 0, changeFrequency: 0, uniqueValues: 0 };
    }

    const uniqueSet = new Set<number>();
    let changeCount = 0;

    const getByte = (f: TimestampedFrame): number => {
      if (f.type !== 'can' && f.type !== 'canfd') return 0;
      return byteIndex < f.data.length ? f.data[byteIndex] : 0;
    };

    let prevValue = getByte(frames[0]);
    uniqueSet.add(prevValue);

    for (let i = 1; i < frames.length; i++) {
      const currentValue = getByte(frames[i]);
      uniqueSet.add(currentValue);
      if (currentValue !== prevValue) {
        changeCount++;
      }
      prevValue = currentValue;
    }

    // changeFrequency: ratio of changes to possible transitions (N-1)
    const transitions = frames.length - 1;
    const changeFrequency = transitions > 0 ? changeCount / transitions : 0;

    return { canId, byteIndex, changeCount, changeFrequency, uniqueValues: uniqueSet.size };
  }
}
