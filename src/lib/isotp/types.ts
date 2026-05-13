/**
 * ISO-TP (ISO 15765-2) Transport Layer Types
 *
 * Discriminated union types for ISO-TP frame encoding/decoding.
 * Used as the transport layer between CAN driver and UDS module.
 *
 * PCI byte layout:
 *   Single Frame:      [0x0N] N=data length (1-7), or [0x00][len] for CAN FD escape
 *   First Frame:       [0x1H][LL] H:LL = total length (12-bit, 8-4095)
 *   Consecutive Frame: [0x2N] N=sequence number (0-15, wraps)
 *   Flow Control:      [0x3S][BS][STmin] S=status, BS=block size, STmin=separation time
 *
 * @see python-can-isotp PDU class for reference implementation
 * Validates: Requirements 16.2
 */

// ---------------------------------------------------------------------------
// Frame Types (discriminated union on `type`)
// ---------------------------------------------------------------------------

export interface IsoTPSingleFrame {
  readonly type: 'single';
  /** SF_DL: 1-7 for classic CAN, 1-62 for CAN FD (escape sequence) */
  readonly dataLength: number;
  /** Payload data */
  readonly data: Uint8Array;
}

export interface IsoTPFirstFrame {
  readonly type: 'first';
  /** FF_DL: total message length (8-4095 standard, up to 2^32-1 with escape) */
  readonly totalLength: number;
  /** First chunk of payload */
  readonly data: Uint8Array;
}

export interface IsoTPConsecutiveFrame {
  readonly type: 'consecutive';
  /** Sequence number 0-15, wraps around */
  readonly sequenceNumber: number;
  /** Segment payload */
  readonly data: Uint8Array;
}

export interface IsoTPFlowControlFrame {
  readonly type: 'flow-control';
  /** Flow status directive */
  readonly flowStatus: FlowStatus;
  /** 0 = no limit, 1-255 = CFs before next FC */
  readonly blockSize: number;
  /** Separation time in milliseconds (decoded from raw STmin byte) */
  readonly separationTimeMs: number;
}

export type FlowStatus = 'continue' | 'wait' | 'overflow';

export type IsoTPFrame =
  | IsoTPSingleFrame
  | IsoTPFirstFrame
  | IsoTPConsecutiveFrame
  | IsoTPFlowControlFrame;

// ---------------------------------------------------------------------------
// PCI Type Constants
// ---------------------------------------------------------------------------

/** Frame type nibble values from PCI byte (upper nibble of first data byte) */
export const PCI_SINGLE_FRAME = 0x0;
export const PCI_FIRST_FRAME = 0x1;
export const PCI_CONSECUTIVE_FRAME = 0x2;
export const PCI_FLOW_CONTROL = 0x3;

// ---------------------------------------------------------------------------
// Addressing Modes
// ---------------------------------------------------------------------------

/** ISO 15765-2 addressing modes */
export type IsoTPAddressingMode =
  | 'normal-11'
  | 'normal-29'
  | 'extended'
  | 'mixed';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface IsoTPConfig {
  /** Addressing mode */
  readonly addressingMode: IsoTPAddressingMode;
  /** CAN arbitration ID for transmit */
  readonly txId: number;
  /** CAN arbitration ID for receive */
  readonly rxId: number;
  /** Address extension byte for extended/mixed modes (0x00-0xFF) */
  readonly addressExtension?: number;
  /** Block size for outgoing FC frames (0 = no limit, default 0) */
  readonly blockSize: number;
  /** STmin for outgoing FC frames in ms (default 0) */
  readonly stMin: number;
  /** Padding byte (e.g. 0xCC, 0xAA). undefined = no padding */
  readonly paddingByte?: number;
  /** Max CAN frame data size: 8 for classic CAN, up to 64 for CAN FD */
  readonly maxFrameSize: number;
}

// ---------------------------------------------------------------------------
// Flow Status Mapping
// ---------------------------------------------------------------------------

export const FLOW_STATUS_MAP: ReadonlyMap<number, FlowStatus> = new Map([
  [0, 'continue'],
  [1, 'wait'],
  [2, 'overflow'],
]);

export const FLOW_STATUS_REVERSE: ReadonlyMap<FlowStatus, number> = new Map([
  ['continue', 0],
  ['wait', 1],
  ['overflow', 2],
]);
