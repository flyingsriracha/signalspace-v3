/**
 * MDF4 Types and Block Structures — Component 7
 *
 * ASAM MDF version 4.x binary format types following the block-based structure.
 * All blocks are 8-byte aligned, links are absolute 64-bit offsets, little-endian.
 *
 * Reference: asammdf (Python) block structure patterns.
 * @see others/libs/asammdf/src/asammdf/blocks/v4_blocks.py
 * @see others/libs/asammdf/src/asammdf/blocks/v4_constants.py
 */

// ---------------------------------------------------------------------------
// Error types
// ---------------------------------------------------------------------------

/** Custom error for MDF4 parsing/writing failures. */
export class MDF4Error extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MDF4Error';
  }
}

// ---------------------------------------------------------------------------
// Block Type IDs (4-byte ASCII identifiers)
// ---------------------------------------------------------------------------

/** Block type identifiers as they appear in the binary file. */
export const BLOCK_ID = {
  ID: 'MDF     ',
  HD: '##HD',
  FH: '##FH',
  DG: '##DG',
  CG: '##CG',
  CN: '##CN',
  CC: '##CC',
  DT: '##DT',
  DZ: '##DZ',
  DL: '##DL',
  HL: '##HL',
  TX: '##TX',
  MD: '##MD',
  SI: '##SI',
  AT: '##AT',
  EV: '##EV',
  SR: '##SR',
} as const;

export type BlockId = (typeof BLOCK_ID)[keyof typeof BLOCK_ID];

// ---------------------------------------------------------------------------
// Block Sizes (bytes) — per ASAM MDF 4.2 specification
// ---------------------------------------------------------------------------

export const BLOCK_SIZE = {
  IDENTIFICATION: 64,
  HEADER: 104,
  FILE_HISTORY: 56,
  DATA_GROUP: 64,
  CHANNEL_GROUP: 104,
  CHANNEL: 160,
  CHANNEL_SINGLE_ATTACHMENT: 168,
  CONVERSION_NONE: 80,
  CONVERSION_LINEAR: 96,
  SOURCE_INFORMATION: 56,
  COMMON_HEADER: 24,
  /** DZ block fixed header: common(24) + original_type(2) + zip_type(1) + reserved(1) + param(4) + original_size(8) + zip_size(8) = 48 */
  DZ_COMMON: 48,
  /** DL block fixed header: common(24) + flags(1) + reserved(3) + count(4) = 32 (plus N*8 link bytes) */
  DATA_LIST: 32,
  /** HL block fixed header: common(24) + first_dl_link(8) + flags(2) + zip_type(1) + reserved(5) = 40 */
  HEADER_LIST: 40,
} as const;


// ---------------------------------------------------------------------------
// Link Counts — number of 64-bit link fields per block type
// ---------------------------------------------------------------------------

export const LINK_COUNT = {
  HEADER: 6,
  FILE_HISTORY: 2,
  DATA_GROUP: 4,
  CHANNEL_GROUP: 6,
  CHANNEL: 8,
  CONVERSION_NONE: 4,
  SOURCE_INFORMATION: 3,
} as const;

// ---------------------------------------------------------------------------
// Channel Data Types (cn_data_type field)
// ---------------------------------------------------------------------------

export const CN_DATA_TYPE = {
  UINT_LE: 0, UINT_BE: 1,
  INT_LE: 2, INT_BE: 3,
  FLOAT_LE: 4, FLOAT_BE: 5,
  STRING_LATIN1: 6, STRING_UTF8: 7,
  STRING_UTF16_LE: 8, STRING_UTF16_BE: 9,
  BYTE_ARRAY: 10,
  MIME_SAMPLE: 11, MIME_STREAM: 12,
  CANOPEN_DATE: 13, CANOPEN_TIME: 14,
  COMPLEX_LE: 15, COMPLEX_BE: 16,
} as const;

export type ChannelDataType = (typeof CN_DATA_TYPE)[keyof typeof CN_DATA_TYPE];

// ---------------------------------------------------------------------------
// Channel Types (cn_type field)
// ---------------------------------------------------------------------------

export const CN_TYPE = {
  FIXED_LENGTH: 0, VLSD: 1, MASTER: 2,
  VIRTUAL_MASTER: 3, SYNC: 4, MLSD: 5, VIRTUAL: 6,
  VLSC: 7,  // Variable Length Signal Channel (MDF 4.3)
} as const;

export type ChannelType = (typeof CN_TYPE)[keyof typeof CN_TYPE];

