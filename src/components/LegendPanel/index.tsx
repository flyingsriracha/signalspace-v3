/**
 * LegendPanel — Collapsible legend with visibility toggles, axis assignment,
 * and current value display for the visualization engine (Req 10.15).
 *
 * Uses refs and direct DOM updates for current values to avoid React
 * re-renders at display refresh rate.
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { WebGLVisualizationEngine } from '@/lib/visualization';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface LegendPanelProps {
  engine: WebGLVisualizationEngine;
  /** Available Y-axis IDs for the axis assignment dropdown. */
  yAxisIds?: string[];
  /** Callback when user changes a signal's Y-axis assignment. */
  onAxisChange?: (signalName: string, newAxisId: string) => void;
}

interface SignalEntry {
  name: string;
  color: string;
  yAxisId: string;
  timeAxisId: string;
  hidden: boolean;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function LegendPanel({ engine, yAxisIds, onAxisChange }: LegendPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [signals, setSignals] = useState<SignalEntry[]>([]);
  const valueRefsMap = useRef<Map<string, HTMLSpanElement>>(new Map());
  const rafRef = useRef<number | null>(null);

  // Sync signal list from engine (low frequency — only on mount / config change)
  const syncSignals = useCallback(() => {
    const info = engine.getSignalInfo();
    setSignals(info.map((s) => ({
      name: s.name,
      color: s.color,
      yAxisId: s.yAxisId,
      timeAxisId: s.timeAxisId,
      hidden: s.hidden,
    })));
  }, [engine]);

  useEffect(() => {
    syncSignals();
  }, [syncSignals]);

  // High-frequency current value updates via rAF + direct DOM writes
  useEffect(() => {
    const update = () => {
      const info = engine.getSignalInfo();
      for (const s of info) {
        const el = valueRefsMap.current.get(s.name);
        if (el) {
          el.textContent = s.currentValue !== null ? s.currentValue.toFixed(3) : '—';
        }
      }
      rafRef.current = requestAnimationFrame(update);
    };
    rafRef.current = requestAnimationFrame(update);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [engine]);

  const handleToggleVisibility = (index: number) => {
    engine.toggleSignalVisibility(index);
    syncSignals();
  };

  const handleAxisChange = (signalName: string, newAxisId: string) => {
    onAxisChange?.(signalName, newAxisId);
  };

  const axisOptions = yAxisIds ?? engine.getYAxisIds();

  return (
    <div
      className="ss-legend-panel"
      style={{
        position: 'absolute',
        top: '8px',
        right: '8px',
        zIndex: 20,
        background: 'var(--ss-surface, rgba(30,30,30,0.92))',
        border: '1px solid var(--ss-border, rgba(128,128,128,0.3))',
        borderRadius: '6px',
        color: 'var(--ss-text, #e0e0e0)',
        fontSize: '12px',
        fontFamily: 'monospace',
        minWidth: collapsed ? 'auto' : '220px',
        maxWidth: '320px',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      {/* Header with collapse toggle */}
      <button
        onClick={() => setCollapsed((c) => !c)}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          padding: '6px 10px',
          background: 'transparent',
          border: 'none',
          color: 'inherit',
          cursor: 'pointer',
          fontSize: '12px',
          fontFamily: 'inherit',
        }}
        aria-expanded={!collapsed}
        aria-label="Toggle legend panel"
      >
        <span style={{ fontWeight: 600 }}>Legend</span>
        <span>{collapsed ? '▸' : '▾'}</span>
      </button>

      {/* Signal list */}
      {!collapsed && (
        <div style={{ padding: '0 8px 8px' }}>
          {signals.map((signal, idx) => (
            <div
              key={signal.name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '3px 0',
                opacity: signal.hidden ? 0.4 : 1,
              }}
            >
              {/* Visibility checkbox */}
              <input
                type="checkbox"
                checked={!signal.hidden}
                onChange={() => handleToggleVisibility(idx)}
                aria-label={`Toggle ${signal.name} visibility`}
                style={{ margin: 0, cursor: 'pointer' }}
              />

              {/* Color swatch */}
              <span
                style={{
                  display: 'inline-block',
                  width: '10px',
                  height: '10px',
                  borderRadius: '2px',
                  backgroundColor: signal.color,
                  flexShrink: 0,
                }}
              />

              {/* Signal name */}
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {signal.name}
              </span>

              {/* Current value (updated via rAF, not React) */}
              <span
                ref={(el) => {
                  if (el) valueRefsMap.current.set(signal.name, el);
                }}
                style={{ minWidth: '60px', textAlign: 'right', color: signal.color }}
              >
                —
              </span>

              {/* Y-axis assignment dropdown */}
              {axisOptions.length > 1 && (
                <select
                  value={signal.yAxisId}
                  onChange={(e) => handleAxisChange(signal.name, e.target.value)}
                  style={{
                    background: 'var(--ss-bg, #1a1a1a)',
                    color: 'inherit',
                    border: '1px solid var(--ss-border, rgba(128,128,128,0.3))',
                    borderRadius: '3px',
                    fontSize: '10px',
                    padding: '1px 2px',
                    cursor: 'pointer',
                  }}
                  aria-label={`Y-axis for ${signal.name}`}
                >
                  {axisOptions.map((id) => (
                    <option key={id} value={id}>{id}</option>
                  ))}
                </select>
              )}
            </div>
          ))}

          {/* Time axis info for multi-sample-rate */}
          {(() => {
            const timeAxes = engine.getTimeAxisIds();
            if (timeAxes.length <= 1) return null;
            return (
              <div style={{ marginTop: '6px', paddingTop: '4px', borderTop: '1px solid var(--ss-border, rgba(128,128,128,0.2))', fontSize: '10px', color: 'rgba(200,200,200,0.6)' }}>
                Time axes: {timeAxes.join(', ')}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
