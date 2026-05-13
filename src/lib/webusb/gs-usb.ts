/**
 * gs_usb Protocol — WebUSB Driver for candleLight/CANable Adapters
 *
 * TypeScript port of the gs_usb protocol from candleLightJS reference library.
 * Handles device enumeration, bitrate configuration, frame send/receive for
 * candleLight, CANable, and compatible adapters via the WebUSB API.
 *
 * Reference: others/libs/candleLightJS/lib/gsusb.js
 * Firmware:  https://github.com/candle-usb/candleLight_fw
 *
 * Req 1.8: gs_usb protocol implementation for WebUSB
 */

import type { CANFrame, CANFDFrame, BusError } from '@/types/frames';

// ---------------------------------------------------------------------------
// CAN ID Flags (from Linux kernel include/uapi/linux/can.h)
// ---------------------------------------------------------------------------

/** Extended Frame Format flag — set in MSB of can_id. */
const CAN_EFF_FLAG = 0x80000000;
/** Remote Transmission Request flag. */
const CAN_RTR_FLAG = 0x40000000;
/** Error message frame flag. */
const CAN_ERR_FLAG = 0x20000000;
/** Standard frame format mask (11-bit). */
const CAN_SFF_MASK = 0x000007ff;
/** Extended frame format mask (29-bit). */
const CAN_EFF_MASK = 0x1fffffff;

// ---------------------------------------------------------------------------
// Known Device Filters
// ---------------------------------------------------------------------------

/** USB device filters for WebUSB `requestDevice()`. */
export const GS_USB_DEVICE_FILTERS: USBDeviceFilter[] = [
  { vendorId: 0x1d50, productId: 0x606f }, // gs_usb (CANable, candleLight)
  { vendorId: 0x1209, productId: 0x606f }, // candlelite
  { vendorId: 0x1cd2, productId: 0x606f }, // cesCanExtFd
  { vendorId: 0x16d0, productId: 0x10b8 }, // abeCanDebuggerFd
];

// ---------------------------------------------------------------------------
// USB Endpoints
// ---------------------------------------------------------------------------

const ENDPOINT_IN = 1;   // 0x81 with direction bit
const ENDPOINT_OUT = 2;  // 0x02

// ---------------------------------------------------------------------------
// Control Request Definitions
// ---------------------------------------------------------------------------

interface ControlRequest {
  request: number;
  len: number;
  direction: 'read' | 'write';
}

/** gs_usb vendor control requests (GS_USB_BREQ). */
const GS_USB_BREQ = {
  HOST_FORMAT:    { request: 0,  len: 4,  direction: 'read'  } as ControlRequest,
  BITTIMING:      { request: 1,  len: 20, direction: 'write' } as ControlRequest,
  MODE:           { request: 2,  len: 8,  direction: 'write' } as ControlRequest,
  BT_CONST:       { request: 4,  len: 40, direction: 'read'  } as ControlRequest,
  DEVICE_CONFIG:  { request: 5,  len: 12, direction: 'read'  } as ControlRequest,
  TIMESTAMP:      { request: 6,  len: 4,  direction: 'read'  } as ControlRequest,
  IDENTIFY:       { request: 7,  len: 4,  direction: 'write' } as ControlRequest,
  DATA_BITTIMING: { request: 10, len: 20, direction: 'write' } as ControlRequest,
} as const;

// ---------------------------------------------------------------------------
// Device Feature Flags
// ---------------------------------------------------------------------------

/** Bitmask flags from gs_usb firmware capabilities. */
export const GS_DEVICE_FLAGS = {
  LISTEN_ONLY:      0x01,
  LOOP_BACK:        0x02,
  TRIPLE_SAMPLE:    0x04,
  ONE_SHOT:         0x08,
  HW_TIMESTAMP:     0x10,
  IDENTIFY:         0x20,
  USER_ID:          0x40,
  PAD_PACKETS:      0x80,
  FD_MODE:          0x100,
  BT_CONST_EXT:     0x200,
  TERMINATION:      0x400,
  ERROR_REPORTING:  0x800,
  GET_STATE:        0x1000,
} as const;

// ---------------------------------------------------------------------------
// Device Mode Constants
// ---------------------------------------------------------------------------

const GS_CAN_MODE_RESET = 0;
const GS_CAN_MODE_START = 1;

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

