/**
 * Virtual Bus Worker — Component 20
 *
 * Web Worker entry point for virtual CAN bus simulation (Req 27.1, 27.8, 27.9).
 * Communicates with the main thread via the same structured message passing
 * pattern as the USB Worker (Component 14).
 *
 * VirtualBusWorkerCommand: main thread → worker
 * VirtualBusWorkerEvent:   worker → main thread
 */

import type { CANFrame, CANFDFrame, BusError } from '@/types/frames';
import type {
  VirtualBusWorkerCommand,
  VirtualBusWorkerEvent,
  VirtualBusConfig,
} from '@/lib/virtual-bus/types';
import { VirtualBusEngine } from '@/lib/virtual-bus/engine';

// ---------------------------------------------------------------------------
// Engine instance
// ---------------------------------------------------------------------------

const engine = new VirtualBusEngine();

// ---------------------------------------------------------------------------
// Helper: post a typed event back to the main thread
// ---------------------------------------------------------------------------

function postEvent(event: VirtualBusWorkerEvent): void {
  self.postMessage(event);
}

// ---------------------------------------------------------------------------
// Wire engine callbacks to worker events
// ---------------------------------------------------------------------------

engine.setFrameHandler((busId: string, frame: CANFrame | CANFDFrame) => {
  postEvent({ type: 'frame', busId, frame });
});

engine.setErrorHandler((busId: string, error: BusError) => {
  postEvent({ type: 'error', busId, error });
});


// ---------------------------------------------------------------------------
// Command handlers
// ---------------------------------------------------------------------------

function handleStart(config: VirtualBusConfig): void {
  engine.start(config);
  postEvent({ type: 'started', busId: config.busId });
}

function handleStop(busId: string): void {
  engine.stop(busId);
  postEvent({ type: 'stopped', busId });
}

function handleInject(busId: string, frame: CANFrame | CANFDFrame): void {
  engine.inject(busId, frame);
}

function handleUpdateConfig(busId: string, config: VirtualBusConfig): void {
  engine.updateConfig(busId, config);
  postEvent({ type: 'started', busId });
}

// ---------------------------------------------------------------------------
// Worker message dispatcher (Req 27.9)
// ---------------------------------------------------------------------------

self.onmessage = (e: MessageEvent<VirtualBusWorkerCommand>) => {
  const cmd = e.data;

  switch (cmd.type) {
    case 'start':
      handleStart(cmd.config);
      break;
    case 'stop':
      handleStop(cmd.busId);
      break;
    case 'inject':
      handleInject(cmd.busId, cmd.frame);
      break;
    case 'updateConfig':
      handleUpdateConfig(cmd.busId, cmd.config);
      break;
    default: {
      const _exhaustive: never = cmd;
      console.warn('Unknown virtual bus worker command:', _exhaustive);
    }
  }
};
