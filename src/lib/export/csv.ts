/**
 * CSV Export — Component 12 (Offline Replay)
 *
 * Converts timestamped frames to CSV format and triggers browser download.
 *
 * Requirements: 12.6
 */

import type { TimestampedFrame } from '@/types/frames';

/** CSV column header row. */
const CSV_HEADER = 'timestamp,channel,direction,type,id,dlc,data';

/**
 * Format a single byte as a two-character uppercase hex string.
 */
function byteToHex(byte: number): string {
  return byte.toString(16).toUpperCase().padStart(2, '0');
}

/**
 * Format a CAN/LIN/Ethernet ID as a hex string.
 * CAN extended IDs use 8-char format, standard use 3-char, LIN uses 2-char.
 */
function formatId(frame: TimestampedFrame): string {
  switch (frame.type) {
    case 'can':
    case 'canfd':
      return frame.extended
        ? frame.id.toString(16).toUpperCase().padStart(8, '0')
        : frame.id.toString(16).toUpperCase().padStart(3, '0');
    case 'lin':
      return frame.id.toString(16).toUpperCase().padStart(2, '0');
    case 'ethernet':
      return frame.etherType.toString(16).toUpperCase().padStart(4, '0');
  }
}

/**
 * Get the DLC value for a frame. Ethernet frames use data length.
 */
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

/**
 * Format data bytes as space-separated uppercase hex.
 */
function formatData(data: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < data.length; i++) {
    parts.push(byteToHex(data[i]));
  }
  return parts.join(' ');
}

/**
 * Convert a single frame to a CSV row string.
 */
function frameToRow(frame: TimestampedFrame): string {
  const ts = frame.timestamp.toString();
  const ch = frame.channel.toString();
  const dir = frame.direction;
  const type = frame.type;
  const id = formatId(frame);
  const dlc = getDlc(frame).toString();
  const data = formatData(frame.data);
  return `${ts},${ch},${dir},${type},${id},${dlc},${data}`;
}

/**
 * Convert an array of timestamped frames to a CSV string.
 *
 * Columns: timestamp, channel, direction, type, id (hex), dlc, data (hex bytes space-separated)
 */
export function framesToCSV(frames: TimestampedFrame[]): string {
  const lines: string[] = [CSV_HEADER];
  for (const frame of frames) {
    lines.push(frameToRow(frame));
  }
  return lines.join('\n');
}

/**
 * Trigger a browser file download with the given CSV content.
 */
export function downloadCSV(csv: string, filename: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
