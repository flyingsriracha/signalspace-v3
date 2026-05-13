/**
 * UDS Flash Sequence State Machine
 *
 * Implements the complete ISO 14229 programming workflow:
 * 1. DiagnosticSessionControl (0x10, 0x02) → programming session
 * 2. CommunicationControl (0x28, 0x03) → disable normal comms
 * 3. ControlDTCSetting (0x85, 0x02) → disable DTC storage
 * 4. SecurityAccess (0x27) → unlock programming level
 * 5. RoutineControl (0x31, 0x01, eraseRoutineId) → erase target memory
 * 6. RequestDownload (0x34) → initiate transfer
 * 7. TransferData (0x36) → send data blocks
 * 8. RequestTransferExit (0x37) → finalize transfer
 * 9. RoutineControl (0x31, 0x01, checksumRoutineId) → verify (optional)
 * 10. ControlDTCSetting (0x85, 0x01) → re-enable DTC
 * 11. CommunicationControl (0x28, 0x00) → re-enable comms
 * 12. ECUReset (0x11, 0x01) → hard reset
 *
 * Validates: Requirements 11.2, 11.5
 */

import type { UDSModule } from './module';
import type { UDSResponse } from './types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type FlashSequenceState =
  | 'idle'
  | 'entering_programming'
  | 'disabling_comms'
  | 'disabling_dtc'
  | 'security_unlocking'
  | 'erasing'
  | 'downloading'
  | 'transferring'
  | 'transfer_exit'
  | 'verifying'
  | 'restoring_dtc'
  | 'restoring_comms'
  | 'resetting'
  | 'complete'
  | 'error';

export interface FlashSequenceConfig {
  /** Security access level (odd number for requestSeed). Default: 0x01. */
  securityLevel: number;
  /** Security key computation callback. */
  computeKey: (seed: Uint8Array) => Uint8Array;
  /** Erase routine identifier. Default: 0xFF00 per ISO 14229. */
  eraseRoutineId: number;
  /** Checksum verification routine identifier. Undefined = skip verification. */
  checksumRoutineId?: number;
  /** Data format identifier for RequestDownload. Default: 0x00 (no compression/encryption). */
  dataFormatIdentifier: number;
  /** Address and length format identifier. Default: 0x44 (4-byte addr, 4-byte size). */
  addressAndLengthFormatIdentifier: number;
  /** Max block transfer size in bytes. Default: 4094 (FD CAN minus overhead). */
  maxBlockSize: number;
  /** Communication type for CommunicationControl. Default: 0x01 (normal). */
  communicationType: number;
}

export interface FlashSequenceProgress {
  state: FlashSequenceState;
  bytesTransferred: number;
  totalBytes: number;
  currentBlock: number;
  totalBlocks: number;
  errorMessage?: string;
}

export type FlashProgressCallback = (progress: FlashSequenceProgress) => void;

const DEFAULT_CONFIG: FlashSequenceConfig = {
  securityLevel: 0x01,
  computeKey: () => new Uint8Array(0),
  eraseRoutineId: 0xff00,
  checksumRoutineId: undefined,
  dataFormatIdentifier: 0x00,
  addressAndLengthFormatIdentifier: 0x44,
  maxBlockSize: 4094,
  communicationType: 0x01,
};

// ---------------------------------------------------------------------------
// Flash Sequence
// ---------------------------------------------------------------------------

export class FlashSequence {
  private readonly uds: UDSModule;
  private readonly config: FlashSequenceConfig;
  private state: FlashSequenceState = 'idle';
  private onProgress: FlashProgressCallback | null = null;

