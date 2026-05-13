/**
 * Hardware Store Tests
 *
 * Tests for addAdapter, removeAdapter, updateAdapterStatus, clearAdapters,
 * startMeasurement, stopMeasurement, addFrame, addError, clearFrames.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useHardwareStore } from '@/stores/hardware';
import type { AdapterInfo } from '@/lib/webusb/types';
import type { TimestampedFrame, BusError } from '@/types/frames';

function makeAdapter(overrides: Partial<AdapterInfo> = {}): AdapterInfo {
  return {
    adapterId: 'test-adapter-1',
    vendorId: 0x1d50,
    productId: 0x606f,
    productName: 'CANable 2.0',
    status: 'connected',
    protocol: 'candlelight',
    previouslyAuthorized: false,
    ...overrides,
  };
}

describe('useHardwareStore', () => {
  beforeEach(() => {
    useHardwareStore.getState().clearAdapters();
    useHardwareStore.getState().clearFrames();
    useHardwareStore.setState({ measuring: false, errors: [] });
  });

  it('starts with an empty adapter list', () => {
    expect(useHardwareStore.getState().adapters).toEqual([]);
  });

  describe('addAdapter', () => {
    it('adds an adapter to the list', () => {
      const adapter = makeAdapter();
      useHardwareStore.getState().addAdapter(adapter);
      expect(useHardwareStore.getState().adapters).toHaveLength(1);
      expect(useHardwareStore.getState().adapters[0]).toEqual(adapter);
    });

    it('does not add duplicate adapters', () => {
      const adapter = makeAdapter();
      useHardwareStore.getState().addAdapter(adapter);
      useHardwareStore.getState().addAdapter(adapter);
      expect(useHardwareStore.getState().adapters).toHaveLength(1);
    });

    it('adds multiple distinct adapters', () => {
      useHardwareStore.getState().addAdapter(makeAdapter({ adapterId: 'a' }));
      useHardwareStore.getState().addAdapter(makeAdapter({ adapterId: 'b' }));
      expect(useHardwareStore.getState().adapters).toHaveLength(2);
    });
  });

  describe('removeAdapter', () => {
    it('removes an adapter by ID', () => {
      useHardwareStore.getState().addAdapter(makeAdapter({ adapterId: 'a' }));
      useHardwareStore.getState().addAdapter(makeAdapter({ adapterId: 'b' }));
      useHardwareStore.getState().removeAdapter('a');
      const ids = useHardwareStore.getState().adapters.map((a) => a.adapterId);
      expect(ids).toEqual(['b']);
    });

    it('is a no-op for unknown adapter ID', () => {
      useHardwareStore.getState().addAdapter(makeAdapter());
      useHardwareStore.getState().removeAdapter('nonexistent');
      expect(useHardwareStore.getState().adapters).toHaveLength(1);
    });
  });

  describe('updateAdapterStatus', () => {
    it('updates the status of an existing adapter', () => {
      useHardwareStore.getState().addAdapter(makeAdapter({ status: 'connected' }));
      useHardwareStore.getState().updateAdapterStatus('test-adapter-1', 'error');
      expect(useHardwareStore.getState().adapters[0].status).toBe('error');
    });

    it('does not affect other adapters', () => {
      useHardwareStore.getState().addAdapter(makeAdapter({ adapterId: 'a', status: 'connected' }));
      useHardwareStore.getState().addAdapter(makeAdapter({ adapterId: 'b', status: 'connected' }));
      useHardwareStore.getState().updateAdapterStatus('a', 'disconnected');
      expect(useHardwareStore.getState().adapters[1].status).toBe('connected');
    });

    it('is a no-op for unknown adapter ID', () => {
      useHardwareStore.getState().addAdapter(makeAdapter());
      useHardwareStore.getState().updateAdapterStatus('nonexistent', 'error');
      expect(useHardwareStore.getState().adapters[0].status).toBe('connected');
    });
  });

  describe('clearAdapters', () => {
    it('removes all adapters', () => {
      useHardwareStore.getState().addAdapter(makeAdapter({ adapterId: 'a' }));
      useHardwareStore.getState().addAdapter(makeAdapter({ adapterId: 'b' }));
      useHardwareStore.getState().clearAdapters();
      expect(useHardwareStore.getState().adapters).toEqual([]);
    });
  });
});


// ---------------------------------------------------------------------------
// Helpers for measurement tests
// ---------------------------------------------------------------------------

function makeFrame(seq: number): TimestampedFrame {
  return {
    type: 'can',
    timestamp: 1000 + seq,
    channel: 0,
    direction: 'rx',
    id: 0x100,
    extended: false,
    data: new Uint8Array([seq & 0xff]),
    dlc: 1,
    sequenceNumber: seq,
  };
}

function makeBusError(desc = 'test error'): BusError {
  return {
    type: 'bus_off',
    channel: 0,
    timestamp: 5000,
    description: desc,
  };
}

// ---------------------------------------------------------------------------
// Measurement state tests
// ---------------------------------------------------------------------------

describe('measurement state', () => {
  beforeEach(() => {
    useHardwareStore.getState().clearAdapters();
    useHardwareStore.getState().clearFrames();
    useHardwareStore.setState({ measuring: false, errors: [] });
  });

  describe('startMeasurement / stopMeasurement', () => {
    it('starts with measuring = false', () => {
      expect(useHardwareStore.getState().measuring).toBe(false);
    });

    it('startMeasurement sets measuring to true', () => {
      useHardwareStore.getState().startMeasurement();
      expect(useHardwareStore.getState().measuring).toBe(true);
    });

    it('stopMeasurement sets measuring to false and keeps frames', () => {
      useHardwareStore.getState().startMeasurement();
      useHardwareStore.getState().addFrame(makeFrame(1));
      useHardwareStore.getState().stopMeasurement();

      expect(useHardwareStore.getState().measuring).toBe(false);
      expect(useHardwareStore.getState().frames).toHaveLength(1);
    });
  });

  describe('addFrame', () => {
    it('appends a frame to the buffer', () => {
      useHardwareStore.getState().addFrame(makeFrame(1));
      useHardwareStore.getState().addFrame(makeFrame(2));

      const { frames } = useHardwareStore.getState();
      expect(frames).toHaveLength(2);
      expect(frames[0].sequenceNumber).toBe(1);
      expect(frames[1].sequenceNumber).toBe(2);
    });

    it('caps the frame buffer at 10000', () => {
      const store = useHardwareStore.getState();
      for (let i = 0; i < 10_001; i++) {
        store.addFrame(makeFrame(i));
      }

      const { frames } = useHardwareStore.getState();
      expect(frames.length).toBeLessThanOrEqual(10_000);
      expect(frames[0].sequenceNumber).toBe(1);
      expect(frames[frames.length - 1].sequenceNumber).toBe(10_000);
    });
  });

  describe('addError', () => {
    it('appends an error to the buffer', () => {
      useHardwareStore.getState().addError(makeBusError('err1'));
      useHardwareStore.getState().addError(makeBusError('err2'));

      const { errors } = useHardwareStore.getState();
      expect(errors).toHaveLength(2);
      expect(errors[0].description).toBe('err1');
      expect(errors[1].description).toBe('err2');
    });

    it('caps the error buffer at 100', () => {
      const store = useHardwareStore.getState();
      for (let i = 0; i < 101; i++) {
        store.addError(makeBusError(`err-${i}`));
      }

      const { errors } = useHardwareStore.getState();
      expect(errors.length).toBeLessThanOrEqual(100);
      expect(errors[0].description).toBe('err-1');
    });
  });

  describe('clearFrames', () => {
    it('clears the frame buffer', () => {
      useHardwareStore.getState().addFrame(makeFrame(1));
      useHardwareStore.getState().addFrame(makeFrame(2));
      useHardwareStore.getState().clearFrames();

      expect(useHardwareStore.getState().frames).toEqual([]);
    });

    it('does not affect errors or measuring state', () => {
      useHardwareStore.getState().startMeasurement();
      useHardwareStore.getState().addError(makeBusError());
      useHardwareStore.getState().addFrame(makeFrame(1));
      useHardwareStore.getState().clearFrames();

      expect(useHardwareStore.getState().measuring).toBe(true);
      expect(useHardwareStore.getState().errors).toHaveLength(1);
    });
  });
});
