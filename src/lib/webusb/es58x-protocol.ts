/**
 * ES58X Protocol — WebUSB Driver for ETAS ES581.4 / ES582.1 / ES584.1
 *
 * TypeScript port of the ES58X USB protocol extracted from the Linux kernel
 * driver (GPL-2.0, merged kernel v5.13, author: Vincent Mailhol).
 *
 * Kernel source reference:
 *   drivers/net/can/usb/etas_es58x/es58x_core.h
 *   drivers/net/can/usb/etas_es58x/es58x_fd.h
 *   drivers/net/can/usb/etas_es58x/es581_4.h
 *   drivers/net/can/usb/etas_es58x/es58x_core.c
 *   drivers/net/can/usb/etas_es58x/es58x_devlink.c
 *
 * Req 25.1, 25.2, 25.5: ES58X protocol types, constants, and message codec.
 */

import type { CANFrame, CANFDFrame, BusError } from '@/types/frames';

// ---------------------------------------------------------------------------
// USB Vendor / Product IDs (from es58x_core.c: es58x_id_table)
// ---------------------------------------------------------------------------

/** ETAS GmbH USB Vendor ID. */
export const ES58X_VENDOR_ID = 0x108c;

/** ES581.4: dual-channel classic CAN. */
export const ES581_4_PRODUCT_ID = 0x0159;

/** ES582.1: dual-channel CAN FD. */
export const ES582_1_PRODUCT_ID = 0x0168;

/** ES584.1: single-channel CAN FD. */
export const ES584_1_PRODUCT_ID = 0x0169;

/** WebUSB device filters for ES58X hardware. */
export const ES58X_DEVICE_FILTERS: USBDeviceFilter[] = [
  { vendorId: ES58X_VENDOR_ID, productId: ES581_4_PRODUCT_ID },
  { vendorId: ES58X_VENDOR_ID, productId: ES582_1_PRODUCT_ID },
  { vendorId: ES58X_VENDOR_ID, productId: ES584_1_PRODUCT_ID },
];

// ---------------------------------------------------------------------------
// Hardware Variant Info
// ---------------------------------------------------------------------------

/** Quirk flags from es58x_driver_info. */
export const ES58X_DUAL_CHANNEL = 1 << 0;
export const ES58X_FD_FAMILY = 1 << 1;

export interface ES58XVariant {
  productId: number;
  name: string;
  numChannels: number;
  supportsFD: boolean;
  /** Channel index offset: ES581.4 starts at 1, FD family starts at 0. */
  channelIdxOffset: number;
  driverInfo: number;
}

export const ES58X_VARIANTS: Record<number, ES58XVariant> = {
  [ES581_4_PRODUCT_ID]: {
    productId: ES581_4_PRODUCT_ID,
    name: 'ETAS ES581.4',
    numChannels: 2,
    supportsFD: false,
    channelIdxOffset: 1,
    driverInfo: ES58X_DUAL_CHANNEL,
  },
  [ES582_1_PRODUCT_ID]: {
    productId: ES582_1_PRODUCT_ID,
    name: 'ETAS ES582.1',
    numChannels: 2,
    supportsFD: true,
    channelIdxOffset: 0,
    driverInfo: ES58X_DUAL_CHANNEL | ES58X_FD_FAMILY,
  },
  [ES584_1_PRODUCT_ID]: {
    productId: ES584_1_PRODUCT_ID,
    name: 'ETAS ES584.1',
    numChannels: 1,
    supportsFD: true,
    channelIdxOffset: 0,
    driverInfo: ES58X_FD_FAMILY,
  },
};

// ---------------------------------------------------------------------------
// ES58X FD Interface Protocol (ES582.1 / ES584.1 only)
// ---------------------------------------------------------------------------

/**
 * ES58X FD devices expose multiple USB interfaces. Only the one with
 * bInterfaceProtocol === 0 is the CAN interface supported by this driver.
 */
export const ES58X_FD_INTERFACE_PROTOCOL = 0;

// ---------------------------------------------------------------------------
// CAN Frame Flags (from es58x_core.h: enum es58x_flag)
// ---------------------------------------------------------------------------

/** Extended Frame Format (29-bit ID). */
export const ES58X_FLAG_EFF = 1 << 0;
/** Remote Transmission Request. */
export const ES58X_FLAG_RTR = 1 << 1;
/** CAN FD Bit Rate Switch. */
export const ES58X_FLAG_FD_BRS = 1 << 3;
/** CAN FD Error State Indicator. */
export const ES58X_FLAG_FD_ESI = 1 << 5;
/** CAN FD data frame. */
export const ES58X_FLAG_FD_DATA = 1 << 6;

// ---------------------------------------------------------------------------
// CAN Error Codes (from es58x_core.h: enum es58x_err)
// ---------------------------------------------------------------------------

export const ES58X_ERR = {
  OK: 0,
  PROT_STUFF: 1 << 0,
  PROT_FORM: 1 << 1,
  ACK: 1 << 2,
  PROT_BIT: 1 << 3,
  PROT_CRC: 1 << 4,
  PROT_BIT1: 1 << 5,
  PROT_BIT0: 1 << 6,
  PROT_OVERLOAD: 1 << 7,
  PROT_UNSPEC: 1 << 31,
} as const;

