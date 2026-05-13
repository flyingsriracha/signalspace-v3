'use client';

/**
 * Command Bar — Ctrl+K / Cmd+K modal overlay matching mockup design
 *
 * Centered modal at 14vh from top, backdrop blur, emoji icons,
 * keyboard shortcut hints, fuzzy search.
 *
 * Requirements: 21.8
 */

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { buildCommandActions, type CommandAction } from '@/lib/workspace';
import { fuzzyFilter } from '@/lib/workspace';

export interface CommandBarProps {
  open: boolean;
  onClose: () => void;
  onExecute: (actionId: string) => void;
}

// Emoji icons for command categories
const CMD_ICONS: Record<string, string> = {
  panel: '＋',
  measurement: '▶',
  theme: '🎨',
  preset: '📐',
};

export function CommandBar({ open, onClose, onExecute }: CommandBarProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const allActions = useMemo(() => buildCommandActions(), []);

  const filtered = useMemo(
    () => fuzzyFilter(allActions, query, (a) => a.label),
    [allActions, query],
  );

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    if (!listRef.current) return;
    const items = listRef.current.querySelectorAll('[data-cmd-item]');
    items[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const handleSelect = useCallback(
    (action: CommandAction) => {
      onExecute(action.id);
      onClose();
    },
    [onExecute, onClose],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setSelectedIndex((i) => Math.min(i + 1, filtered.length - 1));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setSelectedIndex((i) => Math.max(i - 1, 0));
          break;
        case 'Enter':
          e.preventDefault();
          if (filtered[selectedIndex]) handleSelect(filtered[selectedIndex].item);
          break;
        case 'Escape':
          e.preventDefault();
          onClose();
          break;
      }
    },
    [filtered, selectedIndex, handleSelect, onClose],
  );

  useEffect(() => { setSelectedIndex(0); }, [query]);

  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'var(--ss-overlay)',
        zIndex: 300,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '14vh',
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
          width: 500,
          boxShadow: 'var(--ss-shadow-lg)',
          overflow: 'hidden',
        }}
        role="dialog"
        aria-label="Command bar"
        onKeyDown={handleKeyDown}
      >
        {/* Input */}
        <input
          ref={inputRef}
          type="text"
          placeholder="Type a command…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{
            width: '100%',
            padding: '12px 16px',
            border: 'none',
            background: 'transparent',
            color: 'var(--ss-text)',
            fontSize: 14,
            outline: 'none',
            borderBottom: '1px solid var(--ss-border-lt)',
            fontFamily: 'inherit',
          }}
          role="combobox"
          aria-expanded={filtered.length > 0}
          aria-label="Search commands"
        />

        {/* Results */}
        <div ref={listRef} style={{ maxHeight: 280, overflowY: 'auto', padding: 6 }} role="listbox">
          {filtered.length === 0 ? (
            <div style={{ padding: '16px', textAlign: 'center', fontSize: 12, color: 'var(--ss-text-muted)' }}>
              No matching commands
            </div>
          ) : (
            filtered.map((result, idx) => (
              <button
                key={result.item.id}
                type="button"
                role="option"
                aria-selected={idx === selectedIndex}
                data-cmd-item
                onClick={() => handleSelect(result.item)}
                onMouseEnter={() => setSelectedIndex(idx)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '7px 10px',
                  borderRadius: 5,
                  cursor: 'pointer',
                  fontSize: 12,
                  transition: 'background .1s',
                  width: '100%',
                  border: 'none',
                  fontFamily: 'inherit',
                  textAlign: 'left',
                  background: idx === selectedIndex ? 'var(--ss-surface-alt)' : 'transparent',
                  color: 'var(--ss-text)',
                }}
              >
                <span style={{ color: 'var(--ss-text-muted)', width: 16, textAlign: 'center' }}>
                  {CMD_ICONS[result.item.category] ?? '·'}
                </span>
                <span style={{ flex: 1 }}>{result.item.label}</span>
                {result.item.shortcut && (
                  <span style={{ fontSize: 10, color: 'var(--ss-text-muted)', fontFamily: 'monospace' }}>
                    {result.item.shortcut}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