// ---------------------------------------------------------------------------
// Sync Types (cn_sync_type field)
// ---------------------------------------------------------------------------

export const CN_SYNC_TYPE = {
  NONE: 0, TIME: 1, ANGLE: 2, DISTANCE: 3, INDEX: 4,
} as const;

export type SyncType = (typeof CN_SYNC_TYPE)[keyof typeof CN_SYNC_TYPE];

// ---------------------------------------------------------------------------
// Conversion Types (cc_type field)
// ---------------------------------------------------------------------------

export const CC_TYPE = {
  IDENTITY: 0, LINEAR: 1, RATIONAL: 2, ALGEBRAIC: 3,
  VALUE_TO_VALUE_TABULAR: 4, VALUE_TO_VALUE_INTERPOLATION: 5,
  VALUE_RANGE_TO_VALUE: 6, VALUE_TO_TEXT: 7,
  VALUE_RANGE_TO_TEXT: 8, TEXT_TO_VALUE: 9,
  TEXT_TO_TEXT: 10, BITFIELD_TEXT: 11,
} as const;

export type ConversionType = (typeof CC_TYPE)[keyof typeof CC_TYPE];

// ---------------------------------------------------------------------------
// Bus Types (for Source Information block)
// ---------------------------------------------------------------------------

export const BUS_TYPE = {
  NONE: 0, OTHER: 1, CAN: 2, LIN: 3, MOST: 4,
  FLEXRAY: 5, K_LINE: 6, ETHERNET: 7, USB: 8,
} as const;

export type BusType = (typeof BUS_TYPE)[keyof typeof BUS_TYPE];

// ---------------------------------------------------------------------------
// Flags
// ---------------------------------------------------------------------------

export const HD_TIME_FLAGS = { LOCAL_TIME: 1, TIME_OFFSET_VALID: 2 } as const;

export const CN_FLAGS = {
  ALL_INVALID: 1, INVALIDATION_PRESENT: 1 << 1,
  PRECISION: 1 << 2, VALUE_RANGE: 1 << 3,
  LIMIT_RANGE: 1 << 4, EXTENDED_LIMIT_RANGE: 1 << 5,
  DISCRETE: 1 << 6, CALIBRATION: 1 << 7,
  CALCULATED: 1 << 8, VIRTUAL: 1 << 9,
  BUS_EVENT: 1 << 10, MONOTONOUS: 1 << 11, DEFAULT_X: 1 << 12,
} as const;

export const CG_FLAGS = {
  VLSD: 1, BUS_EVENT: 1 << 1, PLAIN_BUS_EVENT: 1 << 2,
  REMOTE_MASTER: 1 << 3, EVENT_GROUP: 1 << 4,
} as const;

// ---------------------------------------------------------------------------
// DZ Block — Compression Types (zip_type field)
// ---------------------------------------------------------------------------

/** Compression algorithm for DZ blocks, matching asammdf FLAG_DZ_* constants. */
export const DZ_ZIP_TYPE = {
  DEFLATE: 0,
  TRANSPOSED_DEFLATE: 1,
} as const;

export type DzZipType = (typeof DZ_ZIP_TYPE)[keyof typeof DZ_ZIP_TYPE];

/** Compression option for MDF4Writer. */
export type CompressionMode = 'none' | 'deflate' | 'transposed_deflate';

export const MDF4_VERSION = '4.20' as const;
export const MDF4_VERSION_NUMBER = 420 as const;


// ---------------------------------------------------------------------------
// Common Block Header (shared by all blocks except ID)
// ---------------------------------------------------------------------------

/**
 * Binary layout (24 bytes):
 *   id(4) + reserved(4) + blockLen(uint64) + linkCount(uint64)
 */
export interface MDF4BlockHeader {
  id: string;
  blockLen: bigint;
  linkCount: bigint;
}

// ---------------------------------------------------------------------------
// ID Block — Identification (64 bytes, fixed at file offset 0)
// ---------------------------------------------------------------------------

/**
 * Binary layout:
 *   fileId(8) + formatId(8) + programId(8) + reserved0(4) +
 *   versionNumber(uint16) + reserved1(30) +
 *   unfinalizedFlags(uint16) + customUnfinalizedFlags(uint16)
 */
export interface MDF4Identification {
  fileId: string;
  formatId: string;
  programId: string;
  versionNumber: number;
  unfinalizedFlags: number;
  customUnfinalizedFlags: number;
}

