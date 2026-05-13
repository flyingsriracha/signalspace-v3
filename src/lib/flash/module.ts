/**
 * ECU Flash Module — Flash Sequence Orchestration
 *
 * Implements the guided flash sequence using UDS services:
 * 1. Enter programming session (0x10 0x02)
 * 2. Security access (0x27 seed-key)
 * 3. Erase memory (0x31 routine)
 * 4. Request download (0x34)
 * 5. Transfer data blocks (0x36) — chunked by blockTransferSize
 * 6. Request transfer exit (0x37)
 * 7. Verify checksum (0x31 routine)
 * 8. ECU reset (0x11)
 *
 * Validates: Requirements 23.2, 23.3
 */

import type { UDSTransport } from '../uds/types';
import { NEGATIVE_RESPONSE_SID } from '../uds/types';
import { UDSModule } from '../uds/module';
import type { FirmwareFile, FlashConfig, FlashProgress, FlashState } from './types';

// ---------------------------------------------------------------------------
// Flash-specific UDS Service IDs
// ---------------------------------------------------------------------------

const FLASH_SID = {
  RoutineControl: 0x31,
  RequestDownload: 0x34,
  TransferData: 0x36,
  RequestTransferExit: 0x37,
} as const;

const ROUTINE_CONTROL_TYPE = {
  StartRoutine: 0x01,
} as const;

/** Common routine IDs for flash operations */
const ROUTINE_ID = {
  EraseMemory: 0xff00,
  CheckProgrammingDependencies: 0xff01,
} as const;

// ---------------------------------------------------------------------------
// Response timeout
// ---------------------------------------------------------------------------

const FLASH_TIMEOUT_MS = 30_000;
const RESPONSE_PENDING_NRC = 0x78;
const MAX_PENDING_RETRIES = 100;

// ---------------------------------------------------------------------------
// Helpers: encode flash-specific UDS requests
// ---------------------------------------------------------------------------

/**
 * Encode a RoutineControl (0x31) request.
 * Format: [0x31, routineControlType, routineIdHi, routineIdLo, ...optionRecord]
 */
export function encodeRoutineControl(
  controlType: number,
  routineId: number,
  optionRecord?: Uint8Array,
): Uint8Array {
  const optLen = optionRecord?.length ?? 0;
  const buf = new Uint8Array(4 + optLen);
  buf[0] = FLASH_SID.RoutineControl;
  buf[1] = controlType;
  buf[2] = (routineId >> 8) & 0xff;
  buf[3] = routineId & 0xff;
  if (optionRecord && optLen > 0) {
    buf.set(optionRecord, 4);
  }
  return buf;
}

/**
 * Encode a RequestDownload (0x34) request.
 * Format: [0x34, dataFormatId, addressAndLengthFormatId, memoryAddress..., memorySize...]
 */
export function encodeRequestDownload(
  memoryAddress: number,
  memorySize: number,
  dataFormatId: number = 0x00,
): Uint8Array {
  const addrBytes = encodeVariableBytes(memoryAddress);
  const sizeBytes = encodeVariableBytes(memorySize);
  const addressAndLengthFormatId = ((sizeBytes.length & 0x0f) << 4) | (addrBytes.length & 0x0f);

  const buf = new Uint8Array(3 + addrBytes.length + sizeBytes.length);
  buf[0] = FLASH_SID.RequestDownload;
  buf[1] = dataFormatId;
  buf[2] = addressAndLengthFormatId;
  buf.set(addrBytes, 3);
  buf.set(sizeBytes, 3 + addrBytes.length);
  return buf;
}

/**
 * Encode a TransferData (0x36) request.
 * Format: [0x36, blockSequenceCounter, ...transferData]
 */
export function encodeTransferData(
  blockSequenceCounter: number,
  data: Uint8Array,
): Uint8Array {
  const buf = new Uint8Array(2 + data.length);
  buf[0] = FLASH_SID.TransferData;
  buf[1] = blockSequenceCounter & 0xff;
  buf.set(data, 2);
  return buf;
}

/**
 * Encode a RequestTransferExit (0x37) request.
 * Format: [0x37]
 */
export function encodeRequestTransferExit(): Uint8Array {
  return new Uint8Array([FLASH_SID.RequestTransferExit]);
}

/**
 * Encode a number into the minimum number of big-endian bytes needed.
 */
