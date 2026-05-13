/**
 * J1939 Address Claiming — Network Management
 *
 * Implements SAE J1939 address claiming per J1939 Network Management.
 * Maintains an address table mapping 8-bit source addresses to 64-bit NAMEs.
 *
 * Address Claimed PGN = 0xEE00 (PDU1, PF=0xEE, destination=0xFF broadcast).
 * Source address 0xFE = Cannot Claim Address.
 *
 * NAME is a 64-bit identifier decomposed into fields (little-endian):
 *   Byte 0 (bits 0-7):   Identity Number [bits 0-7]
 *   Byte 1 (bits 8-15):  Identity Number [bits 8-15]
 *   Byte 2 (bits 16-20): Identity Number [bits 16-20]
 *            (bits 21-23): Manufacturer Code [bits 0-2]
 *   Byte 3 (bits 24-31): Manufacturer Code [bits 3-10]
 *   Byte 4 (bits 32-34): ECU Instance [3 bits]
 *            (bits 35-39): Function Instance [5 bits]
 *   Byte 5 (bits 40-47): Function [8 bits]
 *   Byte 6 (bits 48-48): Reserved
 *            (bits 49-55): Vehicle System [7 bits]
 *   Byte 7 (bits 56-59): Vehicle System Instance [4 bits]
 *            (bits 60-62): Industry Group [3 bits]
 *            (bit 63):     Arbitrary Address Capable [1 bit]
 *
 * Validates: Requirements 22.3
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** PGN for Address Claimed (PDU1, PF=0xEE). */
const PGN_ADDRESS_CLAIMED = 0xEE00;

/** Source address indicating "Cannot Claim". */
const CANNOT_CLAIM_ADDRESS = 0xFE;

/** Maximum valid 29-bit CAN ID. */
const MAX_29BIT_ID = 0x1FFFFFFF;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Decomposed 64-bit J1939 NAME fields.
 */
export interface J1939NAME {
  readonly identityNumber: number;          // 21 bits (0–2097151)
  readonly manufacturerCode: number;        // 11 bits (0–2047)
  readonly ecuInstance: number;             // 3 bits  (0–7)
  readonly functionInstance: number;        // 5 bits  (0–31)
  readonly function: number;               // 8 bits  (0–255)
  readonly vehicleSystem: number;          // 7 bits  (0–127)
  readonly vehicleSystemInstance: number;  // 4 bits  (0–15)
  readonly industryGroup: number;          // 3 bits  (0–7)
  readonly arbitraryAddressCapable: number; // 1 bit   (0–1)
}

/**
 * Discriminated union for address claim processing results.
 */
export type J1939AddressClaimResult =
  | { readonly type: 'claimed'; readonly address: number; readonly name: J1939NAME }
  | { readonly type: 'conflict'; readonly address: number; readonly winner: J1939NAME; readonly loser: J1939NAME }
  | { readonly type: 'cannotClaim'; readonly name: J1939NAME };

// ---------------------------------------------------------------------------
// NAME parsing / serialization
// ---------------------------------------------------------------------------


/**
 * Parse an 8-byte NAME from CAN data into decomposed fields.
 *
 * @throws {RangeError} if data is not exactly 8 bytes
 */
export function parseNAME(data: Uint8Array): J1939NAME {
  if (data.length !== 8) {
    throw new RangeError(`NAME must be exactly 8 bytes, got ${data.length}`);
  }

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);

  // Read as two 32-bit little-endian words for bit extraction
  const lo = view.getUint32(0, true); // bytes 0-3
  const hi = view.getUint32(4, true); // bytes 4-7

  // Byte 0-2 bits 0-20: Identity Number (21 bits)
  const identityNumber = lo & 0x1FFFFF;

  // Byte 2-3 bits 21-31: Manufacturer Code (11 bits)
  const manufacturerCode = (lo >>> 21) & 0x7FF;

  // Byte 4 bits 0-2 (bits 32-34): ECU Instance (3 bits)
  const ecuInstance = hi & 0x07;

  // Byte 4 bits 3-7 (bits 35-39): Function Instance (5 bits)
  const functionInstance = (hi >>> 3) & 0x1F;

  // Byte 5 (bits 40-47): Function (8 bits)
  const func = (hi >>> 8) & 0xFF;

  // Byte 6 bit 0 (bit 48): Reserved (skip)
  // Byte 6 bits 1-7 (bits 49-55): Vehicle System (7 bits)
  const vehicleSystem = (hi >>> 17) & 0x7F;

  // Byte 7 bits 0-3 (bits 56-59): Vehicle System Instance (4 bits)
  const vehicleSystemInstance = (hi >>> 24) & 0x0F;

  // Byte 7 bits 4-6 (bits 60-62): Industry Group (3 bits)
  const industryGroup = (hi >>> 28) & 0x07;

  // Byte 7 bit 7 (bit 63): Arbitrary Address Capable (1 bit)
  const arbitraryAddressCapable = (hi >>> 31) & 0x01;

  return {
    identityNumber,
    manufacturerCode,
    ecuInstance,
    functionInstance,
    function: func,
    vehicleSystem,
    vehicleSystemInstance,
    industryGroup,
    arbitraryAddressCapable,
  };
}

/**
 * Serialize a J1939NAME back to 8 bytes (little-endian).
 */