export type ES58XErr = (typeof ES58X_ERR)[keyof typeof ES58X_ERR];

// ---------------------------------------------------------------------------
// CAN Event Codes (from es58x_core.h: enum es58x_event)
// ---------------------------------------------------------------------------

export const ES58X_EVENT = {
  OK: 0,
  CRTL_ACTIVE: 1 << 0,
  CRTL_PASSIVE: 1 << 1,
  CRTL_WARNING: 1 << 2,
  BUSOFF: 1 << 3,
  SINGLE_WIRE: 1 << 4,
} as const;

export type ES58XEvent = (typeof ES58X_EVENT)[keyof typeof ES58X_EVENT];

// ---------------------------------------------------------------------------
// Device Return Codes (from es58x_core.h)
// ---------------------------------------------------------------------------

/** 8-bit return codes (ES581.4 only). */
export const ES58X_RET_U8 = {
  OK: 0x00,
  ERR_UNSPECIFIED_FAILURE: 0x80,
  ERR_NO_MEM: 0x81,
  ERR_BAD_CRC: 0x99,
} as const;

/** 32-bit return codes (all variants). */
export const ES58X_RET_U32 = {
  OK: 0x00000000,
  ERR_UNSPECIFIED_FAILURE: 0x80000000,
  ERR_NO_MEM: 0x80004001,
  WARN_PARAM_ADJUSTED: 0x40004000,
  WARN_TX_MAYBE_REORDER: 0x40004001,
  ERR_TIMEDOUT: 0x80000008,
  ERR_FIFO_FULL: 0x80003002,
  ERR_BAD_CONFIG: 0x80004000,
  ERR_NO_RESOURCE: 0x80004002,
} as const;

/** Human-readable descriptions for 32-bit return codes. */
export const ES58X_RET_U32_DESCRIPTIONS: Record<number, string> = {
  [ES58X_RET_U32.OK]: 'OK',
  [ES58X_RET_U32.ERR_UNSPECIFIED_FAILURE]: 'Unspecified failure',
  [ES58X_RET_U32.ERR_NO_MEM]: 'Device ran out of memory',
  [ES58X_RET_U32.WARN_PARAM_ADJUSTED]: 'Parameters adjusted by device',
  [ES58X_RET_U32.WARN_TX_MAYBE_REORDER]: 'TX messages may have been reordered',
  [ES58X_RET_U32.ERR_TIMEDOUT]: 'Command timed out',
  [ES58X_RET_U32.ERR_FIFO_FULL]: 'Device FIFO full',
  [ES58X_RET_U32.ERR_BAD_CONFIG]: 'Bad configuration',
  [ES58X_RET_U32.ERR_NO_RESOURCE]: 'No resource available',
};

/** Human-readable descriptions for 8-bit return codes. */
export const ES58X_RET_U8_DESCRIPTIONS: Record<number, string> = {
  [ES58X_RET_U8.OK]: 'OK',
  [ES58X_RET_U8.ERR_UNSPECIFIED_FAILURE]: 'Unspecified failure',
  [ES58X_RET_U8.ERR_NO_MEM]: 'Device ran out of memory',
  [ES58X_RET_U8.ERR_BAD_CRC]: 'CRC of previous command is incorrect',
};

// ---------------------------------------------------------------------------
// Command Return Type (from es58x_core.h: enum es58x_ret_type)
// ---------------------------------------------------------------------------

export const ES58X_RET_TYPE = {
  SET_BITTIMING: 0,
  ENABLE_CHANNEL: 1,
  DISABLE_CHANNEL: 2,
  TX_MSG: 3,
  RESET_RX: 4,
  RESET_TX: 5,
  DEVICE_ERR: 6,
} as const;


// ---------------------------------------------------------------------------
// ES581.4 Command Types & IDs (from es581_4.h)
// ---------------------------------------------------------------------------

/** ES581.4 uses a single command type byte. */
export const ES581_4_CMD_TYPE = {
  CAN: 0x45,
} as const;

/** ES581.4 command IDs. */
export const ES581_4_CMD_ID = {
  OPEN_CHANNEL: 0x01,
  CLOSE_CHANNEL: 0x02,
  SET_BITTIMING: 0x03,
  ENABLE_CHANNEL: 0x04,
  TX_MSG: 0x05,
  RX_MSG: 0x06,
  RESET_RX: 0x0a,
  RESET_TX: 0x0b,
  DISABLE_CHANNEL: 0x0c,
  TIMESTAMP: 0x0e,
  RESET_DEVICE: 0x28,
  ECHO: 0x71,
  DEVICE_ERR: 0x72,
} as const;

/** ES581.4 RX message sub-types. */
export const ES581_4_RX_TYPE = {
  MESSAGE: 1,
  ERROR: 3,
  EVENT: 4,
} as const;

// ---------------------------------------------------------------------------
// ES58X FD Command Types & IDs (from es58x_fd.h — ES582.1 / ES584.1)
// ---------------------------------------------------------------------------

