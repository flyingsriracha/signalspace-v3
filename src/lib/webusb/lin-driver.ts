/**
 * LIN Driver — LIN Bus Communication Support
 *
 * Implements LIN protocol handling for LIN-capable USB adapters.
 * Supports baud rate configuration, master/slave mode, frame
 * reception/transmission, PID computation, and checksum validation.
 *
 * Requirements: 3.1, 3.2, 3.3, 3.4, 3.5
 */

import type { LINFrame, BusError, TxResult } from '@/types/frames';

// ---------------------------------------------------------------------------
// LIN Constants
// ---------------------------------------------------------------------------

export const LIN_SYNC_BYTE = 0x55;
export const LIN_BREAK_MARKER = 0x00;
export const LIN_MAX_DATA_LENGTH = 8;
export const LIN_ID_MAX = 0x3f;
export const LIN_BAUD_RATES = [9600, 19200] as const;
export type LINBaudRate = (typeof LIN_BAUD_RATES)[number];
export type LINMode = 'master' | 'slave';

// ---------------------------------------------------------------------------
// LIN Configuration & Result Types
// ---------------------------------------------------------------------------

export interface LINDriverConfig {
  adapterId: string;
  baudRate: LINBaudRate;
  mode: LINMode;
  channel: number;
}

export type LINFrameResult =
  | { kind: 'frame'; frame: LINFrame }
  | { kind: 'error'; error: BusError };

// ---------------------------------------------------------------------------
// PID Computation (Protected Identifier)
// ---------------------------------------------------------------------------

/**
 * Compute the LIN Protected Identifier (PID) from a 6-bit frame ID.
 * P0 = ID0 ^ ID1 ^ ID2 ^ ID4
 * P1 = ~(ID1 ^ ID3 ^ ID4 ^ ID5)
 */
export function computePID(id: number): number {
  if (!Number.isInteger(id) || id < 0 || id > LIN_ID_MAX) {
    throw new RangeError(`LIN frame ID must be 0–63, got ${id}`);
  }
  const b0 = (id >> 0) & 1;
  const b1 = (id >> 1) & 1;
  const b2 = (id >> 2) & 1;
  const b3 = (id >> 3) & 1;
  const b4 = (id >> 4) & 1;
  const b5 = (id >> 5) & 1;
  const p0 = b0 ^ b1 ^ b2 ^ b4;
  const p1 = (~(b1 ^ b3 ^ b4 ^ b5)) & 1;
  return id | (p0 << 6) | (p1 << 7);
}

export function extractIDFromPID(pid: number): number {
  return pid & 0x3f;
}

export function validatePID(pid: number): boolean {
  const id = extractIDFromPID(pid);
  return computePID(id) === (pid & 0xff);
}


// ---------------------------------------------------------------------------
// Checksum Computation
// ---------------------------------------------------------------------------

/** LIN classic checksum (LIN 1.x): sum of data bytes with carry, inverted. */
export function computeClassicChecksum(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    sum += data[i];
    if (sum > 0xff) sum = (sum & 0xff) + 1;
  }
  return (~sum) & 0xff;
}

/** LIN enhanced checksum (LIN 2.x): sum of PID + data with carry, inverted. */
export function computeEnhancedChecksum(pid: number, data: Uint8Array): number {
  let sum = pid & 0xff;
  for (let i = 0; i < data.length; i++) {
    sum += data[i];
    if (sum > 0xff) sum = (sum & 0xff) + 1;
  }
  return (~sum) & 0xff;
}

/** Validate a LIN frame's checksum against expected value. */
export function validateChecksum(
  pid: number, data: Uint8Array, checksum: number,
  checksumType: 'classic' | 'enhanced',
): boolean {
  const expected = checksumType === 'classic'
    ? computeClassicChecksum(data)
    : computeEnhancedChecksum(pid, data);
  return expected === (checksum & 0xff);
}

// ---------------------------------------------------------------------------
// Frame Parsing
// ---------------------------------------------------------------------------

/**
 * Parse a LIN frame from raw bytes: [BREAK][SYNC=0x55][PID][DATA...][CHECKSUM]
 */
export function parseLINFrame(
  buffer: ArrayBuffer, channel: number, timestamp: number,
  checksumType: 'classic' | 'enhanced' = 'enhanced',
): LINFrameResult {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 4) {
    return { kind: 'error', error: { type: 'sync_error', channel, timestamp,
      description: `LIN frame too short: ${bytes.length} bytes (minimum 4)` } };
  }
  if (bytes[1] !== LIN_SYNC_BYTE) {
    return { kind: 'error', error: { type: 'sync_error', channel, timestamp,
      description: `LIN sync field mismatch: expected 0x55, got 0x${bytes[1].toString(16).padStart(2, '0')}` } };
  }
  const pid = bytes[2];
  if (!validatePID(pid)) {
    return { kind: 'error', error: { type: 'sync_error', channel, timestamp,
      description: `LIN PID parity error: PID=0x${pid.toString(16).padStart(2, '0')}, ID=${extractIDFromPID(pid)}` } };
  }
  const id = extractIDFromPID(pid);
  const dataLength = bytes.length - 4;
  if (dataLength > LIN_MAX_DATA_LENGTH) {
    return { kind: 'error', error: { type: 'sync_error', channel, timestamp,
      description: `LIN invalid data length: ${dataLength} bytes (max ${LIN_MAX_DATA_LENGTH})` } };
  }
  const data = new Uint8Array(dataLength);
  data.set(bytes.subarray(3, 3 + dataLength));
  const checksum = bytes[bytes.length - 1];
  if (!validateChecksum(pid, data, checksum, checksumType)) {
    const expected = checksumType === 'classic'
      ? computeClassicChecksum(data) : computeEnhancedChecksum(pid, data);
    return { kind: 'error', error: { type: 'checksum_error', channel, timestamp,
      description: `LIN ${checksumType} checksum mismatch: received 0x${checksum.toString(16).padStart(2, '0')}, expected 0x${expected.toString(16).padStart(2, '0')} (ID=${id})` } };
  }
  return { kind: 'frame', frame: {
    type: 'lin', timestamp, channel, direction: 'rx', id, data, checksum, checksumType,
  } };
}

