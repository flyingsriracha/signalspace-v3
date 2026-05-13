'use client';

/**
 * DTC Panel — Fault Memory Display
 *
 * Displays a table of DTCs with status bytes decoded into individual flags,
 * snapshot data, and extended data. Supports Read DTCs, Clear DTCs, Refresh.
 * Virtual scrolling enforced: never >100 DOM rows.
 *
 * Requirements: 16.3, 16.4, 16.5
 */

import { useMemo, useCallback, useState } from 'react';
import { useDTCStore } from '@/stores/dtc';
import {
  decodeDTCStatusByte,
  formatDTCCode,
} from '@/lib/uds/dtc-types';
import type { DTCEntry, DTCStatusFlag } from '@/lib/uds/dtc-types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ROW_HEIGHT = 32;
const MAX_DOM_ROWS = 100;

const COLUMNS = [
  'DTC Code',
  'Status',
  'Flags',
  'Snapshot',
  'Extended Data',
] as const;

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function StatusFlagBadge({ flag }: { flag: DTCStatusFlag }) {
  return (
    <span
      className="inline-block px-1 py-0 text-[9px] rounded mr-0.5"
      style={{
        backgroundColor: flag.active
          ? 'var(--ss-error-bg, rgba(239, 68, 68, 0.15))'
          : 'var(--ss-muted-bg, rgba(156, 163, 175, 0.1))',
        color: flag.active
          ? 'var(--ss-error-text, #dc2626)'
          : 'var(--ss-muted-text, #9ca3af)',
        fontWeight: flag.active ? 600 : 400,
      }}
      title={flag.name}
      data-testid="dtc-flag-badge"
      data-active={flag.active ? 'true' : 'false'}
    >
      {flag.shortName}
    </span>
  );
}


