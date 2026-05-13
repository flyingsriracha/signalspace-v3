/**
 * Recording Store Tests
 *
 * Tests for startRecording, stopRecording, addRecordingFrame,
 * getRecordingBuffer, and updateDuration.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useRecordingStore } from '@/stores/recording';
import type { TimestampedFrame } from '@/types/frames';

function makeCANFrame(seq: number): TimestampedFrame {
  return {
    type: 'can',
    timestamp: 1_000_000 + seq * 1000,
    channel: 0,
    direction: 'rx',
    id: 0x100,
    extended: false,
    data: new Uint8Array([seq & 0xff, 0x01, 0x02, 0x03]),
    dlc: 4,
    sequenceNumber: seq,
  };
}

function makeLINFrame(seq: number): TimestampedFrame {
  return {
    type: 'lin',
    timestamp: 2_000_000 + seq * 1000,
    channel: 1,
    direction: 'rx',
    id: 0x10,
    data: new Uint8Array([0xaa]),
    checksum: 0xff,
    checksumType: 'enhanced',
    sequenceNumber: seq,
  };
}

describe('useRecordingStore', () => {
  beforeEach(() => {
    const state = useRecordingStore.getState();
    if (state.isRecording) {
      state.stopRecording();
    }
    useRecordingStore.setState({
      isRecording: false,
      recordingStartTime: null,
      recordingDuration: 0,
      recordedFrameCount: 0,
      recordingBuffer: null,
    });
  });

  it('starts with default state', () => {
    const state = useRecordingStore.getState();
    expect(state.isRecording).toBe(false);
    expect(state.recordingStartTime).toBeNull();
    expect(state.recordingDuration).toBe(0);
    expect(state.recordedFrameCount).toBe(0);
    expect(state.recordingBuffer).toBeNull();
  });

  describe('startRecording', () => {
    it('sets isRecording to true', () => {
      useRecordingStore.getState().startRecording();
      expect(useRecordingStore.getState().isRecording).toBe(true);
    });

    it('sets recordingStartTime', () => {
      const before = Date.now();
      useRecordingStore.getState().startRecording();
      const after = Date.now();
      const startTime = useRecordingStore.getState().recordingStartTime;
      expect(startTime).toBeGreaterThanOrEqual(before);
      expect(startTime).toBeLessThanOrEqual(after);
    });

    it('resets frame count and duration', () => {
      useRecordingStore.getState().startRecording();
      expect(useRecordingStore.getState().recordedFrameCount).toBe(0);
      expect(useRecordingStore.getState().recordingDuration).toBe(0);
    });

    it('clears previous recording buffer', () => {
      useRecordingStore.getState().startRecording();
      useRecordingStore.getState().stopRecording();
      expect(useRecordingStore.getState().recordingBuffer).not.toBeNull();

      useRecordingStore.getState().startRecording();
      expect(useRecordingStore.getState().recordingBuffer).toBeNull();
    });
  });

  describe('stopRecording', () => {
    it('sets isRecording to false', () => {
      useRecordingStore.getState().startRecording();
      useRecordingStore.getState().stopRecording();
      expect(useRecordingStore.getState().isRecording).toBe(false);
    });

    it('returns a valid MDF4 ArrayBuffer', () => {
      useRecordingStore.getState().startRecording();
      const buffer = useRecordingStore.getState().stopRecording();
      expect(buffer).toBeInstanceOf(ArrayBuffer);
      expect(buffer!.byteLength).toBeGreaterThan(0);

      // Check MDF4 magic bytes
      const view = new DataView(buffer!);
      const magic = String.fromCharCode(
        view.getUint8(0), view.getUint8(1), view.getUint8(2),
      );
      expect(magic).toBe('MDF');
    });

    it('stores the buffer in recordingBuffer', () => {
      useRecordingStore.getState().startRecording();
      const buffer = useRecordingStore.getState().stopRecording();
      expect(useRecordingStore.getState().recordingBuffer).toBe(buffer);
    });

    it('returns null when not recording', () => {
      const buffer = useRecordingStore.getState().stopRecording();
      expect(buffer).toBeNull();
    });
  });

  describe('addRecordingFrame', () => {
    it('increments frame count for CAN frames', () => {
      useRecordingStore.getState().startRecording();
      useRecordingStore.getState().addRecordingFrame(makeCANFrame(1));
      useRecordingStore.getState().addRecordingFrame(makeCANFrame(2));
      expect(useRecordingStore.getState().recordedFrameCount).toBe(2);
    });

    it('ignores non-CAN frames (LIN)', () => {
      useRecordingStore.getState().startRecording();
      useRecordingStore.getState().addRecordingFrame(makeLINFrame(1));
      expect(useRecordingStore.getState().recordedFrameCount).toBe(0);
    });

    it('is a no-op when not recording', () => {
      useRecordingStore.getState().addRecordingFrame(makeCANFrame(1));
      expect(useRecordingStore.getState().recordedFrameCount).toBe(0);
    });

    it('frames are included in finalized buffer', () => {
      useRecordingStore.getState().startRecording();
      useRecordingStore.getState().addRecordingFrame(makeCANFrame(1));
      useRecordingStore.getState().addRecordingFrame(makeCANFrame(2));
      useRecordingStore.getState().addRecordingFrame(makeCANFrame(3));
      const buffer = useRecordingStore.getState().stopRecording();
      expect(buffer).toBeInstanceOf(ArrayBuffer);
      expect(buffer!.byteLength).toBeGreaterThan(200);
    });
  });

  describe('getRecordingBuffer', () => {
    it('returns null before any recording', () => {
      expect(useRecordingStore.getState().getRecordingBuffer()).toBeNull();
    });

    it('returns the buffer after stopping', () => {
      useRecordingStore.getState().startRecording();
      useRecordingStore.getState().addRecordingFrame(makeCANFrame(1));
      useRecordingStore.getState().stopRecording();
      const buf = useRecordingStore.getState().getRecordingBuffer();
      expect(buf).toBeInstanceOf(ArrayBuffer);
    });
  });

  describe('updateDuration', () => {
    it('updates duration while recording', () => {
      vi.useFakeTimers();
      useRecordingStore.getState().startRecording();

      vi.advanceTimersByTime(3000);
      useRecordingStore.getState().updateDuration();

      const duration = useRecordingStore.getState().recordingDuration;
      expect(duration).toBeGreaterThanOrEqual(2.9);
      expect(duration).toBeLessThanOrEqual(3.1);
      vi.useRealTimers();
    });

    it('is a no-op when not recording', () => {
      useRecordingStore.getState().updateDuration();
      expect(useRecordingStore.getState().recordingDuration).toBe(0);
    });
  });
});
