'use client';

/**
 * Visualization Panel — WebGL signal graph wrapper
 *
 * Bridges the WebGLVisualizationEngine to a React component for use
 * inside dockview panels. Uses refs for all high-frequency updates
 * to avoid React re-renders. Subscribes to the hardware store for
 * live frame data and decodes simulated signal values.
 *
 * Requirements: 10.1, 10.3, 10.4, 10.5, 10.12
 */

import { useRef, useEffect, useCallback } from 'react';
import { useHardwareStore } from '@/stores/hardware';
import { WebGLVisualizationEngine } from '@/lib/visualization/engine';
import type { VisualizationConfig, SignalTraceConfig } from '@/lib/visualization/types';
import { DEFAULT_EASING_CONFIG } from '@/lib/visualization/types';

// ---------------------------------------------------------------------------
// Demo signal trace configs (match useVirtualBus demo messages)
// ---------------------------------------------------------------------------

const DEMO_SIGNALS: SignalTraceConfig[] = [
  { signalName: 'EngineRPM', color: '#ef4444', yAxisId: 'left', yMin: 0, yMax: 7000 },
  { signalName: 'VehicleSpeed', color: '#3b82f6', yAxisId: 'right-1', yMin: 0, yMax: 250 },
  { signalName: 'SteeringAngle', color: '#10b981', yAxisId: 'right-2', yMin: -600, yMax: 600 },
];

const DEMO_VIZ_CONFIG: VisualizationConfig = {
  signals: DEMO_SIGNALS,
  timeWindow: 10,
  refreshRate: 30,
  easingConfig: DEFAULT_EASING_CONFIG,
  touchEnabled: true,
};

/**
 * Extract a rough "signal value" from a raw CAN frame's data bytes.
 * Without a DBC, we use the float32 fallback encoding that the
 * VirtualBusEngine uses when no DBC metadata is present.
 */
function extractDemoSignalValue(
  data: Uint8Array,
  signalIndex: number,
): number | null {
  const offset = signalIndex * 4;
  if (offset + 4 > data.length) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return view.getFloat32(offset, true);
}

/** Map message ID + signal index to signal name for demo mode. */
const DEMO_SIGNAL_MAP: Array<{ msgId: number; signalIndex: number; name: string }> = [
  { msgId: 0x100, signalIndex: 0, name: 'EngineRPM' },
  { msgId: 0x200, signalIndex: 0, name: 'VehicleSpeed' },
  { msgId: 0x300, signalIndex: 0, name: 'SteeringAngle' },
];

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function Visualization() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<WebGLVisualizationEngine | null>(null);
  const lastFrameCountRef = useRef(0);
  const startTimeRef = useRef(performance.now());

  // Initialize engine once container has real dimensions
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let disposed = false;

    const init = () => {
      if (disposed || engineRef.current) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return; // defer until layout is ready

      canvas.width = w;
      canvas.height = h;

      try {
        const engine = new WebGLVisualizationEngine(canvas);
        engine.configure(DEMO_VIZ_CONFIG);
        engineRef.current = engine;
        startTimeRef.current = performance.now();
      } catch (err) {
        console.warn('WebGL initialization failed:', err);
      }
    };

    // Try immediately, then observe for layout changes
    init();
    const observer = new ResizeObserver(() => init());
    observer.observe(container);

    return () => {
      disposed = true;
      observer.disconnect();
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  // Resize all canvas layers when container resizes
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        const h = Math.round(entry.contentRect.height);
        if (w <= 0 || h <= 0) continue;

        // Resize all canvas elements inside the container (data + overlays)
        const canvases = container.querySelectorAll('canvas');
        for (const c of canvases) {
          // Minimap has its own fixed height
          if (c.style.bottom === '0px') {
            c.width = w;
            // keep minimap height as-is
          } else {
            c.width = w;
            c.height = h;
          }
        }
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Subscribe to hardware store frames and feed data to engine
  useEffect(() => {
    let mounted = true;
    let rafId = 0;

    const tick = () => {
      if (!mounted) return;
      rafId = requestAnimationFrame(tick);

      const engine = engineRef.current;
      if (!engine) return;

      const frames = useHardwareStore.getState().frames;
      const prevCount = lastFrameCountRef.current;
      if (frames.length <= prevCount) return;

      const newFrames = frames.slice(prevCount);
      lastFrameCountRef.current = frames.length;
      const baseTime = startTimeRef.current;

      for (const frame of newFrames) {
        if (frame.type !== 'can' && frame.type !== 'canfd') continue;
        const timeSec = (frame.timestamp - baseTime) / 1000;

        for (const mapping of DEMO_SIGNAL_MAP) {
          if (frame.id !== mapping.msgId) continue;
          const value = extractDemoSignalValue(frame.data, mapping.signalIndex);
          if (value !== null) {
            engine.appendData(mapping.name, timeSec, value);
          }
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => { mounted = false; cancelAnimationFrame(rafId); };
  }, []);

  const handleAutoFit = useCallback(() => {
    engineRef.current?.autoFit();
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full"
      style={{ backgroundColor: 'var(--ss-bg)', overflow: 'hidden' }}
      data-testid="viz-panel"
    >
      <canvas
        ref={canvasRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />
      <div
        style={{
          position: 'absolute',
          top: 4,
          right: 8,
          display: 'flex',
          gap: 4,
          zIndex: 10,
        }}
      >
        <button
          type="button"
          onClick={handleAutoFit}
          aria-label="Auto-fit viewport"
          style={{
            padding: '2px 8px',
            fontSize: 10,
            borderRadius: 4,
            border: '1px solid var(--ss-border)',
            background: 'var(--ss-surface)',
            color: 'var(--ss-text-sec)',
            cursor: 'pointer',
            opacity: 0.8,
          }}
        >
          Fit
        </button>
      </div>
    </div>
  );
}