/** ES58X FD command types. */
export const ES58X_FD_CMD_TYPE = {
  CAN: 0x03,
  CANFD: 0x04,
  DEVICE: 0xff,
} as const;

/** ES58X FD CAN/CANFD command IDs. */
export const ES58X_FD_CAN_CMD_ID = {
  ENABLE_CHANNEL: 0x01,
  DISABLE_CHANNEL: 0x02,
  TX_MSG: 0x05,
  ECHO_MSG: 0x07,
  RX_MSG: 0x10,
  ERROR_OR_EVENT_MSG: 0x11,
  RESET_RX: 0x20,
  RESET_TX: 0x21,
  TX_MSG_NO_ACK: 0x55,
} as const;

/** ES58X FD device command IDs. */
export const ES58X_FD_DEV_CMD_ID = {
  GETTIMETICKS: 0x01,
  TIMESTAMP: 0x02,
} as const;

// ---------------------------------------------------------------------------
// ES58X FD Controller Mode (from es58x_fd.h: enum es58x_fd_ctrlmode)
// ---------------------------------------------------------------------------

export const ES58X_FD_CTRLMODE = {
  ACTIVE: 0,
  PASSIVE: 1 << 0,
  FD: 1 << 4,
  FD_NON_ISO: 1 << 5,
  DISABLE_PROTOCOL_EXCEPTION_HANDLING: 1 << 6,
  EDGE_FILTER_DURING_BUS_INTEGRATION: 1 << 7,
} as const;

// ---------------------------------------------------------------------------
// Physical Layer / Sync / Samples (from es58x_core.h)
// ---------------------------------------------------------------------------

export const ES58X_PHYSICAL_LAYER_HIGH_SPEED = 1;
export const ES58X_SAMPLES_PER_BIT_ONE = 1;
export const ES58X_SAMPLES_PER_BIT_THREE = 2;
export const ES58X_SYNC_EDGE_SINGLE = 1;

/** Echo mode constants. */
export const ES58X_ECHO_OFF = 0;
export const ES58X_ECHO_ON = 1;

// ---------------------------------------------------------------------------
// URB Framing Constants
// ---------------------------------------------------------------------------

/**
 * Start-of-frame magic values.
 * ES581.4 TX SOF: 0x1145 (LE), RX SOF: 0x4511 (LE)
 * ES58X FD TX SOF: 0x55AA (LE), RX SOF: 0xAA55 (LE)
 */
export const ES581_4_TX_SOF = 0x1145;
export const ES581_4_RX_SOF = 0x4511;
export const ES58X_FD_TX_SOF = 0x55aa;
export const ES58X_FD_RX_SOF = 0xaa55;

/**
 * ES581.4 URB command header: SOF(2) + cmd_type(1) + cmd_id(1) + msg_len(2) = 6 bytes.
 * ES58X FD URB command header: SOF(2) + cmd_type(1) + cmd_id(1) + channel_idx(1) + msg_len(2) = 7 bytes.
 * Both end with a CRC16 (2 bytes) after the payload.
 */
export const ES581_4_URB_CMD_HEADER_LEN = 6;
export const ES58X_FD_URB_CMD_HEADER_LEN = 7;
export const ES58X_CRC_LEN = 2;

/** Heartbeat byte sent by ES581.4 to signal it is alive. */
export const ES58X_HEARTBEAT = 0x11;

/** CRC calculation starts after the SOF (2 bytes). */
export const ES58X_CRC_CALC_OFFSET = 2;

// ---------------------------------------------------------------------------
// Bulk Transfer Limits
// ---------------------------------------------------------------------------

export const ES581_4_TX_BULK_MAX = 25;
export const ES581_4_RX_BULK_MAX = 30;
export const ES58X_FD_TX_BULK_MAX = 100;
export const ES58X_FD_RX_BULK_MAX = 100;

// ---------------------------------------------------------------------------
// Timestamp Conversion
// ---------------------------------------------------------------------------

/**
 * ES58X timestamps are in multiples of 0.5 µs (500 ns).
 * Multiply by 500 to get nanoseconds.
 */
export const ES58X_TIMESTAMP_NS_MULT = 500;

/** Convert an ES58X device timestamp to milliseconds. */
export function es58xTimestampToMs(timestamp: bigint): number {
  return Number((timestamp * BigInt(ES58X_TIMESTAMP_NS_MULT)) / 1_000_000n);
}


// ---------------------------------------------------------------------------
// Message Types — ES58X FD (ES582.1 / ES584.1)
// ---------------------------------------------------------------------------

/**
 * ES58X FD bittiming parameters.
 * Packed struct: bitrate(4) + tseg1(2) + tseg2(2) + brp(2) + sjw(2) = 12 bytes.
 */
export interface ES58XFDBitTiming {
  bitrate: number;
  tseg1: number;
  tseg2: number;
  brp: number;
  sjw: number;
}

/**
 * ES58X FD channel configuration message.
 * Sent with ENABLE_CHANNEL command.
 */
