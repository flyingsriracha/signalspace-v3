/**
 * Replay Engine — Component 12 (Offline Replay)
 *
 * Loads MDF4 binary files, extracts timestamped CAN frames,
 * and replays them in real-time with play/pause/seek controls.
 *
 * Requirements: 12.1, 12.2
 */

import { MDF4Reader } from '@/lib/mdf4/reader';
import type { MDF4File } from '@/lib/mdf4/types';
import type { TimestampedFrame, CANFrame } from '@/types/frames';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Replay engine state machine states. */
export type ReplayState = 'idle' | 'playing' | 'paused' | 'stopped';

/** A frame with its absolute time offset (ms) from recording start. */
export interface ReplayFrame {
  /** Offset from recording start in milliseconds. */
  timeMs: number;
  /** The reconstructed timestamped frame. */
  frame: TimestampedFrame;
}

/** Callback invoked when the engine emits a frame during playback. */
export type FrameCallback = (frame: TimestampedFrame) => void;

/** Callback invoked on each progress tick during playback. */
export type ProgressCallback = (currentMs: number, durationMs: number) => void;

/** Configuration for replay engine behavior. */
export interface ReplayEngineConfig {
  /** Frames within this threshold (µs) are emitted synchronously as a burst. Default: 100. */
  burstThresholdUs: number;
}

const DEFAULT_CONFIG: ReplayEngineConfig = { burstThresholdUs: 100 };

// ---------------------------------------------------------------------------
// ReplayEngine
// ---------------------------------------------------------------------------

/**
 * ReplayEngine parses MDF4 recordings and replays frames at their
 * original timing using setTimeout for scheduling.
 * Includes drift correction, timestamp wrap detection, and burst emission.
 */
export class ReplayEngine {
  private reader = new MDF4Reader();
  private file: MDF4File | null = null;
  private replayFrames: ReplayFrame[] = [];
  private state: ReplayState = 'idle';
  private durationMs = 0;
  private config: ReplayEngineConfig;

  /** Current playback position in ms. */
  private currentTimeMs = 0;

  /** Wall-clock time (performance.now) when playback last resumed. */
  private playStartWall = 0;

  /** The currentTimeMs snapshot when playback last resumed. */
  private playStartOffset = 0;

  /** Frame-time (ms) of the first frame at play start, for drift calculation. */
  private playStartFrameTime = 0;

  /** Index of the next frame to emit. */
  private nextFrameIndex = 0;

  /** Active timer id (setTimeout). */
  private timerId: ReturnType<typeof setTimeout> | null = null;

  /** Registered frame callback. */
  private onFrame: FrameCallback | null = null;

  /** Registered progress callback. */
  private onProgress: ProgressCallback | null = null;

  /** Playback speed multiplier (default 1x, clamped to [0.1, 10.0]). */
  private playbackSpeed = 1;

