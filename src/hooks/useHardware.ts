/**
 * useHardware Hook
 *
 * Bridges the WebUSB driver (running in a Web Worker) with the Zustand
 * hardware store. Manages worker lifecycle, sends commands, and dispatches
 * worker events to the store.
 *
 * All WebUSB I/O runs in the worker — this hook only handles messaging.
 *
 * Requirements: 1.1, 1.2, 1.4, 1.10, 2.2
 */

import { useEffect, useRef, useCallback } from 'react';
import { useHardwareStore } from '@/stores/hardware';
import type { USBDriverConfig } from '@/lib/webusb/types';
import type { WorkerCommand, WorkerEvent } from '@/workers/usb-worker';
import { FrameRingBuffer } from '@/lib/webusb/ring-buffer';

/**
 * Factory function to create a USB worker. Extracted for testability —
 * tests can override this via the `createWorker` option.
 */
function defaultCreateWorker(): Worker {
  return new Worker(new URL('@/workers/usb-worker.ts', import.meta.url), {
    type: 'module',
  });
}

export interface UseHardwareOptions {
  /** Override worker creation for testing. */
  createWorker?: () => Worker;
}

export interface UseHardwareReturn {
  connectAdapter: (config: USBDriverConfig) => void;
  disconnectAdapter: (adapterId: string) => void;
  reconnectAdapter: (adapterId: string) => void;
  startMeasurement: () => void;
  stopMeasurement: () => void;
}


/** Default ring buffer capacity (frames). Pre-allocated to avoid GC. */
const RING_BUFFER_CAPACITY = 8192;

/**
 * React hook that manages the USB worker lifecycle and bridges
 * worker events to the Zustand hardware store.
 */
export function useHardware(
  options?: UseHardwareOptions,
): UseHardwareReturn {
  const workerRef = useRef<Worker | null>(null);
  const ringBufferRef = useRef<FrameRingBuffer | null>(null);
  const factory = options?.createWorker ?? defaultCreateWorker;

  // -----------------------------------------------------------------------
  // Worker lifecycle
  // -----------------------------------------------------------------------

  useEffect(() => {
    const worker = factory();
    workerRef.current = worker;

    // Create ring buffer and send SAB to worker for zero-copy frame transfer
    const rb = new FrameRingBuffer(RING_BUFFER_CAPACITY);
    ringBufferRef.current = rb;
    worker.postMessage({
      type: 'initRingBuffer',
      buffer: rb.buffer,
      capacity: RING_BUFFER_CAPACITY,
    } satisfies WorkerCommand);

    worker.onmessage = (e: MessageEvent<WorkerEvent>) => {
      const event = e.data;
      const store = useHardwareStore.getState();

      switch (event.type) {
        case 'frameReady': {
          // Drain ring buffer — zero-copy path
          const frames = rb.readBatch(256);
          for (const frame of frames) {
            store.addFrame(frame);
          }
          break;
        }

        case 'frameBatch':
          // Fallback path (ring buffer not yet initialized)
          for (const frame of event.frames) {
            store.addFrame(frame);
          }
          break;

        case 'error':
          store.addError(event.error);
          break;

        case 'statusChange':
          store.updateAdapterStatus(event.adapterId, event.status);
          break;

        case 'disconnect':
          store.removeAdapter(event.adapterId);
          break;

        case 'autoDetect':
          store.addAdapter(event.device);
          break;

        // txResult and recordingStatus handled by other modules
        case 'txResult':
        case 'recordingStatus':
          break;
      }
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, [factory]);

  // -----------------------------------------------------------------------
  // Command helpers
  // -----------------------------------------------------------------------

  const postCommand = useCallback((cmd: WorkerCommand) => {
    workerRef.current?.postMessage(cmd);
  }, []);

  const connectAdapter = useCallback(
    (config: USBDriverConfig) => {
      postCommand({ type: 'connect', config });
    },
    [postCommand],
  );

  const disconnectAdapter = useCallback(
    (adapterId: string) => {
      postCommand({ type: 'disconnect', adapterId });
    },
    [postCommand],
  );

  const reconnectAdapter = useCallback(
    (adapterId: string) => {
      postCommand({ type: 'reconnect', adapterId });
    },
    [postCommand],
  );

  const startMeasurement = useCallback(() => {
    useHardwareStore.getState().startMeasurement();
  }, []);

  const stopMeasurement = useCallback(() => {
    useHardwareStore.getState().stopMeasurement();
  }, []);

  return {
    connectAdapter,
    disconnectAdapter,
    reconnectAdapter,
    startMeasurement,
    stopMeasurement,
  };
}
