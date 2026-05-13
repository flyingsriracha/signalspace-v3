/**
 * SignalBoundaryDetector — Component 22 (Signal Discovery)
 *
 * Clustering-based signal boundary detection inspired by the ByCAN approach.
 * Analyzes byte-level and bit-level change patterns to suggest signal
 * boundaries (start bit, length) within a CAN message payload.
 *
 * Deterministic: re-running on the same data produces identical results.
 *
 * Requirement 29.3: signal boundary detection using clustering-based
 * boundary detection (inspired by ByCAN byte-level clustering and
 * template matching).
 */

import type { TimestampedFrame } from '@/types/frames';
import type { BitPattern, ByteHeatmapEntry, DiscoveredSignal, SignalType } from './types';
import { ByteHeatmapAnalyzer } from './analyzer';
import { BitAnalyzer } from './bit-analyzer';

/** Minimum byte change frequency to consider a byte "active". */
const ACTIVE_BYTE_THRESHOLD = 0.01;

/** Number of bits per byte. */
const BITS_PER_BYTE = 8;

/** Maximum CAN data bytes (standard CAN). */
const CAN_DATA_BYTES = 8;

/**
 * Bit-level info combining byte position and bit pattern for clustering.
 */
interface BitInfo {
  /** Absolute bit index within the 64-bit CAN payload (byte * 8 + bit). */
  absoluteBit: number;
  /** Byte index (0–7). */
  byteIndex: number;
  /** Bit index within the byte (0–7, LSB = 0). */
  bitIndex: number;
  /** Classified pattern from BitAnalyzer. */
  pattern: BitPattern;
  /** Whether this bit is active (non-constant). */
  active: boolean;
}

/**
 * A contiguous group of active bits that form a candidate signal.
 */
interface BitGroup {
  startBit: number;
  bitLength: number;
  bits: BitInfo[];
  dominantPattern: string;
}


/**
 * Analyzes CAN frame streams to detect signal boundaries using
 * clustering-based analysis of byte-level and bit-level change patterns.
 */
export class SignalBoundaryDetector {
  private readonly heatmapAnalyzer: ByteHeatmapAnalyzer;
  private readonly bitAnalyzer: BitAnalyzer;

  constructor() {
    this.heatmapAnalyzer = new ByteHeatmapAnalyzer();
    this.bitAnalyzer = new BitAnalyzer();
  }

  /**
   * Detect signal boundaries within a CAN message payload.
   *
   * Algorithm:
   * 1. Use ByteHeatmapAnalyzer to identify active bytes
   * 2. Use BitAnalyzer to get bit-level patterns for active bytes
   * 3. Group adjacent active bits with similar change patterns
   * 4. Create DiscoveredSignal for each detected group
   *
   * @param frames - Array of timestamped frames
   * @param canId  - The CAN ID to analyze
   * @returns Array of discovered signals with boundaries
   */
  detect(frames: TimestampedFrame[], canId: number): DiscoveredSignal[] {
    if (frames.length < 2) {
      return [];
    }

    // Step 1: Identify active bytes via heatmap analysis
    const heatmap = this.heatmapAnalyzer.analyze(frames, canId);
    const activeBytes = this.findActiveBytes(heatmap);

    if (activeBytes.length === 0) {
      return [];
    }

    // Step 2: Get bit-level patterns for all bytes (active + inactive)
    const allBitInfo = this.analyzeBitPatterns(frames, canId, heatmap);

    // Step 3: Group adjacent active bits with similar patterns
    const groups = this.clusterBits(allBitInfo);

    if (groups.length === 0) {
      return [];
    }

    // Step 4: Extract observed value ranges and build DiscoveredSignal[]
    return this.buildSignals(groups, frames, canId);
  }

  // ---------------------------------------------------------------------------
  // Step 1: Find active bytes
  // ---------------------------------------------------------------------------

  private findActiveBytes(heatmap: ByteHeatmapEntry[]): number[] {
    return heatmap
      .filter((entry) => entry.changeFrequency >= ACTIVE_BYTE_THRESHOLD)
      .map((entry) => entry.byteIndex);
  }

