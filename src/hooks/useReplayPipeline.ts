/**
 * useReplayPipeline — Wires replay frame emissions through the filter
 * engine and into the visualization signal data store and Message Window.
 *
 * Subscribes to the replay store's frame callback, applies the filter
 * store's `applyFilters`, feeds filtered frames to:
 *   1. The visualization engine (via `appendData` per decoded signal)
 *   2. The Message Window model (via `addFrame`)
 *   3. The Signal Watch store (via `updateSignalValues`)
 *
 * Requirements: 12.3, 12.4
 */

import { useEffect, useRef, useCallback } from 'react';
import { useReplayStore } from '@/stores/replay';
import { useFilterStore } from '@/stores/filters';
import { useSignalWatchStore } from '@/stores/signal-watch';
import type { TimestampedFrame } from '@/types/frames';
import type { MessageWindowModel } from '@/lib/protocols/message-window';
import type { WebGLVisualizationEngine } from '@/lib/visualization';
import type { SignalDecoder } from '@/lib/protocols/signal-decoder';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ReplayPipelineConfig {
  /** Message Window model to feed filtered frames into. */
  messageModel: MessageWindowModel | null;
  /** Visualization engine to feed decoded signal data into. */
  visualizationEngine: WebGLVisualizationEngine | null;
  /** Signal decoder for extracting signal values from frames. */
  decoder: SignalDecoder | null;
  /** Whether signal interpretation is active. */
  interpretationActive: boolean;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useReplayPipeline({
  messageModel,
  visualizationEngine,
  decoder,
  interpretationActive,
}: ReplayPipelineConfig): void {
  const onFrame = useReplayStore((s) => s.onFrame);
  const applyFilters = useFilterStore((s) => s.applyFilters);
  const updateSignalValues = useSignalWatchStore((s) => s.updateSignalValues);

  // Keep mutable refs so the callback always sees latest values
  // without re-registering on every render.
  const messageModelRef = useRef(messageModel);
  const vizEngineRef = useRef(visualizationEngine);
  const decoderRef = useRef(decoder);
  const interpretRef = useRef(interpretationActive);
  const applyFiltersRef = useRef(applyFilters);
  const updateSignalValuesRef = useRef(updateSignalValues);

  messageModelRef.current = messageModel;
  vizEngineRef.current = visualizationEngine;
  decoderRef.current = decoder;
  interpretRef.current = interpretationActive;
  applyFiltersRef.current = applyFilters;
  updateSignalValuesRef.current = updateSignalValues;

  const handleFrame = useCallback((frame: TimestampedFrame) => {
    // Apply filter rules — same engine as live mode (Req 12.4)
    const filtered = applyFiltersRef.current([frame]);
    if (filtered.length === 0) return;

    const passed = filtered[0];

    // Feed to Message Window model
    messageModelRef.current?.addFrame(passed);

    // Feed to Signal Watch store
    updateSignalValuesRef.current(passed);

    // Feed decoded signals to visualization engine (Req 12.3)
    if (interpretRef.current && decoderRef.current && vizEngineRef.current) {
      const signals = decoderRef.current.decodeFrame(passed);
      if (signals) {
        for (const sig of signals) {
          vizEngineRef.current.appendData(
            sig.name,
            passed.timestamp,
            sig.physical,
          );
        }
      }
    }
  }, []);

  useEffect(() => {
    onFrame(handleFrame);
    return () => {
      onFrame(null);
    };
  }, [onFrame, handleFrame]);
}