// ---------------------------------------------------------------------------
// HD Block — Header
// ---------------------------------------------------------------------------

/**
 * Links: [firstDG, firstFH, channelTree, firstAT, firstEV, comment]
 * Data: startTime(uint64 ns) + tzOffset(int16) + dstOffset(int16) +
 *       timeFlags(uint8) + timeQuality(uint8) + flags(uint8) + reserved(uint8) +
 *       startAngle(float64) + startDistance(float64)
 */
export interface MDF4Header {
  startTime: bigint;
  tzOffset: number;
  dstOffset: number;
  timeFlags: number;
  timeQuality: number;
  flags: number;
  startAngle: number;
  startDistance: number;
  author: string;
  organization: string;
  project: string;
  subject: string;
}

// ---------------------------------------------------------------------------
// FH Block — File History
// ---------------------------------------------------------------------------

/**
 * Links: [nextFH, comment]
 * Data: time(uint64 ns) + tzOffset(int16) + dstOffset(int16) +
 *       timeFlags(uint8) + reserved(3)
 */
export interface MDF4FileHistory {
  time: bigint;
  tzOffset: number;
  dstOffset: number;
  timeFlags: number;
  comment: string;
}

// ---------------------------------------------------------------------------
// DG Block — Data Group
// ---------------------------------------------------------------------------

/**
 * Links: [nextDG, firstCG, dataBlock, comment]
 * Data: recordIdSize(uint8) + reserved(7)
 */
export interface MDF4DataGroup {
  recordIdSize: number;
  channelGroups: MDF4ChannelGroup[];
  data: ArrayBuffer;
}

// ---------------------------------------------------------------------------
// CG Block — Channel Group
// ---------------------------------------------------------------------------

/**
 * Links: [nextCG, firstCN, acqName, acqSource, firstSR, comment]
 * Data: recordId(uint64) + cycleCount(uint64) + flags(uint16) +
 *       pathSeparator(uint16) + reserved(uint32) +
 *       dataBytes(uint32) + invalidationBytes(uint32)
 */
export interface MDF4ChannelGroup {
  name: string;
  recordId: bigint;
  cycleCount: bigint;
  flags: number;
  dataBytes: number;
  invalidationBytes: number;
  channels: MDF4Channel[];
  sourceInfo?: MDF4SourceInfo;
}

// ---------------------------------------------------------------------------
// CN Block — Channel
// ---------------------------------------------------------------------------

/**
 * Links: [nextCN, composition, name, source, conversion, data, unit, comment]
 * Data: channelType(uint8) + syncType(uint8) + dataType(uint8) +
 *       bitOffset(uint8) + byteOffset(uint32) + bitCount(uint32) +
 *       flags(uint32) + invalidationBitPos(uint32) + precision(uint8) +
 *       reserved(uint8) + attachmentCount(uint16) +
 *       minRawValue(float64) + maxRawValue(float64) +
 *       lowerLimit(float64) + upperLimit(float64) +
 *       lowerExtLimit(float64) + upperExtLimit(float64)
 */
export interface MDF4Channel {
  name: string;
  channelType: ChannelType;
  syncType: SyncType;
  dataType: ChannelDataType;
  bitOffset: number;
  byteOffset: number;
  bitCount: number;
  flags: number;
  invalidationBitPos: number;
  precision: number;
  minRawValue: number;
  maxRawValue: number;
  lowerLimit: number;
  upperLimit: number;
  lowerExtLimit: number;
  upperExtLimit: number;
  conversion?: MDF4Conversion;
  unit: string;
}

// ---------------------------------------------------------------------------
// SI Block — Source Information
// ---------------------------------------------------------------------------

/**
 * Links: [txName, txPath, comment]
 * Data: sourceType(uint8) + busType(uint8) + flags(uint8) + reserved(5)
 *
 * si_type: 0=OTHER, 1=ECU, 2=BUS, 3=I/O, 4=TOOL, 5=USER, 6=PROTOCOL (MDF 4.3)
 */
export interface MDF4SourceInfo {
  name: string;           // si_tx_name → TX block
  path: string;           // si_tx_path → TX block
  sourceType: number;     // 0=OTHER, 1=ECU, 2=BUS, 3=I/O, 4=TOOL, 5=USER, 6=PROTOCOL
  busType: BusType;       // 0=NONE through 8=USB
}

// ---------------------------------------------------------------------------
// DL Block — Data List (links multiple DT/DZ blocks)
// ---------------------------------------------------------------------------

