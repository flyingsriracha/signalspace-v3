/**
 * Message Window Formatting Utilities
 *
 * Provides formatting for timestamps, frame IDs, and data bytes
 * based on the current MessageWindowConfig display settings.
 *
 * Requirements: 5.5, 5.6, 5.7
 */

import type { TimestampMode, NumericMode } from '@/lib/protocols/message-window';

/**
 * Format a frame timestamp according to the selected mode.
 *
 * - system:   full date/time string (e.g. "2025-01-15 14:30:05.123")
 * - absolute: elapsed seconds since connectionStart with 3 decimal places
 * - relative: delta from previousTimestamp in seconds with 3 decimal places
 */
export function formatTimestamp(
  timestamp: number,
  mode: TimestampMode,
  connectionStart?: number,
  previousTimestamp?: number,
): string {
  switch (mode) {
    case 'system': {
      const date = new Date(timestamp);
      const y = date.getFullYear();
      const mo = String(date.getMonth() + 1).padStart(2, '0');
      const d = String(date.getDate()).padStart(2, '0');
      const h = String(date.getHours()).padStart(2, '0');
      const mi = String(date.getMinutes()).padStart(2, '0');
      const s = String(date.getSeconds()).padStart(2, '0');
      const ms = String(date.getMilliseconds()).padStart(3, '0');
      return `${y}-${mo}-${d} ${h}:${mi}:${s}.${ms}`;
    }
    case 'absolute': {
      const elapsed = (timestamp - (connectionStart ?? 0)) / 1000;
      return elapsed.toFixed(3);
    }
    case 'relative': {
      if (previousTimestamp === undefined) return '0.000';
      const delta = (timestamp - previousTimestamp) / 1000;
      return delta.toFixed(3);
    }
  }
}

/**
 * Format a CAN/LIN frame ID.
 *
 * - hex:     "0x1FF" (3 hex digits for standard, 8 for extended)
 * - decimal: "511"
 */
export function formatFrameId(
  id: number,
  mode: NumericMode,
  extended: boolean,
): string {
  if (mode === 'hex') {
    const digits = extended ? 8 : 3;
    return '0x' + id.toString(16).toUpperCase().padStart(digits, '0');
  }
  return String(id);
}

/**
 * Format data bytes for display.
 *
 * - hex:     "DE AD BE EF" (space-separated uppercase hex pairs)
 * - decimal: "222 173 190 239" (space-separated decimal values)
 */
export function formatDataBytes(
  data: Uint8Array,
  mode: NumericMode,
): string {
  const parts: string[] = [];
  for (let i = 0; i < data.length; i++) {
    if (mode === 'hex') {
      parts.push(data[i].toString(16).toUpperCase().padStart(2, '0'));
    } else {
      parts.push(String(data[i]));
    }
  }
  return parts.join(' ');
}
