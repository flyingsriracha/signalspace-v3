'use client';

/**
 * State Tracker Panel — Component 20
 *
 * Displays signal state transitions as colored horizontal bars on a
 * shared timeline. Canvas-based rendering for performance (never >100 DOM rows).
 * Supports both live measurement and offline replay data sources.
 *
 * Requirements: 20.1, 20.2, 20.3, 20.4
 */

import { useRef, useEffect, useCallback, useState } from 'react';
import { StateTrackerEngine } from '@/lib/state-tracker/engine';
import type { StateDefinition } from '@/lib/state-tracker/types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ROW_HEIGHT = 28;
const LABEL_WIDTH = 160;
const HEADER_HEIGHT = 24;
const CURSOR_COLOR = 'rgba(59, 130, 246, 0.8)';
const UNKNOWN_STATE_COLOR = '#d1d5db';
const MIN_TIME_RANGE = 0.001;

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface StateTrackerProps {
  /** The engine instance providing state data. */
  engine: StateTrackerEngine;
  /** Data source mode. */
  mode: 'live' | 'replay';
  /** Optional fixed time range for replay mode. */
  timeRange?: { start: number; end: number };
  /** External cursor timestamp (for cross-panel alignment). */
  cursorTimestamp?: number;
  /** Callback when cursor moves within this panel. */
  onCursorChange?: (timestamp: number | null) => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getStateColor(
  states: readonly StateDefinition[],
  value: number,
): string {
  const def = states.find((s) => s.value === value);
  return def?.color ?? UNKNOWN_STATE_COLOR;
}

function getStateLabel(
  states: readonly StateDefinition[],
  value: number,
): string {
  const def = states.find((s) => s.value === value);
  return def?.label ?? `${value}`;
}

function computeTimeRange(
  engine: StateTrackerEngine,
  fixedRange?: { start: number; end: number },
): { start: number; end: number } {
  if (fixedRange) return fixedRange;

  let min = Infinity;
  let max = -Infinity;

  for (const entry of engine.getEntries()) {
    for (const t of entry.transitions) {
      if (t.timestamp < min) min = t.timestamp;
      if (t.timestamp > max) max = t.timestamp;
    }
  }

  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { start: 0, end: 1 };
  }

  const range = max - min || 1;
  return { start: min - range * 0.05, end: max + range * 0.05 };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function StateTracker({
  engine,
  mode,
  timeRange: fixedTimeRange,
  cursorTimestamp,
  onCursorChange,
}: StateTrackerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);
  const xToTimeRef = useRef<((x: number) => number) | null>(null);
  const [localCursorTs, setLocalCursorTs] = useState<number | null>(null);

  // Effective cursor: external takes priority, then local mouse hover
  const effectiveCursor = cursorTimestamp ?? localCursorTs;

  // -----------------------------------------------------------------------
  // Canvas rendering
  // -----------------------------------------------------------------------

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();
    const w = rect.width;
    const entries = engine.getEntries();
    const h = HEADER_HEIGHT + entries.length * ROW_HEIGHT;

    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const range = computeTimeRange(engine, fixedTimeRange);
    const timeSpan = Math.max(range.end - range.start, MIN_TIME_RANGE);
    const barAreaWidth = w - LABEL_WIDTH;

    const timeToX = (t: number): number =>
      LABEL_WIDTH + ((t - range.start) / timeSpan) * barAreaWidth;

    const xToTime = (x: number): number =>
      range.start + ((x - LABEL_WIDTH) / barAreaWidth) * timeSpan;

    xToTimeRef.current = xToTime;

    // --- Header row ---
    ctx.fillStyle = '#f9fafb';
    ctx.fillRect(0, 0, w, HEADER_HEIGHT);
    ctx.fillStyle = '#1f2937';
    ctx.font = '10px monospace';
    ctx.textBaseline = 'middle';

    const tickCount = Math.max(2, Math.floor(barAreaWidth / 100));
    for (let i = 0; i <= tickCount; i++) {
      const t = range.start + (i / tickCount) * timeSpan;
      const x = timeToX(t);
      ctx.fillStyle = '#1f2937';
      ctx.fillText(t.toFixed(3) + 's', x, HEADER_HEIGHT / 2);
      ctx.strokeStyle = '#e5e7eb';
      ctx.beginPath();
      ctx.moveTo(x, HEADER_HEIGHT);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    // --- Signal rows ---
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const y = HEADER_HEIGHT + i * ROW_HEIGHT;

      ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#f9fafb';
      ctx.fillRect(0, y, w, ROW_HEIGHT);

      ctx.strokeStyle = '#e5e7eb';
      ctx.beginPath();
      ctx.moveTo(0, y + ROW_HEIGHT);
      ctx.lineTo(w, y + ROW_HEIGHT);
      ctx.stroke();

      ctx.fillStyle = '#1f2937';
      ctx.font = '11px monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText(entry.signal.signalName.slice(0, 20), 4, y + ROW_HEIGHT / 2);

      const transitions = entry.transitions;
      if (transitions.length === 0) continue;

      const barY = y + 4;
      const barH = ROW_HEIGHT - 8;

      for (let j = 0; j < transitions.length; j++) {
        const t = transitions[j];
        const nextTs = j + 1 < transitions.length
          ? transitions[j + 1].timestamp
          : range.end;

        const x1 = Math.max(timeToX(t.timestamp), LABEL_WIDTH);
        const x2 = Math.min(timeToX(nextTs), w);
        if (x2 <= x1) continue;

        ctx.fillStyle = getStateColor(entry.signal.states, t.toState);
        ctx.fillRect(x1, barY, x2 - x1, barH);

        const segWidth = x2 - x1;
        if (segWidth > 30) {
          const label = getStateLabel(entry.signal.states, t.toState);
          ctx.fillStyle = '#ffffff';
          ctx.font = '9px monospace';
          ctx.textBaseline = 'middle';
          const textWidth = ctx.measureText(label).width;
          if (textWidth < segWidth - 4) {
            ctx.fillText(label, x1 + (segWidth - textWidth) / 2, barY + barH / 2);
          }
        }
      }
    }

    // --- Vertical cursor line ---
    if (effectiveCursor !== null && effectiveCursor !== undefined) {
      const cx = timeToX(effectiveCursor);
      if (cx >= LABEL_WIDTH && cx <= w) {
        ctx.strokeStyle = CURSOR_COLOR;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(cx, HEADER_HEIGHT);
        ctx.lineTo(cx, h);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 1;

        ctx.fillStyle = CURSOR_COLOR;
        ctx.font = '10px monospace';
        ctx.fillText(effectiveCursor.toFixed(4) + 's', cx + 4, HEADER_HEIGHT - 4);

        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const state = engine.getStateAtTime(entry.signal.signalName, effectiveCursor);
          if (!Number.isNaN(state)) {
            const label = getStateLabel(entry.signal.states, state);
            const y = HEADER_HEIGHT + i * ROW_HEIGHT;
            ctx.fillStyle = CURSOR_COLOR;
            ctx.font = 'bold 10px monospace';
            ctx.fillText(label, cx + 4, y + ROW_HEIGHT / 2);
          }
        }
      }
    }
  }, [engine, fixedTimeRange, effectiveCursor]);

  // -----------------------------------------------------------------------
  // Animation loop (live) or single render (replay)
  // -----------------------------------------------------------------------

  useEffect(() => {
    if (mode === 'live') {
      const tick = () => {
        render();
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafRef.current);
    } else {
      render();
    }
  }, [mode, render]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => {
      if (mode === 'replay') render();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [mode, render]);

  // -----------------------------------------------------------------------
  // Mouse interaction — cursor tracking
  // -----------------------------------------------------------------------

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      if (x < LABEL_WIDTH) {
        setLocalCursorTs(null);
        onCursorChange?.(null);
        return;
      }
      const xToTime = xToTimeRef.current;
      if (xToTime) {
        const ts = xToTime(x);
        setLocalCursorTs(ts);
        onCursorChange?.(ts);
      }
    },
    [onCursorChange],
  );

  const handleMouseLeave = useCallback(() => {
    setLocalCursorTs(null);
    onCursorChange?.(null);
  }, [onCursorChange]);

  return (
    <div
      ref={containerRef}
      className="flex flex-col h-full w-full overflow-auto"
      style={{
        backgroundColor: 'var(--ss-bg, #ffffff)',
        color: 'var(--ss-text, #1f2937)',
      }}
      data-testid="state-tracker-panel"
    >
      <canvas
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        style={{ display: 'block', cursor: 'crosshair' }}
        data-testid="state-tracker-canvas"
      />
    </div>
  );
}