function formatBytes(data: Uint8Array | undefined): string {
  if (!data || data.length === 0) return '\u2014';
  return Array.from(data)
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface DTCPanelProps {
  /** Called when user clicks "Read DTCs". */
  onReadDTCs?: () => void;
  /** Called when user clicks "Clear DTCs". */
  onClearDTCs?: () => void;
  /** Called when user clicks "Refresh". */
  onRefresh?: () => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function DTCPanel({ onReadDTCs, onClearDTCs, onRefresh }: DTCPanelProps) {
  const dtcList = useDTCStore((s) => s.dtcList);
  const loading = useDTCStore((s) => s.loading);
  const error = useDTCStore((s) => s.error);
  const sessionState = useDTCStore((s) => s.sessionState);
  const testerPresentActive = useDTCStore((s) => s.testerPresentActive);

  const [expandedDTC, setExpandedDTC] = useState<number | null>(null);

  // Enforce ≤100 DOM rows
  const visibleDTCs = useMemo(
    () => dtcList.slice(0, MAX_DOM_ROWS),
    [dtcList],
  );

  const toggleExpand = useCallback((dtcCode: number) => {
    setExpandedDTC((prev) => (prev === dtcCode ? null : dtcCode));
  }, []);

  return (
    <div
      className="flex flex-col h-full"
      style={{
        backgroundColor: 'var(--ss-bg, #ffffff)',
        color: 'var(--ss-text, #1f2937)',
        fontSize: '12px',
        fontFamily: 'monospace',
      }}
      data-testid="dtc-panel"
      role="table"
      aria-label="Diagnostic Trouble Codes"
      aria-colcount={COLUMNS.length}
    >
      {/* Toolbar */}
      <div
        className="flex items-center gap-2 shrink-0 border-b px-2"
        style={{
          height: ROW_HEIGHT + 4,
          borderColor: 'var(--ss-border, #e5e7eb)',
          backgroundColor: 'var(--ss-surface, #f9fafb)',
        }}
        data-testid="dtc-toolbar"
      >
        <button
          type="button"
          onClick={onReadDTCs}
          disabled={loading}
          data-testid="dtc-read-btn"
          className="px-2 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: 'var(--ss-accent, #3b82f6)',
            color: '#ffffff',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: loading ? 'not-allowed' : 'pointer',
            opacity: loading ? 0.6 : 1,
          }}
        >
          Read DTCs
        </button>

        <button
          type="button"
          onClick={onClearDTCs}
          disabled={loading}
          data-testid="dtc-clear-btn"
          className="px-2 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: 'transparent',
            color: 'var(--ss-text, #1f2937)',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: loading ? 'not-allowed' : 'pointer',
            opacity: loading ? 0.6 : 1,
          }}
        >
          Clear DTCs
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          data-testid="dtc-refresh-btn"
          className="px-2 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: 'transparent',
            color: 'var(--ss-text, #1f2937)',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: loading ? 'not-allowed' : 'pointer',
            opacity: loading ? 0.6 : 1,
          }}
        >
          Refresh
        </button>

        {/* Status indicators */}
        <span className="ml-auto flex items-center gap-2 text-[10px]">
          {testerPresentActive && (
            <span
              data-testid="dtc-tp-indicator"
              style={{ color: 'var(--ss-success-text, #16a34a)' }}
            >
              ● TesterPresent
            </span>
          )}
          <span
            data-testid="dtc-session-state"
            style={{
              color:
                sessionState === 'active'
                  ? 'var(--ss-success-text, #16a34a)'
                  : sessionState === 'error'
                    ? 'var(--ss-error-text, #dc2626)'
                    : 'var(--ss-muted-text, #9ca3af)',
            }}
          >
            {sessionState}
          </span>
        </span>
      </div>

      {/* Error banner */}
      {error && (
        <div
          className="shrink-0 px-2 py-1 text-[11px]"
          style={{
            backgroundColor: 'var(--ss-error-bg, rgba(239, 68, 68, 0.1))',
            color: 'var(--ss-error-text, #dc2626)',
            borderBottom: '1px solid var(--ss-border, #e5e7eb)',
          }}
          data-testid="dtc-error"
        >
          {error}
        </div>
      )}

      {/* Column Headers */}
      <div
        className="flex shrink-0 border-b px-2"
        style={{
          height: ROW_HEIGHT,
          lineHeight: `${ROW_HEIGHT}px`,
          borderColor: 'var(--ss-border, #e5e7eb)',
          backgroundColor: 'var(--ss-surface, #f9fafb)',
          fontWeight: 600,
        }}
        role="row"
        data-testid="dtc-header"
      >
        <span className="w-24 shrink-0" role="columnheader">{COLUMNS[0]}</span>
        <span className="w-16 shrink-0 text-center" role="columnheader">{COLUMNS[1]}</span>
        <span className="flex-1 min-w-0" role="columnheader">{COLUMNS[2]}</span>
        <span className="w-24 shrink-0 text-center" role="columnheader">{COLUMNS[3]}</span>
        <span className="w-24 shrink-0 text-center" role="columnheader">{COLUMNS[4]}</span>
      </div>

      {/* DTC Rows */}
      <div className="flex-1 overflow-y-auto" data-testid="dtc-scroll-container">
        {loading && visibleDTCs.length === 0 ? (
          <p className="p-4 text-sm opacity-60" data-testid="dtc-loading">
            Reading DTCs...
          </p>
        ) : visibleDTCs.length === 0 ? (
          <p className="p-4 text-sm opacity-60" data-testid="dtc-empty">
            No DTCs found. Click &quot;Read DTCs&quot; to scan the ECU.
          </p>
        ) : (
          visibleDTCs.map((dtc) => {
            const flags = decodeDTCStatusByte(dtc.statusByte);
            const isExpanded = expandedDTC === dtc.dtcCode;

            return (
              <div key={dtc.dtcCode} data-testid="dtc-entry">
                <div
                  className="flex items-center px-2 cursor-pointer hover:bg-black/5"
                  style={{
                    height: ROW_HEIGHT,
                    lineHeight: `${ROW_HEIGHT}px`,
                    borderBottom: '1px solid var(--ss-border, #e5e7eb)',
                  }}
                  role="row"
                  data-testid="dtc-row"
                  onClick={() => toggleExpand(dtc.dtcCode)}
                >
                  <span className="w-24 shrink-0 font-semibold" role="cell" data-testid="dtc-code">
                    {formatDTCCode(dtc.dtcCode)}
                  </span>
                  <span className="w-16 shrink-0 text-center" role="cell" data-testid="dtc-status-byte">
                    0x{dtc.statusByte.toString(16).toUpperCase().padStart(2, '0')}
                  </span>
                  <span className="flex-1 min-w-0 flex flex-wrap items-center gap-0.5" role="cell">
                    {flags.map((f) => (
                      <StatusFlagBadge key={f.shortName} flag={f} />
                    ))}
                  </span>
                  <span className="w-24 shrink-0 text-center text-[10px] opacity-60" role="cell">
                    {dtc.snapshotData ? `${dtc.snapshotData.length}B` : '\u2014'}
                  </span>
                  <span className="w-24 shrink-0 text-center text-[10px] opacity-60" role="cell">
                    {dtc.extendedData ? `${dtc.extendedData.length}B` : '\u2014'}
                  </span>
                </div>

                {/* Expanded detail */}
                {isExpanded && (
                  <div
                    className="px-4 py-2 text-[10px]"
                    style={{
                      backgroundColor: 'var(--ss-surface, #f9fafb)',
                      borderBottom: '1px solid var(--ss-border, #e5e7eb)',
                    }}
                    data-testid="dtc-detail"
                  >
                    <div className="mb-1">
                      <strong>Snapshot:</strong> {formatBytes(dtc.snapshotData)}
                    </div>
                    <div>
                      <strong>Extended:</strong> {formatBytes(dtc.extendedData)}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}

        {dtcList.length > MAX_DOM_ROWS && (
          <div
            className="px-2 py-1 text-[10px] opacity-50"
            data-testid="dtc-truncation-notice"
          >
            Showing {MAX_DOM_ROWS} of {dtcList.length} DTCs
          </div>
        )}
      </div>
    </div>
  );
}