  constructor(uds: UDSModule, config?: Partial<FlashSequenceConfig>) {
    this.uds = uds;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  getState(): FlashSequenceState {
    return this.state;
  }

  setProgressCallback(cb: FlashProgressCallback | null): void {
    this.onProgress = cb;
  }

  /**
   * Execute the full flash sequence for a memory region.
   * @param memoryAddress Target memory start address
   * @param data Firmware data to write
   */
  async execute(memoryAddress: number, data: Uint8Array): Promise<void> {
    const totalBytes = data.length;
    const maxBlock = this.config.maxBlockSize;
    const totalBlocks = Math.ceil(totalBytes / maxBlock);

    try {
      // Step 1: Enter programming session
      this.transition('entering_programming', 0, totalBytes, 0, totalBlocks);
      this.assertPositive(
        await this.uds.diagnosticSessionControl(0x02),
        'DiagnosticSessionControl (Programming)',
      );

      // Step 2: Disable normal communications
      this.transition('disabling_comms', 0, totalBytes, 0, totalBlocks);
      this.assertPositive(
        await this.uds.communicationControl(0x03, this.config.communicationType),
        'CommunicationControl (Disable)',
      );

      // Step 3: Disable DTC storage
      this.transition('disabling_dtc', 0, totalBytes, 0, totalBlocks);
      this.assertPositive(
        await this.uds.controlDTCSetting(0x02),
        'ControlDTCSetting (Off)',
      );

      // Step 4: Security access (seed-key)
      this.transition('security_unlocking', 0, totalBytes, 0, totalBlocks);
      const seedResp = await this.uds.securityAccess(this.config.securityLevel);
      this.assertPositive(seedResp, 'SecurityAccess (RequestSeed)');
      if (seedResp.type === 'positive') {
        const key = this.config.computeKey(seedResp.data);
        this.assertPositive(
          await this.uds.securityAccess(this.config.securityLevel + 1, key),
          'SecurityAccess (SendKey)',
        );
      }

      // Step 5: Erase target memory
      this.transition('erasing', 0, totalBytes, 0, totalBlocks);
      this.assertPositive(
        await this.uds.routineControl(0x01, this.config.eraseRoutineId),
        'RoutineControl (Erase)',
      );

      // Step 6: Request download
      this.transition('downloading', 0, totalBytes, 0, totalBlocks);
      this.assertPositive(
        await this.uds.requestDownload(
          this.config.dataFormatIdentifier,
          this.config.addressAndLengthFormatIdentifier,
          memoryAddress,
          totalBytes,
        ),
        'RequestDownload',
      );

      // Step 7: Transfer data blocks
      this.transition('transferring', 0, totalBytes, 0, totalBlocks);
      let bytesTransferred = 0;
      let blockSeq = 1;

      for (let offset = 0; offset < totalBytes; offset += maxBlock) {
        const end = Math.min(offset + maxBlock, totalBytes);
        const chunk = data.slice(offset, end);
        this.assertPositive(
          await this.uds.transferData(blockSeq & 0xff, chunk),
          `TransferData (block ${blockSeq})`,
        );
        bytesTransferred += chunk.length;
        blockSeq++;
        this.emitProgress('transferring', bytesTransferred, totalBytes, blockSeq - 1, totalBlocks);
      }

      // Step 8: Request transfer exit
      this.transition('transfer_exit', totalBytes, totalBytes, totalBlocks, totalBlocks);
      this.assertPositive(
        await this.uds.requestTransferExit(),
        'RequestTransferExit',
      );

      // Step 9: Verify checksum (optional)
      if (this.config.checksumRoutineId !== undefined) {
        this.transition('verifying', totalBytes, totalBytes, totalBlocks, totalBlocks);
        this.assertPositive(
          await this.uds.routineControl(0x01, this.config.checksumRoutineId),
          'RoutineControl (Checksum)',
        );
      }

      // Step 10: Re-enable DTC
      this.transition('restoring_dtc', totalBytes, totalBytes, totalBlocks, totalBlocks);
      this.assertPositive(
        await this.uds.controlDTCSetting(0x01),
        'ControlDTCSetting (On)',
      );

      // Step 11: Re-enable communications
      this.transition('restoring_comms', totalBytes, totalBytes, totalBlocks, totalBlocks);
      this.assertPositive(
        await this.uds.communicationControl(0x00, this.config.communicationType),
        'CommunicationControl (Enable)',
      );

      // Step 12: ECU reset
      this.transition('resetting', totalBytes, totalBytes, totalBlocks, totalBlocks);
      this.assertPositive(
        await this.uds.ecuReset(0x01),
        'ECUReset (Hard)',
      );

      this.transition('complete', totalBytes, totalBytes, totalBlocks, totalBlocks);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.state = 'error';
      this.emitProgress('error', 0, totalBytes, 0, totalBlocks, msg);

      // Attempt cleanup: re-enable DTC and comms
      try {
        await this.uds.controlDTCSetting(0x01);
      } catch { /* best effort */ }
      try {
        await this.uds.communicationControl(0x00, this.config.communicationType);
      } catch { /* best effort */ }

      throw err;
    }
  }

  private transition(
    state: FlashSequenceState,
    bytesTransferred: number,
    totalBytes: number,
    currentBlock: number,
    totalBlocks: number,
  ): void {
    this.state = state;
    this.emitProgress(state, bytesTransferred, totalBytes, currentBlock, totalBlocks);
  }

  private emitProgress(
    state: FlashSequenceState,
    bytesTransferred: number,
    totalBytes: number,
    currentBlock: number,
    totalBlocks: number,
    errorMessage?: string,
  ): void {
    this.onProgress?.({ state, bytesTransferred, totalBytes, currentBlock, totalBlocks, errorMessage });
  }

  private assertPositive(response: UDSResponse, step: string): void {
    if (response.type === 'negative') {
      throw new Error(
        `Flash sequence failed at ${step}: NRC 0x${response.nrc.toString(16).padStart(2, '0')}`,
      );
    }
  }
}