export interface ES58XFDTxConfMsg {
  nominalBittiming: ES58XFDBitTiming;
  samplesPerBit: number;
  syncEdge: number;
  physicalLayer: number;
  echoMode: number;
  ctrlmode: number;
  canfdEnabled: boolean;
  dataBittiming?: ES58XFDBitTiming;
  tdcEnabled?: boolean;
  tdco?: number;
  tdcf?: number;
}

/**
 * ES58X FD TX CAN message.
 * packet_idx(1) + can_id(4) + flags(1) + dlc/len(1) + data(up to 64) = 7..71 bytes.
 */
export interface ES58XFDTxCanMsg {
  packetIdx: number;
  canId: number;
  flags: number;
  dlc: number;
  data: Uint8Array;
}

/**
 * ES58X FD RX CAN message.
 * timestamp(8) + can_id(4) + flags(1) + dlc/len(1) + data(up to 64) = 14..78 bytes.
 */
export interface ES58XFDRxCanMsg {
  timestamp: bigint;
  canId: number;
  flags: number;
  dlc: number;
  data: Uint8Array;
}

/**
 * ES58X FD echo message.
 * timestamp(8) + packet_idx(1) = 9 bytes.
 */
export interface ES58XFDEchoMsg {
  timestamp: bigint;
  packetIdx: number;
}

/**
 * ES58X FD RX event/error message.
 * timestamp(8) + can_id(4) + flags(1) + error_type(1) + error_code(1) + event_code(1) = 16 bytes.
 */
export interface ES58XFDRxEventMsg {
  timestamp: bigint;
  canId: number;
  flags: number;
  errorType: number;
  errorCode: number;
  eventCode: number;
}

/**
 * ES58X FD TX acknowledgment message.
 * rx_cmd_ret(4) + tx_free_entries(2) = 6 bytes.
 */
export interface ES58XFDTxAckMsg {
  rxCmdRet: number;
  txFreeEntries: number;
}

// ---------------------------------------------------------------------------
// Message Types — ES581.4
// ---------------------------------------------------------------------------

/**
 * ES581.4 channel configuration message.
 * bitrate(4) + sample_point(4) + samples_per_bit(4) + bit_time(4) + sjw(4)
 * + sync_edge(4) + physical_layer(4) + echo_mode(4) + channel_no(1) = 33 bytes.
 */
export interface ES581_4TxConfMsg {
  bitrate: number;
  samplePoint: number;
  samplesPerBit: number;
  bitTime: number;
  sjw: number;
  syncEdge: number;
  physicalLayer: number;
  echoMode: number;
  channelNo: number;
}

/**
 * ES581.4 TX CAN message.
 * can_id(4) + packet_idx(4) + flags(2) + channel_no(1) + dlc(1) + data(8) = 20 bytes.
 */
export interface ES581_4TxCanMsg {
  canId: number;
  packetIdx: number;
  flags: number;
  channelNo: number;
  dlc: number;
  data: Uint8Array;
}

/**
 * ES581.4 RX CAN message.
 * timestamp(8) + rx_type(1) + flags(1) + channel_no(1) + dlc(1) + can_id(4) + data(8) = 24 bytes.
 */
export interface ES581_4RxCanMsg {
  timestamp: bigint;
  rxType: number;
  flags: number;
  channelNo: number;
  dlc: number;
  canId: number;
  data: Uint8Array;
}

// ---------------------------------------------------------------------------
// Parsed Frame Result (mirrors GsUsbFrameResult pattern)
// ---------------------------------------------------------------------------

export type ES58XFrameResult =
  | { kind: 'frame'; frame: CANFrame | CANFDFrame }
  | { kind: 'error'; error: BusError }
  | { kind: 'echo'; packetIdx: number; timestamp: bigint };

// ---------------------------------------------------------------------------
// CRC16 (CRC-CCITT used by ES58X, same as kernel crc16())
// ---------------------------------------------------------------------------

/**
 * CRC16 lookup table (CRC-CCITT polynomial 0x8005, bit-reversed).
 * Matches the Linux kernel's lib/crc16.c implementation.
 */