  // ---------------------------------------------------------------------------
  // Step 2: Analyze bit patterns for all bytes
  // ---------------------------------------------------------------------------

  private analyzeBitPatterns(
    frames: TimestampedFrame[],
    canId: number,
    heatmap: ByteHeatmapEntry[],
  ): BitInfo[] {
    const bits: BitInfo[] = [];

    for (let byteIdx = 0; byteIdx < CAN_DATA_BYTES; byteIdx++) {
      const byteActive = heatmap[byteIdx].changeFrequency >= ACTIVE_BYTE_THRESHOLD;
      const patterns = this.bitAnalyzer.analyzeByte(frames, canId, byteIdx);

      for (const pattern of patterns) {
        const absoluteBit = byteIdx * BITS_PER_BYTE + pattern.bitIndex;
        bits.push({
          absoluteBit,
          byteIndex: byteIdx,
          bitIndex: pattern.bitIndex,
          pattern,
          active: byteActive && pattern.pattern !== 'constant',
        });
      }
    }

    // Sort by absolute bit position for deterministic ordering
    bits.sort((a, b) => a.absoluteBit - b.absoluteBit);
    return bits;
  }

  // ---------------------------------------------------------------------------
  // Step 3: Cluster adjacent active bits with similar patterns
  // ---------------------------------------------------------------------------

  private clusterBits(allBits: BitInfo[]): BitGroup[] {
    const activeBits = allBits.filter((b) => b.active);

    if (activeBits.length === 0) {
      return [];
    }

    const groups: BitGroup[] = [];
    let currentGroup: BitInfo[] = [activeBits[0]];

    for (let i = 1; i < activeBits.length; i++) {
      const prev = activeBits[i - 1];
      const curr = activeBits[i];

      // Group bits that are adjacent and share similar patterns
      const adjacent = curr.absoluteBit === prev.absoluteBit + 1;
      const samePattern = this.patternsCompatible(
        prev.pattern.pattern,
        curr.pattern.pattern,
      );

      if (adjacent && samePattern) {
        currentGroup.push(curr);
      } else {
        groups.push(this.finalizeGroup(currentGroup));
        currentGroup = [curr];
      }
    }

    // Finalize last group
    groups.push(this.finalizeGroup(currentGroup));

    return groups;
  }

  /**
   * Determine if two bit patterns are compatible for grouping.
   * Compatible patterns can belong to the same signal.
   */
  private patternsCompatible(a: string, b: string): boolean {
    // Identical patterns are always compatible
    if (a === b) return true;

    // Toggle and increment/decrement are compatible (counter bits)
    const counterLike = new Set(['toggle', 'increment', 'decrement']);
    if (counterLike.has(a) && counterLike.has(b)) return true;

    // Random and periodic can coexist in continuous signals
    const continuousLike = new Set(['random', 'periodic']);
    if (continuousLike.has(a) && continuousLike.has(b)) return true;

    // Toggle is also compatible with periodic (fast-changing signals)
    if ((a === 'toggle' && b === 'periodic') || (a === 'periodic' && b === 'toggle')) {
      return true;
    }

    return false;
  }

  private finalizeGroup(bits: BitInfo[]): BitGroup {
    const startBit = bits[0].absoluteBit;
    const bitLength = bits.length;
    const dominantPattern = this.getDominantPattern(bits);

    return { startBit, bitLength, bits, dominantPattern };
  }

  /**
   * Find the most common pattern in a group of bits.
   * Deterministic: uses pattern name as tiebreaker.
   */
  private getDominantPattern(bits: BitInfo[]): string {
    const counts = new Map<string, number>();
    for (const bit of bits) {
      const p = bit.pattern.pattern;
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }

    let maxCount = 0;
    let dominant: string = bits[0].pattern.pattern;

    // Sort entries for deterministic tiebreaking
    const entries = [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [pattern, count] of entries) {
      if (count > maxCount) {
        maxCount = count;
        dominant = pattern;
      }
    }

    return dominant;
  }

  // ---------------------------------------------------------------------------
  // Step 4: Build DiscoveredSignal from groups
  // ---------------------------------------------------------------------------

