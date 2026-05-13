/**
 * Script Engine Web Worker
 *
 * Runs user scripts in a sandboxed environment. Listens for
 * ScriptWorkerCommand messages and posts ScriptWorkerEvent responses.
 * Timers are managed internally and checked against a stop flag.
 *
 * Requirements: 18.1, 18.2, 18.3, 18.5
 */

import type {
  ScriptWorkerCommand,
  ScriptWorkerEvent,
  ScriptConsoleEntry,
  ScriptAPI,
} from '@/lib/scripting/types';
import {
  createSandboxedFunction,
  executeSandboxed,
} from '@/lib/scripting/sandbox';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let stopped = false;
let nextTimerId = 1;
const activeTimers = new Map<number, ReturnType<typeof setTimeout>>();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function postEvent(event: ScriptWorkerEvent): void {
  self.postMessage(event);
}

function makeConsoleEntry(
  level: ScriptConsoleEntry['level'],
  message: string,
  lineNumber?: number,
): ScriptConsoleEntry {
  return { timestamp: Date.now(), level, message, lineNumber };
}

// ---------------------------------------------------------------------------
// Timer management
// ---------------------------------------------------------------------------

function clearAllTimers(): void {
  for (const handle of activeTimers.values()) {
    clearTimeout(handle);
  }
  activeTimers.clear();
}


// ---------------------------------------------------------------------------
// ScriptAPI factory — creates the `ss` object for user scripts
// ---------------------------------------------------------------------------

function createScriptAPI(): ScriptAPI {
  const frameCallbacks: Array<(frame: never) => void> = [];
  const signalCallbacks = new Map<string, Array<(value: number) => void>>();
  const measurementStartCallbacks: Array<() => void> = [];
  const measurementStopCallbacks: Array<() => void> = [];

  return {
    sendFrame(id: number, data: number[], extended?: boolean): void {
      postEvent({
        type: 'apiCall',
        method: 'sendFrame',
        args: [id, data, extended ?? false],
      });
    },

    onFrameReceived(callback: (frame: never) => void): void {
      frameCallbacks.push(callback);
    },

    readSignal(messageName: string, signalName: string): number {
      postEvent({
        type: 'apiCall',
        method: 'readSignal',
        args: [messageName, signalName],
      });
      return 0; // Synchronous stub — real impl uses SharedArrayBuffer
    },

    onSignalChanged(signalName: string, callback: (value: number) => void): void {
      const existing = signalCallbacks.get(signalName);
      if (existing) {
        existing.push(callback);
      } else {
        signalCallbacks.set(signalName, [callback]);
      }
    },

    writeXCPParam(address: number, value: number): void {
      postEvent({
        type: 'apiCall',
        method: 'writeXCPParam',
        args: [address, value],
      });
    },

    readXCPParam(address: number): number {
      postEvent({
        type: 'apiCall',
        method: 'readXCPParam',
        args: [address],
      });
      return 0; // Synchronous stub
    },

    startRecording(): void {
      postEvent({ type: 'apiCall', method: 'startRecording', args: [] });
    },

    stopRecording(): void {
      postEvent({ type: 'apiCall', method: 'stopRecording', args: [] });
    },

    setTimer(intervalMs: number, callback: () => void, repeat?: boolean): number {
      const timerId = nextTimerId++;
      const handler = (): void => {
        if (stopped) return;
        try {
          callback();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          postEvent({ type: 'error', message: msg });
        }
        if (repeat && !stopped) {
          const handle = setTimeout(handler, intervalMs);
          activeTimers.set(timerId, handle);
        } else {
          activeTimers.delete(timerId);
        }
        postEvent({ type: 'timerFired', timerId });
      };
      const handle = setTimeout(handler, intervalMs);
      activeTimers.set(timerId, handle);
      return timerId;
    },

    clearTimer(timerId: number): void {
      const handle = activeTimers.get(timerId);
      if (handle !== undefined) {
        clearTimeout(handle);
        activeTimers.delete(timerId);
      }
    },

    onMeasurementStarted(callback: () => void): void {
      measurementStartCallbacks.push(callback);
    },

    onMeasurementStopped(callback: () => void): void {
      measurementStopCallbacks.push(callback);
    },

    log(message: string): void {
      postEvent({ type: 'output', entry: makeConsoleEntry('log', message) });
    },

    warn(message: string): void {
      postEvent({ type: 'output', entry: makeConsoleEntry('warn', message) });
    },

    error(message: string): void {
      postEvent({ type: 'output', entry: makeConsoleEntry('error', message) });
    },
  };
}


// ---------------------------------------------------------------------------
// Command handlers
// ---------------------------------------------------------------------------

function handleExecute(code: string): void {
  stopped = false;
  clearAllTimers();
  nextTimerId = 1;

  const api = createScriptAPI();
  const result = createSandboxedFunction(code, api);
  const error = executeSandboxed(result);

  if (error) {
    postEvent({
      type: 'error',
      message: error.message,
      lineNumber: error.lineNumber,
    });
    postEvent({
      type: 'output',
      entry: makeConsoleEntry('error', error.message, error.lineNumber),
    });
  }

  // If no active timers remain, the script has completed synchronously
  if (activeTimers.size === 0) {
    postEvent({ type: 'completed' });
  }
}

function handleStop(): void {
  stopped = true;
  clearAllTimers();
  postEvent({ type: 'completed' });
}

// ---------------------------------------------------------------------------
// Worker message dispatcher
// ---------------------------------------------------------------------------

self.onmessage = (e: MessageEvent<ScriptWorkerCommand>) => {
  const cmd = e.data;

  switch (cmd.type) {
    case 'execute':
      handleExecute(cmd.code);
      break;
    case 'stop':
      handleStop();
      break;
    case 'setTimer':
      // External timer request (from main thread)
      break;
    case 'clearTimer': {
      const handle = activeTimers.get(cmd.timerId);
      if (handle !== undefined) {
        clearTimeout(handle);
        activeTimers.delete(cmd.timerId);
      }
      break;
    }
    default: {
      const _exhaustive: never = cmd;
      console.warn('Unknown script worker command:', _exhaustive);
    }
  }
};