const CRC16_TABLE = new Uint16Array([
  0x0000, 0xc0c1, 0xc181, 0x0140, 0xc301, 0x03c0, 0x0280, 0xc241,
  0xc601, 0x06c0, 0x0780, 0xc741, 0x0500, 0xc5c1, 0xc481, 0x0440,
  0xcc01, 0x0cc0, 0x0d80, 0xcd41, 0x0f00, 0xcfc1, 0xce81, 0x0e40,
  0x0a00, 0xcac1, 0xcb81, 0x0b40, 0xc901, 0x09c0, 0x0880, 0xc841,
  0xd801, 0x18c0, 0x1980, 0xd941, 0x1b00, 0xdbc1, 0xda81, 0x1a40,
  0x1e00, 0xdec1, 0xdf81, 0x1f40, 0xdd01, 0x1dc0, 0x1c80, 0xdc41,
  0x1400, 0xd4c1, 0xd581, 0x1540, 0xd701, 0x17c0, 0x1680, 0xd641,
  0xd201, 0x12c0, 0x1380, 0xd341, 0x1100, 0xd1c1, 0xd081, 0x1040,
  0xf001, 0x30c0, 0x3180, 0xf141, 0x3300, 0xf3c1, 0xf281, 0x3240,
  0x3600, 0xf6c1, 0xf781, 0x3740, 0xf501, 0x35c0, 0x3480, 0xf441,
  0x3c00, 0xfcc1, 0xfd81, 0x3d40, 0xff01, 0x3fc0, 0x3e80, 0xfe41,
  0xfa01, 0x3ac0, 0x3b80, 0xfb41, 0x3900, 0xf9c1, 0xf881, 0x3840,
  0x2800, 0xe8c1, 0xe981, 0x2940, 0xeb01, 0x2bc0, 0x2a80, 0xea41,
  0xee01, 0x2ec0, 0x2f80, 0xef41, 0x2d00, 0xedc1, 0xec81, 0x2c40,
  0xe401, 0x24c0, 0x2580, 0xe541, 0x2700, 0xe7c1, 0xe681, 0x2640,
  0x2200, 0xe2c1, 0xe381, 0x2340, 0xe101, 0x21c0, 0x2080, 0xe041,
  0xa001, 0x60c0, 0x6180, 0xa141, 0x6300, 0xa3c1, 0xa281, 0x6240,
  0x6600, 0xa6c1, 0xa781, 0x6740, 0xa501, 0x65c0, 0x6480, 0xa441,
  0x6c00, 0xacc1, 0xad81, 0x6d40, 0xaf01, 0x6fc0, 0x6e80, 0xae41,
  0xaa01, 0x6ac0, 0x6b80, 0xab41, 0x6900, 0xa9c1, 0xa881, 0x6840,
  0x7800, 0xb8c1, 0xb981, 0x7940, 0xbb01, 0x7bc0, 0x7a80, 0xba41,
  0xbe01, 0x7ec0, 0x7f80, 0xbf41, 0x7d00, 0xbdc1, 0xbc81, 0x7c40,
  0xb401, 0x74c0, 0x7580, 0xb541, 0x7700, 0xb7c1, 0xb681, 0x7640,
  0x7200, 0xb2c1, 0xb381, 0x7340, 0xb101, 0x71c0, 0x7080, 0xb041,
  0x5000, 0x90c1, 0x9181, 0x5140, 0x9301, 0x53c0, 0x5280, 0x9241,
  0x9601, 0x56c0, 0x5780, 0x9741, 0x5500, 0x95c1, 0x9481, 0x5440,
  0x9c01, 0x5cc0, 0x5d80, 0x9d41, 0x5f00, 0x9fc1, 0x9e81, 0x5e40,
  0x5a00, 0x9ac1, 0x9b81, 0x5b40, 0x9901, 0x59c0, 0x5880, 0x9841,
  0x8801, 0x48c0, 0x4980, 0x8941, 0x4b00, 0x8bc1, 0x8a81, 0x4a40,
  0x4e00, 0x8ec1, 0x8f81, 0x4f40, 0x8d01, 0x4dc0, 0x4c80, 0x8c41,
  0x4400, 0x84c1, 0x8581, 0x4540, 0x8701, 0x47c0, 0x4680, 0x8641,
  0x8201, 0x42c0, 0x4380, 0x8341, 0x4100, 0x81c1, 0x8081, 0x4040,
]);

/**
 * Compute CRC16 matching the Linux kernel's crc16() function.
 * Used by ES58X for URB command integrity checking.
 */
export function crc16(data: Uint8Array, offset: number, length: number): number {
  let crc = 0;
  for (let i = offset; i < offset + length; i++) {
    crc = (CRC16_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >> 8)) & 0xffff;
  }
  return crc;
}


// ---------------------------------------------------------------------------
// URB Command Encoding (Host → Device)
// ---------------------------------------------------------------------------

/**
 * Encode an ES58X FD URB command (ES582.1 / ES584.1).
 *
 * Layout: SOF(2 LE) + cmd_type(1) + cmd_id(1) + channel_idx(1) + msg_len(2 LE) + payload + CRC16(2 LE)
 *
 * CRC is computed over bytes from offset 2 (after SOF) to end of payload.
 */
export function encodeES58XFDUrbCmd(
  cmdType: number,
  cmdId: number,
  channelIdx: number,
  payload: Uint8Array,
): ArrayBuffer {
  const totalLen = ES58X_FD_URB_CMD_HEADER_LEN + payload.length + ES58X_CRC_LEN;
  const buffer = new ArrayBuffer(totalLen);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // SOF
  view.setUint16(0, ES58X_FD_TX_SOF, true);
  // cmd_type
  bytes[2] = cmdType;
  // cmd_id
  bytes[3] = cmdId;
  // channel_idx
  bytes[4] = channelIdx;
  // msg_len (payload length, excluding CRC)
  view.setUint16(5, payload.length, true);
  // payload
  bytes.set(payload, ES58X_FD_URB_CMD_HEADER_LEN);
  // CRC16 over bytes[2..end-2]
  const crcLen = totalLen - ES58X_CRC_CALC_OFFSET - ES58X_CRC_LEN;
  const crcValue = crc16(bytes, ES58X_CRC_CALC_OFFSET, crcLen);
  view.setUint16(totalLen - ES58X_CRC_LEN, crcValue, true);

  return buffer;
}

