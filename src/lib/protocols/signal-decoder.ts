/**
 * Signal Decoder — Component 5
 *
 * Core bit extraction functions for CAN signal decoding.
 * Supports Intel (little-endian) and Motorola (big-endian) byte orders,
 * signed/unsigned interpretation, linear conversion, and value table lookup.
 *
 * Exports individual functions for direct testing and a high-level
 * `extractSignal()` that combines all steps.
 */

import type { DBCDatabase, DBCSignal } from '@/lib/parsers/dbc';
import type { TimestampedFrame } from '@/types/frames';

// ---------------------------------------------------------------------------
// Bit Extraction — Intel (Little-Endian)
// ---------------------------------------------------------------------------

/**
 * Extract a raw unsigned value from CAN data using Intel (little-endian)
 * byte order.
 *
 * In Intel byte order the start_bit is the position of the LSB.
 * Bits are numbered sequentially across bytes:
 *   byte 0: bits 0–7, byte 1: bits 8–15, byte 2: bits 16–23, etc.
 *
 * The signal occupies `bitLength` consecutive bits starting from `startBit`.
 */
export function extractSignalIntel(
  data: Uint8Array,
  startBit: number,
  bitLength: number,
): number {
  let value = 0;

  for (let i = 0; i < bitLength; i++) {
    const bitPos = startBit + i;
    const byteIndex = Math.floor(bitPos / 8);
    const bitIndex = bitPos % 8;

    if (byteIndex < data.length) {
      const bit = (data[byteIndex] >> bitIndex) & 1;
      // Use multiplication instead of shift for bits >= 31 to avoid sign issues
      if (i < 31) {
        value += bit << i;
      } else {
        value += bit * (2 ** i);
      }
    }
  }

  return value;
}

// ---------------------------------------------------------------------------
// Bit Extraction — Motorola (Big-Endian)
// ---------------------------------------------------------------------------

/**
 * Extract a raw unsigned value from CAN data using Motorola (big-endian)
 * byte order.
 *
 * In Motorola byte order the start_bit is the position of the MSB in the
 * DBC bit-numbering scheme. The bit numbering within each byte goes from
 * MSB (bit 7) to LSB (bit 0), and bytes are laid out left-to-right.
 *
 * DBC Motorola bit numbering maps start_bit to a specific byte and bit
 * position. From the MSB position, subsequent bits follow a specific
 * pattern: within a byte they go toward lower bit indices, then wrap to
 * bit 7 of the next byte.
 */
export function extractSignalMotorola(
  data: Uint8Array,
  startBit: number,
  bitLength: number,
): number {
  let value = 0;
  let bitPos = startBit;

  for (let i = 0; i < bitLength; i++) {
    const byteIndex = Math.floor(bitPos / 8);
    const bitIndex = bitPos % 8;

    if (byteIndex < data.length) {
      const bit = (data[byteIndex] >> bitIndex) & 1;
      // MSB first: the first extracted bit is the most significant
      const shift = bitLength - 1 - i;
      if (shift < 31) {
        value += bit << shift;
      } else {
        value += bit * (2 ** shift);
      }
    }

    // Navigate to the next bit in Motorola order:
    // If we're at bit 0 of the current byte, wrap to bit 7 of the next byte.
    // Otherwise, decrement within the same byte.
    if (bitIndex === 0) {
      bitPos += 15; // jump to bit 7 of the next byte
    } else {
      bitPos -= 1;
    }
  }

  return value;
}

// ---------------------------------------------------------------------------
// Signed / Unsigned Interpretation
// ---------------------------------------------------------------------------

/**
 * Convert an unsigned raw value to a signed value using two's complement
 * interpretation for the given bit length.
 */
export function toSigned(value: number, bitLength: number): number {
  if (bitLength <= 0 || bitLength > 32) {
    return value;
  }
  const mask = 1 << (bitLength - 1);
  if (value & mask) {
    // Negative: extend sign bits
    return value - (1 << bitLength);
  }
  return value;
}

// ---------------------------------------------------------------------------
// Linear Conversion
// ---------------------------------------------------------------------------

/**
 * Apply linear conversion: physical = raw * factor + offset
 */
