/**
 * Signal Discovery Panel — Component 22 UI
 *
 * Three-section layout:
 *   1. Byte Heatmap — grid of colored cells per CAN ID showing change frequency
 *   2. Bit Drill-Down — 8-bit pattern analysis for a selected byte
 *   3. Signal Boundary Editor — editable list of discovered signals with DBC export
 *
 * Supports editing before DBC export (rename, adjust boundaries, change byte order,
 * merge/split/delete), incremental discovery with conflict resolution, and works
 * with live data, MDF4 replay, and BLF/ASC imports.
 *
 * Requirements: 29.1, 29.2, 29.8, 29.9, 29.10
 */

'use client';

import { useState, useMemo, useCallback } from 'react';
import { useDiscoveryStore } from '@/stores/discovery';
import { useHardwareStore } from '@/stores/hardware';
import { ByteHeatmapAnalyzer } from '@/lib/signal-discovery/analyzer';
import { BitAnalyzer } from '@/lib/signal-discovery/bit-analyzer';
import { SignalBoundaryDetector } from '@/lib/signal-discovery/boundary-detector';
import { DBCGenerator } from '@/lib/signal-discovery/dbc-generator';
import type { DiscoveredSignal, ByteHeatmapEntry, BitPattern } from '@/lib/signal-discovery/types';
import type { TimestampedFrame } from '@/types/frames';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CAN_DATA_BYTES = 8;
const BITS_PER_BYTE = 8;
/** Max signal rows rendered without virtual scrolling. */
const MAX_VISIBLE_SIGNALS = 100;

// ---------------------------------------------------------------------------
// Singleton analyzers (stateless, safe to reuse)
// ---------------------------------------------------------------------------

const heatmapAnalyzer = new ByteHeatmapAnalyzer();
const bitAnalyzer = new BitAnalyzer();
const boundaryDetector = new SignalBoundaryDetector();
const dbcGenerator = new DBCGenerator();

// ---------------------------------------------------------------------------
// Color helpers
// ---------------------------------------------------------------------------

function heatColor(frequency: number): string {
  const alpha = Math.min(Math.max(frequency, 0), 1);
  if (alpha < 0.01) return 'var(--ss-surface, #f8f8f8)';
  const r = Math.round(220 * alpha + 35);
  const g = Math.round(80 * (1 - alpha));
  const b = Math.round(60 * (1 - alpha));
  return `rgb(${r}, ${g}, ${b})`;
}

