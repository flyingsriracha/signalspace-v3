/**
 * J1939 Transport Protocol — BAM and RTS/CTS multi-packet reassembly
 *
 * Implements SAE J1939-21 Transport Protocol for messages exceeding 8 bytes.
 * Two modes:
 *   - BAM (Broadcast Announce Message): one-to-all, 750ms timeout per packet
 *   - RTS/CTS (Request To Send / Clear To Send): peer-to-peer, 1250ms timeout
 *
 * Pure logic — no timers or async. Timeouts tracked by caller (same as ISO-TP).
 *
 * TP uses two PGNs:
 *   - TP.CM (Connection Management): PGN 0xEC00 (PDU1, PF=0xEC)
 *   - TP.DT (Data Transfer):         PGN 0xEB00 (PDU1, PF=0xEB)
 *
 * Validates: Requirements 22.2
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const PGN_TP_CM = 0xEC00;
const PGN_TP_DT = 0xEB00;

const CM_RTS = 0x10;
const CM_CTS = 0x11;
const CM_END_OF_MSG_ACK = 0x13;
const CM_BAM = 0x20;
const CM_ABORT = 0xFF;

const MAX_TP_PAYLOAD = 1785;
const BYTES_PER_PACKET = 7;
const GLOBAL_ADDRESS = 0xFF;

/** BAM timeout per packet in milliseconds. */
export const BAM_TIMEOUT_MS = 750;

/** RTS/CTS timeout in milliseconds. */
export const RTS_CTS_TIMEOUT_MS = 1250;

// ---------------------------------------------------------------------------
// Result types (discriminated union)
// ---------------------------------------------------------------------------

export type J1939TPResult =
  | { readonly type: 'complete'; readonly pgn: number; readonly payload: Uint8Array }
  | { readonly type: 'sendCTS'; readonly frame: { canId: number; data: Uint8Array } }
  | { readonly type: 'sendEndOfMsg'; readonly frame: { canId: number; data: Uint8Array } }
  | { readonly type: 'inProgress' }
  | { readonly type: 'error'; readonly message: string };


// ---------------------------------------------------------------------------
// Internal session state
// ---------------------------------------------------------------------------

type TPMode = 'bam' | 'rts_cts';

interface TPSession {
  mode: TPMode;
  pgn: number;
  sourceAddress: number;
  destinationAddress: number;
  totalBytes: number;
  totalPackets: number;
  receivedPackets: number;
  buffer: Uint8Array;
  expectedSequence: number;
  maxPacketsPerCTS: number;
  packetsInBlock: number;
  lastActivityMs: number;
}

function sessionKey(sourceAddress: number, pgn: number): string {
  return `${sourceAddress}:${pgn}`;
}

// ---------------------------------------------------------------------------
// J1939TransportProtocol
// ---------------------------------------------------------------------------

export class J1939TransportProtocol {
  private readonly sessions = new Map<string, TPSession>();

  /**
   * Process an incoming CAN frame that may be part of a TP exchange.
   */
  processTPFrame(canId: number, data: Uint8Array, nowMs: number = 0): J1939TPResult {
    if (data.length < 8) {
      return { type: 'error', message: 'TP frame must be 8 bytes' };
    }

    const sourceAddress = canId & 0xFF;
    const pduSpecific = (canId >> 8) & 0xFF;
    const pduFormat = (canId >> 16) & 0xFF;
    const dataPage = (canId >> 24) & 0x01;

    const pgn = pduFormat < 240
      ? (dataPage << 16) | (pduFormat << 8)
      : (dataPage << 16) | (pduFormat << 8) | pduSpecific;

    if (pgn === PGN_TP_CM) {
      return this.handleCM(data, sourceAddress, pduSpecific, nowMs);
    }
    if (pgn === PGN_TP_DT) {
      return this.handleDT(data, sourceAddress, nowMs);
    }

    return { type: 'error', message: `Not a TP frame (PGN=0x${pgn.toString(16).toUpperCase()})` };
  }

  /**
   * Check for timed-out sessions and clean them up.
   */
  checkTimeouts(nowMs: number): J1939TPResult[] {
    const errors: J1939TPResult[] = [];
    for (const [key, session] of this.sessions) {
      const timeout = session.mode === 'bam' ? BAM_TIMEOUT_MS : RTS_CTS_TIMEOUT_MS;
      if (nowMs - session.lastActivityMs > timeout) {
        errors.push({
          type: 'error',
          message: `TP timeout (${session.mode.toUpperCase()}) for PGN 0x${session.pgn.toString(16).toUpperCase()} from SA 0x${session.sourceAddress.toString(16).toUpperCase()}`,
        });
        this.sessions.delete(key);
      }
    }
    return errors;
  }

  get activeSessionCount(): number {
    return this.sessions.size;
  }

  reset(): void {
    this.sessions.clear();
  }

  // -----------------------------------------------------------------------
  // Segmentation: payload → TP frames
  // -----------------------------------------------------------------------

