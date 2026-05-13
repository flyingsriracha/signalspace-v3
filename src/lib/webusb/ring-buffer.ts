/**
 * Ring Buffer — Component 3
 *
 * Lock-free ring buffer for transferring CAN/CAN FD frames between
 * Web Worker and main thread using SharedArrayBuffer and Atomics
 * for zero-copy transfer.
 *
 * Requirements: 1.9, 2.2
 */

import type { TimestampedFrame, CANFrame, CANFDFrame, LINFrame, EthernetFrame } from '@/types/frames';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Size of the control region at the start of the SharedArrayBuffer. */
const CONTROL_REGION_BYTES = 16;

/** Fixed size of each frame slot in bytes. */
const SLOT_SIZE = 84;

/** Byte offsets within a frame slot. */
const SLOT_OFF = {
  TYPE: 0,
  TIMESTAMP: 1,
  CHANNEL: 9,
  DIRECTION: 10,
  EXTENDED: 11,
  ID: 12,
  DLC: 16,
  BRS: 17,
  ESI: 18,
  DATA_LENGTH: 19,
  DATA: 20,
} as const;

/** Numeric encoding for frame types. */
const FRAME_TYPE_MAP: Record<string, number> = {
  can: 0,
  canfd: 1,
  lin: 2,
  ethernet: 3,
};

/** Reverse mapping from numeric to frame type string. */
const FRAME_TYPE_REVERSE: Record<number, TimestampedFrame['type']> = {
  0: 'can',
  1: 'canfd',
  2: 'lin',
  3: 'ethernet',
};


// ---------------------------------------------------------------------------
// FrameRingBuffer
// ---------------------------------------------------------------------------

/**
 * A lock-free ring buffer for transferring CAN/CAN FD/LIN/Ethernet frames
 * between threads using SharedArrayBuffer and Atomics.
 *
 * The underlying SharedArrayBuffer can be transferred to a Web Worker via
 * `postMessage` for zero-copy sharing.
 *
 * Layout:
 *   [0..15]  — control region (writeHead, readHead, capacity, reserved)
 *   [16..]   — frame slots, each SLOT_SIZE (84) bytes
 */
export class FrameRingBuffer {
  private readonly _buffer: SharedArrayBuffer;
  private readonly _controlView: Int32Array;
  private readonly _dataView: DataView;
  private readonly _capacity: number;

  /**
   * Create a new ring buffer or attach to an existing SharedArrayBuffer.
   *
   * @param capacity Maximum number of frame slots.
   * @param existingBuffer Optional existing SharedArrayBuffer to attach to.
   */
  constructor(capacity: number, existingBuffer?: SharedArrayBuffer) {
    if (capacity < 1) {
      throw new RangeError('Ring buffer capacity must be at least 1');
    }

    this._capacity = capacity;
    const totalBytes = CONTROL_REGION_BYTES + capacity * SLOT_SIZE;

    if (existingBuffer) {
      if (existingBuffer.byteLength < totalBytes) {
        throw new RangeError(
          `Provided SharedArrayBuffer is too small: need ${totalBytes}, got ${existingBuffer.byteLength}`
        );
      }
      this._buffer = existingBuffer;
    } else {
      this._buffer = new SharedArrayBuffer(totalBytes);
    }

    this._controlView = new Int32Array(this._buffer, 0, 4);
    this._dataView = new DataView(this._buffer);

    // Initialize control region if we created the buffer
    if (!existingBuffer) {
      Atomics.store(this._controlView, 0, 0); // writeHead
      Atomics.store(this._controlView, 1, 0); // readHead
      Atomics.store(this._controlView, 2, capacity); // capacity
    }
  }

  // -----------------------------------------------------------------------
  // Properties
  // -----------------------------------------------------------------------

  /** Maximum number of frames the buffer can hold. */
  get capacity(): number {
    return this._capacity;
  }

  /** Current number of frames in the buffer. */
  get length(): number {
    const wh = Atomics.load(this._controlView, 0);
    const rh = Atomics.load(this._controlView, 1);
    const diff = wh - rh;
    return diff >= 0 ? diff : diff + this._capacity;
  }

  /** True when the buffer contains no frames. */
  get isEmpty(): boolean {
    return Atomics.load(this._controlView, 0) === Atomics.load(this._controlView, 1);
  }

