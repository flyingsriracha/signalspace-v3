/**
 * PDF Report Generation — Component 19 (Report Generation & Data Export)
 *
 * Generates an HTML-based PDF report containing selected visualization graphs,
 * signal statistics (min, max, mean, stddev), event markers, and user annotations.
 * Uses the browser's built-in print-to-PDF capability via Blob + new window.
 *
 * Requirements: 19.2, 19.3
 */

import type { SignalData } from './types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** An event marker placed on the measurement timeline. */
export interface EventMarker {
  timestamp: number;
  label: string;
  color?: string;
}

/** A user-added annotation attached to a measurement session. */
export interface Annotation {
  timestamp?: number;
  text: string;
  author?: string;
}

/** Configuration for PDF report generation. */
export interface PDFReportConfig {
  title: string;
  author?: string;
  signals: SignalData[];
  timeRange?: { start: number; end: number };
  graphImages?: string[];
  eventMarkers?: EventMarker[];
  annotations?: Annotation[];
}

/** Statistics computed for a single signal. */
export interface SignalStatistics {
  name: string;
  unit: string;
  min: number;
  max: number;
  mean: number;
  stddev: number;
  sampleCount: number;
}

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------

/**
 * Compute min, max, mean, and standard deviation for a signal's values.
 * Returns NaN for min/max/mean when the signal has no data points.
 * Returns 0 for stddev when fewer than 2 samples.
 */
export function computeSignalStatistics(signal: SignalData): SignalStatistics {
  const { values } = signal;
  const n = values.length;

  if (n === 0) {
    return {
      name: signal.name,
      unit: signal.unit,
      min: NaN,
      max: NaN,
      mean: NaN,
      stddev: NaN,
      sampleCount: 0,
    };
  }

  let min = values[0];
  let max = values[0];
  let sum = 0;

  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }

  const mean = sum / n;

  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const diff = values[i] - mean;
    sumSq += diff * diff;
  }
  const stddev = n < 2 ? 0 : Math.sqrt(sumSq / n);

  return { name: signal.name, unit: signal.unit, min, max, mean, stddev, sampleCount: n };
}


// ---------------------------------------------------------------------------
// HTML Report Builder
// ---------------------------------------------------------------------------

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatNumber(value: number, decimals = 4): string {
  if (Number.isNaN(value)) return '—';
  return value.toFixed(decimals);
}

function buildReportStyles(): string {
  return `
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        color: #1a1a1a; background: #fff; padding: 24px; line-height: 1.5;
      }
      .report-header { margin-bottom: 24px; border-bottom: 2px solid #333; padding-bottom: 12px; }
      .report-header h1 { font-size: 22px; margin-bottom: 4px; }
      .report-header .meta { font-size: 12px; color: #666; }
      h2 { font-size: 16px; margin: 20px 0 8px; border-bottom: 1px solid #ddd; padding-bottom: 4px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 13px; }
      th, td { border: 1px solid #ccc; padding: 6px 10px; text-align: right; }
      th { background: #f5f5f5; text-align: left; font-weight: 600; }
      td:first-child { text-align: left; }
      .graph-container { margin: 12px 0; text-align: center; }
      .graph-container img { max-width: 100%; height: auto; border: 1px solid #ddd; }
      .marker-list, .annotation-list { margin-bottom: 16px; }
      .marker-item, .annotation-item {
        padding: 6px 10px; margin: 4px 0; border-left: 3px solid #0066cc;
        background: #f9f9f9; font-size: 13px;
      }
      .marker-item .timestamp, .annotation-item .timestamp { color: #666; font-size: 11px; }
      .annotation-item { border-left-color: #cc6600; }
      @media print {
        body { padding: 0; }
        .graph-container { page-break-inside: avoid; }
      }
    </style>`;
}

function buildHeaderSection(config: PDFReportConfig): string {
  const date = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const authorLine = config.author ? `<span>Author: ${escapeHtml(config.author)}</span> | ` : '';
  return `
    <div class="report-header">
      <h1>${escapeHtml(config.title)}</h1>
      <div class="meta">${authorLine}<span>Generated: ${date}</span></div>
    </div>`;
}

function buildStatisticsSection(stats: SignalStatistics[]): string {
  if (stats.length === 0) return '';

  const rows = stats.map((s) => `
    <tr>
      <td>${escapeHtml(s.name)}</td>
      <td>${escapeHtml(s.unit || '—')}</td>
      <td>${formatNumber(s.min)}</td>
      <td>${formatNumber(s.max)}</td>
      <td>${formatNumber(s.mean)}</td>
      <td>${formatNumber(s.stddev)}</td>
      <td>${s.sampleCount}</td>
    </tr>`).join('');

  return `
    <h2>Signal Statistics</h2>
    <table>
      <thead>
        <tr>
          <th>Signal</th><th>Unit</th><th>Min</th><th>Max</th>
          <th>Mean</th><th>Std Dev</th><th>Samples</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function buildGraphsSection(graphImages: string[]): string {
  if (graphImages.length === 0) return '';

  const images = graphImages.map((src, i) =>
    `<div class="graph-container"><img src="${escapeHtml(src)}" alt="Graph ${i + 1}" /></div>`
  ).join('');

  return `<h2>Graphs</h2>${images}`;
}

function buildEventMarkersSection(markers: EventMarker[]): string {
  if (markers.length === 0) return '';

  const sorted = [...markers].sort((a, b) => a.timestamp - b.timestamp);
  const items = sorted.map((m) => {
    const color = m.color ?? '#0066cc';
    return `
      <div class="marker-item" style="border-left-color: ${escapeHtml(color)}">
        <div class="timestamp">${formatNumber(m.timestamp, 6)} s</div>
        <div>${escapeHtml(m.label)}</div>
      </div>`;
  }).join('');

  return `<h2>Event Markers</h2><div class="marker-list">${items}</div>`;
}

function buildAnnotationsSection(annotations: Annotation[]): string {
  if (annotations.length === 0) return '';

  const items = annotations.map((a) => {
    const ts = a.timestamp !== undefined ? `<div class="timestamp">${formatNumber(a.timestamp, 6)} s</div>` : '';
    const author = a.author ? ` — ${escapeHtml(a.author)}` : '';
    return `
      <div class="annotation-item">
        ${ts}
        <div>${escapeHtml(a.text)}${author}</div>
      </div>`;
  }).join('');

  return `<h2>Annotations</h2><div class="annotation-list">${items}</div>`;
}

/**
 * Generate a complete HTML report string from the given configuration.
 * The HTML is self-contained with embedded styles, suitable for print-to-PDF.
 */
export function generatePDFReport(config: PDFReportConfig): string {
  const stats = config.signals.map(computeSignalStatistics);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(config.title)}</title>
  ${buildReportStyles()}
</head>
<body>
  ${buildHeaderSection(config)}
  ${buildStatisticsSection(stats)}
  ${buildGraphsSection(config.graphImages ?? [])}
  ${buildEventMarkersSection(config.eventMarkers ?? [])}
  ${buildAnnotationsSection(config.annotations ?? [])}
</body>
</html>`;

  return html;
}

// ---------------------------------------------------------------------------
// Download helpers
// ---------------------------------------------------------------------------

/**
 * Open the generated HTML report in a new browser window for print-to-PDF.
 * Creates a Blob from the HTML, opens it, and triggers the print dialog.
 */
export function downloadPDFReport(config: PDFReportConfig): void {
  const html = generatePDFReport(config);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  if (win) {
    win.addEventListener('load', () => {
      win.print();
    });
  }
  // Revoke after a delay to allow the window to load
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