export function serializeNAME(name: J1939NAME): Uint8Array {
  const data = new Uint8Array(8);
  const view = new DataView(data.buffer);

  // Build lower 32 bits (bytes 0-3)
  const lo =
    (name.identityNumber & 0x1FFFFF) |
    ((name.manufacturerCode & 0x7FF) << 21);

  // Build upper 32 bits (bytes 4-7)
  const hi =
    (name.ecuInstance & 0x07) |
    ((name.functionInstance & 0x1F) << 3) |
    ((name.function & 0xFF) << 8) |
    // bit 16 = reserved (0)
    ((name.vehicleSystem & 0x7F) << 17) |
    ((name.vehicleSystemInstance & 0x0F) << 24) |
    ((name.industryGroup & 0x07) << 28) |
    ((name.arbitraryAddressCapable & 0x01) << 31);

  view.setUint32(0, lo, true);
  view.setUint32(4, hi, true);

  return data;
}

// ---------------------------------------------------------------------------
// Numeric NAME comparison (for conflict resolution)
// ---------------------------------------------------------------------------

/**
 * Compare two NAMEs numerically. Lower NAME wins in address conflicts.
 * Returns a 64-bit numeric value for comparison using DataView.
 */
function nameToNumeric(name: J1939NAME): bigint {
  const bytes = serializeNAME(name);
  const view = new DataView(bytes.buffer);
  const lo = BigInt(view.getUint32(0, true));
  const hi = BigInt(view.getUint32(4, true));
  return (hi << 32n) | lo;
}

/**
 * Returns true if `a` has lower numeric NAME value than `b`.
 */
function nameIsLower(a: J1939NAME, b: J1939NAME): boolean {
  return nameToNumeric(a) < nameToNumeric(b);
}

/**
 * Returns true if two NAMEs are identical.
 */
function namesEqual(a: J1939NAME, b: J1939NAME): boolean {
  return nameToNumeric(a) === nameToNumeric(b);
}

// ---------------------------------------------------------------------------
// Address Table
// ---------------------------------------------------------------------------

/**
 * Manages the J1939 address-to-NAME mapping table.
 *
 * Processes Address Claimed messages (PGN 0xEE00) and resolves
 * conflicts where the numerically lower NAME wins.
 */
export class J1939AddressTable {
  private readonly table = new Map<number, J1939NAME>();

  /**
   * Process an Address Claimed CAN frame.
   *
   * Extracts source address from the 29-bit CAN ID and NAME from the
   * 8 data bytes. Updates the address table accordingly.
   *
   * @param canId  29-bit extended CAN identifier
   * @param data   8-byte CAN data payload containing the NAME
   * @throws {RangeError} if canId is out of range or data is not 8 bytes
   */
  processAddressClaim(canId: number, data: Uint8Array): J1939AddressClaimResult {
    if (!Number.isInteger(canId) || canId < 0 || canId > MAX_29BIT_ID) {
      throw new RangeError(
        `CAN ID must be an integer 0–0x1FFFFFFF, got 0x${canId.toString(16).toUpperCase()}`,
      );
    }
    if (data.length !== 8) {
      throw new RangeError(`Address Claimed data must be 8 bytes, got ${data.length}`);
    }

    // Verify this is PGN 0xEE00
    const pduFormat = (canId >> 16) & 0xFF;
    const pduSpecific = (canId >> 8) & 0xFF;
    const dataPage = (canId >> 24) & 0x01;
    const pgn = pduFormat < 240
      ? (dataPage << 16) | (pduFormat << 8)
      : (dataPage << 16) | (pduFormat << 8) | pduSpecific;

    if (pgn !== PGN_ADDRESS_CLAIMED) {
      throw new RangeError(
        `Expected Address Claimed PGN 0xEE00, got PGN 0x${pgn.toString(16).toUpperCase()}`,
      );
    }

    const sourceAddress = canId & 0xFF;
    const name = parseNAME(data);

    // Cannot Claim Address (source address 0xFE)
    if (sourceAddress === CANNOT_CLAIM_ADDRESS) {
      return { type: 'cannotClaim', name };
    }

    // Check for conflict
    const existing = this.table.get(sourceAddress);
    if (existing !== undefined && !namesEqual(existing, name)) {
      // Conflict: lower NAME wins
      if (nameIsLower(name, existing)) {
        this.table.set(sourceAddress, name);
        return { type: 'conflict', address: sourceAddress, winner: name, loser: existing };
      } else {
        return { type: 'conflict', address: sourceAddress, winner: existing, loser: name };
      }
    }

    // New claim or same NAME re-claiming
    this.table.set(sourceAddress, name);
    return { type: 'claimed', address: sourceAddress, name };
  }

  /**
   * Get the current address table as a read-only map.
   */
  getAddressTable(): ReadonlyMap<number, J1939NAME> {
    return this.table;
  }

  /**
   * Look up the NAME for a given address.
   */
  getNameForAddress(address: number): J1939NAME | undefined {
    return this.table.get(address);
  }

  /**
   * Look up the address for a given NAME.
   */
  getAddressForName(name: J1939NAME): number | undefined {
    const target = nameToNumeric(name);
    for (const [address, existing] of this.table) {
      if (nameToNumeric(existing) === target) {
        return address;
      }
    }
    return undefined;
  }

  /**
   * Clear the address table.
   */
  reset(): void {
    this.table.clear();
  }
}