/** Bit timing constants read from the device (bt_const). */
export interface GsUsbDeviceCapabilities {
  features: number;
  fclk_can: number;
  tseg1_min: number;
  tseg1_max: number;
  tseg2_min: number;
  tseg2_max: number;
  sjw_max: number;
  brp_min: number;
  brp_max: number;
  brp_inc: number;
}

/** Device configuration info (device_config). */
export interface GsUsbDeviceInfo {
  reserved1: number;
  reserved2: number;
  reserved3: number;
  icount: number;
  fw_version: number;
  hw_version: number;
}

/** Bit timing parameters written to the device. */
export interface GsUsbBitTiming {
  prop_seg: number;
  phase_seg1: number;
  phase_seg2: number;
  sjw: number;
  brp: number;
}

/** Result of parsing a raw gs_host_frame from USB. */
export type GsUsbFrameResult =
  | { kind: 'frame'; frame: CANFrame | CANFDFrame }
  | { kind: 'error'; error: BusError }
  | { kind: 'echo'; echoId: number };


// ---------------------------------------------------------------------------
// Pre-computed Bitrate Timing Tables
// ---------------------------------------------------------------------------

/**
 * Pre-computed timing parameters for common baud rates.
 * Keyed by device clock frequency (Hz), then by baud rate (bps).
 *
 * Default sample point ≈ 87.5% for most entries:
 *   SP = (1 + prop_seg + phase_seg1) / (1 + prop_seg + phase_seg1 + phase_seg2)
 */
const BITRATE_TABLES: Record<number, Record<number, GsUsbBitTiming>> = {
  // 48 MHz clock (candleLight, CANable)
  48_000_000: {
    10_000:    { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 2, brp: 300 },
    20_000:    { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 2, brp: 150 },
    50_000:    { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 2, brp: 60 },
    83_333:    { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 2, brp: 36 },
    100_000:   { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 2, brp: 30 },
    125_000:   { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 2, brp: 24 },
    250_000:   { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 2, brp: 12 },
    500_000:   { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 2, brp: 6 },
    800_000:   { prop_seg: 1, phase_seg1: 4,  phase_seg2: 2, sjw: 2, brp: 11 },
    1_000_000: { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 2, brp: 3 },
  },
  // 80 MHz clock (some STM32G4-based adapters)
  80_000_000: {
    10_000:    { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 1, brp: 500 },
    20_000:    { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 1, brp: 250 },
    50_000:    { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 1, brp: 100 },
    83_333:    { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 1, brp: 60 },
    100_000:   { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 1, brp: 50 },
    125_000:   { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 1, brp: 40 },
    250_000:   { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 1, brp: 20 },
    500_000:   { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 1, brp: 10 },
    800_000:   { prop_seg: 1, phase_seg1: 7,  phase_seg2: 2, sjw: 1, brp: 2 },
    1_000_000: { prop_seg: 1, phase_seg1: 12, phase_seg2: 2, sjw: 1, brp: 2 },
  },
};


// ---------------------------------------------------------------------------
// Frame Parsing Helpers
// ---------------------------------------------------------------------------

/** Echo ID value indicating a received (non-echo) frame. */
const ECHO_ID_RX = 0xffffffff;

/** Standard gs_host_frame size without HW timestamp. */
const FRAME_SIZE_NO_TS = 20;

/** gs_host_frame size with HW timestamp (uint32 at offset 20). */
const FRAME_SIZE_WITH_TS = 24;

/**
 * Parse a raw gs_host_frame buffer into a typed result.
 *
 * gs_host_frame layout (little-endian):
 *   offset 0:  echo_id   (uint32)
 *   offset 4:  can_id    (uint32) — includes EFF/RTR/ERR flags
 *   offset 8:  can_dlc   (uint8)
 *   offset 9:  channel   (uint8)
 *   offset 10: flags     (uint8)
 *   offset 11: reserved  (uint8)
 *   offset 12: data[8]   (8 bytes)
 *   offset 20: timestamp_us (uint32, only if frameLength === 24)
 */