/**
 * Encode an ES581.4 URB command.
 *
 * Layout: SOF(2 LE) + cmd_type(1) + cmd_id(1) + msg_len(2 LE) + payload + CRC16(2 LE)
 *
 * Note: ES581.4 header has no channel_idx field (channel is in the payload).
 */
export function encodeES581_4UrbCmd(
  cmdType: number,
  cmdId: number,
  payload: Uint8Array,
): ArrayBuffer {
  const totalLen = ES581_4_URB_CMD_HEADER_LEN + payload.length + ES58X_CRC_LEN;
  const buffer = new ArrayBuffer(totalLen);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // SOF
  view.setUint16(0, ES581_4_TX_SOF, true);
  // cmd_type
  bytes[2] = cmdType;
  // cmd_id
  bytes[3] = cmdId;
  // msg_len
  view.setUint16(4, payload.length, true);
  // payload
  bytes.set(payload, ES581_4_URB_CMD_HEADER_LEN);
  // CRC16
  const crcLen = totalLen - ES58X_CRC_CALC_OFFSET - ES58X_CRC_LEN;
  const crcValue = crc16(bytes, ES58X_CRC_CALC_OFFSET, crcLen);
  view.setUint16(totalLen - ES58X_CRC_LEN, crcValue, true);

  return buffer;
}

// ---------------------------------------------------------------------------
// URB Command Decoding (Device → Host)
// ---------------------------------------------------------------------------

/** Parsed URB command header. */
export interface ES58XUrbCmdHeader {
  sof: number;
  cmdType: number;
  cmdId: number;
  channelIdx: number;
  msgLen: number;
  headerLen: number;
}

/**
 * Decode an ES58X FD URB command header from a received buffer.
 * Returns null if the buffer is too short or SOF doesn't match.
 */
export function decodeES58XFDUrbHeader(
  data: Uint8Array,
): ES58XUrbCmdHeader | null {
  if (data.length < ES58X_FD_URB_CMD_HEADER_LEN) return null;

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const sof = view.getUint16(0, true);
  if (sof !== ES58X_FD_RX_SOF) return null;

  return {
    sof,
    cmdType: data[2],
    cmdId: data[3],
    channelIdx: data[4],
    msgLen: view.getUint16(5, true),
    headerLen: ES58X_FD_URB_CMD_HEADER_LEN,
  };
}

/**
 * Decode an ES581.4 URB command header from a received buffer.
 * Returns null if the buffer is too short or SOF doesn't match.
 */
export function decodeES581_4UrbHeader(
  data: Uint8Array,
): ES58XUrbCmdHeader | null {
  if (data.length < ES581_4_URB_CMD_HEADER_LEN) return null;

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const sof = view.getUint16(0, true);
  if (sof !== ES581_4_RX_SOF) return null;

  return {
    sof,
    cmdType: data[2],
    cmdId: data[3],
    channelIdx: 0, // ES581.4 has no channel_idx in header; it's in the payload
    msgLen: view.getUint16(4, true),
    headerLen: ES581_4_URB_CMD_HEADER_LEN,
  };
}

/**
 * Validate the CRC of a received URB command.
 * @returns true if CRC matches, false otherwise.
 */
export function validateUrbCrc(data: Uint8Array, totalLen: number): boolean {
  if (totalLen < ES58X_CRC_CALC_OFFSET + ES58X_CRC_LEN) return false;

  const crcLen = totalLen - ES58X_CRC_CALC_OFFSET - ES58X_CRC_LEN;
  const calculated = crc16(data, ES58X_CRC_CALC_OFFSET, crcLen);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const expected = view.getUint16(totalLen - ES58X_CRC_LEN, true);
  return calculated === expected;
}


// ---------------------------------------------------------------------------
// Frame Parsing — ES58X FD RX CAN Message
// ---------------------------------------------------------------------------

/** CAN FD DLC-to-length lookup (ISO 11898-1:2015). */
const CANFD_DLC_TO_LEN: readonly number[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 16, 20, 24, 32, 48, 64,
];

/**
 * Parse an ES58X FD RX CAN message from raw payload bytes.
 *
 * Layout: timestamp(8 LE) + can_id(4 LE) + flags(1) + dlc/len(1) + data[0..64]
 */