function patternBadgeColor(pattern: string): string {
  switch (pattern) {
    case 'toggle': return '#e67e22';
    case 'increment': return '#27ae60';
    case 'decrement': return '#2980b9';
    case 'periodic': return '#8e44ad';
    case 'random': return '#c0392b';
    case 'constant': return '#95a5a6';
    default: return '#7f8c8d';
  }
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

/** Byte Heatmap: 8-column grid per CAN ID, color = change frequency (Req 29.1) */
function ByteHeatmap({
  heatmapData,
  selectedCanId,
  selectedByteIndex,
  onSelectCanId,
  onSelectByte,
}: {
  heatmapData: Map<number, ByteHeatmapEntry[]>;
  selectedCanId: number | null;
  selectedByteIndex: number | null;
  onSelectCanId: (id: number) => void;
  onSelectByte: (canId: number, byteIdx: number) => void;
}) {
  const canIds = useMemo(() => [...heatmapData.keys()].sort((a, b) => a - b), [heatmapData]);
  const visibleIds = canIds.slice(0, MAX_VISIBLE_SIGNALS);

  return (
    <div data-testid="sd-heatmap" style={{ overflowY: 'auto', maxHeight: 300 }}>
      <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 12 }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left', padding: '2px 6px' }}>CAN ID</th>
            {Array.from({ length: CAN_DATA_BYTES }, (_, i) => (
              <th key={i} style={{ padding: '2px 4px', width: 40, textAlign: 'center' }}>B{i}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibleIds.map((canId) => {
            const entries = heatmapData.get(canId) ?? [];
            const isSelected = canId === selectedCanId;
            return (
              <tr
                key={canId}
                data-testid="sd-heatmap-row"
                style={{
                  cursor: 'pointer',
                  outline: isSelected ? '2px solid var(--ss-accent, #3b82f6)' : 'none',
                }}
                onClick={() => onSelectCanId(canId)}
              >
                <td style={{ padding: '2px 6px', fontFamily: 'monospace' }}>
                  0x{canId.toString(16).toUpperCase().padStart(3, '0')}
                </td>
                {entries.map((entry, i) => (
                  <td
                    key={i}
                    data-testid="sd-heatmap-cell"
                    style={{
                      backgroundColor: heatColor(entry.changeFrequency),
                      padding: '4px',
                      textAlign: 'center',
                      cursor: 'pointer',
                      border: isSelected && selectedByteIndex === i
                        ? '2px solid var(--ss-accent, #3b82f6)'
                        : '1px solid var(--ss-border, #e0e0e0)',
                      color: entry.changeFrequency > 0.5 ? '#fff' : 'var(--ss-text, #333)',
                    }}
                    title={`Byte ${i}: ${(entry.changeFrequency * 100).toFixed(1)}% change, ${entry.uniqueValues} unique`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectByte(canId, i);
                    }}
                  >
                    {entry.changeFrequency > 0.01
                      ? `${(entry.changeFrequency * 100).toFixed(0)}%`
                      : '—'}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {canIds.length > MAX_VISIBLE_SIGNALS && (
        <div style={{ padding: 4, fontSize: 11, color: '#888' }}>
          Showing {MAX_VISIBLE_SIGNALS} of {canIds.length} CAN IDs
        </div>
      )}
    </div>
  );
}

/** Bit Drill-Down: 8-bit pattern view for a selected byte (Req 29.2) */
function BitDrillDown({
  patterns,
  canId,
  byteIndex,
}: {
  patterns: BitPattern[];
  canId: number;
  byteIndex: number;
}) {
  return (
    <div data-testid="sd-bit-drilldown" style={{ padding: '4px 0' }}>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
        Bit patterns for 0x{canId.toString(16).toUpperCase()} byte {byteIndex}
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {patterns.map((p) => (
          <div
            key={p.bitIndex}
            data-testid="sd-bit-cell"
            style={{
              width: 48,
              padding: '4px 2px',
              textAlign: 'center',
              fontSize: 10,
              borderRadius: 4,
              backgroundColor: patternBadgeColor(p.pattern),
              color: '#fff',
            }}
            title={`Bit ${p.bitIndex}: ${p.pattern} (${p.toggleCount} toggles)`}
          >
            <div style={{ fontWeight: 700 }}>b{p.bitIndex}</div>
            <div>{p.pattern.slice(0, 4)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Single signal row editor (Req 29.9) */
function SignalRow({
  signal,
  allSignals,
  onUpdate,
  onDelete,
  onMerge,
  onSplit,
}: {
  signal: DiscoveredSignal;
  allSignals: DiscoveredSignal[];
  onUpdate: (id: string, updates: Partial<DiscoveredSignal>) => void;
  onDelete: (id: string) => void;
  onMerge: (idA: string, idB: string) => void;
  onSplit: (id: string, splitBit: number) => void;
}) {
  const [splitBitInput, setSplitBitInput] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');

  const mergeCandidates = allSignals.filter(
    (s) => s.id !== signal.id && s.canId === signal.canId,
  );

  return (
    <tr data-testid="sd-signal-row">
      <td style={{ padding: '2px 4px' }}>
        <input
          data-testid="sd-signal-name"
          type="text"
          value={signal.name}
          onChange={(e) => onUpdate(signal.id, { name: e.target.value })}
          style={{ width: 140, fontSize: 12, fontFamily: 'monospace' }}
        />
      </td>
      <td style={{ padding: '2px 4px', fontFamily: 'monospace', fontSize: 12 }}>
        0x{signal.canId.toString(16).toUpperCase()}
      </td>
      <td style={{ padding: '2px 4px' }}>
        <input
          data-testid="sd-signal-startbit"
          type="number"
          value={signal.startBit}
          min={0}
          max={63}
          onChange={(e) => onUpdate(signal.id, { startBit: Number(e.target.value) })}
          style={{ width: 48, fontSize: 12 }}
        />
      </td>
      <td style={{ padding: '2px 4px' }}>
        <input
          data-testid="sd-signal-bitlength"
          type="number"
          value={signal.bitLength}
          min={1}
          max={64}
          onChange={(e) => onUpdate(signal.id, { bitLength: Number(e.target.value) })}
          style={{ width: 48, fontSize: 12 }}
        />
      </td>
      <td style={{ padding: '2px 4px' }}>
        <select
          data-testid="sd-signal-byteorder"
          value={signal.byteOrder}
          onChange={(e) =>
            onUpdate(signal.id, {
              byteOrder: e.target.value as 'little_endian' | 'big_endian',
            })
          }
          style={{ fontSize: 12 }}
        >
          <option value="little_endian">LE</option>
          <option value="big_endian">BE</option>
        </select>
      </td>
      <td style={{ padding: '2px 4px', fontSize: 11 }}>{signal.signalType}</td>
      <td style={{ padding: '2px 4px', fontSize: 11 }}>
        {(signal.confidence * 100).toFixed(0)}%
      </td>
      <td style={{ padding: '2px 4px', whiteSpace: 'nowrap' }}>
        <button
          data-testid="sd-signal-delete"
          onClick={() => onDelete(signal.id)}
          style={{ fontSize: 11, marginRight: 2 }}
          title="Delete signal"
        >
          ✕
        </button>
        {mergeCandidates.length > 0 && (
          <>
            <select
              data-testid="sd-signal-merge-target"
              value={mergeTarget}
              onChange={(e) => setMergeTarget(e.target.value)}
              style={{ fontSize: 11, width: 80 }}
            >
              <option value="">merge…</option>
              {mergeCandidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {mergeTarget && (
              <button
                data-testid="sd-signal-merge"
                onClick={() => {
                  onMerge(signal.id, mergeTarget);
                  setMergeTarget('');
                }}
                style={{ fontSize: 11 }}
              >
                ⊕
              </button>
            )}
          </>
        )}
        {signal.bitLength > 1 && (
          <>
            <input
              data-testid="sd-signal-split-bit"
              type="number"
              placeholder="bit"
              value={splitBitInput}
              onChange={(e) => setSplitBitInput(e.target.value)}
              style={{ width: 36, fontSize: 11, marginLeft: 2 }}
              min={signal.startBit + 1}
              max={signal.startBit + signal.bitLength - 1}
            />
            <button
              data-testid="sd-signal-split"
              onClick={() => {
                const bit = Number(splitBitInput);
                if (bit > signal.startBit && bit < signal.startBit + signal.bitLength) {
                  onSplit(signal.id, bit);
                  setSplitBitInput('');
                }
              }}
              style={{ fontSize: 11 }}
              title="Split signal at bit"
            >
              ✂
            </button>
          </>
        )}
      </td>
    </tr>
  );
}

/** Conflict resolution banner (Req 29.10) */
function ConflictBanner({
  conflicts,
  onResolve,
}: {
  conflicts: Array<{
    signalId: string;
    existingSignal: DiscoveredSignal;
    newSignal: DiscoveredSignal;
    resolved: boolean;
  }>;
  onResolve: (signalId: string, choice: 'keep' | 'replace') => void;
}) {
  const unresolved = conflicts.filter((c) => !c.resolved);
  if (unresolved.length === 0) return null;

  return (
    <div
      data-testid="sd-conflicts"
      style={{
        padding: '6px 8px',
        backgroundColor: '#fef3cd',
        border: '1px solid #ffc107',
        borderRadius: 4,
        marginBottom: 6,
        fontSize: 12,
      }}
    >
      <strong>{unresolved.length} conflict(s)</strong> — new data suggests different boundaries for user-edited signals.
      {unresolved.map((c) => (
        <div key={c.signalId} style={{ marginTop: 4 }} data-testid="sd-conflict-item">
          <span style={{ fontFamily: 'monospace' }}>{c.existingSignal.name}</span>
          {' '}(bit {c.existingSignal.startBit}:{c.existingSignal.bitLength})
          {' → new: bit '}
          {c.newSignal.startBit}:{c.newSignal.bitLength}
          <button
            data-testid="sd-conflict-keep"
            onClick={() => onResolve(c.signalId, 'keep')}
            style={{ marginLeft: 8, fontSize: 11 }}
          >
            Keep mine
          </button>
          <button
            data-testid="sd-conflict-replace"
            onClick={() => onResolve(c.signalId, 'replace')}
            style={{ marginLeft: 4, fontSize: 11 }}
          >
            Use new
          </button>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Panel
// ---------------------------------------------------------------------------

export function SignalDiscoveryPanel() {
  const frames = useHardwareStore((s) => s.frames);
  const {
    discoverySession,
    discoveredSignals,
    conflicts,
    selectedCanId,
    selectedByteIndex,
    startSession,
    setDiscoveredSignals,
    updateSignal,
    deleteSignal,
    mergeSignals,
    splitSignal,
    mergeNewResults,
    resolveConflict,
    selectCanId,
    selectByteIndex,
  } = useDiscoveryStore();

  // ---- Heatmap computation (memoized on frames) ----
  const heatmapData = useMemo(() => {
    if (frames.length === 0) return new Map<number, ByteHeatmapEntry[]>();
    return heatmapAnalyzer.analyzeAll(frames);
  }, [frames]);

  // ---- Bit drill-down (memoized on selection + frames) ----
  const bitPatterns = useMemo<BitPattern[]>(() => {
    if (selectedCanId === null || selectedByteIndex === null || frames.length === 0) {
      return [];
    }
    return bitAnalyzer.analyzeByte(frames, selectedCanId, selectedByteIndex);
  }, [frames, selectedCanId, selectedByteIndex]);

  // ---- Run discovery ----
  const handleRunDiscovery = useCallback(() => {
    if (frames.length < 2) return;

    const canIds = [...new Set(
      frames
        .filter((f): f is TimestampedFrame & { type: 'can' | 'canfd' } =>
          f.type === 'can' || f.type === 'canfd',
        )
        .map((f) => f.id),
    )].sort((a, b) => a - b);

    const allSignals: DiscoveredSignal[] = [];
    for (const canId of canIds) {
      const detected = boundaryDetector.detect(frames, canId);
      allSignals.push(...detected);
    }

    const sessionId = `session_${Date.now()}`;
    if (discoverySession) {
      // Incremental: merge with existing
      mergeNewResults(allSignals, sessionId);
    } else {
      const ts = frames.map((f) => f.timestamp);
      startSession({
        id: sessionId,
        canIds,
        timeRange: { start: Math.min(...ts), end: Math.max(...ts) },
        signals: allSignals,
        previousSessions: [],
      });
    }
  }, [frames, discoverySession, startSession, mergeNewResults]);

  // ---- DBC export ----
  const handleExportDBC = useCallback(() => {
    if (discoveredSignals.length === 0) return;
    const dbcText = dbcGenerator.generate(discoveredSignals);
    const blob = new Blob([dbcText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'discovered_signals.dbc';
    a.click();
    URL.revokeObjectURL(url);
  }, [discoveredSignals]);

  // ---- Visible signals (capped at MAX_VISIBLE_SIGNALS) ----
  const visibleSignals = useMemo(() => {
    const sorted = [...discoveredSignals].sort((a, b) =>
      a.canId !== b.canId ? a.canId - b.canId : a.startBit - b.startBit,
    );
    return sorted.slice(0, MAX_VISIBLE_SIGNALS);
  }, [discoveredSignals]);

  return (
    <div
      data-testid="signal-discovery"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        overflow: 'hidden',
        fontFamily: 'system-ui, sans-serif',
        color: 'var(--ss-text, #333)',
        backgroundColor: 'var(--ss-bg, #fff)',
      }}
    >
      {/* Toolbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 8px',
          borderBottom: '1px solid var(--ss-border, #e0e0e0)',
          flexShrink: 0,
        }}
      >
        <span style={{ fontWeight: 600, fontSize: 13 }}>Signal Discovery</span>
        <button
          data-testid="sd-run"
          onClick={handleRunDiscovery}
          disabled={frames.length < 2}
          style={{ fontSize: 12, padding: '2px 10px' }}
        >
          {discoverySession ? 'Re-run (merge)' : 'Run Discovery'}
        </button>
        <button
          data-testid="sd-export-dbc"
          onClick={handleExportDBC}
          disabled={discoveredSignals.length === 0}
          style={{ fontSize: 12, padding: '2px 10px' }}
        >
          Export DBC
        </button>
        <span style={{ fontSize: 11, color: '#888', marginLeft: 'auto' }}>
          {frames.length} frames · {discoveredSignals.length} signals
        </span>
      </div>

      {/* Conflict banner */}
      <ConflictBanner conflicts={conflicts} onResolve={resolveConflict} />

      {/* Content area */}
      <div style={{ flex: 1, overflow: 'auto', padding: '4px 8px' }}>
        {/* Byte Heatmap */}
        {heatmapData.size > 0 && (
          <ByteHeatmap
            heatmapData={heatmapData}
            selectedCanId={selectedCanId}
            selectedByteIndex={selectedByteIndex}
            onSelectCanId={selectCanId}
            onSelectByte={(canId, byteIdx) => {
              selectCanId(canId);
              selectByteIndex(byteIdx);
            }}
          />
        )}

        {/* Bit Drill-Down */}
        {selectedCanId !== null && selectedByteIndex !== null && bitPatterns.length > 0 && (
          <BitDrillDown
            patterns={bitPatterns}
            canId={selectedCanId}
            byteIndex={selectedByteIndex}
          />
        )}

        {/* Signal Boundary Editor */}
        {discoveredSignals.length > 0 && (
          <div data-testid="sd-signal-editor" style={{ marginTop: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
              Discovered Signals ({discoveredSignals.length})
            </div>
            <div style={{ overflowY: 'auto', maxHeight: 300 }}>
              <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '2px 4px' }}>Name</th>
                    <th style={{ textAlign: 'left', padding: '2px 4px' }}>CAN ID</th>
                    <th style={{ padding: '2px 4px' }}>Start</th>
                    <th style={{ padding: '2px 4px' }}>Len</th>
                    <th style={{ padding: '2px 4px' }}>Order</th>
                    <th style={{ padding: '2px 4px' }}>Type</th>
                    <th style={{ padding: '2px 4px' }}>Conf</th>
                    <th style={{ padding: '2px 4px' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleSignals.map((sig) => (
                    <SignalRow
                      key={sig.id}
                      signal={sig}
                      allSignals={discoveredSignals}
                      onUpdate={updateSignal}
                      onDelete={deleteSignal}
                      onMerge={mergeSignals}
                      onSplit={splitSignal}
                    />
                  ))}
                </tbody>
              </table>
              {discoveredSignals.length > MAX_VISIBLE_SIGNALS && (
                <div style={{ padding: 4, fontSize: 11, color: '#888' }}>
                  Showing {MAX_VISIBLE_SIGNALS} of {discoveredSignals.length} signals
                </div>
              )}
            </div>
          </div>
        )}

        {/* Empty state */}
        {frames.length === 0 && (
          <div style={{ padding: 24, textAlign: 'center', color: '#888', fontSize: 13 }}>
            No frame data available. Connect hardware, start a replay, or import a BLF/ASC file to begin signal discovery.
          </div>
        )}
        {frames.length > 0 && discoveredSignals.length === 0 && !discoverySession && (
          <div style={{ padding: 16, textAlign: 'center', color: '#888', fontSize: 13 }}>
            Click &quot;Run Discovery&quot; to analyze {frames.length} frames and detect signal boundaries.
          </div>
        )}
      </div>
    </div>
  );
}