  /** True when the buffer is at capacity. */
  get isFull(): boolean {
    const wh = Atomics.load(this._controlView, 0);
    const rh = Atomics.load(this._controlView, 1);
    return ((wh + 1) % this._capacity) === rh;
  }

  /** The underlying SharedArrayBuffer (for transfer to other threads). */
  get buffer(): SharedArrayBuffer {
    return this._buffer;
  }

  // -----------------------------------------------------------------------
  // Write
  // -----------------------------------------------------------------------

  /**
   * Write a single frame into the buffer.
   * @returns `true` if the frame was written, `false` if the buffer is full.
   */
  write(frame: TimestampedFrame): boolean {
    const wh = Atomics.load(this._controlView, 0);
    const rh = Atomics.load(this._controlView, 1);
    const nextWh = (wh + 1) % this._capacity;

    // Buffer full — one slot is always kept empty to distinguish full from empty
    if (nextWh === rh) {
      return false;
    }

    this._serializeFrame(frame, wh);
    Atomics.store(this._controlView, 0, nextWh);
    return true;
  }

  // -----------------------------------------------------------------------
  // Read
  // -----------------------------------------------------------------------

  /**
   * Read a single frame from the buffer.
   * @returns The next frame, or `null` if the buffer is empty.
   */
  read(): TimestampedFrame | null {
    const wh = Atomics.load(this._controlView, 0);
    const rh = Atomics.load(this._controlView, 1);

    if (wh === rh) {
      return null;
    }

    const frame = this._deserializeFrame(rh);
    const nextRh = (rh + 1) % this._capacity;
    Atomics.store(this._controlView, 1, nextRh);
    return frame;
  }

  /**
   * Read up to `maxCount` frames from the buffer in FIFO order.
   */
  readBatch(maxCount: number): TimestampedFrame[] {
    const frames: TimestampedFrame[] = [];
    for (let i = 0; i < maxCount; i++) {
      const frame = this.read();
      if (frame === null) break;
      frames.push(frame);
    }
    return frames;
  }

  // -----------------------------------------------------------------------
  // Clear
  // -----------------------------------------------------------------------

  /** Reset the buffer, discarding all frames. */
  clear(): void {
    Atomics.store(this._controlView, 0, 0);
    Atomics.store(this._controlView, 1, 0);
  }

  // -----------------------------------------------------------------------
  // Private — Serialization
  // -----------------------------------------------------------------------

  /** Byte offset of the start of slot `index` within the SharedArrayBuffer. */
  private _slotOffset(index: number): number {
    return CONTROL_REGION_BYTES + index * SLOT_SIZE;
  }

  /** Serialize a TimestampedFrame into the slot at `slotIndex`. */
  private _serializeFrame(frame: TimestampedFrame, slotIndex: number): void {
    const base = this._slotOffset(slotIndex);
    const dv = this._dataView;

    dv.setUint8(base + SLOT_OFF.TYPE, FRAME_TYPE_MAP[frame.type] ?? 0);
    dv.setFloat64(base + SLOT_OFF.TIMESTAMP, frame.timestamp, true);
    dv.setUint8(base + SLOT_OFF.CHANNEL, frame.channel);
    dv.setUint8(base + SLOT_OFF.DIRECTION, frame.direction === 'tx' ? 1 : 0);

    switch (frame.type) {
      case 'can': {
        dv.setUint8(base + SLOT_OFF.EXTENDED, frame.extended ? 1 : 0);
        dv.setUint32(base + SLOT_OFF.ID, frame.id, true);
        dv.setUint8(base + SLOT_OFF.DLC, frame.dlc);
        dv.setUint8(base + SLOT_OFF.BRS, 0);
        dv.setUint8(base + SLOT_OFF.ESI, 0);
        const len = Math.min(frame.data.length, 8);
        dv.setUint8(base + SLOT_OFF.DATA_LENGTH, len);
        this._writeData(base, frame.data, len);
        break;
      }
      case 'canfd': {
        dv.setUint8(base + SLOT_OFF.EXTENDED, frame.extended ? 1 : 0);
        dv.setUint32(base + SLOT_OFF.ID, frame.id, true);
        dv.setUint8(base + SLOT_OFF.DLC, frame.dlc);
        dv.setUint8(base + SLOT_OFF.BRS, frame.brs ? 1 : 0);
        dv.setUint8(base + SLOT_OFF.ESI, frame.esi ? 1 : 0);
        const len = Math.min(frame.data.length, 64);
        dv.setUint8(base + SLOT_OFF.DATA_LENGTH, len);
        this._writeData(base, frame.data, len);
        break;
      }
      case 'lin': {
        dv.setUint8(base + SLOT_OFF.EXTENDED, 0);
        dv.setUint32(base + SLOT_OFF.ID, frame.id, true);
        dv.setUint8(base + SLOT_OFF.DLC, 0);
        dv.setUint8(base + SLOT_OFF.BRS, 0);
        dv.setUint8(base + SLOT_OFF.ESI, 0);
        const len = Math.min(frame.data.length, 64);
        dv.setUint8(base + SLOT_OFF.DATA_LENGTH, len);
        this._writeData(base, frame.data, len);
        break;
      }
      case 'ethernet': {
        dv.setUint8(base + SLOT_OFF.EXTENDED, 0);
        dv.setUint32(base + SLOT_OFF.ID, frame.etherType, true);
        dv.setUint8(base + SLOT_OFF.DLC, 0);
        dv.setUint8(base + SLOT_OFF.BRS, 0);
        dv.setUint8(base + SLOT_OFF.ESI, 0);
        const len = Math.min(frame.data.length, 64);
        dv.setUint8(base + SLOT_OFF.DATA_LENGTH, len);
        this._writeData(base, frame.data, len);
        break;
      }
    }
  }

