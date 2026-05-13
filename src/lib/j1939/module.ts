/**
 * J1939 Module — PGN parsing, SPN decoding, and CAN ID serialization
 *
 * Implements SAE J1939 29-bit CAN ID decomposition and signal extraction.
 *
 * 29-bit CAN ID layout (MSB → LSB):
 *   Bits 28-26: Priority     (3 bits, 0–7)
 *   Bit  25:    Reserved     (1 bit)
 *   Bit  24:    Data Page    (1 bit)
 *   Bits 23-16: PDU Format   (8 bits)
 *   Bits 15-8:  PDU Specific (8 bits) — Group Extension (PDU2) or Destination (PDU1)
 *   Bits 7-0:   Source Addr  (8 bits)
 *
 * PDU1 (PF < 240): PGN = DP << 16 | PF << 8,          destination = PS
 * PDU2 (PF >= 240): PGN = DP << 16 | PF << 8 | PS,    broadcast (no destination)
 */

import type { J1939PGN, J1939SPN, J1939SPNValue } from './types';

/** PDU Format threshold: values below this are PDU1 (peer-to-peer). */
const PDU1_THRESHOLD = 240;

/** Maximum valid 29-bit CAN ID. */
const MAX_29BIT_ID = 0x1FFFFFFF;

// ---------------------------------------------------------------------------
// PGN Parsing
// ---------------------------------------------------------------------------

/**
 * Extract PGN, source address, priority, and optional destination from a
 * 29-bit extended CAN identifier per SAE J1939.
 *
 * @throws {RangeError} if canId is outside the 29-bit range
 */
export function parsePGN(canId: number): J1939PGN {
  if (!Number.isInteger(canId) || canId < 0 || canId > MAX_29BIT_ID) {
    throw new RangeError(
      `CAN ID must be an integer 0–0x1FFFFFFF, got 0x${canId.toString(16).toUpperCase()}`,
    );
  }

  const sourceAddress = canId & 0xFF;
  const pduSpecific = (canId >> 8) & 0xFF;
  const pduFormat = (canId >> 16) & 0xFF;
  const dataPage = (canId >> 24) & 0x01;
  const priority = (canId >> 26) & 0x07;

  if (pduFormat < PDU1_THRESHOLD) {
    // PDU1: destination-specific, PS = destination address
    const pgn = (dataPage << 16) | (pduFormat << 8);
    return { pgn, sourceAddress, priority, destination: pduSpecific };
  }

  // PDU2: broadcast, PS = group extension (part of PGN)
  const pgn = (dataPage << 16) | (pduFormat << 8) | pduSpecific;
  return { pgn, sourceAddress, priority };
}


// ---------------------------------------------------------------------------
// PGN Serialization
// ---------------------------------------------------------------------------

/**
 * Encode a J1939PGN back into a 29-bit extended CAN identifier.
 *
 * For PDU1 PGNs (PF < 240), a destination address must be provided.
 * For PDU2 PGNs (PF >= 240), destination is ignored.
 *
 * @throws {RangeError} on out-of-range inputs
 */
