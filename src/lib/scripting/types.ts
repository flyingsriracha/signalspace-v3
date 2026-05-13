/**
 * Script Engine Types
 *
 * Type definitions for the sandboxed scripting environment.
 * The script engine runs user scripts in a Web Worker with access
 * to the SignalSpace API (ss.*) for measurement automation.
 *
 * Requirements: 18.1, 18.2, 18.3, 18.5
 */

import type { Frame } from '@/types/frames';

// ---------------------------------------------------------------------------
// Script State
// ---------------------------------------------------------------------------

/** Lifecycle state of the script engine. */
export type ScriptState = 'idle' | 'running' | 'error' | 'stopped';

// ---------------------------------------------------------------------------
// Console Output
// ---------------------------------------------------------------------------

/** A single entry in the script console output panel. */
export interface ScriptConsoleEntry {
  timestamp: number;
  level: 'log' | 'warn' | 'error';
  message: string;
  lineNumber?: number;
}

// ---------------------------------------------------------------------------
// Worker Commands (main thread → worker)
// ---------------------------------------------------------------------------

export type ScriptWorkerCommand =
  | { type: 'execute'; code: string }
  | { type: 'stop' }
  | { type: 'setTimer'; timerId: number; intervalMs: number; repeat: boolean }
  | { type: 'clearTimer'; timerId: number };

// ---------------------------------------------------------------------------
// Worker Events (worker → main thread)
// ---------------------------------------------------------------------------

export type ScriptWorkerEvent =
  | { type: 'output'; entry: ScriptConsoleEntry }
  | { type: 'error'; message: string; lineNumber?: number }
  | { type: 'completed' }
  | { type: 'timerFired'; timerId: number }
  | { type: 'apiCall'; method: string; args: unknown[] };


// ---------------------------------------------------------------------------
// SignalSpace API (exposed to user scripts as `ss`)
// ---------------------------------------------------------------------------

/**
 * The SignalSpace scripting API available inside user scripts via the `ss` global.
 * All methods that interact with hardware are stubs that post messages back
 * to the main thread for actual execution.
 */
export interface ScriptAPI {
  // Frame I/O
  sendFrame(id: number, data: number[], extended?: boolean): void;
  onFrameReceived(callback: (frame: Frame) => void): void;

  // Signal values
  readSignal(messageName: string, signalName: string): number;
  onSignalChanged(signalName: string, callback: (value: number) => void): void;

  // XCP parameters
  writeXCPParam(address: number, value: number): void;
  readXCPParam(address: number): number;

  // Recording
  startRecording(): void;
  stopRecording(): void;

  // Timers
  setTimer(intervalMs: number, callback: () => void, repeat?: boolean): number;
  clearTimer(timerId: number): void;

  // Measurement lifecycle
  onMeasurementStarted(callback: () => void): void;
  onMeasurementStopped(callback: () => void): void;

  // Console output
  log(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}
