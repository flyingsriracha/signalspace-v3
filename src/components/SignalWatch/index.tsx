'use client';

/**
 * Signal Watch Panel — Component 12
 *
 * Tabular display of user-selected signals with real-time values,
 * min/max tracking, change highlighting, grouping, and visualization integration.
 * Never renders >100 DOM rows (hard rule).
 *
 * Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6
 */

import { useState, useMemo, useCallback } from 'react';
import { useSignalWatchStore } from '@/stores/signal-watch';
import { useDatabaseStore } from '@/stores/database';
import type { SignalWatchEntry } from '@/stores/signal-watch';
import { useSignalWatchUpdater, HIGHLIGHT_DURATION_MS } from './useSignalWatchUpdater';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ROW_HEIGHT = 28;
const MAX_DOM_ROWS = 100;

const COLUMNS = [
  'Signal Name',
  'Message',
  'Raw Value',
  'Eng. Value',
  'Unit',
  'Min',
  'Max',
  '',
] as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface SignalOption {
  signalName: string;
  messageName: string;
}

function formatValue(val: number): string {
  if (!Number.isFinite(val)) return '\u2014';
  return Number.isInteger(val) ? val.toString() : val.toFixed(4);
}

/** Grouped row: either a group header or a signal entry. */
type GroupedRow =
  | { kind: 'header'; groupName: string; count: number; collapsed: boolean }
  | { kind: 'signal'; entry: SignalWatchEntry };

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function SignalWatch() {
  const watchedSignals = useSignalWatchStore((s) => s.watchedSignals);
  const addSignal = useSignalWatchStore((s) => s.addSignal);
  const removeSignal = useSignalWatchStore((s) => s.removeSignal);
  const clearAll = useSignalWatchStore((s) => s.clearAll);
  const resetMinMax = useSignalWatchStore((s) => s.resetMinMax);
  const groupByMessage = useSignalWatchStore((s) => s.groupByMessage);
  const setGroupByMessage = useSignalWatchStore((s) => s.setGroupByMessage);
  const addToVisualization = useSignalWatchStore((s) => s.addToVisualization);
  const visualizationQueue = useSignalWatchStore((s) => s.visualizationQueue);
  const loadedDatabase = useDatabaseStore((s) => s.loadedDatabase);

  const [addPickerOpen, setAddPickerOpen] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  // rAF-driven update loop + change detection (Req 17.2, 17.3, 17.6)
  const { getHighlightedSignals } = useSignalWatchUpdater();
  const highlighted = getHighlightedSignals();

  // Build list of available signals from loaded database
  const availableSignals = useMemo<SignalOption[]>(() => {
    if (!loadedDatabase) return [];
    const result: SignalOption[] = [];
    for (const [, msg] of loadedDatabase.messages) {
      for (const sig of msg.signals) {
        if (!watchedSignals.has(sig.name)) {
          result.push({ signalName: sig.name, messageName: msg.name });
        }
      }
    }
    return result;
  }, [loadedDatabase, watchedSignals]);

  const filteredSignals = useMemo(() => {
    if (!filterText) return availableSignals;
    const lower = filterText.toLowerCase();
    return availableSignals.filter(
      (s) =>
        s.signalName.toLowerCase().includes(lower) ||
        s.messageName.toLowerCase().includes(lower),
    );
  }, [availableSignals, filterText]);

  const handleAddSignal = useCallback(
    (opt: SignalOption) => {
      addSignal(opt.signalName, opt.messageName);
      setAddPickerOpen(false);
      setFilterText('');
    },
    [addSignal],
  );

  const toggleGroupCollapse = useCallback((groupName: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupName)) {
        next.delete(groupName);
      } else {
        next.add(groupName);
      }
      return next;
    });
  }, []);

  const handleDoubleClick = useCallback(
    (signalName: string) => {
      addToVisualization(signalName);
    },
    [addToVisualization],
  );

  // Build grouped rows when grouping is active, flat list otherwise.
  // Enforce ≤100 DOM rows including group headers.
  const rows = useMemo<GroupedRow[]>(() => {
    const allEntries = Array.from(watchedSignals.values());

    if (!groupByMessage) {
      return allEntries.slice(0, MAX_DOM_ROWS).map((entry) => ({
        kind: 'signal' as const,
        entry,
      }));
    }

    // Group signals by their group field (or "Ungrouped")
    const groups = new Map<string, SignalWatchEntry[]>();
    for (const entry of allEntries) {
      const gName = entry.group ?? 'Ungrouped';
      let list = groups.get(gName);
      if (!list) {
        list = [];
        groups.set(gName, list);
      }
      list.push(entry);
    }

    // Sort: named groups first alphabetically, "Ungrouped" last
    const sortedKeys = Array.from(groups.keys()).sort((a, b) => {
      if (a === 'Ungrouped') return 1;
      if (b === 'Ungrouped') return -1;
      return a.localeCompare(b);
    });

    const result: GroupedRow[] = [];
    for (const gName of sortedKeys) {
      if (result.length >= MAX_DOM_ROWS) break;
      const entries = groups.get(gName)!;
      const isCollapsed = collapsedGroups.has(gName);
      result.push({
        kind: 'header',
        groupName: gName,
        count: entries.length,
        collapsed: isCollapsed,
      });
      if (!isCollapsed) {
        for (const entry of entries) {
          if (result.length >= MAX_DOM_ROWS) break;
          result.push({ kind: 'signal', entry });
        }
      }
    }
    return result;
  }, [watchedSignals, groupByMessage, collapsedGroups]);

  return (
    <div
      className="flex flex-col h-full"
      style={{
        backgroundColor: 'var(--ss-bg, #ffffff)',
        color: 'var(--ss-text, #1f2937)',
        fontSize: '12px',
        fontFamily: 'monospace',
      }}
      data-testid="sw-panel"
      role="table"
      aria-label="Signal watch"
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
        data-testid="sw-toolbar"
      >
        <button
          type="button"
          onClick={() => setAddPickerOpen(!addPickerOpen)}
          data-testid="sw-add-btn"
          className="px-2 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: 'var(--ss-accent, #3b82f6)',
            color: '#ffffff',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: 'pointer',
          }}
        >
          + Add Signal
        </button>

        <button
          type="button"
          onClick={resetMinMax}
          data-testid="sw-reset-btn"
          className="px-2 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: 'transparent',
            color: 'var(--ss-text, #1f2937)',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: 'pointer',
          }}
        >
          Reset Min/Max
        </button>

        <button
          type="button"
          onClick={clearAll}
          data-testid="sw-clear-btn"
          className="px-2 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: 'transparent',
            color: 'var(--ss-text, #1f2937)',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: 'pointer',
          }}
        >
          Clear All
        </button>

        <button
          type="button"
          onClick={() => setGroupByMessage(!groupByMessage)}
          data-testid="sw-group-toggle"
          className="px-2 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: groupByMessage
              ? 'var(--ss-accent, #3b82f6)'
              : 'transparent',
            color: groupByMessage ? '#ffffff' : 'var(--ss-text, #1f2937)',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: 'pointer',
          }}
        >
          Group by Message
        </button>
      </div>

      {/* Add Signal Picker Dropdown */}
      {addPickerOpen && (
        <div
          className="shrink-0 border-b px-2 py-1"
          style={{
            borderColor: 'var(--ss-border, #e5e7eb)',
            backgroundColor: 'var(--ss-surface, #f9fafb)',
          }}
          data-testid="sw-picker"
        >
          <input
            type="text"
            placeholder="Filter signals..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            data-testid="sw-filter-input"
            className="w-full px-2 py-1 text-[11px] rounded mb-1"
            style={{
              border: '1px solid var(--ss-border, #e5e7eb)',
              backgroundColor: 'var(--ss-bg, #ffffff)',
              color: 'var(--ss-text, #1f2937)',
            }}
          />
          <div
            className="overflow-y-auto"
            style={{ maxHeight: 150 }}
            data-testid="sw-picker-list"
          >
            {filteredSignals.length === 0 ? (
              <p className="text-[11px] opacity-60 py-1">
                {loadedDatabase
                  ? 'No matching signals found.'
                  : 'Load a database to see available signals.'}
              </p>
            ) : (
              filteredSignals.slice(0, MAX_DOM_ROWS).map((opt) => (
                <button
                  key={`${opt.messageName}.${opt.signalName}`}
                  type="button"
                  onClick={() => handleAddSignal(opt)}
                  data-testid="sw-picker-item"
                  className="block w-full text-left px-2 py-0.5 text-[11px] rounded hover:bg-black/5"
                  style={{ cursor: 'pointer' }}
                >
                  <span className="font-semibold">{opt.signalName}</span>
                  <span className="opacity-60 ml-2">({opt.messageName})</span>
                </button>
              ))
            )}
          </div>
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
        data-testid="sw-header"
      >
        <span className="w-36 shrink-0" role="columnheader">{COLUMNS[0]}</span>
        <span className="w-28 shrink-0" role="columnheader">{COLUMNS[1]}</span>
        <span className="w-24 shrink-0 text-right" role="columnheader">{COLUMNS[2]}</span>
        <span className="w-24 shrink-0 text-right" role="columnheader">{COLUMNS[3]}</span>
        <span className="w-16 shrink-0 pl-2" role="columnheader">{COLUMNS[4]}</span>
        <span className="w-24 shrink-0 text-right" role="columnheader">{COLUMNS[5]}</span>
        <span className="w-24 shrink-0 text-right" role="columnheader">{COLUMNS[6]}</span>
        <span className="w-8 shrink-0" role="columnheader" />
      </div>

      {/* Signal Rows (with optional group headers) */}
      <div className="flex-1 overflow-y-auto" data-testid="sw-scroll-container">
        {rows.length === 0 ? (
          <p className="p-4 text-sm opacity-60" data-testid="sw-empty">
            No signals watched. Click &quot;+ Add Signal&quot; to start monitoring.
          </p>
        ) : (
          rows.map((row) => {
            if (row.kind === 'header') {
              return (
                <div
                  key={`group-${row.groupName}`}
                  className="flex items-center px-2 cursor-pointer select-none"
                  style={{
                    height: ROW_HEIGHT,
                    lineHeight: `${ROW_HEIGHT}px`,
                    backgroundColor: 'var(--ss-surface, #f9fafb)',
                    borderBottom: '1px solid var(--ss-border, #e5e7eb)',
                    fontWeight: 600,
                  }}
                  data-testid="sw-group-header"
                  data-group={row.groupName}
                  onClick={() => toggleGroupCollapse(row.groupName)}
                >
                  <span
                    className="inline-block w-4 text-center text-[10px]"
                    data-testid="sw-group-chevron"
                  >
                    {row.collapsed ? '▶' : '▼'}
                  </span>
                  <span className="ml-1">{row.groupName}</span>
                  <span className="ml-2 opacity-50 text-[10px]">
                    ({row.count})
                  </span>
                </div>
              );
            }

            const { entry } = row;
            const isHighlighted = highlighted.has(entry.signalName);
            const isInViz = visualizationQueue.has(entry.signalName);

            return (
              <div
                key={entry.signalName}
                className="flex px-2"
                style={{
                  height: ROW_HEIGHT,
                  lineHeight: `${ROW_HEIGHT}px`,
                  backgroundColor: isHighlighted
                    ? 'var(--ss-highlight-row, rgba(59, 130, 246, 0.12))'
                    : 'transparent',
                  transition: `background-color ${HIGHLIGHT_DURATION_MS}ms ease-out`,
                }}
                data-testid="sw-row"
                data-highlighted={isHighlighted ? 'true' : undefined}
                onDoubleClick={() => handleDoubleClick(entry.signalName)}
                role="row"
              >
                <span className="w-36 shrink-0 truncate flex items-center gap-1" role="cell">
                  {isInViz && (
                    <span
                      data-testid="sw-viz-indicator"
                      className="text-[10px]"
                      style={{ color: 'var(--ss-accent, #3b82f6)' }}
                      title="Added to visualization"
                    >
                      📈
                    </span>
                  )}
                  {entry.signalName}
                </span>
                <span className="w-28 shrink-0 truncate opacity-70" role="cell">{entry.messageName}</span>
                <span
                  className="w-24 shrink-0 text-right"
                  role="cell"
                  style={{
                    color: isHighlighted ? 'var(--ss-highlight-text, #2563eb)' : undefined,
                    fontWeight: isHighlighted ? 600 : undefined,
                    transition: `color ${HIGHLIGHT_DURATION_MS}ms ease-out`,
                  }}
                  data-testid="sw-raw-value"
                >
                  {formatValue(entry.currentRaw)}
                </span>
                <span
                  className="w-24 shrink-0 text-right"
                  role="cell"
                  style={{
                    color: isHighlighted ? 'var(--ss-highlight-text, #2563eb)' : undefined,
                    fontWeight: isHighlighted ? 600 : undefined,
                    transition: `color ${HIGHLIGHT_DURATION_MS}ms ease-out`,
                  }}
                  data-testid="sw-eng-value"
                >
                  {formatValue(entry.currentEngineering)}
                </span>
                <span className="w-16 shrink-0 pl-2 opacity-70" role="cell">{entry.unit}</span>
                <span className="w-24 shrink-0 text-right" role="cell">{formatValue(entry.min)}</span>
                <span className="w-24 shrink-0 text-right" role="cell">{formatValue(entry.max)}</span>
                <span className="w-8 shrink-0 text-center" role="cell">
                  <button
                    type="button"
                    onClick={() => removeSignal(entry.signalName)}
                    data-testid="sw-remove-btn"
                    className="text-[11px] opacity-50 hover:opacity-100"
                    style={{ cursor: 'pointer' }}
                    aria-label={`Remove ${entry.signalName}`}
                  >
                    ✕
                  </button>
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
