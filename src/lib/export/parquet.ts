/**
 * Parquet Exporter Stub — Component 19 (Report Generation & Data Export)
 *
 * Parquet export requires the @apache-arrow/parquet package which is not
 * included in the project dependencies. This module defines the interface
 * and throws a descriptive error when called.
 *
 * Requirements: 19.4
 */

import type { SignalData, ExportConfig } from './types';

/**
 * Export signal data to Apache Parquet format.
 *
 * @throws {Error} Always — Parquet export requires the @apache-arrow/parquet package.
 */
export function exportToParquet(_signals: SignalData[], _config: ExportConfig): ArrayBuffer {
  throw new Error(
    'Parquet export requires the @apache-arrow/parquet package. ' +
    'Install it with: npm install @apache-arrow apache-parquet'
  );
}

/**
 * Trigger a browser download of Parquet content.
 *
 * @throws {Error} Always — Parquet export requires the @apache-arrow/parquet package.
 */
export function downloadParquet(_data: ArrayBuffer, _filename: string): void {
  throw new Error(
    'Parquet export requires the @apache-arrow/parquet package. ' +
    'Install it with: npm install @apache-arrow apache-parquet'
  );
}