export function serializePGN(pgn: J1939PGN): number {
  const { pgn: pgnNumber, sourceAddress, priority, destination } = pgn;

  if (!Number.isInteger(priority) || priority < 0 || priority > 7) {
    throw new RangeError(`Priority must be 0–7, got ${priority}`);
  }
  if (!Number.isInteger(sourceAddress) || sourceAddress < 0 || sourceAddress > 255) {
    throw new RangeError(`Source address must be 0–255, got ${sourceAddress}`);
  }
  if (!Number.isInteger(pgnNumber) || pgnNumber < 0 || pgnNumber > 0x3FFFF) {
    throw new RangeError(
      `PGN must be 0–0x3FFFF, got 0x${pgnNumber.toString(16).toUpperCase()}`,
    );
  }

  // Extract fields from PGN number
  const dataPage = (pgnNumber >> 16) & 0x01;
  const pduFormat = (pgnNumber >> 8) & 0xFF;

  let pduSpecific: number;

  if (pduFormat < PDU1_THRESHOLD) {
    // PDU1: PS = destination address
    if (destination === undefined) {
      throw new RangeError(
        `PDU1 PGN (PF=${pduFormat} < 240) requires a destination address`,
      );
    }
    if (!Number.isInteger(destination) || destination < 0 || destination > 255) {
      throw new RangeError(`Destination must be 0–255, got ${destination}`);
    }
    pduSpecific = destination;
  } else {
    // PDU2: PS = group extension (lower 8 bits of PGN)
    pduSpecific = pgnNumber & 0xFF;
  }

  return (
    (priority << 26) |
    (0 << 25) |          // Reserved bit = 0
    (dataPage << 24) |
    (pduFormat << 16) |
    (pduSpecific << 8) |
    sourceAddress
  );
}

// ---------------------------------------------------------------------------
// SPN Decoding
// ---------------------------------------------------------------------------

/**
 * Extract a raw integer value from CAN data bytes at a given bit position
 * and length. Uses little-endian bit numbering (Intel byte order) where
 * startBit is the LSB position counted from byte 0, bit 0.
 */
function extractBits(data: Uint8Array, startBit: number, bitLength: number): number {
  let value = 0;

  for (let i = 0; i < bitLength; i++) {
    const bitPos = startBit + i;
    const byteIndex = Math.floor(bitPos / 8);
    const bitIndex = bitPos % 8;

    if (byteIndex < data.length) {
      const bit = (data[byteIndex] >> bitIndex) & 0x01;
      value |= bit << i;
    }
  }

  return value;
}

/**
 * Write a raw integer value into CAN data bytes at a given bit position
 * and length. Uses little-endian bit numbering matching extractBits().
 */
function insertBits(
  data: Uint8Array,
  startBit: number,
  bitLength: number,
  value: number,
): void {
  for (let i = 0; i < bitLength; i++) {
    const bitPos = startBit + i;
    const byteIndex = Math.floor(bitPos / 8);
    const bitIndex = bitPos % 8;

    if (byteIndex < data.length) {
      const bit = (value >> i) & 0x01;
      if (bit) {
        data[byteIndex] |= 1 << bitIndex;
      } else {
        data[byteIndex] &= ~(1 << bitIndex);
      }
    }
  }
}

/**
 * Decode SPN values from CAN data bytes using SPN definitions.
 *
 * Engineering value = rawValue × resolution + offset
 */
export function decodeSPNs(data: Uint8Array, spnDefs: J1939SPN[]): J1939SPNValue[] {
  return spnDefs.map((def) => {
    const rawValue = extractBits(data, def.startBit, def.bitLength);
    const engineeringValue = rawValue * def.resolution + def.offset;
    return {
      spn: def.spn,
      rawValue,
      engineeringValue,
      unit: def.unit,
    };
  });
}

// ---------------------------------------------------------------------------
// SPN Encoding
// ---------------------------------------------------------------------------

/**
 * Encode SPN values into CAN data bytes.
 *
 * Reverses the decoding: rawValue = (engineeringValue − offset) / resolution
 * Values are rounded to the nearest integer before insertion.
 */
export function encodeSPNs(
  values: J1939SPNValue[],
  spnDefs: J1939SPN[],
  dataLength: number,
): Uint8Array {
  const data = new Uint8Array(dataLength);

  for (const val of values) {
    const def = spnDefs.find((d) => d.spn === val.spn);
    if (!def) continue;

    const rawValue = Math.round((val.engineeringValue - def.offset) / def.resolution);
    // Clamp to the bit range
    const maxRaw = (1 << def.bitLength) - 1;
    const clamped = Math.max(0, Math.min(rawValue, maxRaw));
    insertBits(data, def.startBit, def.bitLength, clamped);
  }

  return data;
}
