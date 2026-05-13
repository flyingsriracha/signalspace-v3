'use client';

/**
 * Message Window — Virtualized Frame Display
 *
 * Renders CAN/CAN FD/LIN/Ethernet frames using virtual scrolling.
 * Never renders >100 DOM rows. Uses requestAnimationFrame for
 * render throttling. Auto-scrolls to bottom on new frames unless
 * the user has scrolled up.
 *
 * Requirements: 5.1, 5.5, 5.6, 5.7, 5.8, 5.9
 */

import { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import type { TimestampedFrame } from '@/types/frames';
import {
  MessageWindowModel,
  type MessageWindowConfig,
  type DisplayMode,
  type TimestampMode,
  type NumericMode,
} from '@/lib/protocols/message-window';
import { formatTimestamp, formatFrameId, formatDataBytes } from './formatters';
import type { SignalDecoder, DecodedSignal } from '@/lib/protocols/signal-decoder';
import { useFilterStore } from '@/stores/filters';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Fixed row height in pixels for virtual scrolling calculations. */
const ROW_HEIGHT = 24;

/** Height of the decoded signal sub-row beneath a frame row. */
const SIGNAL_ROW_HEIGHT = 20;

/** Maximum DOM rows rendered at any time (hard rule). */
const MAX_DOM_ROWS = 100;

/** Overscan rows above/below the visible window for smooth scrolling. */
const OVERSCAN = 5;

/** Column headers for the frame table. */
const COLUMNS = ['Time', 'Ch', 'Dir', 'ID', 'DLC', 'Data'] as const;

/** Ordered cycle for timestamp modes. */
const TIMESTAMP_MODES: readonly TimestampMode[] = ['system', 'absolute', 'relative'];

/** Labels for timestamp mode buttons. */
const TIMESTAMP_LABELS: Record<TimestampMode, string> = {
  system: 'Sys',
  absolute: 'Abs',
  relative: 'Rel',
};

/** Labels for numeric mode buttons. */
const NUMERIC_LABELS: Record<NumericMode, string> = {
  hex: 'Hex',
  decimal: 'Dec',
};

/** Labels for display mode buttons. */
const DISPLAY_MODE_LABELS: Record<DisplayMode, string> = {
  append: 'Append',
  overwrite: 'Overwrite',
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Extract a displayable frame ID from any frame type. */
function getFrameId(frame: TimestampedFrame): { id: number; extended: boolean } {
  switch (frame.type) {
    case 'can':
    case 'canfd':
    case 'lin':
      return { id: frame.id, extended: frame.type !== 'lin' && frame.extended };
    case 'ethernet':
      return { id: frame.etherType, extended: false };
  }
}

/** Extract DLC / data length from any frame type. */
function getDlc(frame: TimestampedFrame): number {
  switch (frame.type) {
    case 'can':
    case 'canfd':
      return frame.dlc;
    case 'lin':
    case 'ethernet':
      return frame.data.length;
  }
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface MessageWindowProps {
  model: MessageWindowModel;
  /** Timestamp (ms) when the connection/measurement started. */
  connectionStart?: number;
  /** Optional SignalDecoder for signal interpretation. */
  decoder?: SignalDecoder;
  /** Whether signal interpretation is currently active. */
  interpretationActive?: boolean;
  /** Callback when the user toggles interpretation on/off. */
  onInterpretationToggle?: () => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function MessageWindow({ model, connectionStart, decoder, interpretationActive, onInterpretationToggle }: MessageWindowProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const [frames, setFrames] = useState<TimestampedFrame[]>([]);
  const [config, setConfig] = useState<MessageWindowConfig>(model.getConfig());
  const autoScrollRef = useRef(true);
  const rafRef = useRef<number>(0);
  const applyFilters = useFilterStore((s) => s.applyFilters);

  // Whether to show decoded signals beneath frame rows
  const showSignals = Boolean(interpretationActive && decoder && decoder.getLoadedDatabase());

  // Decode signals for visible frames when interpretation is active
  const decodedSignalsMap = useMemo(() => {
    const map = new Map<number, DecodedSignal[]>();
    if (!showSignals || !decoder) return map;
    for (const frame of frames) {
      const signals = decoder.decodeFrame(frame);
      if (signals && signals.length > 0) {
        map.set(frame.sequenceNumber, signals);
      }
    }
    return map;
  }, [frames, showSignals, decoder]);

  // -- Mode switching callbacks (Req 5.5, 5.6, 5.7) -----------------------

  const handleTimestampModeChange = useCallback(
    (mode: TimestampMode) => {
      model.setTimestampMode(mode);
    },
    [model],
  );

  const handleNumericModeToggle = useCallback(() => {
    const next: NumericMode = config.numericMode === 'hex' ? 'decimal' : 'hex';
    model.setNumericMode(next);
  }, [model, config.numericMode]);

  // -- Clear and display mode callbacks (Req 5.4, 5.10) -------------------

  const handleClear = useCallback(() => {
    model.clear();
  }, [model]);

  const handleDisplayModeToggle = useCallback(() => {
    const next: DisplayMode = config.displayMode === 'append' ? 'overwrite' : 'append';
    model.setDisplayMode(next);
  }, [model, config.displayMode]);

  // Sync frames from model at display refresh rate via rAF
  // Filters are applied here so the Message Window only shows passing frames (Req 7.2)
  useEffect(() => {
    let mounted = true;

    const tick = () => {
      if (!mounted) return;
      const nextFrames = applyFilters(model.getFrames());
      const nextConfig = model.getConfig();
      setFrames(nextFrames);
      setConfig(nextConfig);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      mounted = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, [model, applyFilters]);

  // Measure container height on mount and resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerHeight(entry.contentRect.height);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Auto-scroll to bottom when new frames arrive
  useEffect(() => {
    if (autoScrollRef.current && containerRef.current) {
      const totalHeight = frames.length * ROW_HEIGHT;
      const maxScroll = Math.max(0, totalHeight - containerHeight);
      containerRef.current.scrollTop = maxScroll;
    }
  }, [frames.length, containerHeight]);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    setScrollTop(el.scrollTop);

    // Detect if user scrolled away from bottom
    const totalHeight = frames.length * ROW_HEIGHT;
    const maxScroll = Math.max(0, totalHeight - containerHeight);
    const atBottom = el.scrollTop >= maxScroll - ROW_HEIGHT;
    autoScrollRef.current = atBottom;
  }, [frames.length, containerHeight]);

  // Virtual scrolling calculations — account for signal sub-rows
  const rowHeights = useMemo(() => {
    return frames.map((frame) => {
      if (!showSignals) return ROW_HEIGHT;
      const signals = decodedSignalsMap.get(frame.sequenceNumber);
      return signals ? ROW_HEIGHT + signals.length * SIGNAL_ROW_HEIGHT : ROW_HEIGHT;
    });
  }, [frames, showSignals, decodedSignalsMap]);

  const rowOffsets = useMemo(() => {
    const offsets: number[] = [];
    let offset = 0;
    for (const h of rowHeights) {
      offsets.push(offset);
      offset += h;
    }
    return offsets;
  }, [rowHeights]);

  const totalHeight = rowOffsets.length > 0
    ? rowOffsets[rowOffsets.length - 1] + rowHeights[rowHeights.length - 1]
    : 0;

  // Binary search for the first visible row index
  const startIdx = useMemo(() => {
    const target = Math.max(0, scrollTop - OVERSCAN * ROW_HEIGHT);
    let lo = 0;
    let hi = rowOffsets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (rowOffsets[mid] + rowHeights[mid] <= target) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }, [scrollTop, rowOffsets, rowHeights]);

  const endIdx = useMemo(() => {
    const target = scrollTop + containerHeight + OVERSCAN * ROW_HEIGHT;
    let idx = startIdx;
    while (idx < frames.length && rowOffsets[idx] < target) {
      idx++;
    }
    return idx;
  }, [scrollTop, containerHeight, startIdx, frames.length, rowOffsets]);

  // Enforce hard limit: never render more than MAX_DOM_ROWS
  const renderCount = Math.min(endIdx - startIdx, MAX_DOM_ROWS);
  const renderStart = startIdx;
  const renderEnd = renderStart + renderCount;

  const visibleFrames = useMemo(
    () => frames.slice(renderStart, renderEnd),
    [frames, renderStart, renderEnd],
  );

  return (
    <div
      className="ss-panel-container flex h-full min-h-0 flex-col"
      style={{
        backgroundColor: 'var(--ss-bg, #ffffff)',
        color: 'var(--ss-text, #1f2937)',
        fontSize: '12px',
        fontFamily: 'monospace',
      }}
      role="table"
      aria-label="Message window"
      aria-rowcount={frames.length + 1}
      aria-colcount={COLUMNS.length}
    >
      {/* Toolbar — timestamp & numeric mode controls (Req 5.5, 5.6, 5.7) */}
      <div
        className="flex items-center gap-2 shrink-0 border-b px-2"
        style={{
          height: ROW_HEIGHT + 4,
          borderColor: 'var(--ss-border, #e5e7eb)',
          backgroundColor: 'var(--ss-surface, #f9fafb)',
        }}
        data-testid="mw-toolbar"
      >
        <span className="text-[10px] opacity-60 select-none">Time:</span>
        {TIMESTAMP_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => handleTimestampModeChange(mode)}
            aria-pressed={config.timestampMode === mode}
            data-testid={`mw-ts-${mode}`}
            className="px-1.5 py-0.5 text-[11px] rounded"
            style={{
              backgroundColor:
                config.timestampMode === mode
                  ? 'var(--ss-accent, #3b82f6)'
                  : 'transparent',
              color:
                config.timestampMode === mode
                  ? '#ffffff'
                  : 'var(--ss-text, #1f2937)',
              border: '1px solid var(--ss-border, #e5e7eb)',
              cursor: 'pointer',
            }}
          >
            {TIMESTAMP_LABELS[mode]}
          </button>
        ))}

        <span className="mx-1 opacity-20 select-none">|</span>

        <span className="text-[10px] opacity-60 select-none">Num:</span>
        <button
          type="button"
          onClick={handleNumericModeToggle}
          data-testid="mw-numeric-toggle"
          className="px-1.5 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: 'var(--ss-accent, #3b82f6)',
            color: '#ffffff',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: 'pointer',
          }}
        >
          {NUMERIC_LABELS[config.numericMode]}
        </button>

        <span className="mx-1 opacity-20 select-none">|</span>

        <span className="text-[10px] opacity-60 select-none">Mode:</span>
        <button
          type="button"
          onClick={handleDisplayModeToggle}
          data-testid="mw-display-mode-toggle"
          className="px-1.5 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: 'var(--ss-accent, #3b82f6)',
            color: '#ffffff',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: 'pointer',
          }}
        >
          {DISPLAY_MODE_LABELS[config.displayMode]}
        </button>

        <span className="mx-1 opacity-20 select-none">|</span>

        <button
          type="button"
          onClick={onInterpretationToggle}
          aria-pressed={!!interpretationActive}
          data-testid="mw-interpret-toggle"
          className="px-1.5 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: interpretationActive
              ? 'var(--ss-accent, #3b82f6)'
              : 'transparent',
            color: interpretationActive
              ? '#ffffff'
              : 'var(--ss-text, #1f2937)',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: 'pointer',
          }}
        >
          Interpret
        </button>

        <span className="mx-1 opacity-20 select-none">|</span>

        <button
          type="button"
          onClick={handleClear}
          data-testid="mw-clear-btn"
          className="px-1.5 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: 'transparent',
            color: 'var(--ss-text, #1f2937)',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: 'pointer',
          }}
        >
          Clear
        </button>
      </div>

      {/* Column headers */}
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
        aria-rowindex={1}
        data-testid="mw-header"
      >
        <span className="w-40 shrink-0" role="columnheader">{COLUMNS[0]}</span>
        <span className="w-8 shrink-0 text-center" role="columnheader">{COLUMNS[1]}</span>
        <span className="w-8 shrink-0 text-center" role="columnheader">{COLUMNS[2]}</span>
        <span className="w-24 shrink-0" role="columnheader">{COLUMNS[3]}</span>
        <span className="w-10 shrink-0 text-center" role="columnheader">{COLUMNS[4]}</span>
        <span className="flex-1" role="columnheader">{COLUMNS[5]}</span>
      </div>

      {/* Scrollable virtual list container */}
      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto relative"
        onScroll={handleScroll}
        data-testid="mw-scroll-container"
      >
        {frames.length === 0 ? (
          <p
            className="p-4 text-sm opacity-60"
            data-testid="mw-empty"
          >
            No frames received. Start a measurement to see bus traffic.
          </p>
        ) : (
          /* Spacer div sets total scrollable height */
          <div style={{ height: totalHeight, position: 'relative' }}>
            {visibleFrames.map((frame, i) => {
              const rowIndex = renderStart + i;
              const { id, extended } = getFrameId(frame);
              const prevTimestamp = rowIndex > 0 ? frames[rowIndex - 1]?.timestamp : undefined;
              const signals = showSignals ? decodedSignalsMap.get(frame.sequenceNumber) : undefined;
              const rowTop = rowOffsets[rowIndex] ?? 0;
              const rowH = rowHeights[rowIndex] ?? ROW_HEIGHT;

              return (
                <div
                  key={frame.sequenceNumber}
                  style={{
                    position: 'absolute',
                    top: rowTop,
                    height: rowH,
                    width: '100%',
                  }}
                  data-testid="mw-row"
                  role="row"
                  aria-rowindex={rowIndex + 2}
                >
                  <div
                    className="flex px-2 hover:bg-black/5"
                    style={{
                      height: ROW_HEIGHT,
                      lineHeight: `${ROW_HEIGHT}px`,
                    }}
                  >
                    <span className="w-40 shrink-0 truncate" role="cell">
                      {formatTimestamp(frame.timestamp, config.timestampMode, connectionStart, prevTimestamp)}
                    </span>
                    <span className="w-8 shrink-0 text-center" role="cell">{frame.channel}</span>
                    <span className="w-8 shrink-0 text-center" role="cell">{frame.direction}</span>
                    <span className="w-24 shrink-0" role="cell">
                      {formatFrameId(id, config.numericMode, extended)}
                    </span>
                    <span className="w-10 shrink-0 text-center" role="cell">{getDlc(frame)}</span>
                    <span className="flex-1 truncate" role="cell">
                      {formatDataBytes(frame.data, config.numericMode)}
                    </span>
                  </div>
                  {signals && signals.map((sig) => (
                    <div
                      key={sig.name}
                      className="flex px-2 pl-10"
                      style={{
                        height: SIGNAL_ROW_HEIGHT,
                        lineHeight: `${SIGNAL_ROW_HEIGHT}px`,
                        color: 'var(--ss-accent, #3b82f6)',
                        fontSize: '11px',
                      }}
                      data-testid="mw-signal-row"
                    >
                      <span className="w-32 shrink-0 truncate">{sig.name}</span>
                      <span className="w-20 shrink-0 text-right">{sig.raw}</span>
                      <span className="w-24 shrink-0 text-right">{Number.isInteger(sig.physical) ? sig.physical : sig.physical.toFixed(3)}</span>
                      <span className="w-16 shrink-0 pl-1">{sig.unit}</span>
                      {sig.text && <span className="flex-1 truncate opacity-70">{sig.text}</span>}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
