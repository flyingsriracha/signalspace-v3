/**
 * Unit tests for useReplayPipeline hook.
 *
 * Validates that replay frame emissions are:
 * 1. Filtered through the same FilterEngine as live mode (Req 12.4)
 * 2. Fed to the MessageWindowModel
 * 3. Fed to the visualization engine when interpretation is active (Req 12.3)
 * 4. Fed to the Signal Watch store
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useReplayStore } from '@/stores/replay';
import { useFilterStore } from '@/stores/filters';
import { useReplayPipeline } from './useReplayPipeline';
import type { TimestampedFrame, CANFrame } from '@/types/frames';
import type { MessageWindowModel } from '@/lib/protocols/message-window';
import type { WebGLVisualizationEngine } from '@/lib/visualization';
import type { SignalDecoder, DecodedSignal } from '@/lib/protocols/signal-decoder';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function makeCANFrame(
  overrides: Partial<CANFrame & { sequenceNumber: number }> = {},
): TimestampedFrame {
  return {
    type: 'can',
    id: 0x100,
    extended: false,
    data: new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]),
    dlc: 8,
    timestamp: 1000,
    channel: 0,
    direction: 'rx',
    sequenceNumber: 1,
    ...overrides,
  };
}

function createMockMessageModel(): MessageWindowModel {
  return {
    addFrame: vi.fn(),
    clear: vi.fn(),
    getFrames: vi.fn().mockReturnValue([]),
    getConfig: vi.fn().mockReturnValue({
      displayMode: 'append',
      timestampMode: 'system',
      numericMode: 'hex',
      maxEntries: 10_000,
    }),
    setDisplayMode: vi.fn(),
    setTimestampMode: vi.fn(),
    setNumericMode: vi.fn(),
    length: 0,
  } as unknown as MessageWindowModel;
}

function createMockVizEngine(): WebGLVisualizationEngine {
  return {
    appendData: vi.fn(),
    appendBatch: vi.fn(),
  } as unknown as WebGLVisualizationEngine;
}

function createMockDecoder(
  signals: DecodedSignal[] | null = null,
): SignalDecoder {
  return {
    decodeFrame: vi.fn().mockReturnValue(signals),
    loadDatabase: vi.fn(),
    unloadDatabase: vi.fn(),
    getLoadedDatabase: vi.fn().mockReturnValue(null),
    setInterpretationActive: vi.fn(),
    isInterpretationActive: vi.fn().mockReturnValue(false),
  } as unknown as SignalDecoder;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useReplayPipeline', () => {
  /** Captured frame callback registered via replay store's onFrame. */
  let capturedCallback: ((frame: TimestampedFrame) => void) | null = null;

  beforeEach(() => {
    capturedCallback = null;

    // Reset replay store — spy on onFrame to capture the callback
    const store = useReplayStore.getState();
    vi.spyOn(store, 'onFrame').mockImplementation((cb) => {
      capturedCallback = cb;
    });

    // Reset filter store to default (no filters = pass all)
    useFilterStore.getState().clearRules();
  });

  it('registers a frame callback on mount and clears it on unmount', () => {
    const model = createMockMessageModel();

    const { unmount } = renderHook(() =>
      useReplayPipeline({
        messageModel: model,
        visualizationEngine: null,
        decoder: null,
        interpretationActive: false,
      }),
    );

    // onFrame should have been called with a function
    expect(useReplayStore.getState().onFrame).toHaveBeenCalledWith(
      expect.any(Function),
    );
    expect(capturedCallback).toBeTypeOf('function');

    // Unmount should clear the callback
    unmount();
    expect(useReplayStore.getState().onFrame).toHaveBeenLastCalledWith(null);
  });

  it('feeds filtered frames to the MessageWindowModel (Req 12.4)', () => {
    const model = createMockMessageModel();
    const frame = makeCANFrame();

    renderHook(() =>
      useReplayPipeline({
        messageModel: model,
        visualizationEngine: null,
        decoder: null,
        interpretationActive: false,
      }),
    );

    // Simulate a frame emission from the replay engine
    capturedCallback!(frame);

    expect(model.addFrame).toHaveBeenCalledTimes(1);
    expect(model.addFrame).toHaveBeenCalledWith(frame);
  });

  it('blocks frames that do not pass filter rules (Req 12.4)', () => {
    const model = createMockMessageModel();
    const frame = makeCANFrame({ id: 0x200 });

    // Add a stop filter that blocks ID 0x200
    useFilterStore.getState().addRule({
      id: 'block-200',
      name: 'Block 0x200',
      type: 'stop',
      enabled: true,
      priority: 1,
      criteria: { idMin: 0x200, idMax: 0x200 },
    });

    renderHook(() =>
      useReplayPipeline({
        messageModel: model,
        visualizationEngine: null,
        decoder: null,
        interpretationActive: false,
      }),
    );

    capturedCallback!(frame);

    // Frame should be blocked — not added to model
    expect(model.addFrame).not.toHaveBeenCalled();
  });

  it('passes frames through when filter allows them (Req 12.4)', () => {
    const model = createMockMessageModel();
    const frame = makeCANFrame({ id: 0x100 });

    // Add a pass filter for ID 0x100
    useFilterStore.getState().addRule({
      id: 'pass-100',
      name: 'Pass 0x100',
      type: 'pass',
      enabled: true,
      priority: 1,
      criteria: { idMin: 0x100, idMax: 0x100 },
    });

    renderHook(() =>
      useReplayPipeline({
        messageModel: model,
        visualizationEngine: null,
        decoder: null,
        interpretationActive: false,
      }),
    );

    capturedCallback!(frame);

    expect(model.addFrame).toHaveBeenCalledTimes(1);
  });

  it('feeds decoded signals to visualization engine when interpretation is active (Req 12.3)', () => {
    const model = createMockMessageModel();
    const vizEngine = createMockVizEngine();
    const decodedSignals: DecodedSignal[] = [
      { name: 'EngineSpeed', raw: 3000, physical: 3000, unit: 'rpm' },
      { name: 'Throttle', raw: 50, physical: 50, unit: '%' },
    ];
    const decoder = createMockDecoder(decodedSignals);
    const frame = makeCANFrame({ timestamp: 5000 });

    renderHook(() =>
      useReplayPipeline({
        messageModel: model,
        visualizationEngine: vizEngine,
        decoder,
        interpretationActive: true,
      }),
    );

    capturedCallback!(frame);

    // Should have called appendData for each decoded signal
    expect(vizEngine.appendData).toHaveBeenCalledTimes(2);
    expect(vizEngine.appendData).toHaveBeenCalledWith('EngineSpeed', 5000, 3000);
    expect(vizEngine.appendData).toHaveBeenCalledWith('Throttle', 5000, 50);
  });

  it('does NOT feed signals to visualization when interpretation is inactive', () => {
    const model = createMockMessageModel();
    const vizEngine = createMockVizEngine();
    const decoder = createMockDecoder([
      { name: 'EngineSpeed', raw: 3000, physical: 3000, unit: 'rpm' },
    ]);
    const frame = makeCANFrame();

    renderHook(() =>
      useReplayPipeline({
        messageModel: model,
        visualizationEngine: vizEngine,
        decoder,
        interpretationActive: false,
      }),
    );

    capturedCallback!(frame);

    expect(vizEngine.appendData).not.toHaveBeenCalled();
  });

  it('does NOT feed signals to visualization when decoder is null', () => {
    const model = createMockMessageModel();
    const vizEngine = createMockVizEngine();
    const frame = makeCANFrame();

    renderHook(() =>
      useReplayPipeline({
        messageModel: model,
        visualizationEngine: vizEngine,
        decoder: null,
        interpretationActive: true,
      }),
    );

    capturedCallback!(frame);

    expect(vizEngine.appendData).not.toHaveBeenCalled();
  });

  it('handles null messageModel gracefully', () => {
    const frame = makeCANFrame();

    renderHook(() =>
      useReplayPipeline({
        messageModel: null,
        visualizationEngine: null,
        decoder: null,
        interpretationActive: false,
      }),
    );

    // Should not throw
    expect(() => capturedCallback!(frame)).not.toThrow();
  });

  it('handles decoder returning null (unknown frame ID)', () => {
    const model = createMockMessageModel();
    const vizEngine = createMockVizEngine();
    const decoder = createMockDecoder(null); // returns null for unknown IDs
    const frame = makeCANFrame();

    renderHook(() =>
      useReplayPipeline({
        messageModel: model,
        visualizationEngine: vizEngine,
        decoder,
        interpretationActive: true,
      }),
    );

    capturedCallback!(frame);

    // Frame still goes to message model
    expect(model.addFrame).toHaveBeenCalledTimes(1);
    // But no signal data to viz engine
    expect(vizEngine.appendData).not.toHaveBeenCalled();
  });
});
