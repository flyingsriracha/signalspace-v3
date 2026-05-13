/**
 * BLF/ASC Import Pipeline — Task 44.5
 *
 * Converts parsed BLF and ASC log data into SignalSpace's internal
 * Frame format with normalized timestamps, channel assignments,
 * and frame type discriminators.
 *
 * Imported frames are identical to MDF4 replay frames and can be
 * consumed by Message_Window, Signal_Watch, Visualization_Engine,
 * Filter_Engine, and replay.
 *
 * Requirements: 28.3, 28.10
 */

import type { TimestampedFrame } from '../../types/frames';
import type {
  BLFFile,
  BLFCANMessage,
  BLFCANFDMessage,
  BLFLINMessage,
  BLFEthernetFrame,
} from './blf';
import type {
  ASCFile,
  ASCCANEntry,
  ASCCANFDEntry,
} from './asc';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** BLF timestamps are in nanoseconds; divide by 1e9 to get seconds. */
const NS_TO_SECONDS = 1e-9;

// ---------------------------------------------------------------------------
// BLF → Frame conversion
// ---------------------------------------------------------------------------

function convertBLFCANMessage(obj: BLFCANMessage, seq: number): TimestampedFrame {
  return {
    type: 'can',
    timestamp: obj.timestamp * NS_TO_SECONDS,
    channel: obj.channel,
    direction: obj.flags & 0x01 ? 'tx' : 'rx',
    id: obj.id & 0x1FFFFFFF,
    extended: (obj.id & 0x80000000) !== 0,
    data: obj.data,
    dlc: obj.dlc,
    sequenceNumber: seq,
  };
}

function convertBLFCANFDMessage(obj: BLFCANFDMessage, seq: number): TimestampedFrame {
  return {
    type: 'canfd',
    timestamp: obj.timestamp * NS_TO_SECONDS,
    channel: obj.channel,
    direction: obj.flags & 0x01 ? 'tx' : 'rx',
    id: obj.id & 0x1FFFFFFF,
    extended: (obj.id & 0x80000000) !== 0,
    data: obj.data,
    dlc: obj.dlc,
    brs: obj.brs !== 0,
    esi: false,
    sequenceNumber: seq,
  };
}

function convertBLFLINMessage(obj: BLFLINMessage, seq: number): TimestampedFrame {
  return {
    type: 'lin',
    timestamp: obj.timestamp * NS_TO_SECONDS,
    channel: obj.channel,
    direction: 'rx',
    id: obj.id,
    data: obj.data,
    checksum: obj.checksum,
    checksumType: 'enhanced',
    sequenceNumber: seq,
  };
}

function convertBLFEthernetFrame(obj: BLFEthernetFrame, seq: number): TimestampedFrame {
  return {
    type: 'ethernet',
    timestamp: obj.timestamp * NS_TO_SECONDS,
    channel: obj.channel,
    direction: 'rx',
    data: obj.data,
    etherType: 0x0800,
    sequenceNumber: seq,
  };
}

/**
 * Convert parsed BLF objects into SignalSpace's internal Frame format
 * with normalized timestamps (seconds) and type discriminators.
 *
 * Skips BLFCANErrorExt and BLFUnknownObject entries.
 */
export function convertBLFToFrames(file: BLFFile): TimestampedFrame[] {
  const frames: TimestampedFrame[] = [];
  let seq = 0;

  for (const obj of file.objects) {
    switch (obj.type) {
      case 'CAN_MESSAGE':
        frames.push(convertBLFCANMessage(obj, seq++));
        break;
      case 'CAN_FD_MESSAGE':
        frames.push(convertBLFCANFDMessage(obj, seq++));
        break;
      case 'LIN_MESSAGE':
        frames.push(convertBLFLINMessage(obj, seq++));
        break;
      case 'ETHERNET_FRAME':
        frames.push(convertBLFEthernetFrame(obj, seq++));
        break;
      // CAN_ERROR_EXT and UNKNOWN are skipped
    }
  }

  return frames;
}

// ---------------------------------------------------------------------------
// ASC → Frame conversion
// ---------------------------------------------------------------------------

function convertASCCANEntry(entry: ASCCANEntry, seq: number): TimestampedFrame {
  return {
    type: 'can',
    timestamp: entry.timestamp,
    channel: entry.channel,
    direction: entry.direction === 'Tx' ? 'tx' : 'rx',
    id: entry.canId,
    extended: entry.extended,
    data: entry.data,
    dlc: entry.dlc,
    sequenceNumber: seq,
  };
}

function convertASCCANFDEntry(entry: ASCCANFDEntry, seq: number): TimestampedFrame {
  return {
    type: 'canfd',
    timestamp: entry.timestamp,
    channel: entry.channel,
    direction: entry.direction === 'Tx' ? 'tx' : 'rx',
    id: entry.canId,
    extended: entry.extended,
    data: entry.data,
    dlc: entry.dlc,
    brs: entry.brs,
    esi: entry.esi,
    sequenceNumber: seq,
  };
}

/**
 * Convert parsed ASC entries into SignalSpace's internal Frame format
 * with normalized timestamps (already in seconds) and type discriminators.
 *
 * Skips ASCErrorEntry and ASCCommentEntry entries.
 */
export function convertASCToFrames(file: ASCFile): TimestampedFrame[] {
  const frames: TimestampedFrame[] = [];
  let seq = 0;

  for (const entry of file.entries) {
    switch (entry.kind) {
      case 'can':
        frames.push(convertASCCANEntry(entry, seq++));
        break;
      case 'canfd':
        frames.push(convertASCCANFDEntry(entry, seq++));
        break;
      // error and comment entries are skipped
    }
  }

  return frames;
}