  /** Write data bytes into the slot's data region, zero-filling the rest. */
  private _writeData(base: number, data: Uint8Array, len: number): void {
    const dataStart = base + SLOT_OFF.DATA;
    const bufView = new Uint8Array(this._buffer, dataStart, 64);
    bufView.set(data.subarray(0, len));
    if (len < 64) {
      bufView.fill(0, len);
    }
  }

  /** Deserialize a TimestampedFrame from the slot at `slotIndex`. */
  private _deserializeFrame(slotIndex: number): TimestampedFrame {
    const base = this._slotOffset(slotIndex);
    const dv = this._dataView;

    const typeNum = dv.getUint8(base + SLOT_OFF.TYPE);
    const frameType = FRAME_TYPE_REVERSE[typeNum] ?? 'can';
    const timestamp = dv.getFloat64(base + SLOT_OFF.TIMESTAMP, true);
    const channel = dv.getUint8(base + SLOT_OFF.CHANNEL);
    const direction: 'rx' | 'tx' = dv.getUint8(base + SLOT_OFF.DIRECTION) === 1 ? 'tx' : 'rx';
    const dataLength = dv.getUint8(base + SLOT_OFF.DATA_LENGTH);

    // Copy data bytes out (new Uint8Array to avoid referencing shared memory)
    const dataStart = base + SLOT_OFF.DATA;
    const data = new Uint8Array(dataLength);
    const srcView = new Uint8Array(this._buffer, dataStart, dataLength);
    data.set(srcView);

    const sequenceNumber = 0;

    switch (frameType) {
      case 'can': {
        const id = dv.getUint32(base + SLOT_OFF.ID, true);
        const extended = dv.getUint8(base + SLOT_OFF.EXTENDED) === 1;
        const dlc = dv.getUint8(base + SLOT_OFF.DLC);
        return { type: 'can', timestamp, channel, direction, id, extended, data, dlc, sequenceNumber };
      }
      case 'canfd': {
        const id = dv.getUint32(base + SLOT_OFF.ID, true);
        const extended = dv.getUint8(base + SLOT_OFF.EXTENDED) === 1;
        const dlc = dv.getUint8(base + SLOT_OFF.DLC);
        const brs = dv.getUint8(base + SLOT_OFF.BRS) === 1;
        const esi = dv.getUint8(base + SLOT_OFF.ESI) === 1;
        return { type: 'canfd', timestamp, channel, direction, id, extended, data, dlc, brs, esi, sequenceNumber };
      }
      case 'lin': {
        const id = dv.getUint32(base + SLOT_OFF.ID, true);
        return {
          type: 'lin', timestamp, channel, direction, id, data,
          checksum: 0, checksumType: 'enhanced' as const,
          sequenceNumber,
        };
      }
      case 'ethernet': {
        const etherType = dv.getUint32(base + SLOT_OFF.ID, true);
        return {
          type: 'ethernet', timestamp, channel, direction, data, etherType,
          sequenceNumber,
        };
      }
      default:
        return {
          type: 'can', timestamp, channel, direction,
          id: 0, extended: false, data, dlc: 0, sequenceNumber,
        };
    }
  }
}