export function parseGsUsbFrame(
  buffer: ArrayBuffer,
  frameLength: number,
  fallbackTimestamp: number,
): GsUsbFrameResult {
  const view = new DataView(buffer);

  const echoId = view.getUint32(0, true);
  const rawCanId = view.getUint32(4, true);
  const canDlc = view.getUint8(8);
  const channel = view.getUint8(9);
  const flags = view.getUint8(10);

  const timestamp =
    frameLength === FRAME_SIZE_WITH_TS
      ? view.getUint32(20, true)
      : fallbackTimestamp;

  // Echo frames (TX confirmation) — return echo ID for correlation
  if (echoId !== ECHO_ID_RX) {
    return { kind: 'echo', echoId };
  }

  // Error frames — CAN_ERR_FLAG set in can_id
  if ((rawCanId & CAN_ERR_FLAG) !== 0) {
    return { kind: 'error', error: parseErrorFrame(rawCanId, view, channel, timestamp) };
  }

  // Data frames
  const extended = (rawCanId & CAN_EFF_FLAG) !== 0;
  const id = extended ? (rawCanId & CAN_EFF_MASK) : (rawCanId & CAN_SFF_MASK);
  const dlc = Math.min(canDlc, 8);

  const data = new Uint8Array(dlc);
  for (let i = 0; i < dlc; i++) {
    data[i] = view.getUint8(12 + i);
  }

  // Check for CAN FD flag (bit 0 of frame flags)
  const isFd = (flags & 0x01) !== 0;

  if (isFd) {
    const frame: CANFDFrame = {
      type: 'canfd',
      timestamp,
      channel,
      direction: 'rx',
      id,
      extended,
      data,
      dlc: canDlc,
      brs: (flags & 0x02) !== 0,
      esi: (flags & 0x04) !== 0,
    };
    return { kind: 'frame', frame };
  }

  const frame: CANFrame = {
    type: 'can',
    timestamp,
    channel,
    direction: 'rx',
    id,
    extended,
    data,
    dlc: canDlc,
  };
  return { kind: 'frame', frame };
}


/**
 * Parse a CAN error frame into a BusError.
 *
 * Error flags in can_id (from Linux kernel include/uapi/linux/can/error.h):
 *   0x01 = TX timeout, 0x02 = lost arbitration, 0x04 = controller problems,
 *   0x08 = protocol violations, 0x10 = transceiver status, 0x20 = no ACK,
 *   0x40 = bus off, 0x80 = bus error, 0x100 = controller restarted
 *
 * Controller status in data[1]:
 *   0x04 = RX warning, 0x08 = TX warning, 0x10 = RX passive, 0x20 = TX passive
 *
 * Protocol violation type in data[2]:
 *   0x01 = single bit error, 0x02 = frame format error, 0x04 = bit stuffing error,
 *   0x08 = unable to send dominant bit, 0x10 = unable to send recessive bit,
 *   0x20 = bus overload, 0x40 = active error announcement, 0x80 = error on TX
 */
export function parseErrorFrame(
  rawCanId: number,
  view: DataView,
  channel: number,
  timestamp: number,
): BusError {
  const errFlags = rawCanId & CAN_EFF_MASK;

  // Bus off — highest severity (flag 0x40)
  if (errFlags & 0x40) {
    return { type: 'bus_off', channel, timestamp, description: 'CAN controller entered bus-off state' };
  }

  // Controller problems (flag 0x04) — check data[1] for passive/warning
  if (errFlags & 0x04) {
    const ctrl = view.getUint8(13); // data[1] is at offset 12+1=13
    if (ctrl & 0x10 || ctrl & 0x20) {
      return { type: 'error_passive', channel, timestamp, description: 'CAN controller entered error passive state' };
    }
    if (ctrl & 0x04 || ctrl & 0x08) {
      return { type: 'error_warning', channel, timestamp, description: 'CAN controller entered error warning state' };
    }
  }

  // No ACK (flag 0x20) — check before protocol violations since it's a specific error
  if (errFlags & 0x20) {
    return { type: 'ack_error', channel, timestamp, description: 'No acknowledgment received' };
  }

  // Protocol violations (flag 0x08) — map to specific error types
  if (errFlags & 0x08) {
    const protType = view.getUint8(14); // data[2]

    // Map to the most specific error type based on protocol violation bits
    if (protType & 0x04) {
      return { type: 'stuff_error', channel, timestamp, description: 'Bit stuffing error' };
    }
    if (protType & 0x02) {
      return { type: 'form_error', channel, timestamp, description: 'Frame format error' };
    }
    if (protType & 0x01) {
      return { type: 'bit_error', channel, timestamp, description: 'Single bit error' };
    }
    if (protType & 0x08 || protType & 0x10) {
      return { type: 'bit_error', channel, timestamp, description: 'Bit monitoring error' };
    }

    // Generic protocol violation fallback
    return {
      type: 'form_error',
      channel,
      timestamp,
      description: `Protocol violation (0x${protType.toString(16)})`,
    };
  }

  // Bus error (flag 0x80) — generic bus error, may flood
  if (errFlags & 0x80) {
    return { type: 'bit_error', channel, timestamp, description: 'Bus error' };
  }

  // Fallback for unknown error flags
  return {
    type: 'error_warning',
    channel,
    timestamp,
    description: `CAN error flags: 0x${errFlags.toString(16)}`,
  };
}

