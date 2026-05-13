/**
 * useHardware Hook Tests
 *
 * Tests that:
 * - connectAdapter sends the correct WorkerCommand
 * - Worker events update the Zustand store correctly
 * - Worker is terminated on unmount
 *
 * Uses a mock Worker since real Web Workers aren't available in jsdom.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useHardware } from '@/hooks/useHardware';
import { useHardwareStore } from '@/stores/hardware';
import type { WorkerEvent } from '@/workers/usb-worker';
import type { TimestampedFrame, BusError } from '@/types/frames';
import type { AdapterInfo } from '@/lib/webusb/types';

// ---------------------------------------------------------------------------
// Mock Worker
// ---------------------------------------------------------------------------

class MockWorker {
  onmessage: ((e: MessageEvent<WorkerEvent>) => void) | null = null;
  posted: unknown[] = [];
  terminated = false;

  postMessage(data: unknown): void {
    this.posted.push(data);
  }

  terminate(): void {
    this.terminated = true;
  }

  /** Simulate the worker posting an event back to the main thread. */
  simulateEvent(event: WorkerEvent): void {
    this.onmessage?.(new MessageEvent('message', { data: event }));
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeFrame(seq: number): TimestampedFrame {
  return {
    type: 'can',
    timestamp: 1000 + seq,
    channel: 0,
    direction: 'rx',
    id: 0x100,
    extended: false,
    data: new Uint8Array([seq]),
    dlc: 1,
    sequenceNumber: seq,
  };
}

function makeBusError(): BusError {
  return {
    type: 'bus_off',
    channel: 0,
    timestamp: 5000,
    description: 'Bus off detected',
  };
}

function makeAdapterInfo(id = 'adapter-1'): AdapterInfo {
  return {
    adapterId: id,
    vendorId: 0x1d50,
    productId: 0x606f,
    productName: 'CANable 2.0',
    status: 'auto_detected',
    protocol: 'candlelight',
    previouslyAuthorized: true,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useHardware', () => {
  let mockWorker: MockWorker;

  beforeEach(() => {
    const s = useHardwareStore.getState();
    s.clearAdapters();
    s.clearFrames();
    useHardwareStore.setState({ measuring: false, errors: [] });

    mockWorker = new MockWorker();
  });

  function createWorker(): Worker {
    return mockWorker as unknown as Worker;
  }

  // -----------------------------------------------------------------------
  // Command tests
  // -----------------------------------------------------------------------

  describe('connectAdapter', () => {
    it('sends a connect command to the worker', () => {
      const { result } = renderHook(() => useHardware({ createWorker }));

      const config = {
        adapterId: 'test-1',
        protocol: 'candlelight' as const,
        canBaudRate: 500_000,
      };

      act(() => {
        result.current.connectAdapter(config);
      });

      expect(mockWorker.posted).toHaveLength(1);
      expect(mockWorker.posted[0]).toEqual({ type: 'connect', config });
    });
  });

  describe('disconnectAdapter', () => {
    it('sends a disconnect command to the worker', () => {
      const { result } = renderHook(() => useHardware({ createWorker }));

      act(() => {
        result.current.disconnectAdapter('adapter-1');
      });

      expect(mockWorker.posted).toHaveLength(1);
      expect(mockWorker.posted[0]).toEqual({ type: 'disconnect', adapterId: 'adapter-1' });
    });
  });

  describe('reconnectAdapter', () => {
    it('sends a reconnect command to the worker', () => {
      const { result } = renderHook(() => useHardware({ createWorker }));

      act(() => {
        result.current.reconnectAdapter('adapter-1');
      });

      expect(mockWorker.posted).toHaveLength(1);
      expect(mockWorker.posted[0]).toEqual({ type: 'reconnect', adapterId: 'adapter-1' });
    });
  });

  describe('startMeasurement / stopMeasurement', () => {
    it('sets measuring to true then false in the store', () => {
      const { result } = renderHook(() => useHardware({ createWorker }));

      expect(useHardwareStore.getState().measuring).toBe(false);

      act(() => {
        result.current.startMeasurement();
      });
      expect(useHardwareStore.getState().measuring).toBe(true);

      act(() => {
        result.current.stopMeasurement();
      });
      expect(useHardwareStore.getState().measuring).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // Worker event handling tests
  // -----------------------------------------------------------------------

  describe('worker events', () => {
    it('frameBatch event adds frames to the store', () => {
      renderHook(() => useHardware({ createWorker }));

      const frames = [makeFrame(1), makeFrame(2)];

      act(() => {
        mockWorker.simulateEvent({ type: 'frameBatch', frames });
      });

      expect(useHardwareStore.getState().frames).toHaveLength(2);
      expect(useHardwareStore.getState().frames[0].sequenceNumber).toBe(1);
      expect(useHardwareStore.getState().frames[1].sequenceNumber).toBe(2);
    });

    it('error event adds error to the store', () => {
      renderHook(() => useHardware({ createWorker }));

      const error = makeBusError();

      act(() => {
        mockWorker.simulateEvent({ type: 'error', error });
      });

      expect(useHardwareStore.getState().errors).toHaveLength(1);
      expect(useHardwareStore.getState().errors[0].type).toBe('bus_off');
    });

    it('statusChange event updates adapter status in the store', () => {
      useHardwareStore.getState().addAdapter(makeAdapterInfo('adapter-1'));

      renderHook(() => useHardware({ createWorker }));

      act(() => {
        mockWorker.simulateEvent({
          type: 'statusChange',
          adapterId: 'adapter-1',
          status: 'connected',
        });
      });

      expect(useHardwareStore.getState().adapters[0].status).toBe('connected');
    });

    it('disconnect event removes adapter from the store', () => {
      useHardwareStore.getState().addAdapter(makeAdapterInfo('adapter-1'));

      renderHook(() => useHardware({ createWorker }));

      act(() => {
        mockWorker.simulateEvent({ type: 'disconnect', adapterId: 'adapter-1' });
      });

      expect(useHardwareStore.getState().adapters).toHaveLength(0);
    });

    it('autoDetect event adds adapter to the store', () => {
      renderHook(() => useHardware({ createWorker }));

      const device = makeAdapterInfo('new-device');

      act(() => {
        mockWorker.simulateEvent({ type: 'autoDetect', device });
      });

      expect(useHardwareStore.getState().adapters).toHaveLength(1);
      expect(useHardwareStore.getState().adapters[0].adapterId).toBe('new-device');
    });
  });

  // -----------------------------------------------------------------------
  // Worker lifecycle
  // -----------------------------------------------------------------------

  describe('worker lifecycle', () => {
    it('terminates the worker on unmount', () => {
      const { unmount } = renderHook(() => useHardware({ createWorker }));

      expect(mockWorker.terminated).toBe(false);
      unmount();
      expect(mockWorker.terminated).toBe(true);
    });
  });
});