  private buildSignals(
    groups: BitGroup[],
    frames: TimestampedFrame[],
    canId: number,
  ): DiscoveredSignal[] {
    const signals: DiscoveredSignal[] = [];

    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      const signalType = this.classifyGroupType(group);
      const { min, max } = this.extractObservedRange(
        frames,
        canId,
        group.startBit,
        group.bitLength,
      );
      const { factor, offset } = this.suggestConversion(min, max, group.bitLength);
      const confidence = this.computeConfidence(group, frames, canId);

      signals.push({
        id: `${canId.toString(16).toUpperCase()}_${group.startBit}_${group.bitLength}`,
        canId,
        name: `Signal_${canId.toString(16).toUpperCase()}_${group.startBit}`,
        startBit: group.startBit,
        bitLength: group.bitLength,
        byteOrder: 'little_endian',
        signalType,
        suggestedFactor: factor,
        suggestedOffset: offset,
        observedMin: min,
        observedMax: max,
        confidence,
        userEdited: false,
      });
    }

    return signals;
  }

  /**
   * Classify a bit group into a signal type based on dominant pattern.
   */
  private classifyGroupType(group: BitGroup): SignalType {
    switch (group.dominantPattern) {
      case 'increment':
      case 'decrement':
        return 'counter';
      case 'toggle':
        // Single-bit toggle → boolean; multi-bit toggle → counter
        return group.bitLength === 1 ? 'boolean' : 'counter';
      case 'constant':
        return 'constant';
      case 'periodic':
      case 'random':
      default:
        return 'continuous';
    }
  }

  /**
   * Extract the raw value from CAN frame data at a given bit position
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

  /**
   * Extract observed min/max raw values for a signal across all frames.
   */
  private extractObservedRange(
    frames: TimestampedFrame[],
    canId: number,
    startBit: number,
    bitLength: number,
  ): { min: number; max: number } {
    let min = Number.MAX_SAFE_INTEGER;
    let max = Number.MIN_SAFE_INTEGER;
    let found = false;

    for (const frame of frames) {
      if (frame.type !== 'can' && frame.type !== 'canfd') continue;
      if (frame.id !== canId) continue;

      const raw = this.extractRawValue(frame.data, startBit, bitLength);
      if (!found) {
        min = raw;
        max = raw;
        found = true;
      } else {
        if (raw < min) min = raw;
        if (raw > max) max = raw;
      }
    }

    if (!found) {
      return { min: 0, max: 0 };
    }

    return { min, max };
  }

  /**
   * Suggest factor and offset based on observed value range.
   * Default: factor=1, offset=0 (raw = engineering).
   */
  private suggestConversion(
    _min: number,
    _max: number,
    bitLength: number,
  ): { factor: number; offset: number } {
    // For small signals (boolean, state), keep factor=1, offset=0
    if (bitLength <= 2) {
      return { factor: 1, offset: 0 };
    }

    // Default: identity mapping
    return { factor: 1, offset: 0 };
  }

  /**
   * Compute detection confidence (0–1) based on:
   * - Number of frames analyzed (more data = higher confidence)
   * - Pattern consistency within the group
   * - Signal length (very long signals are less likely correct)
   */
  private computeConfidence(
    group: BitGroup,
    frames: TimestampedFrame[],
    canId: number,
  ): number {
    const canFrameCount = frames.filter(
      (f) => (f.type === 'can' || f.type === 'canfd') && f.id === canId,
    ).length;

    // Base confidence from frame count (more frames = more reliable)
    let confidence = Math.min(canFrameCount / 100, 1.0) * 0.4;

    // Pattern consistency bonus: how many bits share the dominant pattern
    const dominantCount = group.bits.filter(
      (b) => b.pattern.pattern === group.dominantPattern,
    ).length;
    const consistency = dominantCount / group.bits.length;
    confidence += consistency * 0.4;

    // Length penalty: very long signals (>16 bits) are less common
    if (group.bitLength <= 16) {
      confidence += 0.2;
    } else if (group.bitLength <= 32) {
      confidence += 0.1;
    }

    return Math.min(Math.max(confidence, 0), 1);
  }
}
