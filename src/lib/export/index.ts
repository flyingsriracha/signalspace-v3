// Data Export — Component 19 (Report Generation & Data Export)
// Requirements: 19.1, 19.4, 19.5

// Types
export type {
  ExportFormat,
  ExportConfig,
  SignalData,
  ComparisonFile,
  ComparisonConfig,
  SignalComparisonResult,
} from './types';

// Frame-based CSV (existing, Req 12.6)
export { framesToCSV, downloadCSV } from './csv';

// Signal-based CSV (Req 19.4)
export { exportToCSV, downloadSignalCSV } from './signal-csv';

// Parquet stub (Req 19.4)
export { exportToParquet, downloadParquet } from './parquet';

// Graph export — PNG/SVG (Req 19.1)
export { exportToPNG, exportToSVG, captureVisualization } from './graph';

// Multi-file signal comparison (Req 19.5)
export { alignSignals, compareSignals } from './comparison';

// PDF report generation (Req 19.2, 19.3)
export type { PDFReportConfig, SignalStatistics, EventMarker, Annotation } from './pdf-report';
export { computeSignalStatistics, generatePDFReport, downloadPDFReport } from './pdf-report';
