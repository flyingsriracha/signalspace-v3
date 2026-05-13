/**
 * ISO-TP Frame Codec — Pure encode/decode functions
 *
 * Encodes IsoTPFrame discriminated unions into raw CAN data bytes,
 * and decodes raw CAN data bytes back into IsoTPFrame unions.
 *
 * Follows the PCI byte layout from ISO 15765-2 and the PDU class
 * patterns from python-can-isotp.
 *
 * Validates: Requirements 16.2
 */

import type {
  IsoTPFrame,
  IsoTPSingleFrame,
  IsoTPFirstFrame,
  IsoTPConsecutiveFrame,
  IsoTPFlowControlFrame,
  FlowStatus,
} from './types';
import {
  PCI_SINGLE_FRAME,
  PCI_FIRST_FRAME,
  PCI_CONSECUTIVE_FRAME,
  PCI_FLOW_CONTROL,
  FLOW_STATUS_MAP,
  FLOW_STATUS_REVERSE,
} from './types';

// ---------------------------------------------------------------------------
// STmin encoding/decoding helpers
// ---------------------------------------------------------------------------

/**
 * Decode a raw STmin byte into milliseconds.
 *
 * - 0x00-0x7F: 0-127 ms (literal)
 * - 0xF1-0xF9: 100-900 μs (0.1-0.9 ms)
 * - All other values: use as-is in ms (reserved per ISO 15765-2)
 */
export function decodeStMin(raw: number): number {
  if (raw <= 0x7F) {
    return raw;
  }
  if (raw >= 0xF1 && raw <= 0xF9) {
    return (raw - 0xF0) * 0.1;
  }
  // Reserved values — treat as the raw value in ms
  return raw;
}

/**
 * Encode a separation time in ms to the raw STmin byte.
 *
 * - 0-127 ms: literal byte value
 * - 0.1-0.9 ms: 0xF1-0xF9
 * - Values > 127: clamped to 127
 */
export function encodeStMin(ms: number): number {
  if (ms >= 0.1 && ms <= 0.9) {
    return 0xF0 + Math.round(ms * 10);
  }
  if (ms < 0) return 0;
  if (ms > 127) return 127;
  return Math.round(ms);
}

// ---------------------------------------------------------------------------
// Padding helper
// ---------------------------------------------------------------------------

function applyPadding(
  buf: Uint8Array,
  usedBytes: number,
  maxFrameSize: number,
  paddingByte?: number,
): Uint8Array {
  if (paddingByte === undefined || usedBytes >= maxFrameSize) {
    return buf.slice(0, usedBytes);
  }
  const padded = new Uint8Array(maxFrameSize);
  padded.set(buf.subarray(0, usedBytes));
  padded.fill(paddingByte, usedBytes);
  return padded;
}

// ---------------------------------------------------------------------------
// Encode
// ---------------------------------------------------------------------------

/**
 * Encode an IsoTPFrame into raw CAN data bytes.
 *
 * @param frame - The ISO-TP frame to encode
 * @param maxFrameSize - Max CAN frame data size (8 for classic, up to 64 for CAN FD). Default 8.
 * @param paddingByte - Optional padding byte to fill remaining frame space
 * @returns Raw bytes ready to be placed in a CAN frame's data field
 */
export function encodeIsoTPFrame(
  frame: IsoTPFrame,
  maxFrameSize: number = 8,
  paddingByte?: number,
): Uint8Array {
  switch (frame.type) {
    case 'single':
      return encodeSingleFrame(frame, maxFrameSize, paddingByte);
    case 'first':
      return encodeFirstFrame(frame, maxFrameSize, paddingByte);
    case 'consecutive':
      return encodeConsecutiveFrame(frame, maxFrameSize, paddingByte);
    case 'flow-control':
      return encodeFlowControlFrame(frame, maxFrameSize, paddingByte);
  }
}

function encodeSingleFrame(
  frame: IsoTPSingleFrame,
  maxFrameSize: number,
  paddingByte?: number,
): Uint8Array {
  const buf = new Uint8Array(maxFrameSize);
  let offset = 0;

  if (frame.dataLength > 7) {
    // CAN FD escape sequence: first byte 0x00, second byte = length
    buf[offset++] = (PCI_SINGLE_FRAME << 4) | 0x00;
    buf[offset++] = frame.dataLength;
  } else {
    // Classic: first byte = 0x0N where N = data length
    buf[offset++] = (PCI_SINGLE_FRAME << 4) | (frame.dataLength & 0x0F);
  }

  buf.set(frame.data.subarray(0, frame.dataLength), offset);
  offset += frame.dataLength;

  return applyPadding(buf, offset, maxFrameSize, paddingByte);
}

function encodeFirstFrame(
  frame: IsoTPFirstFrame,
  maxFrameSize: number,
  paddingByte?: number,
): Uint8Array {
  const buf = new Uint8Array(maxFrameSize);
  let offset = 0;

  if (frame.totalLength > 4095) {
    // Escape sequence for lengths > 4095: [0x10][0x00][4-byte length]
    buf[offset++] = (PCI_FIRST_FRAME << 4) | 0x00;
    buf[offset++] = 0x00;
    buf[offset++] = (frame.totalLength >>> 24) & 0xFF;
    buf[offset++] = (frame.totalLength >>> 16) & 0xFF;
    buf[offset++] = (frame.totalLength >>> 8) & 0xFF;
    buf[offset++] = frame.totalLength & 0xFF;
  } else {
    // Standard: [0x1H][LL] where H:LL = 12-bit total length
    buf[offset++] = (PCI_FIRST_FRAME << 4) | ((frame.totalLength >>> 8) & 0x0F);
    buf[offset++] = frame.totalLength & 0xFF;
  }

  const dataBytes = Math.min(frame.data.length, maxFrameSize - offset);
  buf.set(frame.data.subarray(0, dataBytes), offset);
  offset += dataBytes;

  return applyPadding(buf, offset, maxFrameSize, paddingByte);
}