/** Serialize a LIN frame: [BREAK=0x00][SYNC=0x55][PID][DATA...][CHECKSUM] */
export function serializeLINFrame(frame: LINFrame): ArrayBuffer {
  const pid = computePID(frame.id);
  const checksum = frame.checksumType === 'classic'
    ? computeClassicChecksum(frame.data)
    : computeEnhancedChecksum(pid, frame.data);
  const totalLength = 3 + frame.data.length + 1;
  const buffer = new ArrayBuffer(totalLength);
  const bytes = new Uint8Array(buffer);
  bytes[0] = LIN_BREAK_MARKER;
  bytes[1] = LIN_SYNC_BYTE;
  bytes[2] = pid;
  bytes.set(frame.data, 3);
  bytes[totalLength - 1] = checksum;
  return buffer;
}


// ---------------------------------------------------------------------------
// LIN Driver Class
// ---------------------------------------------------------------------------

export interface LINDriverEvents {
  onFrame: (frame: LINFrame) => void;
  onError: (error: BusError) => void;
}

export class LINDriver {
  private device: USBDevice | null = null;
  private config: LINDriverConfig | null = null;
  private events: Partial<LINDriverEvents>;
  private receiving = false;
  private started = false;

  constructor(events?: Partial<LINDriverEvents>) {
    this.events = events ?? {};
  }

  get currentConfig(): LINDriverConfig | null {
    return this.config ? { ...this.config } : null;
  }

  get isStarted(): boolean {
    return this.started;
  }

  async open(device: USBDevice, config: LINDriverConfig): Promise<void> {
    await device.open();
    if (device.configuration === null) await device.selectConfiguration(1);
    await device.claimInterface(0);
    this.device = device;
    this.config = { ...config };
    await this.configureBaudRate(config.baudRate);
    await this.configureMode(config.mode);
  }

  async close(): Promise<void> {
    this.receiving = false;
    this.started = false;
    if (this.device) {
      try {
        await this.device.releaseInterface(0);
        await this.device.close();
      } finally {
        this.device = null;
        this.config = null;
      }
    }
  }

  async configureBaudRate(baudRate: LINBaudRate): Promise<void> {
    this.assertDevice();
    const data = new ArrayBuffer(4);
    new DataView(data).setUint32(0, baudRate, true);
    await this.device!.controlTransferOut(
      { requestType: 'vendor', recipient: 'interface', request: 0x10, value: 0, index: 0 },
      data,
    );
    if (this.config) this.config.baudRate = baudRate;
  }

  async configureMode(mode: LINMode): Promise<void> {
    this.assertDevice();
    await this.device!.controlTransferOut(
      { requestType: 'vendor', recipient: 'interface', request: 0x11, value: mode === 'master' ? 1 : 0, index: 0 },
      new ArrayBuffer(0),
    );
    if (this.config) this.config.mode = mode;
  }

  async startReceiving(): Promise<void> {
    this.assertDevice();
    if (this.receiving) return;
    this.receiving = true;
    this.started = true;
    this.receiveLoop().catch(() => {});
  }

  stopReceiving(): void {
    this.receiving = false;
    this.started = false;
  }

  async transmitFrame(frame: LINFrame): Promise<TxResult> {
    this.assertDevice();
    if (frame.data.length > LIN_MAX_DATA_LENGTH) {
      return { success: false, error: `LIN data exceeds ${LIN_MAX_DATA_LENGTH} bytes` };
    }
    if (frame.id < 0 || frame.id > LIN_ID_MAX) {
      return { success: false, error: `LIN ID ${frame.id} out of range 0–${LIN_ID_MAX}` };
    }
    try {
      await this.device!.transferOut(2, serializeLINFrame(frame));
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private async receiveLoop(): Promise<void> {
    if (!this.device || !this.config) return;
    const ch = this.config.channel;
    while (this.receiving) {
      try {
        const result = await this.device.transferIn(1, 64);
        if (!this.receiving) break;
        if (result.data && result.data.byteLength > 0) {
          const r = parseLINFrame(result.data.buffer as ArrayBuffer, ch, performance.now(), 'enhanced');
          if (r.kind === 'frame') this.events.onFrame?.(r.frame);
          else this.events.onError?.(r.error);
        }
      } catch (err) {
        if (!this.receiving) break;
        this.events.onError?.({ type: 'bus_off', channel: ch, timestamp: performance.now(),
          description: err instanceof Error ? err.message : String(err) });
        this.receiving = false;
        this.started = false;
        break;
      }
    }
  }

  private assertDevice(): void {
    if (!this.device) throw new Error('LIN device not opened. Call open() first.');
  }
}