  segmentMessage(
    payload: Uint8Array,
    pgn: number,
    sourceAddress: number,
    priority: number,
    destination?: number,
  ): Uint8Array[][] {
    if (payload.length < 9 || payload.length > MAX_TP_PAYLOAD) {
      throw new RangeError(
        `TP payload must be 9–${MAX_TP_PAYLOAD} bytes, got ${payload.length}`,
      );
    }

    const isBam = destination === undefined || destination === GLOBAL_ADDRESS;
    const dest = isBam ? GLOBAL_ADDRESS : destination;
    const totalPackets = Math.ceil(payload.length / BYTES_PER_PACKET);
    const frames: Uint8Array[][] = [];

    const cmCanId = buildTPCanId(priority, 0xEC, dest, sourceAddress);
    const cmData = new Uint8Array(8);
    cmData[0] = isBam ? CM_BAM : CM_RTS;
    cmData[1] = payload.length & 0xFF;
    cmData[2] = (payload.length >> 8) & 0xFF;
    cmData[3] = totalPackets;
    cmData[4] = isBam ? 0xFF : totalPackets;
    cmData[5] = pgn & 0xFF;
    cmData[6] = (pgn >> 8) & 0xFF;
    cmData[7] = (pgn >> 16) & 0xFF;
    frames.push([uint32ToBytes(cmCanId), cmData]);

    const dtCanId = buildTPCanId(priority, 0xEB, dest, sourceAddress);
    const dtCanIdBytes = uint32ToBytes(dtCanId);

    for (let seq = 1; seq <= totalPackets; seq++) {
      const dtData = new Uint8Array(8);
      dtData[0] = seq;
      const offset = (seq - 1) * BYTES_PER_PACKET;
      const remaining = payload.length - offset;
      const copyLen = Math.min(BYTES_PER_PACKET, remaining);
      for (let i = 0; i < copyLen; i++) {
        dtData[1 + i] = payload[offset + i];
      }
      for (let i = copyLen; i < BYTES_PER_PACKET; i++) {
        dtData[1 + i] = 0xFF;
      }
      frames.push([dtCanIdBytes, dtData]);
    }

    return frames;
  }

  // -----------------------------------------------------------------------
  // CM handling
  // -----------------------------------------------------------------------

  private handleCM(
    data: Uint8Array,
    sourceAddress: number,
    destination: number,
    nowMs: number,
  ): J1939TPResult {
    const control = data[0];
    switch (control) {
      case CM_BAM:
        return this.handleBAM(data, sourceAddress, nowMs);
      case CM_RTS:
        return this.handleRTS(data, sourceAddress, destination, nowMs);
      case CM_ABORT:
        return this.handleAbort(data, sourceAddress);
      case CM_CTS:
      case CM_END_OF_MSG_ACK:
        return { type: 'inProgress' };
      default:
        return {
          type: 'error',
          message: `Unknown TP.CM control byte: 0x${control.toString(16).toUpperCase()}`,
        };
    }
  }

  private handleBAM(
    data: Uint8Array,
    sourceAddress: number,
    nowMs: number,
  ): J1939TPResult {
    const totalBytes = data[1] | (data[2] << 8);
    const totalPackets = data[3];
    const tpPgn = data[5] | (data[6] << 8) | (data[7] << 16);

    if (totalBytes < 9 || totalBytes > MAX_TP_PAYLOAD) {
      return { type: 'error', message: `BAM invalid total size: ${totalBytes}` };
    }

    const key = sessionKey(sourceAddress, tpPgn);
    this.sessions.delete(key);

    this.sessions.set(key, {
      mode: 'bam',
      pgn: tpPgn,
      sourceAddress,
      destinationAddress: GLOBAL_ADDRESS,
      totalBytes,
      totalPackets,
      receivedPackets: 0,
      buffer: new Uint8Array(totalBytes),
      expectedSequence: 1,
      maxPacketsPerCTS: 0,
      packetsInBlock: 0,
      lastActivityMs: nowMs,
    });

    return { type: 'inProgress' };
  }

  private handleRTS(
    data: Uint8Array,
    sourceAddress: number,
    destination: number,
    nowMs: number,
  ): J1939TPResult {
    const totalBytes = data[1] | (data[2] << 8);
    const totalPackets = data[3];
    const maxPacketsPerCTS = data[4];
    const tpPgn = data[5] | (data[6] << 8) | (data[7] << 16);

    if (totalBytes < 9 || totalBytes > MAX_TP_PAYLOAD) {
      return { type: 'error', message: `RTS invalid total size: ${totalBytes}` };
    }

    const key = sessionKey(sourceAddress, tpPgn);
    this.sessions.delete(key);

    const packetsToRequest = Math.min(maxPacketsPerCTS, totalPackets);

    this.sessions.set(key, {
      mode: 'rts_cts',
      pgn: tpPgn,
      sourceAddress,
      destinationAddress: destination,
      totalBytes,
      totalPackets,
      receivedPackets: 0,
      buffer: new Uint8Array(totalBytes),
      expectedSequence: 1,
      maxPacketsPerCTS,
      packetsInBlock: 0,
      lastActivityMs: nowMs,
    });

    const ctsCanId = buildTPCanId(6, 0xEC, sourceAddress, destination);
    const ctsData = new Uint8Array(8);
    ctsData[0] = CM_CTS;
    ctsData[1] = packetsToRequest;
    ctsData[2] = 1;
    ctsData[3] = 0xFF;
    ctsData[4] = 0xFF;
    ctsData[5] = tpPgn & 0xFF;
    ctsData[6] = (tpPgn >> 8) & 0xFF;
    ctsData[7] = (tpPgn >> 16) & 0xFF;

    return { type: 'sendCTS', frame: { canId: ctsCanId, data: ctsData } };
  }