function encodeConsecutiveFrame(
  frame: IsoTPConsecutiveFrame,
  maxFrameSize: number,
  paddingByte?: number,
): Uint8Array {
  const buf = new Uint8Array(maxFrameSize);
  let offset = 0;

  buf[offset++] = (PCI_CONSECUTIVE_FRAME << 4) | (frame.sequenceNumber & 0x0F);

  const dataBytes = Math.min(frame.data.length, maxFrameSize - offset);
  buf.set(frame.data.subarray(0, dataBytes), offset);
  offset += dataBytes;

  return applyPadding(buf, offset, maxFrameSize, paddingByte);
}

function encodeFlowControlFrame(
  frame: IsoTPFlowControlFrame,
  maxFrameSize: number,
  paddingByte?: number,
): Uint8Array {
  const buf = new Uint8Array(maxFrameSize);
  let offset = 0;

  const statusByte = FLOW_STATUS_REVERSE.get(frame.flowStatus);
  if (statusByte === undefined) {
    throw new RangeError(`Unknown flow status: ${frame.flowStatus}`);
  }

  buf[offset++] = (PCI_FLOW_CONTROL << 4) | (statusByte & 0x0F);
  buf[offset++] = frame.blockSize & 0xFF;
  buf[offset++] = encodeStMin(frame.separationTimeMs);

  return applyPadding(buf, offset, maxFrameSize, paddingByte);
}


// ---------------------------------------------------------------------------
// Decode
// ---------------------------------------------------------------------------

/**
 * Decode raw CAN data bytes into an IsoTPFrame.
 *
 * @param data - Raw CAN frame data bytes
 * @returns Decoded ISO-TP frame
 * @throws {RangeError} if data is empty or contains an invalid PCI type
 */
export function decodeIsoTPFrame(data: Uint8Array): IsoTPFrame {
  if (data.length === 0) {
    throw new RangeError('Cannot decode empty data');
  }

  const pciType = (data[0] >>> 4) & 0x0F;

  switch (pciType) {
    case PCI_SINGLE_FRAME:
      return decodeSingleFrame(data);
    case PCI_FIRST_FRAME:
      return decodeFirstFrame(data);
    case PCI_CONSECUTIVE_FRAME:
      return decodeConsecutiveFrame(data);
    case PCI_FLOW_CONTROL:
      return decodeFlowControlFrame(data);
    default:
      throw new RangeError(`Unknown PCI frame type: 0x${pciType.toString(16)}`);
  }
}

function decodeSingleFrame(data: Uint8Array): IsoTPSingleFrame {
  const lengthNibble = data[0] & 0x0F;

  if (lengthNibble !== 0) {
    // Classic single frame: length in lower nibble
    if (lengthNibble > data.length - 1) {
      throw new RangeError(
        `Single frame declares ${lengthNibble} data bytes but only ${data.length - 1} available`,
      );
    }
    return {
      type: 'single',
      dataLength: lengthNibble,
      data: data.slice(1, 1 + lengthNibble),
    };
  }

  // CAN FD escape sequence: [0x00][length][data...]
  if (data.length < 2) {
    throw new RangeError('CAN FD single frame escape requires at least 2 bytes');
  }
  const escapeLength = data[1];
  if (escapeLength === 0) {
    throw new RangeError('Single frame escape sequence with length 0');
  }
  if (escapeLength > data.length - 2) {
    throw new RangeError(
      `CAN FD single frame declares ${escapeLength} data bytes but only ${data.length - 2} available`,
    );
  }
  return {
    type: 'single',
    dataLength: escapeLength,
    data: data.slice(2, 2 + escapeLength),
  };
}

function decodeFirstFrame(data: Uint8Array): IsoTPFirstFrame {
  if (data.length < 2) {
    throw new RangeError('First frame requires at least 2 bytes');
  }

  const lengthHigh = ((data[0] & 0x0F) << 8) | data[1];

  if (lengthHigh !== 0) {
    // Standard first frame: 12-bit length
    const payloadData = data.slice(2, 2 + Math.min(data.length - 2, lengthHigh));
    return {
      type: 'first',
      totalLength: lengthHigh,
      data: payloadData,
    };
  }

  // Escape sequence: 32-bit length in bytes 2-5
  if (data.length < 6) {
    throw new RangeError('First frame escape sequence requires at least 6 bytes');
  }
  const totalLength =
    ((data[2] << 24) | (data[3] << 16) | (data[4] << 8) | data[5]) >>> 0;
  const payloadData = data.slice(6, 6 + Math.min(data.length - 6, totalLength));
  return {
    type: 'first',
    totalLength,
    data: payloadData,
  };
}

function decodeConsecutiveFrame(data: Uint8Array): IsoTPConsecutiveFrame {
  return {
    type: 'consecutive',
    sequenceNumber: data[0] & 0x0F,
    data: data.slice(1),
  };
}

function decodeFlowControlFrame(data: Uint8Array): IsoTPFlowControlFrame {
  if (data.length < 3) {
    throw new RangeError('Flow control frame requires at least 3 bytes');
  }

  const statusNibble = data[0] & 0x0F;
  const flowStatus: FlowStatus | undefined = FLOW_STATUS_MAP.get(statusNibble);
  if (flowStatus === undefined) {
    throw new RangeError(`Unknown flow control status: 0x${statusNibble.toString(16)}`);
  }

  return {
    type: 'flow-control',
    flowStatus,
    blockSize: data[1],
    separationTimeMs: decodeStMin(data[2]),
  };
}
