/**
 * XCP Protocol Types — Component 10
 *
 * Types for ASAM MCD-1 XCP measurement & calibration protocol.
 * Command codes, error codes, transport config, session state,
 * and response types derived from pyxcp reference.
 *
 * Reference: others/libs/pyxcp/pyxcp/types.py
 */

// ---------------------------------------------------------------------------
// XCP Command Codes (PID bytes)
// ---------------------------------------------------------------------------

/** XCP command codes per ASAM MCD-1 XCP specification. */
export const XCPCommandCode = {
  // Mandatory STD commands
  CONNECT: 0xff,
  DISCONNECT: 0xfe,
  GET_STATUS: 0xfd,
  SYNCH: 0xfc,

  // Optional STD commands
  GET_COMM_MODE_INFO: 0xfb,
  GET_ID: 0xfa,
  SET_REQUEST: 0xf9,
  GET_SEED: 0xf8,
  UNLOCK: 0xf7,
  SET_MTA: 0xf6,
  UPLOAD: 0xf5,
  SHORT_UPLOAD: 0xf4,
  BUILD_CHECKSUM: 0xf3,

  // CAL commands
  DOWNLOAD: 0xf0,
  DOWNLOAD_NEXT: 0xef,
  DOWNLOAD_MAX: 0xee,
  SHORT_DOWNLOAD: 0xed,
  MODIFY_BITS: 0xec,

  // DAQ commands
  FREE_DAQ: 0xd6,
  ALLOC_DAQ: 0xd5,
  ALLOC_ODT: 0xd4,
  ALLOC_ODT_ENTRY: 0xd3,
  SET_DAQ_PTR: 0xe2,
  WRITE_DAQ: 0xe1,
  SET_DAQ_LIST_MODE: 0xe0,
  START_STOP_DAQ_LIST: 0xde,
  START_STOP_SYNCH: 0xdd,
  CLEAR_DAQ_LIST: 0xe3,
  GET_DAQ_PROCESSOR_INFO: 0xda,

  // PGM commands
  PROGRAM_START: 0xd2,
  PROGRAM_CLEAR: 0xd1,
  PROGRAM: 0xd0,
  PROGRAM_RESET: 0xcf,
  PROGRAM_MAX: 0xc9,

  // CAL/PAG commands
  SET_CAL_PAGE: 0xeb,
  GET_CAL_PAGE: 0xea,
} as const;

export type XCPCommandCodeValue = (typeof XCPCommandCode)[keyof typeof XCPCommandCode];


// ---------------------------------------------------------------------------
// XCP Response PIDs
// ---------------------------------------------------------------------------

/** Positive response PID. */
export const XCP_RES_OK = 0xff;

/** Negative response (error) PID. */
export const XCP_RES_ERR = 0xfe;

/** Event PID. */
export const XCP_RES_EV = 0xfd;

/** Service request PID. */
export const XCP_RES_SERV = 0xfc;

// ---------------------------------------------------------------------------
// XCP Error Codes
// ---------------------------------------------------------------------------

export const XCPErrorCode = {
  ERR_CMD_SYNCH: 0x00,
  ERR_CMD_BUSY: 0x10,
  ERR_DAQ_ACTIVE: 0x11,
  ERR_PGM_ACTIVE: 0x12,
  ERR_CMD_UNKNOWN: 0x20,
  ERR_CMD_SYNTAX: 0x21,
  ERR_OUT_OF_RANGE: 0x22,
  ERR_WRITE_PROTECTED: 0x23,
  ERR_ACCESS_DENIED: 0x24,
  ERR_ACCESS_LOCKED: 0x25,
  ERR_PAGE_NOT_VALID: 0x26,
  ERR_MODE_NOT_VALID: 0x27,
  ERR_SEGMENT_NOT_VALID: 0x28,
  ERR_SEQUENCE: 0x29,
  ERR_DAQ_CONFIG: 0x2a,
  ERR_MEMORY_OVERFLOW: 0x30,
  ERR_GENERIC: 0x31,
  ERR_VERIFY: 0x32,
} as const;

export type XCPErrorCodeValue = (typeof XCPErrorCode)[keyof typeof XCPErrorCode];

/** Human-readable error code names keyed by numeric value. */
export const XCPErrorName: Record<number, string> = Object.fromEntries(
  Object.entries(XCPErrorCode).map(([name, code]) => [code, name]),
);

// ---------------------------------------------------------------------------
// XCP State Machine
// ---------------------------------------------------------------------------

