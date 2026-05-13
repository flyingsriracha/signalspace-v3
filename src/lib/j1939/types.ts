/**
 * J1939 Protocol Types
 *
 * Type definitions for SAE J1939 PGN parsing, SPN decoding,
 * and transport protocol handling on 29-bit extended CAN IDs.
 */

// ---------------------------------------------------------------------------
// J1939 29-bit CAN ID decomposition
// ---------------------------------------------------------------------------

/**
 * Decomposed fields from a 29-bit J1939 CAN identifier.
 *
 * Bit layout (MSB → LSB):
 *   [Priority(3)][Reserved(1)][DataPage(1)][PDU Format(8)][PDU Specific(8)][Source Address(8)]
 */
export interface J1939Id {
  priority: number;       // 0–7  (3 bits)
  reserved: number;       // 0–1  (1 bit)
  dataPage: number;       // 0–1  (1 bit)
  pduFormat: number;      // 0–255 (8 bits)
  pduSpecific: number;    // 0–255 (8 bits)
  sourceAddress: number;  // 0–255 (8 bits)
}

// ---------------------------------------------------------------------------
// PGN (Parameter Group Number)
// ---------------------------------------------------------------------------

/** Parsed PGN result from a 29-bit CAN ID. */
export interface J1939PGN {
  pgn: number;              // 18-bit PGN (0–0x3FFFF)
  sourceAddress: number;    // 0–255
  priority: number;         // 0–7
  destination?: number;     // Present only for PDU1 (PF < 240)
}

// ---------------------------------------------------------------------------
// SPN (Suspect Parameter Number)
// ---------------------------------------------------------------------------

/** Definition of a single SPN within a PGN. */
export interface J1939SPN {
  spn: number;
  name: string;
  startBit: number;    // Bit offset within the data payload
  bitLength: number;   // Number of bits
  resolution: number;  // Scale factor (engineering = raw * resolution + offset)
  offset: number;      // Offset for engineering value
  unit: string;
  min?: number;
  max?: number;
}

/** Decoded SPN value extracted from CAN data bytes. */
export interface J1939SPNValue {
  spn: number;
  rawValue: number;
  engineeringValue: number;
  unit: string;
}
