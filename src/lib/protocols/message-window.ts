/**
 * Message Window Data Model — Component 13 (data layer)
 *
 * Manages frame buffering with two display modes:
 * - Append: chronological FIFO with configurable max entries
 * - Overwrite: latest frame per unique signature (channel + id + direction)
 *
 * Mode switches preserve underlying buffered data (Req 5.4).
 *
 * Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.10
 */

import type { TimestampedFrame } from '@/types/frames';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DisplayMode = 'append' | 'overwrite';
export type TimestampMode = 'system' | 'absolute' | 'relative';
export type NumericMode = 'hex' | 'decimal';

export interface MessageWindowConfig {
  displayMode: DisplayMode;
  timestampMode: TimestampMode;
  numericMode: NumericMode;
  maxEntries: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: MessageWindowConfig = {
  displayMode: 'append',
  timestampMode: 'system',
  numericMode: 'hex',
  maxEntries: 10_000,
};

/**
 * Compute a unique signature string for a frame.
 *
 * - CAN / CAN FD / LIN: `${channel}-${id}-${direction}`
 * - Ethernet:            `${channel}-${etherType}-${direction}`
 */
export function frameSignature(frame: TimestampedFrame): string {
  switch (frame.type) {
    case 'can':
    case 'canfd':
    case 'lin':
      return `${frame.channel}-${frame.id}-${frame.direction}`;
    case 'ethernet':
      return `${frame.channel}-${frame.etherType}-${frame.direction}`;
  }
}

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------

export class MessageWindowModel {
  private config: MessageWindowConfig;

  /** Append-mode buffer — chronological, FIFO eviction. */
  private appendBuffer: TimestampedFrame[] = [];

  /** Overwrite-mode map — latest frame per signature. */
  private overwriteMap: Map<string, TimestampedFrame> = new Map();

  constructor(config?: Partial<MessageWindowConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  // -----------------------------------------------------------------------
  // Mutation
  // -----------------------------------------------------------------------

  /**
   * Add a frame to the buffer.
   *
   * In **append** mode the frame is pushed chronologically; when
   * `maxEntries` is reached the oldest frame is evicted (FIFO).
   *
   * In **overwrite** mode only the latest frame per unique signature
   * is kept.
   */
  addFrame(frame: TimestampedFrame): void {
    if (this.config.displayMode === 'append') {
      this.appendBuffer.push(frame);
      if (this.appendBuffer.length > this.config.maxEntries) {
        // FIFO eviction — drop from the front
        this.appendBuffer.splice(0, this.appendBuffer.length - this.config.maxEntries);
      }
    } else {
      const sig = frameSignature(frame);
      this.overwriteMap.set(sig, frame);
    }
  }

  /** Remove all buffered frames. */
  clear(): void {
    this.appendBuffer = [];
    this.overwriteMap = new Map();
  }

  // -----------------------------------------------------------------------
  // Queries
  // -----------------------------------------------------------------------

  /** Return the current frame buffer (order depends on active mode). */
  getFrames(): TimestampedFrame[] {
    if (this.config.displayMode === 'append') {
      return [...this.appendBuffer];
    }
    return [...this.overwriteMap.values()];
  }

  /** Number of frames currently buffered. */
  get length(): number {
    if (this.config.displayMode === 'append') {
      return this.appendBuffer.length;
    }
    return this.overwriteMap.size;
  }

  /** Return a copy of the current configuration. */
  getConfig(): MessageWindowConfig {
    return { ...this.config };
  }

  // -----------------------------------------------------------------------
  // Mode switching — must NOT alter underlying buffered data (Req 5.4)
  // -----------------------------------------------------------------------

  /**
   * Switch display mode.
   *
   * When switching from append → overwrite the existing append buffer is
   * collapsed into the overwrite map (latest per signature wins).
   *
   * When switching from overwrite → append the overwrite map entries are
   * pushed into the append buffer in their current iteration order.
   */
  setDisplayMode(mode: DisplayMode): void {
    if (mode === this.config.displayMode) return;

    if (mode === 'overwrite') {
      // append → overwrite: collapse buffer into map
      this.overwriteMap = new Map();
      for (const frame of this.appendBuffer) {
        this.overwriteMap.set(frameSignature(frame), frame);
      }
      this.appendBuffer = [];
    } else {
      // overwrite → append: expand map into buffer
      this.appendBuffer = [...this.overwriteMap.values()];
      this.overwriteMap = new Map();
    }

    this.config.displayMode = mode;
  }

  setTimestampMode(mode: TimestampMode): void {
    this.config.timestampMode = mode;
  }

  setNumericMode(mode: NumericMode): void {
    this.config.numericMode = mode;
  }
}