export type XCPState = 'disconnected' | 'connected' | 'daq_configured' | 'daq_running';

// ---------------------------------------------------------------------------
// Transport Configuration
// ---------------------------------------------------------------------------

export interface XCPTransportConfigCAN {
  type: 'can';
  /** CAN request ID (master → slave). */
  requestId: number;
  /** CAN response ID (slave → master). */
  responseId: number;
  /** Baud rate in bit/s. */
  baudRate?: number;
}

export interface XCPTransportConfigEthernet {
  type: 'ethernet';
  host: string;
  port: number;
}

export type XCPTransportConfig = XCPTransportConfigCAN | XCPTransportConfigEthernet;

// ---------------------------------------------------------------------------
// XCP Session
// ---------------------------------------------------------------------------

export interface XCPSession {
  state: XCPState;
  transportLayer: 'can' | 'ethernet';
  /** Max CTO (Command Transfer Object) size in bytes. */
  maxCto: number;
  /** Max DTO (Data Transfer Object) size in bytes. */
  maxDto: number;
  /** Byte order reported by slave. */
  byteOrder: 'little-endian' | 'big-endian';
  /** Available resources on the slave. */
  resources: XCPResources;
}

export interface XCPResources {
  calPag: boolean;
  daq: boolean;
  stim: boolean;
  pgm: boolean;
}

// ---------------------------------------------------------------------------
// XCP Status
// ---------------------------------------------------------------------------

export interface XCPStatus {
  /** Session status flags. */
  sessionStatus: XCPSessionStatus;
  /** Resource protection status. */
  resourceProtection: XCPResources;
  /** State number (incremented on state change). */
  stateNumber: number;
  /** Session configuration ID. */
  sessionConfigId: number;
}

export interface XCPSessionStatus {
  resume: boolean;
  daqRunning: boolean;
  clearDaqRequest: boolean;
  storeDaqRequest: boolean;
  storeCalRequest: boolean;
}

// ---------------------------------------------------------------------------
// XCP Error
// ---------------------------------------------------------------------------

export class XCPError extends Error {
  constructor(
    public readonly errorCode: number,
    message?: string,
  ) {
    const codeName = XCPErrorName[errorCode] ?? `UNKNOWN(0x${errorCode.toString(16)})`;
    super(message ?? `XCP error: ${codeName}`);
    this.name = 'XCPError';
  }
}

// ---------------------------------------------------------------------------
// Transport Interface
// ---------------------------------------------------------------------------

/**
 * Abstract transport layer for XCP communication.
 * Implementations handle CAN or Ethernet framing.
 */
export interface XCPTransport {
  /** Send raw XCP packet data to the slave. */
  send(data: Uint8Array): Promise<void>;
  /** Receive raw XCP response packet from the slave. */
  receive(): Promise<Uint8Array>;
  /** Open the transport connection. */
  open(config: XCPTransportConfig): Promise<void>;
  /** Close the transport connection. */
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// DAQ Types
// ---------------------------------------------------------------------------

export interface DAQListConfig {
  /** Event channel number. */
  eventChannel: number;
  /** ODT entries: each specifies an ECU memory address + size to sample. */
  entries: DAQEntry[];
}

export interface DAQEntry {
  /** ECU memory address. */
  address: number;
  /** Address extension. */
  addressExt: number;
  /** Size in bytes. */
  size: number;
}

// ---------------------------------------------------------------------------
// Measured Parameter (DAQ output)
// ---------------------------------------------------------------------------

export interface MeasuredParameter {
  name: string;
  address: number;
  rawValue: Uint8Array;
  timestamp: number;
}

// ---------------------------------------------------------------------------
// DAQ Internal Structures (used by XCPModule for DAQ bookkeeping)
// ---------------------------------------------------------------------------

/** Tracks a single ODT entry's mapping back to its source parameter. */
export interface DAQOdtEntryMapping {
  /** DAQ list index. */
  daqListIndex: number;
  /** ODT index within the DAQ list. */
  odtIndex: number;
  /** Entry index within the ODT. */
  entryIndex: number;
  /** ECU memory address. */
  address: number;
  /** Address extension. */
  addressExt: number;
  /** Size in bytes. */
  size: number;
}

/** Runtime state for a configured DAQ list. */
export interface DAQListRuntime {
  /** Event channel number. */
  eventChannel: number;
  /** Number of ODTs in this list. */
  odtCount: number;
  /** Flat list of entry mappings for all ODTs in this list. */
  entries: DAQOdtEntryMapping[];
}
