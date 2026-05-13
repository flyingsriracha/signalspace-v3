/**
 * Signal Discovery Types — Component 22
 *
 * Shared types for the signal discovery module: heatmap analysis,
 * bit-level pattern detection, signal boundary detection, and classification.
 */

// ---------------------------------------------------------------------------
// Signal Types
// ---------------------------------------------------------------------------

export type SignalType = 'counter' | 'boolean' | 'continuous' | 'constant' | 'checksum';

// ---------------------------------------------------------------------------
// Byte Heatmap
// ---------------------------------------------------------------------------

export interface ByteHeatmapEntry {
  canId: number;
  byteIndex: number;
  changeCount: number;
  changeFrequency: number; // 0–1
  uniqueValues: number;
}

// ---------------------------------------------------------------------------
// Bit Pattern
// ---------------------------------------------------------------------------

export interface BitPattern {
  bitIndex: number;
  toggleCount: number;
  pattern: 'toggle' | 'increment' | 'decrement' | 'periodic' | 'random' | 'constant';
}

// ---------------------------------------------------------------------------
// Discovered Signal
// ---------------------------------------------------------------------------

export interface DiscoveredSignal {
  id: string;
  canId: number;
  name: string;
  startBit: number;
  bitLength: number;
  byteOrder: 'little_endian' | 'big_endian';
  signalType: SignalType;
  suggestedFactor: number;
  suggestedOffset: number;
  observedMin: number;
  observedMax: number;
  confidence: number; // 0–1
  userEdited: boolean;
}

// ---------------------------------------------------------------------------
// Time Range
// ---------------------------------------------------------------------------

export interface TimeRange {
  start: number;
  end: number;
}
