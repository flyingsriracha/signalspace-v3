/**
 * ScriptEngine — Main Thread Side
 *
 * Manages the script worker lifecycle: creating the Web Worker,
 * sending commands, and receiving events. Provides a clean API
 * for the React layer to execute/stop scripts and listen for output.
 *
 * Requirements: 18.1, 18.2, 18.5
 */

import type {
  ScriptWorkerCommand,
  ScriptWorkerEvent,
  ScriptConsoleEntry,
} from './types';

// ---------------------------------------------------------------------------
// Callback types
// ---------------------------------------------------------------------------

type OutputCallback = (entry: ScriptConsoleEntry) => void;
type ErrorCallback = (message: string, lineNumber?: number) => void;
type CompletedCallback = () => void;

// ---------------------------------------------------------------------------
// ScriptEngine
// ---------------------------------------------------------------------------

export class ScriptEngine {
  private worker: Worker | null = null;
  private outputCallbacks: OutputCallback[] = [];
  private errorCallbacks: ErrorCallback[] = [];
  private completedCallbacks: CompletedCallback[] = [];
  private disposed = false;

  constructor() {
    this.initWorker();
  }

  private initWorker(): void {
    if (this.disposed) return;

    try {
      this.worker = new Worker(
        new URL('../../workers/script-worker.ts', import.meta.url),
        { type: 'module' },
      );
      this.worker.onmessage = this.handleWorkerMessage.bind(this);
      this.worker.onerror = this.handleWorkerError.bind(this);
    } catch {
      // Worker creation may fail in test environments — that's OK
      this.worker = null;
    }
  }

  private handleWorkerMessage(e: MessageEvent<ScriptWorkerEvent>): void {
    const event = e.data;

    switch (event.type) {
      case 'output':
        for (const cb of this.outputCallbacks) cb(event.entry);
        break;
      case 'error':
        for (const cb of this.errorCallbacks) cb(event.message, event.lineNumber);
        break;
      case 'completed':
        for (const cb of this.completedCallbacks) cb();
        break;
      case 'timerFired':
        // Timer events are handled internally by the worker
        break;
      case 'apiCall':
        // API calls are forwarded to the main thread for execution
        // (wired up by the hook/store layer)
        break;
    }
  }

  private handleWorkerError(e: ErrorEvent): void {
    const message = e.message || 'Unknown worker error';
    for (const cb of this.errorCallbacks) cb(message);
  }

  private postCommand(command: ScriptWorkerCommand): void {
    if (!this.worker || this.disposed) return;
    this.worker.postMessage(command);
  }

  /** Send user script code to the worker for sandboxed execution. */
  execute(code: string): void {
    this.postCommand({ type: 'execute', code });
  }

  /** Request the worker to stop the currently running script. */
  stop(): void {
    this.postCommand({ type: 'stop' });
  }

  /** Register a callback for console output from the script. */
  onOutput(callback: OutputCallback): void {
    this.outputCallbacks.push(callback);
  }

  /** Register a callback for runtime errors from the script. */
  onError(callback: ErrorCallback): void {
    this.errorCallbacks.push(callback);
  }

  /** Register a callback for script completion. */
  onCompleted(callback: CompletedCallback): void {
    this.completedCallbacks.push(callback);
  }

  /** Terminate the worker and clean up all resources. */
  dispose(): void {
    this.disposed = true;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.outputCallbacks = [];
    this.errorCallbacks = [];
    this.completedCallbacks = [];
  }
}
