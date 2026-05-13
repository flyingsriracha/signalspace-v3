/**
 * ECU Flash Module — Type Definitions
 *
 * Types for firmware file parsing (Intel HEX, S-Record, Binary),
 * flash state machine, and progress tracking.
 *
 * Validates: Requirements 23.1
 */

// ---------------------------------------------------------------------------
// Memory Block & Firmware File
// ---------------------------------------------------------------------------

export interface MemoryBlock {
  startAddress: number;
  data: Uint8Array;
}

export interface FirmwareFile {
  format: 'intel_hex' | 'srec' | 'binary';
  blocks: MemoryBlock[];
  entryPoint?: number;
  totalBytes: number;
}

// ---------------------------------------------------------------------------
// Flash State Machine
// ---------------------------------------------------------------------------

export type FlashState =
  | 'idle'
  | 'entering_programming'
  | 'security_unlocking'
  | 'erasing'
  | 'transferring'
  | 'verifying'
  | 'resetting'
  | 'complete'
  | 'error';

export interface FlashProgress {
  state: FlashState;
  currentBlock: number;
  totalBlocks: number;
  bytesTransferred: number;
  totalBytes: number;
  errorMessage?: string;
}

// ---------------------------------------------------------------------------
// Flash Configuration
// ---------------------------------------------------------------------------

export interface FlashConfig {
  securityLevel: number;
  eraseMemory: boolean;
  verifyChecksum: boolean;
  resetAfterFlash: boolean;
  blockTransferSize: number;
}

// ---------------------------------------------------------------------------
// Flash Parse Error
// ---------------------------------------------------------------------------

/** Custom error for firmware file parsing failures. */
export class FlashParseError extends Error {
  readonly lineNumber?: number;
  constructor(message: string, lineNumber?: number) {
    super(lineNumber !== undefined ? `Line ${lineNumber}: ${message}` : message);
    this.name = 'FlashParseError';
    this.lineNumber = lineNumber;
  }
}