/**
 * Links: [nextDL, ...dataBlockLinks]
 * Data: flags(uint8) + reserved(3) + count(uint32)
 */
export interface MDF4DataList {
  blockLinks: bigint[];   // offsets to DT or DZ blocks
  flags: number;
  count: number;
}

// ---------------------------------------------------------------------------
// HL Block — Header List (wraps DL when all DZ use same compression)
// ---------------------------------------------------------------------------

/**
 * Links: [firstDL]
 * Data: flags(uint16) + zipType(uint8) + reserved(5)
 */
export interface MDF4HeaderList {
  firstDLLink: bigint;
  zipType: DzZipType;
  flags: number;
}

// ---------------------------------------------------------------------------
// MD Block — Metadata (XML content)
// ---------------------------------------------------------------------------

/**
 * Same structure as TX block but contains XML metadata.
 * Block ID: ##MD
 */
export interface MDF4Metadata {
  xmlContent: string;
}

// ---------------------------------------------------------------------------
// CC Block — Channel Conversion (discriminated union on ccType 0–11)
// ---------------------------------------------------------------------------

/**
 * MDF4 Channel Conversion — discriminated union per ASAM MDF V4.3.0.
 *
 * Each variant corresponds to a cc_type value (0–11). The `ccType` field
 * serves as the numeric discriminant.
 *
 * Links: [name, unit, comment, inverseCC, ...refs]
 * Data: type(uint8) + precision(uint8) + flags(uint16) +
 *       refCount(uint16) + valCount(uint16) +
 *       minPhyValue(float64) + maxPhyValue(float64) +
 *       parameters(float64[valCount])
 */
export type MDF4Conversion =
  | { ccType: 0 }                                                                                          // Identity: y = x
  | { ccType: 1; offset: number; factor: number }                                                          // Linear: y = factor*x + offset
  | { ccType: 2; p1: number; p2: number; p3: number; p4: number; p5: number; p6: number }                  // Rational: y = (p1*x²+p2*x+p3)/(p4*x²+p5*x+p6)
  | { ccType: 3; formula: string }                                                                         // Algebraic: text formula
  | { ccType: 4; keys: Float64Array; values: Float64Array }                                                // ValToValInterp: linear interpolation
  | { ccType: 5; keys: Float64Array; values: Float64Array }                                                // ValToValNoInterp: nearest match
  | { ccType: 6; lowerKeys: Float64Array; upperKeys: Float64Array; values: Float64Array; defaultValue: number } // ValRangeToVal
  | { ccType: 7; keys: Float64Array; textRefs: string[] }                                                  // ValToText
  | { ccType: 8; lowerKeys: Float64Array; upperKeys: Float64Array; textRefs: string[]; defaultText: string } // ValRangeToText
  | { ccType: 9; textKeys: string[]; values: Float64Array }                                                // TextToVal
  | { ccType: 10; textKeys: string[]; textValues: string[] }                                               // TextToText
  | { ccType: 11; masks: Uint32Array; textRefs: string[] };                                                // BitfieldText


// ---------------------------------------------------------------------------
// Conversion Application
// ---------------------------------------------------------------------------

/**
 * Apply an MDF4 channel conversion to a raw numeric value.
 *
 * Returns the physical value (number) for numeric conversions,
 * or a string for text-based conversions (cc_type 7, 8, 10, 11).
 */