export function applyConversion(
  raw: number,
  factor: number,
  offset: number,
): number {
  return raw * factor + offset;
}

/**
 * Reverse linear conversion: raw = (physical - offset) / factor
 */
export function reverseConversion(
  physical: number,
  factor: number,
  offset: number,
): number {
  if (factor === 0) {
    return 0;
  }
  return (physical - offset) / factor;
}

// ---------------------------------------------------------------------------
// Value Table Lookup
// ---------------------------------------------------------------------------

/**
 * Look up a raw integer value in a value table.
 * Returns the string description if found, undefined otherwise.
 */
export function lookupValueTable(
  raw: number,
  valueTable: Map<number, string>,
): string | undefined {
  return valueTable.get(raw);
}

// ---------------------------------------------------------------------------
// High-Level Signal Extraction
// ---------------------------------------------------------------------------

export interface ExtractedSignal {
  raw: number;
  physical: number;
  text?: string;
}

/**
 * Extract and decode a signal from CAN frame data.
 *
 * Combines byte-order-aware bit extraction, signed/unsigned interpretation,
 * linear conversion (factor + offset), and value table lookup into a single
 * call.
 */
export function extractSignal(
  data: Uint8Array,
  signal: DBCSignal,
): ExtractedSignal {
  // 1. Extract raw unsigned value based on byte order
  const rawUnsigned =
    signal.byteOrder === 'intel'
      ? extractSignalIntel(data, signal.startBit, signal.bitLength)
      : extractSignalMotorola(data, signal.startBit, signal.bitLength);

  // 2. Apply signed interpretation if needed
  const raw = signal.isSigned ? toSigned(rawUnsigned, signal.bitLength) : rawUnsigned;

  // 3. Apply linear conversion: physical = raw * factor + offset
  const physical = applyConversion(raw, signal.factor, signal.offset);

  // 4. Value table lookup (on the raw unsigned value)
  const result: ExtractedSignal = { raw, physical };
  if (signal.valueTable && signal.valueTable.size > 0) {
    const text = lookupValueTable(rawUnsigned, signal.valueTable);
    if (text !== undefined) {
      result.text = text;
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// DecodedSignal — result of decoding a single signal from a frame
// ---------------------------------------------------------------------------

export interface DecodedSignal {
  name: string;
  raw: number;
  physical: number;
  unit: string;
  text?: string;
}

// ---------------------------------------------------------------------------
// SignalDecoder — high-level class for database-driven frame decoding
// ---------------------------------------------------------------------------

/**
 * SignalDecoder manages a loaded DBC database and provides frame-level
 * signal decoding. Supports toggling interpretation on/off without
 * data loss.
 *
 * Requirements: 6.3, 6.5
 */
export class SignalDecoder {
  private database: DBCDatabase | null = null;
  private active = false;

  /** Load a DBC database for signal interpretation. */
  loadDatabase(db: DBCDatabase): void {
    this.database = db;
  }

  /** Remove the currently loaded database. */
  unloadDatabase(): void {
    this.database = null;
  }

  /** Return the currently loaded database, or null. */
  getLoadedDatabase(): DBCDatabase | null {
    return this.database;
  }

  /** Toggle interpretation on or off. */
  setInterpretationActive(active: boolean): void {
    this.active = active;
  }

  /** Check whether interpretation is currently active. */
  isInterpretationActive(): boolean {
    return this.active;
  }

  /**
   * Decode all signals from a frame using the loaded database.
   *
   * Returns `null` when:
   * - No database is loaded
   * - The frame ID is not found in the database
   * - The frame type has no numeric `id` field (e.g. Ethernet)
   */
  decodeFrame(frame: TimestampedFrame): DecodedSignal[] | null {
    if (!this.database) return null;

    // Only CAN, CAN FD, and LIN frames carry a numeric id
    if (frame.type === 'ethernet') return null;

    const msg = this.database.messages.get(frame.id);
    if (!msg) return null;

    const decoded: DecodedSignal[] = [];
    for (const signal of msg.signals) {
      const extracted = extractSignal(frame.data, signal);
      decoded.push({
        name: signal.name,
        raw: extracted.raw,
        physical: extracted.physical,
        unit: signal.unit,
        text: extracted.text,
      });
    }

    return decoded;
  }
}
