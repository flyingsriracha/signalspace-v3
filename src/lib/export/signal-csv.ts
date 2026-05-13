/**
 * Signal CSV Exporter — Component 19 (Report Generation & Data Export)
 *
 * Exports signal time-series data to CSV format with timestamp-aligned rows.
 * Handles multiple signals with different sample rates by aligning on a
 * unified timestamp axis.
 *
 * Requirements: 19.4
 */

import type { SignalData, ExportConfig } from './types';

/**
 * Collect all unique timestamps from multiple signals, sorted ascending.
 */
function collectTimestamps(signals: SignalData[], timeRange?: { start: number; end: number }): Float64Array {
  const set = new Set<number>();
  for (const signal of signals) {
    for (let i = 0; i < signal.timestamps.length; i++) {
      const t = signal.timestamps[i];
      if (timeRange && (t < timeRange.start || t > timeRange.end)) continue;
      set.add(t);
    }
  }
  const sorted = Float64Array.from([...set].sort((a, b) => a - b));
  return sorted;
}

/**
 * Build a lookup map from timestamp → value for a single signal.
 * Uses a Map for O(1) lookup per timestamp.
 */
function buildValueMap(signal: SignalData): Map<number, number> {
  const map = new Map<number, number>();
  for (let i = 0; i < signal.timestamps.length; i++) {
    map.set(signal.timestamps[i], signal.values[i]);
  }
  return map;
}

/**
 * Export signal data to CSV text.
 *
 * Format:
 *   Timestamp,Signal1 (unit1),Signal2 (unit2),...
 *   0.001,12.5,3.2,...
 *
 * Missing values (where a signal has no sample at a given timestamp) are empty.
 */
export function exportToCSV(signals: SignalData[], config: ExportConfig): string {
  if (signals.length === 0) {
    return config.includeHeaders ? 'Timestamp' : '';
  }

  const timestamps = collectTimestamps(signals, config.timeRange);
  const valueMaps = signals.map(buildValueMap);

  const lines: string[] = [];

  if (config.includeHeaders) {
    const headerParts = ['Timestamp'];
    for (const signal of signals) {
      headerParts.push(signal.unit ? `${signal.name} (${signal.unit})` : signal.name);
    }
    lines.push(headerParts.join(','));
  }

  for (let ti = 0; ti < timestamps.length; ti++) {
    const t = timestamps[ti];
    const parts: string[] = [t.toString()];
    for (let si = 0; si < signals.length; si++) {
      const val = valueMaps[si].get(t);
      parts.push(val !== undefined ? val.toString() : '');
    }
    lines.push(parts.join(','));
  }

  return lines.join('\n');
}

/**
 * Trigger a browser download of CSV content.
 */
export function downloadSignalCSV(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
