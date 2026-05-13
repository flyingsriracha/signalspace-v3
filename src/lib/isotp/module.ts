/**
 * ISO-TP Transport Layer State Machine
 *
 * Segments outgoing payloads into CAN frame data arrays and reassembles
 * incoming multi-frame messages. Handles flow control (block size, STmin)
 * and sequence number validation.
 *
 * Ported from python-can-isotp TransportLayerLogic patterns.
 * Pure logic — no timers or async. Timeouts tracked by caller.
 *
 * Validates: Requirements 16.2
 */

import type {
  IsoTPConfig,
  IsoTPSingleFrame,
  IsoTPFirstFrame,
  IsoTPConsecutiveFrame,
  IsoTPFlowControlFrame,
} from './types';
import { encodeIsoTPFrame, decodeIsoTPFrame } from './codec';

// ---------------------------------------------------------------------------
// Transport Result (discriminated union)
// ---------------------------------------------------------------------------

export type IsoTPTransportResult =
  | { readonly type: 'complete'; readonly payload: Uint8Array }
  | { readonly type: 'sendFlowControl'; readonly frame: Uint8Array }
  | { readonly type: 'inProgress' }
  | { readonly type: 'error'; readonly message: string };

// ---------------------------------------------------------------------------
// Internal state
// ---------------------------------------------------------------------------

type TransportState = 'idle' | 'receiving';

interface ReassemblyState {
  totalLength: number;
  buffer: Uint8Array;
  offset: number;
  expectedSequence: number;
  /** Frames received in current block (for block size tracking) */
  framesInBlock: number;
}

// ---------------------------------------------------------------------------
// IsoTPTransportLayer
// ---------------------------------------------------------------------------

export class IsoTPTransportLayer {
  private readonly config: IsoTPConfig;
  private state: TransportState = 'idle';
  private reassembly: ReassemblyState | null = null;

  constructor(config: IsoTPConfig) {
    this.config = config;
  }

  // -----------------------------------------------------------------------
  // Segmentation: payload → CAN frame data arrays
  // -----------------------------------------------------------------------

  /**
   * Segment a payload into ISO-TP CAN frame data arrays.
   *
   * - If payload fits in a single frame (≤7 bytes classic, ≤maxFrameSize-2 CAN FD): [SingleFrame]
   * - Otherwise: [FirstFrame, ConsecutiveFrame, ConsecutiveFrame, ...]
   */
  segmentMessage(payload: Uint8Array): Uint8Array[] {
    const { maxFrameSize } = this.config;
    const sfMaxClassic = 7;
    // CAN FD escape: 2 PCI bytes, so max data = maxFrameSize - 2
    const sfMaxFd = maxFrameSize - 2;
    const sfMax = maxFrameSize > 8 ? sfMaxFd : sfMaxClassic;

    if (payload.length <= sfMax) {
      return [this.encodeSingleFrame(payload)];
    }

    return this.encodeMultiFrame(payload);
  }

  private encodeSingleFrame(payload: Uint8Array): Uint8Array {
    const { maxFrameSize, paddingByte } = this.config;
    const sf: IsoTPSingleFrame = {
      type: 'single',
      dataLength: payload.length,
      data: payload,
    };
    return encodeIsoTPFrame(sf, maxFrameSize, paddingByte);
  }

  private encodeMultiFrame(payload: Uint8Array): Uint8Array[] {
    const { maxFrameSize, paddingByte } = this.config;
    const frames: Uint8Array[] = [];

    // First Frame: PCI is 2 bytes (standard) or 6 bytes (escape for >4095)
    const ffPciSize = payload.length > 4095 ? 6 : 2;
    const ffDataSize = maxFrameSize - ffPciSize;
    const firstData = payload.slice(0, ffDataSize);

    const ff: IsoTPFirstFrame = {
      type: 'first',
      totalLength: payload.length,
      data: firstData,
    };
    frames.push(encodeIsoTPFrame(ff, maxFrameSize, paddingByte));

    // Consecutive Frames
    let offset = ffDataSize;
    let sequenceNumber = 1;
    const cfDataSize = maxFrameSize - 1; // 1 byte PCI for CF

    while (offset < payload.length) {
      const remaining = payload.length - offset;
      const chunkSize = Math.min(cfDataSize, remaining);
      const cfData = payload.slice(offset, offset + chunkSize);

      const cf: IsoTPConsecutiveFrame = {
        type: 'consecutive',
        sequenceNumber: sequenceNumber & 0x0F, // wrap 0-15
        data: cfData,
      };
      frames.push(encodeIsoTPFrame(cf, maxFrameSize, paddingByte));

      offset += chunkSize;
      sequenceNumber = (sequenceNumber + 1) & 0x0F;
    }

    return frames;
  }

