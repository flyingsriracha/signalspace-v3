/**
 * Protocol Frame Types — Component 2
 *
 * Discriminated union types for CAN, CAN FD, LIN, and Ethernet frames,
 * plus utility functions for CAN FD DLC mapping and CAN ID validation.
 */

// ---------------------------------------------------------------------------
// Base & Frame Types
// ---------------------------------------------------------------------------

export interface BaseFrame {
  timestamp: number;       // performance.now() in worker, microsecond precision
  channel: number;         // Logical channel index
  direction: 'rx' | 'tx';
}

export interface CANFrame extends BaseFrame {
  type: 'can';
  id: number;
  extended: boolean;
  data: Uint8Array;
  dlc: number;
}

export interface CANFDFrame extends BaseFrame {
  type: 'canfd';
  id: number;
  extended: boolean;
  data: Uint8Array;
  dlc: number;
  brs: boolean;   // Bit Rate Switch
  esi: boolean;   // Error State Indicator
}

export interface LINFrame extends BaseFrame {
  type: 'lin';
  id: number;
  data: Uint8Array;
  checksum: number;
  checksumType: 'classic' | 'enhanced';
}

export interface EthernetFrame extends BaseFrame {
  type: 'ethernet';
  data: Uint8Array;
  etherType: number;
}

export type Frame = CANFrame | CANFDFrame | LINFrame | EthernetFrame;

export type TimestampedFrame = Frame & { sequenceNumber: number };

// ---------------------------------------------------------------------------
// Bus Errors & Tx Result
// ---------------------------------------------------------------------------

export interface BusError {
  type:
    | 'bus_off'
    | 'error_passive'
    | 'error_warning'
    | 'bit_error'
    | 'stuff_error'
    | 'form_error'
    | 'crc_error'
    | 'ack_error'
    | 'checksum_error'
    | 'sync_error'
    | 'j1939_tp_timeout'
    | 'j1939_tp_abort';
  channel: number;
  timestamp: number;
  description: string;
}

export type TxResult = { success: true } | { success: false; error: string };

// ---------------------------------------------------------------------------
// CAN FD DLC ↔ Length mapping (ISO 11898-1:2015)
// ---------------------------------------------------------------------------

/** DLC-to-byte-length lookup. Index = DLC (0–15). */
const DLC_TO_LENGTH: readonly number[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, // DLC 0–8: identity
  12, 16, 20, 24, 32, 48, 64, // DLC 9–15
];

/**
 * Convert a CAN FD DLC value (0–15) to the corresponding payload byte length
 * per ISO 11898-1:2015.
 *
 * @throws {RangeError} if dlc is outside 0–15
 */
export function dlcToLength(dlc: number): number {
  if (!Number.isInteger(dlc) || dlc < 0 || dlc > 15) {
    throw new RangeError(`DLC must be an integer 0–15, got ${dlc}`);
  }
  return DLC_TO_LENGTH[dlc];
}

/**
 * Convert a payload byte length to the smallest CAN FD DLC that can
 * accommodate it per ISO 11898-1:2015.
 *
 * @throws {RangeError} if length is negative or exceeds 64
 */
export function lengthToDlc(length: number): number {
  if (!Number.isInteger(length) || length < 0 || length > 64) {
    throw new RangeError(`Length must be an integer 0–64, got ${length}`);
  }
  for (let dlc = 0; dlc <= 15; dlc++) {
    if (DLC_TO_LENGTH[dlc] >= length) {
      return dlc;
    }
  }
  // Unreachable — DLC 15 = 64 bytes covers max length
  return 15;
}

// ---------------------------------------------------------------------------
// CAN ID Validation
// ---------------------------------------------------------------------------

/** Maximum standard (11-bit) CAN ID. */
const CAN_STD_ID_MAX = 0x7FF;

/** Maximum extended (29-bit) CAN ID. */
const CAN_EXT_ID_MAX = 0x1FFFFFFF;

/**
 * Validate a CAN identifier.
 *
 * - Standard (11-bit): 0x000 – 0x7FF
 * - Extended (29-bit): 0x00000000 – 0x1FFFFFFF
 *
 * @returns `true` when the id is within the valid range for the given mode.
 */
export function validateCANId(id: number, extended: boolean): boolean {
  if (!Number.isInteger(id) || id < 0) {
    return false;
  }
  return extended ? id <= CAN_EXT_ID_MAX : id <= CAN_STD_ID_MAX;
}
