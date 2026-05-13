/**
 * Parser Worker Message Types — Task 44.6
 *
 * Shared discriminated union types for communication between the main
 * thread and the parser Web Worker. Used for large-file (>10 MB) BLF
 * and ASC imports with progress reporting.
 *
 * Requirements: 28.7
 */

import type { TimestampedFrame } from '@/types/frames';

// ---------------------------------------------------------------------------
// Commands: main thread → worker
// ---------------------------------------------------------------------------

export interface ParseBLFCommand {
  type: 'parse-blf';
  buffer: ArrayBuffer;
}

export interface ParseASCCommand {
  type: 'parse-asc';
  text: string;
}

export type ParserWorkerCommand = ParseBLFCommand | ParseASCCommand;

// ---------------------------------------------------------------------------
// Events: worker → main thread
// ---------------------------------------------------------------------------

export interface ParserProgressEvent {
  type: 'progress';
  percent: number;
  estimatedTimeRemaining: number; // seconds
}

export interface ParserCompleteEvent {
  type: 'complete';
  frames: TimestampedFrame[];
}

export interface ParserErrorEvent {
  type: 'error';
  message: string;
}

export type ParserWorkerEvent =
  | ParserProgressEvent
  | ParserCompleteEvent
  | ParserErrorEvent;

// ---------------------------------------------------------------------------
// Progress calculation helper
// ---------------------------------------------------------------------------

/**
 * Compute progress percentage and estimated time remaining based on
 * bytes processed so far and elapsed wall-clock time.
 *
 * Returns `{ percent, estimatedTimeRemaining }` where percent is
 * clamped to [0, 100] and estimatedTimeRemaining is in seconds.
 */
export function calculateProgress(
  bytesProcessed: number,
  totalBytes: number,
  elapsedMs: number,
): { percent: number; estimatedTimeRemaining: number } {
  if (totalBytes <= 0) {
    return { percent: 100, estimatedTimeRemaining: 0 };
  }

  const fraction = Math.min(bytesProcessed / totalBytes, 1);
  const percent = Math.round(fraction * 100);

  let estimatedTimeRemaining = 0;
  if (fraction > 0 && fraction < 1) {
    const totalEstimatedMs = elapsedMs / fraction;
    estimatedTimeRemaining = Math.max(0, (totalEstimatedMs - elapsedMs) / 1000);
  }

  return { percent, estimatedTimeRemaining };
}