export function encodeVariableBytes(value: number): Uint8Array {
  if (value <= 0xff) return new Uint8Array([value & 0xff]);
  if (value <= 0xffff) return new Uint8Array([(value >> 8) & 0xff, value & 0xff]);
  if (value <= 0xffffff) {
    return new Uint8Array([(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff]);
  }
  return new Uint8Array([
    (value >>> 24) & 0xff,
    (value >> 16) & 0xff,
    (value >> 8) & 0xff,
    value & 0xff,
  ]);
}

// ---------------------------------------------------------------------------
// FlashModule
// ---------------------------------------------------------------------------

export class FlashModule {
  private readonly transport: UDSTransport;
  private readonly uds: UDSModule;
  private cancelled = false;
  private progress: FlashProgress;

  constructor(transport: UDSTransport) {
    this.transport = transport;
    this.uds = new UDSModule(transport, FLASH_TIMEOUT_MS);
    this.progress = FlashModule.idleProgress();
  }

  /** Get current flash progress (read-only snapshot) */
  getProgress(): FlashProgress {
    return { ...this.progress };
  }

  /** Get current flash state */
  getState(): FlashState {
    return this.progress.state;
  }

  /** Request cancellation of the current flash operation */
  cancel(): void {
    this.cancelled = true;
  }

  /**
   * Execute the full flash sequence.
   *
   * @param firmware  Parsed firmware file with memory blocks
   * @param config    Flash configuration (security level, erase, verify, reset, block size)
   * @param onProgress Callback invoked on each state transition
   */
  async flash(
    firmware: FirmwareFile,
    config: FlashConfig,
    onProgress: (progress: FlashProgress) => void,
  ): Promise<void> {
    this.cancelled = false;
    this.progress = FlashModule.idleProgress();
    this.progress.totalBlocks = firmware.blocks.length;
    this.progress.totalBytes = firmware.totalBytes;

    const report = (state: FlashState, updates?: Partial<FlashProgress>): void => {
      this.progress = { ...this.progress, state, ...updates };
      onProgress({ ...this.progress });
    };

    try {
      // 1. Enter programming session
      this.checkCancelled();
      report('entering_programming');
      await this.enterProgrammingSession();

      // 2. Security access
      this.checkCancelled();
      report('security_unlocking');
      await this.securityAccess(config.securityLevel);

      // 3. Erase memory
      if (config.eraseMemory) {
        this.checkCancelled();
        report('erasing');
        await this.eraseMemory();
      }

      // 4–6. Transfer each block
      report('transferring', { currentBlock: 0, bytesTransferred: 0 });
      for (let i = 0; i < firmware.blocks.length; i++) {
        this.checkCancelled();
        const block = firmware.blocks[i];
        const bytesBeforeBlock = this.progress.bytesTransferred;
        await this.transferBlock(block.startAddress, block.data, config.blockTransferSize, (totalBytesInBlock) => {
          report('transferring', {
            currentBlock: i,
            bytesTransferred: bytesBeforeBlock + totalBytesInBlock,
          });
        });
        report('transferring', { currentBlock: i + 1 });
      }

      // 7. Verify checksum
      if (config.verifyChecksum) {
        this.checkCancelled();
        report('verifying');
        await this.verifyChecksum();
      }

      // 8. ECU reset
      if (config.resetAfterFlash) {
        this.checkCancelled();
        report('resetting');
        await this.ecuReset();
      }

      report('complete');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.progress = { ...this.progress, state: 'error', errorMessage: message };
      onProgress({ ...this.progress });
      throw err;
    }
  }

  /** Dispose resources */
  dispose(): void {
    this.uds.dispose();
  }

  // -----------------------------------------------------------------------
  // Flash sequence steps
  // -----------------------------------------------------------------------

  private async enterProgrammingSession(): Promise<void> {
    const resp = await this.uds.diagnosticSessionControl(0x02);
    if (resp.type === 'negative') {
      throw new Error(`Failed to enter programming session: NRC 0x${resp.nrc.toString(16)}`);
    }
  }

  private async securityAccess(level: number): Promise<void> {
    // Step 1: Request seed (odd sub-function)
    const seedResp = await this.uds.securityAccess(level);
    if (seedResp.type === 'negative') {
      throw new Error(`Security access seed request failed: NRC 0x${seedResp.nrc.toString(16)}`);
    }

    // Extract seed from response data (skip sub-function byte)
    const seed = seedResp.data.slice(1);

    // Step 2: Send key (even sub-function = level + 1)
    // In a real implementation, the key would be computed from the seed
    // using an OEM-specific algorithm. Here we pass the seed as-is.
    const keyResp = await this.uds.securityAccess(level + 1, seed);
    if (keyResp.type === 'negative') {
      throw new Error(`Security access key send failed: NRC 0x${keyResp.nrc.toString(16)}`);
    }
  }

  private async eraseMemory(): Promise<void> {
    const request = encodeRoutineControl(
      ROUTINE_CONTROL_TYPE.StartRoutine,
      ROUTINE_ID.EraseMemory,
    );
    const resp = await this.sendRaw(request);
    this.assertPositive(resp, 'Erase memory');
  }

  private async transferBlock(
    address: number,
    data: Uint8Array,
    blockTransferSize: number,
    onChunkTransferred: (totalBytesInBlock: number) => void,
  ): Promise<void> {
    // Request download
    const downloadReq = encodeRequestDownload(address, data.length);
    const downloadResp = await this.sendRaw(downloadReq);
    this.assertPositive(downloadResp, 'Request download');

    // Transfer data in chunks
    let offset = 0;
    let blockSeq = 1; // Block sequence counter starts at 1
    while (offset < data.length) {
      this.checkCancelled();
      const chunkSize = Math.min(blockTransferSize, data.length - offset);
      const chunk = data.slice(offset, offset + chunkSize);
      const transferReq = encodeTransferData(blockSeq, chunk);
      const transferResp = await this.sendRaw(transferReq);
      this.assertPositive(transferResp, 'Transfer data');

      offset += chunkSize;
      blockSeq = (blockSeq + 1) & 0xff; // wraps at 256
      onChunkTransferred(offset);
    }

    // Request transfer exit
    const exitReq = encodeRequestTransferExit();
    const exitResp = await this.sendRaw(exitReq);
    this.assertPositive(exitResp, 'Request transfer exit');
  }

  private async verifyChecksum(): Promise<void> {
    const request = encodeRoutineControl(
      ROUTINE_CONTROL_TYPE.StartRoutine,
      ROUTINE_ID.CheckProgrammingDependencies,
    );
    const resp = await this.sendRaw(request);
    this.assertPositive(resp, 'Verify checksum');
  }

  private async ecuReset(): Promise<void> {
    const resp = await this.uds.ecuReset(0x01); // hard reset
    if (resp.type === 'negative') {
      throw new Error(`ECU reset failed: NRC 0x${resp.nrc.toString(16)}`);
    }
  }

  // -----------------------------------------------------------------------
  // Low-level transport for flash-specific services
  // -----------------------------------------------------------------------

  /**
   * Send a raw UDS request and receive a response, handling NRC 0x78 auto-retry.
   */
  private async sendRaw(request: Uint8Array): Promise<Uint8Array> {
    await this.transport.send(request);

    let retries = 0;
    while (retries < MAX_PENDING_RETRIES) {
      const response = await this.transport.receive(FLASH_TIMEOUT_MS);
      if (
        response.length >= 3 &&
        response[0] === NEGATIVE_RESPONSE_SID &&
        response[2] === RESPONSE_PENDING_NRC
      ) {
        retries++;
        continue;
      }
      return response;
    }

    throw new Error(`Flash response pending exceeded max retries (${MAX_PENDING_RETRIES})`);
  }

  private assertPositive(response: Uint8Array, operation: string): void {
    if (response.length < 1) {
      throw new Error(`${operation}: empty response`);
    }
    if (response[0] === NEGATIVE_RESPONSE_SID) {
      const nrc = response.length >= 3 ? response[2] : 0;
      throw new Error(`${operation} failed: NRC 0x${nrc.toString(16)}`);
    }
  }

  private checkCancelled(): void {
    if (this.cancelled) {
      throw new Error('Flash operation cancelled');
    }
  }

  // -----------------------------------------------------------------------
  // Static helpers
  // -----------------------------------------------------------------------

  private static idleProgress(): FlashProgress {
    return {
      state: 'idle',
      currentBlock: 0,
      totalBlocks: 0,
      bytesTransferred: 0,
      totalBytes: 0,
    };
  }
}