export function parseES58XFDRxCanMsg(
  payload: Uint8Array,
  isFD: boolean,
  channelIdx: number,
): ES58XFrameResult {
  const minLen = 14; // 8 + 4 + 1 + 1
  if (payload.length < minLen) {
    return {
      kind: 'error',
      error: {
        type: 'form_error',
        channel: channelIdx,
        timestamp: performance.now(),
        description: `ES58X FD RX message too short: ${payload.length} bytes`,
      },
    };
  }

  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const timestamp = view.getBigUint64(0, true);
  const canId = view.getUint32(8, true);
  const flags = payload[12];
  const dlcRaw = payload[13];

  const extended = (flags & ES58X_FLAG_EFF) !== 0;
  const id = extended ? (canId & 0x1fffffff) : (canId & 0x7ff);

  if (isFD) {
    const dataLen = dlcRaw <= 64 ? dlcRaw : 0; // FD uses actual byte length
    const data = new Uint8Array(dataLen);
    for (let i = 0; i < dataLen && (14 + i) < payload.length; i++) {
      data[i] = payload[14 + i];
    }

    const frame: CANFDFrame = {
      type: 'canfd',
      timestamp: es58xTimestampToMs(timestamp),
      channel: channelIdx,
      direction: 'rx',
      id,
      extended,
      data,
      dlc: dlcRaw,
      brs: (flags & ES58X_FLAG_FD_BRS) !== 0,
      esi: (flags & ES58X_FLAG_FD_ESI) !== 0,
    };
    return { kind: 'frame', frame };
  }

  // Classic CAN
  const dlc = Math.min(dlcRaw, 8);
  const data = new Uint8Array(dlc);
  for (let i = 0; i < dlc && (14 + i) < payload.length; i++) {
    data[i] = payload[14 + i];
  }

  const frame: CANFrame = {
    type: 'can',
    timestamp: es58xTimestampToMs(timestamp),
    channel: channelIdx,
    direction: 'rx',
    id,
    extended,
    data,
    dlc: dlcRaw,
  };
  return { kind: 'frame', frame };
}

// ---------------------------------------------------------------------------
// Frame Parsing — ES581.4 RX CAN Message
// ---------------------------------------------------------------------------

/**
 * Parse an ES581.4 RX CAN message from raw payload bytes.
 *
 * Layout: timestamp(8 LE) + rx_type(1) + flags(1) + channel_no(1) + dlc(1) + can_id(4 LE) + data[8]
 * Total: 24 bytes.
 */
export function parseES581_4RxCanMsg(
  payload: Uint8Array,
): ES58XFrameResult {
  if (payload.length < 24) {
    return {
      kind: 'error',
      error: {
        type: 'form_error',
        channel: 0,
        timestamp: performance.now(),
        description: `ES581.4 RX message too short: ${payload.length} bytes`,
      },
    };
  }

  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const timestamp = view.getBigUint64(0, true);
  const flags = payload[9];
  const channelNo = payload[10];
  const dlcRaw = payload[11];
  const canId = view.getUint32(12, true);

  const extended = (flags & ES58X_FLAG_EFF) !== 0;
  const id = extended ? (canId & 0x1fffffff) : (canId & 0x7ff);
  const dlc = Math.min(dlcRaw, 8);

  const data = new Uint8Array(dlc);
  for (let i = 0; i < dlc; i++) {
    data[i] = payload[16 + i];
  }

  // ES581.4 channel numbering starts at 1
  const channel = channelNo - 1;

  const frame: CANFrame = {
    type: 'can',
    timestamp: es58xTimestampToMs(timestamp),
    channel: channel >= 0 ? channel : 0,
    direction: 'rx',
    id,
    extended,
    data,
    dlc: dlcRaw,
  };
  return { kind: 'frame', frame };
}

// ---------------------------------------------------------------------------
// Error / Event Decoding
// ---------------------------------------------------------------------------

/**
 * Map an ES58X error code to a BusError type.
 */
export function es58xErrToBusErrorType(
  error: number,
  event: number,
): BusError['type'] {
  if (event & ES58X_EVENT.BUSOFF) return 'bus_off';
  if (event & ES58X_EVENT.CRTL_PASSIVE) return 'error_passive';
  if (event & ES58X_EVENT.CRTL_WARNING) return 'error_warning';
  if (error & ES58X_ERR.PROT_STUFF) return 'stuff_error';
  if (error & ES58X_ERR.PROT_FORM) return 'form_error';
  if (error & ES58X_ERR.ACK) return 'ack_error';
  if (error & ES58X_ERR.PROT_BIT) return 'bit_error';
  if (error & ES58X_ERR.PROT_CRC) return 'crc_error';
  if (error & ES58X_ERR.PROT_BIT1) return 'bit_error';
  if (error & ES58X_ERR.PROT_BIT0) return 'bit_error';
  if (error & ES58X_ERR.PROT_OVERLOAD) return 'form_error';
  return 'error_warning';
}

/**
 * Build a human-readable description for an ES58X error/event.
 */
