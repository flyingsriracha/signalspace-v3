/**
 * Signal Encoder — DBC-based signal value encoding
 *
 * Encodes engineering values into CAN frame data bytes at the correct
 * bit positions defined by DBC signal metadata. This is the inverse of
 * extractSignalIntel/extractSignalMotorola in signal-decoder.ts.
 *
 * Requirements: 27.3
 */

import type { DBCSignal } from '@/lib/parsers/dbc';
import { reverseConversion } from '@/lib/protocols/signal-decoder';

// ---------------------------------------------------------------------------
// Intel (Little-Endian) Encoding
// ---------------------------------------------------------------------------

/**
 * Encode a raw unsigned value into CAN data using Intel (little-endian)
 * byte order. The start_bit is the position of the LSB.
 * Bits are numbered sequentially: byte 0 bits 0–7, byte 1 bits 8–15, etc.
 */
export function encodeSignalIntel(
  data: Uint8Array,
  startBit: number,
  bitLength: number,
  rawValue: number,
): void {
  for (let i = 0; i < bitLength; i++) {
    const bitPos = startBit + i;
    const byteIndex = Math.floor(bitPos / 8);
    const bitIndex = bitPos % 8;

    if (byteIndex < data.length) {
      const bit = (rawValue >> i) & 1;
      if (bit) {
        data[byteIndex] |= (1 << bitIndex);
      } else {
        data[byteIndex] &= ~(1 << bitIndex);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Motorola (Big-Endian) Encoding
// ---------------------------------------------------------------------------

/**
 * Encode a raw unsigned value into CAN data using Motorola (big-endian)
 * byte order. The start_bit is the position of the MSB in DBC bit numbering.
 */
export function encodeSignalMotorola(
  data: Uint8Array,
  startBit: number,
  bitLength: number,
  rawValue: number,
): void {
  let bitPos = startBit;

  for (let i = 0; i < bitLength; i++) {
    const byteIndex = Math.floor(bitPos / 8);
    const bitIndex = bitPos % 8;

    if (byteIndex < data.length) {
      const shift = bitLength - 1 - i;
      const bit = (rawValue >> shift) & 1;
      if (bit) {
        data[byteIndex] |= (1 << bitIndex);
      } else {
        data[byteIndex] &= ~(1 << bitIndex);
      }
    }

    // Navigate to next bit in Motorola order (same as decoder)
    if (bitIndex === 0) {
      bitPos += 15;
    } else {
      bitPos -= 1;
    }
  }
}

// ---------------------------------------------------------------------------
// Signed Value Encoding
// ---------------------------------------------------------------------------

/**
 * Convert a signed value to its unsigned two's complement representation
 * for the given bit length.
 */
export function toUnsigned(value: number, bitLength: number): number {
  if (value >= 0) return value;
  return value + (1 << bitLength);
}


// ---------------------------------------------------------------------------
// High-Level Signal Encoding
// ---------------------------------------------------------------------------

/**
 * Encode an engineering value into the correct bit positions in a CAN data array.
 *
 * This is the inverse of extractSignal() in signal-decoder.ts:
 * 1. Reverse conversion: raw = (engineering - offset) / factor
 * 2. Handle signed → unsigned two's complement
 * 3. Clamp to signal's bit range
 * 4. Write bits using Intel or Motorola byte order
 */
export function encodeSignalValue(
  data: Uint8Array,
  signal: DBCSignal,
  engineeringValue: number,
): void {
  // 1. Reverse linear conversion: raw = (engineering - offset) / factor
  let raw = reverseConversion(engineeringValue, signal.factor, signal.offset);

  // 2. Round to nearest integer (signals are integer-valued in raw form)
  raw = Math.round(raw);

  // 3. Handle signed values — convert to unsigned two's complement
  if (signal.isSigned && raw < 0) {
    raw = toUnsigned(raw, signal.bitLength);
  }

  // 4. Clamp to the signal's bit range [0, 2^bitLength - 1]
  const maxRaw = (1 << signal.bitLength) - 1;
  raw = Math.max(0, Math.min(raw, maxRaw));

  // 5. Encode using appropriate byte order
  if (signal.byteOrder === 'intel') {
    encodeSignalIntel(data, signal.startBit, signal.bitLength, raw);
  } else {
    encodeSignalMotorola(data, signal.startBit, signal.bitLength, raw);
  }
}