/**
 * Serialize a CAN frame into a gs_host_frame buffer for transmission.
 *
 * The echo_id is set to 0 (first TX slot); the firmware echoes it back
 * on successful transmission.
 */
export function serializeGsUsbFrame(
  frame: CANFrame | CANFDFrame,
  frameLength: number,
): ArrayBuffer {
  const buffer = new ArrayBuffer(frameLength);
  const view = new DataView(buffer);

  // echo_id = 0 for TX
  view.setUint32(0, 0, true);

  // can_id with EFF flag
  let canId = frame.id;
  if (frame.extended) {
    canId |= CAN_EFF_FLAG;
  }
  view.setUint32(4, canId, true);

  // DLC
  view.setUint8(8, frame.dlc);

  // Channel
  view.setUint8(9, frame.channel);

  // Flags
  let flags = 0;
  if (frame.type === 'canfd') {
    flags |= 0x01; // FD flag
    if (frame.brs) flags |= 0x02;
    if (frame.esi) flags |= 0x04;
  }
  view.setUint8(10, flags);

  // Reserved
  view.setUint8(11, 0);

  // Data bytes (up to 8 for classic CAN)
  const dataLen = Math.min(frame.data.length, 8);
  for (let i = 0; i < dataLen; i++) {
    view.setUint8(12 + i, frame.data[i]);
  }
  // Zero-fill remaining data bytes
  for (let i = dataLen; i < 8; i++) {
    view.setUint8(12 + i, 0);
  }

  // Timestamp (if frame includes HW timestamp field)
  if (frameLength === FRAME_SIZE_WITH_TS) {
    view.setUint32(20, 0, true);
  }

  return buffer;
}


// ---------------------------------------------------------------------------
// GsUsbProtocol Class
// ---------------------------------------------------------------------------

/**
 * gs_usb protocol driver for candleLight/CANable adapters over WebUSB.
 *
 * Designed to run inside a Web Worker (Req 1.9). Uses the WebUSB API
 * (`navigator.usb`) for all device communication.
 *
 * Lifecycle: open() → setBitrate() → start() → readFrame()/writeFrame() → stop() → close()
 */
export class GsUsbProtocol {
  private device: USBDevice | null = null;
  private capabilities: GsUsbDeviceCapabilities | null = null;
  private started = false;
  private frameLength = FRAME_SIZE_NO_TS;
  private deviceFlags = 0;

  // -----------------------------------------------------------------------
  // Device Lifecycle
  // -----------------------------------------------------------------------

  /**
   * Open and claim the USB device.
   * Sequence: open → selectConfiguration(1) → claimInterface(0)
   */
  async open(device: USBDevice): Promise<void> {
    this.device = device;
    await this.device.open();
    await this.device.selectConfiguration(1);
    await this.device.claimInterface(0);
  }

  /**
   * Release the interface and close the device.
   * Stops the CAN controller first if still running.
   */
  async close(): Promise<void> {
    if (!this.device) return;

    if (this.started) {
      await this.stop();
    }

    try {
      await this.device.releaseInterface(0);
    } catch {
      // Interface may already be released
    }

    try {
      await this.device.close();
    } catch {
      // Device may already be closed
    }

    this.device = null;
    this.capabilities = null;
    this.started = false;
  }

  /** Whether the CAN controller is currently started. */
  get isStarted(): boolean {
    return this.started;
  }

  /** Current frame length (20 or 24 bytes depending on HW timestamp). */
  get currentFrameLength(): number {
    return this.frameLength;
  }

  // -----------------------------------------------------------------------
  // Device Information
  // -----------------------------------------------------------------------

  /**
   * Read bit timing constants and feature flags from the device.
   * Must be called after open() and before setBitrate().
   */
  async getDeviceCapabilities(): Promise<GsUsbDeviceCapabilities> {
    const data = await this.controlRead(GS_USB_BREQ.BT_CONST);
    const caps: GsUsbDeviceCapabilities = {
      features:  data.getUint32(0, true),
      fclk_can:  data.getUint32(4, true),
      tseg1_min: data.getUint32(8, true),
      tseg1_max: data.getUint32(12, true),
      tseg2_min: data.getUint32(16, true),
      tseg2_max: data.getUint32(20, true),
      sjw_max:   data.getUint32(24, true),
      brp_min:   data.getUint32(28, true),
      brp_max:   data.getUint32(32, true),
      brp_inc:   data.getUint32(36, true),
    };
    this.capabilities = caps;
    return caps;
  }