export function applyConversion(conversion: MDF4Conversion, rawValue: number): number | string {
  switch (conversion.ccType) {
    // cc_type 0: Identity — y = x
    case 0:
      return rawValue;

    // cc_type 1: Linear — y = factor * x + offset
    case 1:
      return conversion.factor * rawValue + conversion.offset;

    // cc_type 2: Rational — y = (p1*x² + p2*x + p3) / (p4*x² + p5*x + p6)
    case 2: {
      const x = rawValue;
      const x2 = x * x;
      const numerator = conversion.p1 * x2 + conversion.p2 * x + conversion.p3;
      const denominator = conversion.p4 * x2 + conversion.p5 * x + conversion.p6;
      if (denominator === 0) return NaN;
      return numerator / denominator;
    }

    // cc_type 3: Algebraic — formula evaluation not supported, return raw with warning
    case 3:
      console.warn(`Algebraic conversion not supported. Returning raw value. Formula: "${conversion.formula}"`);
      return rawValue;

    // cc_type 4: ValToValInterp — linear interpolation between key-value pairs
    case 4: {
      const { keys, values } = conversion;
      if (keys.length === 0) return rawValue;
      if (rawValue <= keys[0]) return values[0];
      if (rawValue >= keys[keys.length - 1]) return values[values.length - 1];
      for (let i = 0; i < keys.length - 1; i++) {
        if (rawValue >= keys[i] && rawValue <= keys[i + 1]) {
          const t = (rawValue - keys[i]) / (keys[i + 1] - keys[i]);
          return values[i] + t * (values[i + 1] - values[i]);
        }
      }
      return rawValue;
    }

    // cc_type 5: ValToValNoInterp — nearest match lookup
    case 5: {
      const { keys, values } = conversion;
      if (keys.length === 0) return rawValue;
      let bestIdx = 0;
      let bestDist = Math.abs(rawValue - keys[0]);
      for (let i = 1; i < keys.length; i++) {
        const dist = Math.abs(rawValue - keys[i]);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      return values[bestIdx];
    }

    // cc_type 6: ValRangeToVal — range boundary matching
    case 6: {
      const { lowerKeys, upperKeys, values, defaultValue } = conversion;
      for (let i = 0; i < lowerKeys.length; i++) {
        if (rawValue >= lowerKeys[i] && rawValue <= upperKeys[i]) {
          return values[i];
        }
      }
      return defaultValue;
    }

    // cc_type 7: ValToText — integer → string lookup
    case 7: {
      const { keys, textRefs } = conversion;
      for (let i = 0; i < keys.length; i++) {
        if (rawValue === keys[i]) {
          return textRefs[i];
        }
      }
      return rawValue;
    }

    // cc_type 8: ValRangeToText — range → string lookup
    case 8: {
      const { lowerKeys, upperKeys, textRefs, defaultText } = conversion;
      for (let i = 0; i < lowerKeys.length; i++) {
        if (rawValue >= lowerKeys[i] && rawValue <= upperKeys[i]) {
          return textRefs[i];
        }
      }
      return defaultText;
    }

    // cc_type 9: TextToVal — string → numeric lookup (rawValue used as index into textKeys)
    case 9:
      // TextToVal expects a string input; when given a number, return it as-is
      return rawValue;

    // cc_type 10: TextToText — string → string translation (rawValue used as index)
    case 10:
      // TextToText expects a string input; when given a number, return it as-is
      return rawValue;

    // cc_type 11: BitfieldText — bitmask → string descriptions
    case 11: {
      const { masks, textRefs } = conversion;
      const raw = rawValue >>> 0; // treat as unsigned 32-bit
      const parts: string[] = [];
      for (let i = 0; i < masks.length; i++) {
        if ((raw & masks[i]) !== 0) {
          parts.push(textRefs[i]);
        }
      }
      return parts.length > 0 ? parts.join(', ') : '';
    }

    default:
      return rawValue;
  }
}

// ---------------------------------------------------------------------------
// MDF4File — Top-level file structure
// ---------------------------------------------------------------------------

/**
 * Complete in-memory representation of an MDF4 file.
 * File layout: [ID block] → [HD] → [FH(s)] → [DG(s)] → [CG(s)] → [CN(s)] → [CC(s)] → [DT(s)]
 */
export interface MDF4File {
  identification: MDF4Identification;
  header: MDF4Header;
  fileHistory: MDF4FileHistory[];
  dataGroups: MDF4DataGroup[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Create a default MDF4 identification block for SignalSpace. */
export function createDefaultIdentification(): MDF4Identification {
  return {
    fileId: 'MDF     ',
    formatId: `${MDF4_VERSION}    `,
    programId: 'SignalSp',
    versionNumber: MDF4_VERSION_NUMBER,
    unfinalizedFlags: 0,
    customUnfinalizedFlags: 0,
  };
}

/** Create a default MDF4 header block with current timestamp. */
export function createDefaultHeader(overrides?: Partial<MDF4Header>): MDF4Header {
  return {
    startTime: BigInt(Date.now()) * 1_000_000n,
    tzOffset: 0,
    dstOffset: 0,
    timeFlags: 0,
    timeQuality: 0,
    flags: 0,
    startAngle: 0,
    startDistance: 0,
    author: '',
    organization: '',
    project: '',
    subject: '',
    ...overrides,
  };
}

/** Round a byte offset up to the next 8-byte boundary. */
export function align8(offset: number): number {
  return (offset + 7) & ~7;
}

/** Round a bigint byte offset up to the next 8-byte boundary. */
export function align8n(offset: bigint): bigint {
  return (offset + 7n) & ~7n;
}