export function es58xErrDescription(error: number, event: number): string {
  const parts: string[] = [];

  if (event & ES58X_EVENT.BUSOFF) parts.push('Bus off');
  if (event & ES58X_EVENT.CRTL_PASSIVE) parts.push('Error passive');
  if (event & ES58X_EVENT.CRTL_WARNING) parts.push('Error warning');
  if (event & ES58X_EVENT.CRTL_ACTIVE) parts.push('Error active');
  if (event & ES58X_EVENT.SINGLE_WIRE) parts.push('Single wire (lost CAN H/L)');

  if (error & ES58X_ERR.PROT_STUFF) parts.push('Bit stuffing error');
  if (error & ES58X_ERR.PROT_FORM) parts.push('Frame format error');
  if (error & ES58X_ERR.ACK) parts.push('No ACK received');
  if (error & ES58X_ERR.PROT_BIT) parts.push('Single bit error');
  if (error & ES58X_ERR.PROT_CRC) parts.push('CRC error');
  if (error & ES58X_ERR.PROT_BIT1) parts.push('Recessive bit monitoring error');
  if (error & ES58X_ERR.PROT_BIT0) parts.push('Dominant bit monitoring error');
  if (error & ES58X_ERR.PROT_OVERLOAD) parts.push('Bus overload');
  if (error & ES58X_ERR.PROT_UNSPEC) parts.push('Unspecified protocol error');

  return parts.length > 0
    ? parts.join('; ')
    : `Unknown error (0x${error.toString(16)}, event 0x${event.toString(16)})`;
}

// ---------------------------------------------------------------------------
// TX Frame Serialization — ES58X FD
// ---------------------------------------------------------------------------

/**
 * Serialize a CAN/CAN FD frame into an ES58X FD TX message payload.
 *
 * Layout: packet_idx(1) + can_id(4 LE) + flags(1) + dlc/len(1) + data[0..64]
 */
export function serializeES58XFDTxCanMsg(
  frame: CANFrame | CANFDFrame,
  packetIdx: number,
): Uint8Array {
  const isFD = frame.type === 'canfd';
  const dataLen = isFD ? frame.data.length : Math.min(frame.data.length, 8);
  const totalLen = 7 + dataLen;
  const buf = new Uint8Array(totalLen);
  const view = new DataView(buf.buffer);

  buf[0] = packetIdx & 0xff;
  view.setUint32(1, frame.id, true);

  let flags = 0;
  if (frame.extended) flags |= ES58X_FLAG_EFF;
  if (isFD) {
    flags |= ES58X_FLAG_FD_DATA;
    const fdFrame = frame as CANFDFrame;
    if (fdFrame.brs) flags |= ES58X_FLAG_FD_BRS;
    if (fdFrame.esi) flags |= ES58X_FLAG_FD_ESI;
  }
  buf[5] = flags;
  buf[6] = isFD ? dataLen : frame.dlc;
  buf.set(frame.data.subarray(0, dataLen), 7);

  return buf;
}

// ---------------------------------------------------------------------------
// TX Frame Serialization — ES581.4
// ---------------------------------------------------------------------------

/**
 * Serialize a CAN frame into an ES581.4 TX message payload.
 *
 * Layout: can_id(4 LE) + packet_idx(4 LE) + flags(2 LE) + channel_no(1) + dlc(1) + data[8]
 * Total: 20 bytes.
 */
export function serializeES581_4TxCanMsg(
  frame: CANFrame,
  packetIdx: number,
  channelNo: number,
): Uint8Array {
  const buf = new Uint8Array(20);
  const view = new DataView(buf.buffer);

  view.setUint32(0, frame.id, true);
  view.setUint32(4, packetIdx, true);

  let flags = 0;
  if (frame.extended) flags |= ES58X_FLAG_EFF;
  view.setUint16(8, flags, true);

  buf[10] = channelNo;
  buf[11] = frame.dlc;

  const dataLen = Math.min(frame.data.length, 8);
  buf.set(frame.data.subarray(0, dataLen), 12);

  return buf;
}

// ---------------------------------------------------------------------------
// Device Identification Helper
// ---------------------------------------------------------------------------

/**
 * Identify an ES58X device variant from its USB product ID.
 * Returns undefined if the product ID is not recognized.
 */
export function identifyES58XVariant(
  productId: number,
): ES58XVariant | undefined {
  return ES58X_VARIANTS[productId];
}

/**
 * Check if a USB device matches any ES58X product.
 */
export function isES58XDevice(
  vendorId: number,
  productId: number,
): boolean {
  return vendorId === ES58X_VENDOR_ID && productId in ES58X_VARIANTS;
}

// ---------------------------------------------------------------------------
// Firmware Version Parsing (from es58x_devlink.c)
// ---------------------------------------------------------------------------

export interface ES58XSwVersion {
  major: number;
  minor: number;
  revision: number;
}

/**
 * Parse firmware or bootloader version from the USB product info string.
 *
 * The product info string contains versions prefixed by "FW_V" or "BL_V"
 * (or "FW:" / "BL:") in the format "xx.xx.xx" where x is a digit.
 */
export function parseES58XVersion(
  productInfo: string,
  prefix: 'FW' | 'BL',
): ES58XSwVersion | null {
  const pattern = new RegExp(
    `${prefix}[_:]V?(\\d{1,2})\\.(\\d{1,2})\\.(\\d{1,2})`,
  );
  const match = productInfo.match(pattern);
  if (!match) return null;

  return {
    major: parseInt(match[1], 10),
    minor: parseInt(match[2], 10),
    revision: parseInt(match[3], 10),
  };
}