  /**
   * Read device configuration (firmware/hardware version, interface count).
   */
  async getDeviceInfo(): Promise<GsUsbDeviceInfo> {
    const data = await this.controlRead(GS_USB_BREQ.DEVICE_CONFIG);
    return {
      reserved1:  data.getUint8(0),
      reserved2:  data.getUint8(1),
      reserved3:  data.getUint8(2),
      icount:     data.getUint8(3),
      fw_version: data.getUint32(4, true),
      hw_version: data.getUint32(8, true),
    };
  }

  // -----------------------------------------------------------------------
  // Bitrate Configuration
  // -----------------------------------------------------------------------

  /**
   * Configure the CAN bitrate. Must be called before start().
   *
   * Looks up pre-computed timing parameters from the bitrate table
   * matching the device clock. Falls back to the timing table or
   * throws if the bitrate/clock combination is unsupported.
   */
  async setBitrate(baudRate: number): Promise<void> {
    if (this.started) {
      throw new Error('Cannot set bitrate while CAN controller is running');
    }

    if (!this.capabilities) {
      await this.getDeviceCapabilities();
    }

    const timing = this.lookupTiming(baudRate);
    await this.writeTiming(GS_USB_BREQ.BITTIMING, timing);
  }

  /**
   * Configure the CAN FD data phase bitrate.
   * Only applicable when the device supports FD mode.
   */
  async setDataBitrate(baudRate: number): Promise<void> {
    if (this.started) {
      throw new Error('Cannot set data bitrate while CAN controller is running');
    }

    if (!this.capabilities) {
      await this.getDeviceCapabilities();
    }

    if (!(this.capabilities!.features & GS_DEVICE_FLAGS.FD_MODE)) {
      throw new Error('Device does not support CAN FD mode');
    }

    const timing = this.lookupTiming(baudRate);
    await this.writeTiming(GS_USB_BREQ.DATA_BITTIMING, timing);
  }

  // -----------------------------------------------------------------------
  // Start / Stop
  // -----------------------------------------------------------------------

  /**
   * Start the CAN controller with the given device flags.
   *
   * Common flags (OR together):
   *   GS_DEVICE_FLAGS.LISTEN_ONLY — passive monitoring, no ACKs
   *   GS_DEVICE_FLAGS.HW_TIMESTAMP — include 4-byte HW timestamp in frames
   *   GS_DEVICE_FLAGS.LOOP_BACK — echo transmitted frames
   *   GS_DEVICE_FLAGS.ONE_SHOT — no automatic retransmission
   */
  async start(flags: number = 0): Promise<void> {
    if (!this.capabilities) {
      await this.getDeviceCapabilities();
    }

    // Mask flags against device capabilities
    this.deviceFlags = flags & this.capabilities!.features;

    // Determine frame length based on HW timestamp support
    this.frameLength =
      (this.deviceFlags & GS_DEVICE_FLAGS.HW_TIMESTAMP) !== 0
        ? FRAME_SIZE_WITH_TS
        : FRAME_SIZE_NO_TS;

    const buf = new ArrayBuffer(8);
    const view = new DataView(buf);
    view.setUint32(0, GS_CAN_MODE_START, true);
    view.setUint32(4, this.deviceFlags, true);

    await this.controlWrite(GS_USB_BREQ.MODE, buf);
    this.started = true;
  }

  /**
   * Stop the CAN controller (reset mode).
   */
  async stop(): Promise<void> {
    const buf = new ArrayBuffer(8);
    const view = new DataView(buf);
    view.setUint32(0, GS_CAN_MODE_RESET, true);
    view.setUint32(4, 0, true);

    await this.controlWrite(GS_USB_BREQ.MODE, buf);
    this.started = false;
  }

  // -----------------------------------------------------------------------
  // Frame I/O
  // -----------------------------------------------------------------------