  // -----------------------------------------------------------------------
  // Reassembly: incoming CAN frame data → transport result
  // -----------------------------------------------------------------------

  /**
   * Process an incoming CAN frame's data bytes.
   *
   * - SingleFrame → immediately returns complete payload
   * - FirstFrame → starts reassembly, returns FC frame to send back
   * - ConsecutiveFrame → adds to buffer, returns complete when done
   * - FlowControlFrame → updates transmission state (block size, STmin)
   */
  processFrame(data: Uint8Array): IsoTPTransportResult {
    let decoded;
    try {
      decoded = decodeIsoTPFrame(data);
    } catch (e) {
      return { type: 'error', message: e instanceof Error ? e.message : 'Decode error' };
    }

    switch (decoded.type) {
      case 'single':
        return this.handleSingleFrame(decoded);
      case 'first':
        return this.handleFirstFrame(decoded);
      case 'consecutive':
        return this.handleConsecutiveFrame(decoded);
      case 'flow-control':
        return this.handleFlowControl(decoded);
    }
  }

  private handleSingleFrame(frame: IsoTPSingleFrame): IsoTPTransportResult {
    // A single frame arriving while receiving aborts the current reassembly
    this.resetState();
    return {
      type: 'complete',
      payload: frame.data.slice(0, frame.dataLength),
    };
  }

  private handleFirstFrame(frame: IsoTPFirstFrame): IsoTPTransportResult {
    // Start new reassembly session
    this.state = 'receiving';
    this.reassembly = {
      totalLength: frame.totalLength,
      buffer: new Uint8Array(frame.totalLength),
      offset: 0,
      expectedSequence: 1,
      framesInBlock: 0,
    };

    // Copy first frame data into buffer
    const copyLen = Math.min(frame.data.length, frame.totalLength);
    this.reassembly.buffer.set(frame.data.subarray(0, copyLen));
    this.reassembly.offset = copyLen;

    // Build and return Flow Control frame to send back
    const fc = this.buildFlowControlFrame();
    return { type: 'sendFlowControl', frame: fc };
  }

  private handleConsecutiveFrame(frame: IsoTPConsecutiveFrame): IsoTPTransportResult {
    if (this.state !== 'receiving' || this.reassembly === null) {
      return { type: 'error', message: 'Unexpected consecutive frame: no reassembly in progress' };
    }

    // Validate sequence number
    if (frame.sequenceNumber !== this.reassembly.expectedSequence) {
      const msg = `Sequence error: expected ${this.reassembly.expectedSequence}, got ${frame.sequenceNumber}`;
      this.resetState();
      return { type: 'error', message: msg };
    }

    // Copy data into reassembly buffer
    const remaining = this.reassembly.totalLength - this.reassembly.offset;
    const copyLen = Math.min(frame.data.length, remaining);
    this.reassembly.buffer.set(frame.data.subarray(0, copyLen), this.reassembly.offset);
    this.reassembly.offset += copyLen;

    // Advance sequence number (wraps 0-15)
    this.reassembly.expectedSequence = (this.reassembly.expectedSequence + 1) & 0x0F;
    this.reassembly.framesInBlock++;

    // Check if reassembly is complete
    if (this.reassembly.offset >= this.reassembly.totalLength) {
      const payload = this.reassembly.buffer.slice(0, this.reassembly.totalLength);
      this.resetState();
      return { type: 'complete', payload };
    }

    // Check if we need to send another FC (block size reached)
    if (this.config.blockSize > 0 && this.reassembly.framesInBlock >= this.config.blockSize) {
      this.reassembly.framesInBlock = 0;
      const fc = this.buildFlowControlFrame();
      return { type: 'sendFlowControl', frame: fc };
    }

    return { type: 'inProgress' };
  }

  private handleFlowControl(frame: IsoTPFlowControlFrame): IsoTPTransportResult {
    // FC frames are informational for the transmitter side.
    // The caller uses blockSize and separationTimeMs to pace transmission.
    if (frame.flowStatus === 'overflow') {
      return { type: 'error', message: 'Receiver reported overflow' };
    }
    // 'continue' and 'wait' are handled by the caller's transmission logic
    return { type: 'inProgress' };
  }

  private buildFlowControlFrame(): Uint8Array {
    const { maxFrameSize, paddingByte, blockSize, stMin } = this.config;
    const fc: IsoTPFlowControlFrame = {
      type: 'flow-control',
      flowStatus: 'continue',
      blockSize,
      separationTimeMs: stMin,
    };
    return encodeIsoTPFrame(fc, maxFrameSize, paddingByte);
  }

  // -----------------------------------------------------------------------
  // Reset
  // -----------------------------------------------------------------------

  /** Clear any in-progress reassembly state. */
  reset(): void {
    this.resetState();
  }

  private resetState(): void {
    this.state = 'idle';
    this.reassembly = null;
  }
}
