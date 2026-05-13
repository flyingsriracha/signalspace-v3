'use client';

/**
 * Panel Catalog — Modal overlay matching mockup design
 *
 * 2-column grid, search input, emoji icons, PoC/Stable badges.
 * Centered modal with backdrop blur.
 *
 * Requirements: 21.1, 21.3
 */

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import type { PanelType } from '@/lib/workspace';

// ---------------------------------------------------------------------------
// Catalog entries with emoji icons and phase badges
// ---------------------------------------------------------------------------

interface CatalogEntry {
  id: PanelType;
  icon: string;
  title: string;
  description: string;
  phase: 'poc' | 'stable';
}

const CATALOG: CatalogEntry[] = [
  { id: 'message-window', icon: '📋', title: 'Message Window', description: 'Live bus traffic with decoded signals, append/overwrite modes', phase: 'poc' },
  { id: 'visualization', icon: '📈', title: 'Visualization', description: 'WebGL time-series graphs with cursors, markers, minimap', phase: 'poc' },
  { id: 'signal-watch', icon: '👁', title: 'Signal Watch', description: 'Real-time signal values with min/max tracking', phase: 'poc' },
  { id: 'bus-statistics', icon: '📊', title: 'Bus Statistics', description: 'Bus load, frame rate, error counts per channel', phase: 'poc' },
  { id: 'hardware', icon: '🔧', title: 'Hardware', description: 'WebUSB adapters, Virtual CAN, Local Bridge status', phase: 'poc' },
  { id: 'filter', icon: '🔍', title: 'Filter', description: 'Pass/stop filters by ID, channel, direction', phase: 'poc' },
  { id: 'recordings', icon: '💾', title: 'Recordings', description: 'MDF4 recording sessions, local and cloud files', phase: 'poc' },
  { id: 'virtual-bus-config', icon: '🔮', title: 'Virtual Bus Config', description: 'Configure simulated CAN frames, DBC-driven generation', phase: 'poc' },
  { id: 'signal-discovery', icon: '🔬', title: 'Signal Discovery', description: 'Byte heatmap, bit analysis, auto DBC generation', phase: 'stable' },
  { id: 'replay', icon: '📂', title: 'BLF/ASC Import', description: 'Import Vector CANoe log files for replay', phase: 'stable' },
  { id: 'state-tracker', icon: '📐', title: 'State Tracker', description: 'Signal state transitions as colored timeline bars', phase: 'stable' },
  { id: 'script-editor', icon: '📝', title: 'Script Editor', description: 'JS/TS automation with SignalSpace API access', phase: 'stable' },
  { id: 'ai-copilot', icon: '🤖', title: 'AI Copilot', description: 'Natural language script generation, anomaly detection', phase: 'stable' },
  { id: 'dtc-panel', icon: '🚨', title: 'DTC Panel', description: 'UDS diagnostic trouble codes, read/clear DTCs', phase: 'stable' },
  { id: 'flash-workflow', icon: '⚡', title: 'Flash Workflow', description: 'ECU firmware flashing via UDS bootloader', phase: 'stable' },
  { id: 'xcp-session', icon: '🎛', title: 'XCP Session', description: 'ECU measurement and calibration via XCP', phase: 'stable' },
];

// ---------------------------------------------------------------------------
// Panel Catalog
// ---------------------------------------------------------------------------

export interface PanelCatalogProps {
  onAddPanel: (type: PanelType) => void;
  onClose: () => void;
}

export function PanelCatalog({ onAddPanel, onClose }: PanelCatalogProps) {
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  const filtered = useMemo(() => {
    if (!query.trim()) return CATALOG;
    const lower = query.toLowerCase();
    return CATALOG.filter(
      (e) => e.title.toLowerCase().includes(lower) || e.description.toLowerCase().includes(lower),
    );
  }, [query]);

  const handleAdd = useCallback(
    (id: PanelType) => {
      onAddPanel(id);
      onClose();
    },
    [onAddPanel, onClose],
  );

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'var(--ss-overlay)',
        zIndex: 200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backdropFilter: 'blur(4px)',
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="presentation"
    >
      <div
        style={{
          background: 'var(--ss-surface)',
          border: '1px solid var(--ss-border)',
          borderRadius: 12,
          width: 580,
          maxHeight: '72vh',
          boxShadow: 'var(--ss-shadow-lg)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
        role="dialog"
        aria-label="Panel Catalog"
      >
        {/* Header with search */}
        <div
          style={{
            padding: '14px 16px',
            borderBottom: '1px solid var(--ss-border-lt)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <input
            ref={searchRef}
            type="text"
            placeholder="Search panels…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{
              flex: 1,
              padding: '7px 10px',
              border: '1px solid var(--ss-border)',
              borderRadius: 5,
              background: 'var(--ss-bg)',
              color: 'var(--ss-text)',
              fontSize: 13,
              outline: 'none',
              fontFamily: 'inherit',
            }}
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel catalog"
            style={{
              width: 28,
              height: 28,
              border: 'none',
              background: 'none',
              color: 'var(--ss-text-muted)',
              cursor: 'pointer',
              fontSize: 16,
              borderRadius: 5,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            ✕
          </button>
        </div>

        {/* Grid */}
        <div
          style={{
            padding: '12px 16px',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 8,
            overflowY: 'auto',
          }}
        >
          {filtered.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => handleAdd(entry.id)}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                padding: 10,
                border: '1px solid var(--ss-border-lt)',
                borderRadius: 7,
                cursor: 'pointer',
                transition: 'all .12s',
                background: 'transparent',
                textAlign: 'left',
                fontFamily: 'inherit',
                color: 'var(--ss-text)',
              }}
              aria-label={`Add ${entry.title} panel`}
            >
              <span
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 7,
                  background: 'var(--ss-surface-alt)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 15,
                  flexShrink: 0,
                }}
              >
                {entry.icon}
              </span>
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 1 }}>
                  {entry.title}{' '}
                  <span
                    style={{
                      display: 'inline-block',
                      fontSize: 8,
                      padding: '1px 5px',
                      borderRadius: 3,
                      fontWeight: 700,
                      background: entry.phase === 'poc' ? 'var(--ss-accent)' : 'var(--ss-warn)',
                      color: entry.phase === 'poc' ? '#fff' : '#000',
                    }}
                  >
                    {entry.phase === 'poc' ? 'PoC' : 'Stable'}
                  </span>
                </div>
                <div style={{ fontSize: 10, color: 'var(--ss-text-muted)', lineHeight: 1.3 }}>
                  {entry.description}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