  private handleAbort(data: Uint8Array, sourceAddress: number): J1939TPResult {
    const reason = data[1];
    const tpPgn = data[5] | (data[6] << 8) | (data[7] << 16);
    const key = sessionKey(sourceAddress, tpPgn);
    this.sessions.delete(key);

    return {
      type: 'error',
      message: `TP.CM_Abort from SA 0x${sourceAddress.toString(16).toUpperCase()} for PGN 0x${tpPgn.toString(16).toUpperCase()}, reason=${reason}`,
    };
  }

  // -----------------------------------------------------------------------
  // DT handling
  // -----------------------------------------------------------------------

  private handleDT(
    data: Uint8Array,
    sourceAddress: number,
    nowMs: number,
  ): J1939TPResult {
    const sequenceNumber = data[0];

    let session: TPSession | undefined;
    let matchKey: string | undefined;

    for (const [key, s] of this.sessions) {
      if (s.sourceAddress === sourceAddress) {
        session = s;
        matchKey = key;
        break;
      }
    }

    if (!session || !matchKey) {
      return {
        type: 'error',
        message: `No active TP session for SA 0x${sourceAddress.toString(16).toUpperCase()}`,
      };
    }

    if (sequenceNumber !== session.expectedSequence) {
      const msg = `TP sequence error: expected ${session.expectedSequence}, got ${sequenceNumber}`;
      this.sessions.delete(matchKey);
      return { type: 'error', message: msg };
    }

    const offset = (sequenceNumber - 1) * BYTES_PER_PACKET;
    const remaining = session.totalBytes - offset;
    const copyLen = Math.min(BYTES_PER_PACKET, remaining);

    for (let i = 0; i < copyLen; i++) {
      session.buffer[offset + i] = data[1 + i];
    }

    session.receivedPackets++;
    session.expectedSequence++;
    session.packetsInBlock++;
    session.lastActivityMs = nowMs;

    // Reassembly complete?
    if (session.receivedPackets >= session.totalPackets) {
      const payload = session.buffer.slice(0, session.totalBytes);
      const pgn = session.pgn;

      if (session.mode === 'rts_cts') {
        const eomCanId = buildTPCanId(6, 0xEC, session.sourceAddress, session.destinationAddress);
        const eomData = new Uint8Array(8);
        eomData[0] = CM_END_OF_MSG_ACK;
        eomData[1] = session.totalBytes & 0xFF;
        eomData[2] = (session.totalBytes >> 8) & 0xFF;
        eomData[3] = session.totalPackets;
        eomData[4] = 0xFF;
        eomData[5] = session.pgn & 0xFF;
        eomData[6] = (session.pgn >> 8) & 0xFF;
        eomData[7] = (session.pgn >> 16) & 0xFF;
        this.sessions.delete(matchKey);
        return { type: 'sendEndOfMsg', frame: { canId: eomCanId, data: eomData } };
      }

      this.sessions.delete(matchKey);
      return { type: 'complete', pgn, payload };
    }

    // RTS/CTS: CTS block exhausted?
    if (
      session.mode === 'rts_cts' &&
      session.maxPacketsPerCTS > 0 &&
      session.packetsInBlock >= session.maxPacketsPerCTS
    ) {
      session.packetsInBlock = 0;
      const remainingPackets = session.totalPackets - session.receivedPackets;
      const packetsToRequest = Math.min(session.maxPacketsPerCTS, remainingPackets);

      const ctsCanId = buildTPCanId(6, 0xEC, session.sourceAddress, session.destinationAddress);
      const ctsData = new Uint8Array(8);
      ctsData[0] = CM_CTS;
      ctsData[1] = packetsToRequest;
      ctsData[2] = session.expectedSequence;
      ctsData[3] = 0xFF;
      ctsData[4] = 0xFF;
      ctsData[5] = session.pgn & 0xFF;
      ctsData[6] = (session.pgn >> 8) & 0xFF;
      ctsData[7] = (session.pgn >> 16) & 0xFF;

      return { type: 'sendCTS', frame: { canId: ctsCanId, data: ctsData } };
    }

    return { type: 'inProgress' };
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildTPCanId(
  priority: number,
  pduFormat: number,
  destination: number,
  sourceAddress: number,
): number {
  return (
    ((priority & 0x07) << 26) |
    (pduFormat << 16) |
    (destination << 8) |
    sourceAddress
  );
}

function uint32ToBytes(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  bytes[0] = (value >> 24) & 0xFF;
  bytes[1] = (value >> 16) & 0xFF;
  bytes[2] = (value >> 8) & 0xFF;
  bytes[3] = value & 0xFF;
  return bytes;
}