  /**
   * Read one frame from the device via USB bulk IN transfer.
   *
   * Returns a parsed result: data frame, error frame, or echo confirmation.
   * The caller should loop on this in the worker to continuously receive frames.
   */
  async readFrame(): Promise<GsUsbFrameResult> {
    this.assertDevice();

    const result = await this.device!.transferIn(ENDPOINT_IN, this.frameLength);

    if (result.status !== 'ok' || !result.data) {
      throw new Error(`USB transferIn failed: ${result.status}`);
    }

    return parseGsUsbFrame(
      result.data.buffer as ArrayBuffer,
      this.frameLength,
      performance.now(),
    );
  }

  /**
   * Write a CAN frame to the device via USB bulk OUT transfer.
   */
  async writeFrame(frame: CANFrame | CANFDFrame): Promise<void> {
    this.assertDevice();

    const buffer = serializeGsUsbFrame(frame, this.frameLength);
    const result = await this.device!.transferOut(ENDPOINT_OUT, buffer);

    if (result.status !== 'ok') {
      throw new Error(`USB transferOut failed: ${result.status}`);
    }
  }

  // -----------------------------------------------------------------------
  // Utility
  // -----------------------------------------------------------------------

  /**
   * Read the device's microsecond timestamp counter.
   */
  async getTimestamp(): Promise<number> {
    const data = await this.controlRead(GS_USB_BREQ.TIMESTAMP);
    return data.getUint32(0, true);
  }

  /**
   * Flash the device LEDs for identification.
   * @param mode 0 = off, 1 = on/flashing
   */
  async identify(mode: number): Promise<void> {
    const buf = new ArrayBuffer(4);
    const view = new DataView(buf);
    view.setUint32(0, mode, true);
    await this.controlWrite(GS_USB_BREQ.IDENTIFY, buf);
  }

  // -----------------------------------------------------------------------
  // Private Helpers
  // -----------------------------------------------------------------------

  private assertDevice(): void {
    if (!this.device) {
      throw new Error('No USB device connected — call open() first');
    }
  }

  /**
   * Look up pre-computed timing parameters for a baud rate.
   */
  private lookupTiming(baudRate: number): GsUsbBitTiming {
    const clockTable = BITRATE_TABLES[this.capabilities!.fclk_can];
    if (!clockTable) {
      throw new Error(
        `Unsupported device clock: ${this.capabilities!.fclk_can} Hz. ` +
        `Supported: ${Object.keys(BITRATE_TABLES).join(', ')}`,
      );
    }

    const timing = clockTable[baudRate];
    if (!timing) {
      throw new Error(
        `Unsupported baud rate: ${baudRate} for clock ${this.capabilities!.fclk_can} Hz. ` +
        `Supported: ${Object.keys(clockTable).join(', ')}`,
      );
    }

    return timing;
  }

  /**
   * Write bit timing parameters to the device.
   *
   * gs_device_bittiming layout (20 bytes, all uint32 LE):
   *   offset 0:  prop_seg
   *   offset 4:  phase_seg1
   *   offset 8:  phase_seg2
   *   offset 12: sjw
   *   offset 16: brp
   */
  private async writeTiming(req: ControlRequest, timing: GsUsbBitTiming): Promise<void> {
    const buf = new ArrayBuffer(20);
    const view = new DataView(buf);
    view.setUint32(0, timing.prop_seg, true);
    view.setUint32(4, timing.phase_seg1, true);
    view.setUint32(8, timing.phase_seg2, true);
    view.setUint32(12, timing.sjw, true);
    view.setUint32(16, timing.brp, true);
    await this.controlWrite(req, buf);
  }

  /**
   * Send a vendor control transfer IN (device → host).
   */
  private async controlRead(req: ControlRequest): Promise<DataView> {
    this.assertDevice();

    const result = await this.device!.controlTransferIn(
      {
        requestType: 'vendor',
        recipient: 'interface',
        request: req.request,
        value: 0,   // channel 0
        index: 0,
      },
      req.len,
    );

    if (result.status !== 'ok' || !result.data) {
      throw new Error(`Control read failed for request ${req.request}: ${result.status}`);
    }

    return result.data;
  }

  /**
   * Send a vendor control transfer OUT (host → device).
   */
  private async controlWrite(req: ControlRequest, data: ArrayBuffer): Promise<void> {
    this.assertDevice();

    const result = await this.device!.controlTransferOut(
      {
        requestType: 'vendor',
        recipient: 'interface',
        request: req.request,
        value: 0,   // channel 0
        index: 0,
      },
      data,
    );

    if (result.status !== 'ok') {
      throw new Error(`Control write failed for request ${req.request}: ${result.status}`);
    }
  }
}