  constructor(config?: Partial<ReplayEngineConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  /**
   * Load an MDF4 binary buffer, parse it, and extract replay frames.
   * Resets any existing playback state.
   */
  loadFile(buffer: ArrayBuffer): void {
    this.stop();
    this.file = this.reader.parse(buffer);
    this.replayFrames = this.extractFrames(this.file);
    this.durationMs =
      this.replayFrames.length > 0
        ? this.replayFrames[this.replayFrames.length - 1].timeMs
        : 0;
    this.currentTimeMs = 0;
    this.nextFrameIndex = 0;
    this.state = this.replayFrames.length > 0 ? 'paused' : 'idle';
  }

  /** Start or resume playback. */
  play(): void {
    if (this.replayFrames.length === 0) return;
    if (this.state === 'playing') return;
    if (this.state === 'idle') return;

    // From 'stopped', reset to beginning
    if (this.state === 'stopped') {
      this.currentTimeMs = 0;
      this.nextFrameIndex = 0;
    }

    this.state = 'playing';
    this.playStartWall = performance.now();
    this.playStartOffset = this.currentTimeMs;
    this.playStartFrameTime = this.currentTimeMs;
    this.scheduleNext();
  }

  /** Pause playback, preserving current position. */
  pause(): void {
    if (this.state !== 'playing') return;
    this.cancelTimer();
    this.currentTimeMs = this.computeCurrentTime();
    this.state = 'paused';
  }

  /** Seek to a specific time in the recording (ms). */
  seek(timeMs: number): void {
    if (this.state === 'idle') return;

    const clamped = Math.max(0, Math.min(timeMs, this.durationMs));
    this.currentTimeMs = clamped;
    this.nextFrameIndex = this.findFrameIndexAt(clamped);

    // If stopped, transition to paused so playback can resume
    if (this.state === 'stopped') {
      this.state = 'paused';
    }

    if (this.state === 'playing') {
      this.cancelTimer();
      this.playStartWall = performance.now();
      this.playStartOffset = clamped;
      this.playStartFrameTime = clamped;
      this.scheduleNext();
    }
  }

  /** Set playback speed multiplier. Clamped to [0.1, 10.0]. */
  setPlaybackSpeed(speed: number): void {
    const clamped = Math.max(0.1, Math.min(10.0, speed));
    if (this.state === 'playing') {
      this.currentTimeMs = this.computeCurrentTime();
      this.playStartWall = performance.now();
      this.playStartOffset = this.currentTimeMs;
      this.playStartFrameTime = this.currentTimeMs;
      this.cancelTimer();
    }
    this.playbackSpeed = clamped;
    if (this.state === 'playing') {
      this.scheduleNext();
    }
  }

  /** Get playback speed multiplier. */
  getPlaybackSpeed(): number {
    return this.playbackSpeed;
  }

  /** Get current playback position in ms. */
  getProgress(): { currentMs: number; durationMs: number } {
    const currentMs =
      this.state === 'playing' ? this.computeCurrentTime() : this.currentTimeMs;
    return { currentMs, durationMs: this.durationMs };
  }

  /** Get total recording duration in ms. */
  getDuration(): number {
    return this.durationMs;
  }

  /** Get current engine state. */
  getState(): ReplayState {
    return this.state;
  }

  /** Get all extracted replay frames (for populating Message Window). */
  getFrames(): ReplayFrame[] {
    return this.replayFrames;
  }

  /** Get the parsed MDF4 file structure. */
  getFile(): MDF4File | null {
    return this.file;
  }

  /** Register a callback for frame emission during playback. */
  setFrameCallback(cb: FrameCallback | null): void {
    this.onFrame = cb;
  }

  /** Register a callback for progress updates during playback. */
  setProgressCallback(cb: ProgressCallback | null): void {
    this.onProgress = cb;
  }

  /** Full stop — reset to idle. */
  stop(): void {
    this.cancelTimer();
    this.state = 'idle';
    this.currentTimeMs = 0;
    this.nextFrameIndex = 0;
    this.file = null;
    this.replayFrames = [];
    this.durationMs = 0;
  }

  /** Clean up resources. */
  dispose(): void {
    this.stop();
    this.onFrame = null;
    this.onProgress = null;
  }

  // -----------------------------------------------------------------------
  // Frame extraction from MDF4
  // -----------------------------------------------------------------------

  /**
   * Extract timestamped CAN frames from a parsed MDF4 file.
   * Looks for channel groups with timestamp + id + dlc + data channels
   * (matching the recording store's CAN channel layout).
   */
  private extractFrames(file: MDF4File): ReplayFrame[] {
    const frames: ReplayFrame[] = [];
    let sequenceNumber = 0;

    for (let dgIdx = 0; dgIdx < file.dataGroups.length; dgIdx++) {
      const dg = file.dataGroups[dgIdx];

      for (const cg of dg.channelGroups) {
        const hasTimestamp = cg.channels.some((ch) => ch.name === 'timestamp');
        const hasId = cg.channels.some((ch) => ch.name === 'id');
        const hasDlc = cg.channels.some((ch) => ch.name === 'dlc');
        const hasData = cg.channels.some((ch) => ch.name === 'data');

        if (!hasTimestamp || !hasId || !hasDlc || !hasData) continue;

        const cycleCount = Number(cg.cycleCount);
        if (cycleCount === 0) continue;

        let timestamps: Float64Array;
        let ids: Float64Array;
        let dlcs: Float64Array;
        let rawData: Uint8Array;

        try {
          timestamps = this.reader.getTimestamps(file, dgIdx);
          ids = this.reader.getChannelData(file, dgIdx, 'id') as Float64Array;
          dlcs = this.reader.getChannelData(file, dgIdx, 'dlc') as Float64Array;
          rawData = this.reader.getChannelData(file, dgIdx, 'data') as Uint8Array;
        } catch {
          continue;
        }

        const baseTimestamp = timestamps.length > 0 ? timestamps[0] : 0;
        const dataByteLen = 8; // CAN classic: 8 bytes per frame

        // Track cumulative time with wrap detection
        let cumulativeTimeS = 0;

        for (let i = 0; i < cycleCount; i++) {
          let timeMs: number;
          if (i === 0) {
            timeMs = 0;
          } else {
            let deltaS = timestamps[i] - timestamps[i - 1];
            // Timestamp wrap detection: if delta is negative, assume 32-bit µs counter wrapped
            if (deltaS < 0) {
              // Convert to µs domain for wrap calculation, then back to seconds
              const prevUs = timestamps[i - 1] * 1_000_000;
              const currUs = timestamps[i] * 1_000_000;
              const wrappedDeltaUs = (0x100000000 - prevUs + currUs);
              deltaS = wrappedDeltaUs / 1_000_000;
            }
            cumulativeTimeS += deltaS;
            timeMs = cumulativeTimeS * 1000;
          }

          const dataSlice = new Uint8Array(dataByteLen);
          const srcOffset = i * dataByteLen;
          for (let b = 0; b < dataByteLen; b++) {
            if (srcOffset + b < rawData.length) {
              dataSlice[b] = rawData[srcOffset + b];
            }
          }

          const canFrame: CANFrame & { sequenceNumber: number } = {
            type: 'can',
            id: ids[i],
            extended: ids[i] > 0x7ff,
            data: dataSlice,
            dlc: dlcs[i],
            timestamp: timestamps[i] * 1_000_000,
            channel: 0,
            direction: 'rx',
            sequenceNumber: sequenceNumber++,
          };

          frames.push({ timeMs, frame: canFrame });
        }
      }
    }

    frames.sort((a, b) => a.timeMs - b.timeMs);
    return frames;
  }

  // -----------------------------------------------------------------------
  // Playback scheduling
  // -----------------------------------------------------------------------

  /** Compute current playback time based on wall clock and speed. */
  private computeCurrentTime(): number {
    const elapsed = (performance.now() - this.playStartWall) * this.playbackSpeed;
    return Math.min(this.playStartOffset + elapsed, this.durationMs);
  }

  /** Schedule emission of the next frame with drift correction and burst detection. */
  private scheduleNext(): void {
    if (this.state !== 'playing') return;
    if (this.nextFrameIndex >= this.replayFrames.length) {
      // Playback complete — transition to 'stopped'
      this.currentTimeMs = this.durationMs;
      this.state = 'stopped';
      this.onProgress?.(this.durationMs, this.durationMs);
      return;
    }

    const nextFrame = this.replayFrames[this.nextFrameIndex];

    // Drift correction: measure accumulated timing error and subtract from next delay
    const wallElapsed = performance.now() - this.playStartWall;
    const frameElapsed = (nextFrame.timeMs - this.playStartFrameTime) / this.playbackSpeed;
    const drift = wallElapsed - frameElapsed;
    const rawDelayMs = (nextFrame.timeMs - this.computeCurrentTime()) / this.playbackSpeed;
    const correctedDelay = Math.max(0, rawDelayMs - drift);

    // Burst detection: if delay is below threshold, emit synchronously
    const burstThresholdMs = this.config.burstThresholdUs / 1000;
    if (correctedDelay <= burstThresholdMs) {
      this.emitFrame(nextFrame);
      this.nextFrameIndex++;
      // Use setTimeout(0) for burst frames to allow timer-based testing
      this.timerId = setTimeout(() => this.scheduleNext(), 0);
    } else {
      this.timerId = setTimeout(() => {
        if (this.state !== 'playing') return;
        this.emitFrame(nextFrame);
        this.nextFrameIndex++;
        this.scheduleNext();
      }, correctedDelay);
    }
  }

  /** Emit a single frame and fire progress callback. */
  private emitFrame(rf: ReplayFrame): void {
    this.onFrame?.(rf.frame);
    this.currentTimeMs = rf.timeMs;
    this.onProgress?.(rf.timeMs, this.durationMs);
  }

  /** Cancel any pending timer. */
  private cancelTimer(): void {
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  /**
   * Binary search for the first frame at or after the given time.
   */
  findFrameIndexAt(timeMs: number): number {
    let lo = 0;
    let hi = this.replayFrames.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.replayFrames[mid].timeMs < timeMs) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }
}
