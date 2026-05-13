/**
 * Ethernet Protocol Parser — Automotive Ethernet (DoIP + SOME/IP)
 *
 * Parses raw Ethernet frames, decodes DoIP (ISO 13400) headers/payloads,
 * and SOME/IP message headers from captured Ethernet traffic.
 *
 * Uses ArrayBuffer/DataView for all binary data handling.
 * Exports parse() and serialize() for round-trip testing.
 *
 * Requirements: 4.1, 4.2, 4.3, 4.4, 4.5
 */

import type { EthernetFrame } from '@/types/frames';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Minimum Ethernet frame size: 6 dest MAC + 6 src MAC + 2 EtherType = 14 bytes */
const MIN_ETHERNET_HEADER_SIZE = 14;

/** DoIP header size: 1 version + 1 inverse + 2 payload type + 4 payload length = 8 bytes */
const DOIP_HEADER_SIZE = 8;

/** SOME/IP header size: 2 service ID + 2 method ID + 4 length + 2 client ID + 2 session ID + 1 proto ver + 1 iface ver + 1 msg type + 1 return code = 16 bytes */
const SOMEIP_HEADER_SIZE = 16;

// ---------------------------------------------------------------------------
// DoIP Types (ISO 13400)
// ---------------------------------------------------------------------------

export const DoIPPayloadType = {
  VEHICLE_IDENTIFICATION_REQUEST: 0x0001,
  VEHICLE_IDENTIFICATION_REQUEST_EID: 0x0002,
  VEHICLE_IDENTIFICATION_REQUEST_VIN: 0x0003,
  VEHICLE_IDENTIFICATION_RESPONSE: 0x0004,
  ROUTING_ACTIVATION_REQUEST: 0x0005,
  ROUTING_ACTIVATION_RESPONSE: 0x0006,
  ALIVE_CHECK_REQUEST: 0x0007,
  ALIVE_CHECK_RESPONSE: 0x0008,
  DIAGNOSTIC_MESSAGE: 0x8001,
  DIAGNOSTIC_MESSAGE_POSITIVE_ACK: 0x8002,
  DIAGNOSTIC_MESSAGE_NEGATIVE_ACK: 0x8003,
} as const;

export type DoIPPayloadTypeValue = (typeof DoIPPayloadType)[keyof typeof DoIPPayloadType];

const DOIP_PAYLOAD_TYPE_NAMES: ReadonlyMap<number, string> = new Map([
  [DoIPPayloadType.VEHICLE_IDENTIFICATION_REQUEST, 'Vehicle Identification Request'],
  [DoIPPayloadType.VEHICLE_IDENTIFICATION_REQUEST_EID, 'Vehicle Identification Request (EID)'],
  [DoIPPayloadType.VEHICLE_IDENTIFICATION_REQUEST_VIN, 'Vehicle Identification Request (VIN)'],
  [DoIPPayloadType.VEHICLE_IDENTIFICATION_RESPONSE, 'Vehicle Identification Response'],
  [DoIPPayloadType.ROUTING_ACTIVATION_REQUEST, 'Routing Activation Request'],
  [DoIPPayloadType.ROUTING_ACTIVATION_RESPONSE, 'Routing Activation Response'],
  [DoIPPayloadType.ALIVE_CHECK_REQUEST, 'Alive Check Request'],
  [DoIPPayloadType.ALIVE_CHECK_RESPONSE, 'Alive Check Response'],
  [DoIPPayloadType.DIAGNOSTIC_MESSAGE, 'Diagnostic Message'],
  [DoIPPayloadType.DIAGNOSTIC_MESSAGE_POSITIVE_ACK, 'Diagnostic Message Positive Ack'],
  [DoIPPayloadType.DIAGNOSTIC_MESSAGE_NEGATIVE_ACK, 'Diagnostic Message Negative Ack'],
]);

export interface DoIPHeader {
  protocolVersion: number;
  inverseVersion: number;
  payloadType: number;
  payloadTypeName: string;
  payloadLength: number;
  payload: Uint8Array;
}

// ---------------------------------------------------------------------------
// SOME/IP Types
// ---------------------------------------------------------------------------

export const SOMEIPMessageType = {
  REQUEST: 0x00,
  REQUEST_NO_RETURN: 0x01,
  NOTIFICATION: 0x02,
  RESPONSE: 0x80,
  ERROR: 0x81,
} as const;

export type SOMEIPMessageTypeValue = (typeof SOMEIPMessageType)[keyof typeof SOMEIPMessageType];

const SOMEIP_MESSAGE_TYPE_NAMES: ReadonlyMap<number, string> = new Map([
  [SOMEIPMessageType.REQUEST, 'REQUEST'],
  [SOMEIPMessageType.REQUEST_NO_RETURN, 'REQUEST_NO_RETURN'],
  [SOMEIPMessageType.NOTIFICATION, 'NOTIFICATION'],
  [SOMEIPMessageType.RESPONSE, 'RESPONSE'],
  [SOMEIPMessageType.ERROR, 'ERROR'],
]);

export interface SOMEIPHeader {
  serviceId: number;
  methodId: number;
  length: number;
  clientId: number;
  sessionId: number;
  protocolVersion: number;
  interfaceVersion: number;
  messageType: number;
  messageTypeName: string;
  returnCode: number;
  payload: Uint8Array;
}

// ---------------------------------------------------------------------------
// Parsed Ethernet Frame
// ---------------------------------------------------------------------------

export interface ParsedEthernetHeader {
  destMAC: string;
  srcMAC: string;
  etherType: number;
  payload: Uint8Array;
}

// ---------------------------------------------------------------------------
// Parse Result — Discriminated Union
// ---------------------------------------------------------------------------

export type EthernetParseResult =
  | { kind: 'frame'; frame: EthernetFrame; header: ParsedEthernetHeader }
  | { kind: 'error'; rawBytes: Uint8Array; error: string };

export type DoIPParseResult =
  | { kind: 'header'; header: DoIPHeader }
  | { kind: 'error'; error: string };

export type SOMEIPParseResult =
  | { kind: 'header'; header: SOMEIPHeader }
  | { kind: 'error'; error: string };


// ---------------------------------------------------------------------------
// MAC Address Helpers
// ---------------------------------------------------------------------------

function formatMAC(bytes: Uint8Array, offset: number): string {
  const parts: string[] = [];
  for (let i = 0; i < 6; i++) {
    parts.push(bytes[offset + i].toString(16).padStart(2, '0'));
  }
  return parts.join(':');
}

function parseMAC(mac: string): Uint8Array {
  const parts = mac.split(':');
  if (parts.length !== 6) {
    throw new Error(`Invalid MAC address: ${mac}`);
  }
  const bytes = new Uint8Array(6);
  for (let i = 0; i < 6; i++) {
    const val = parseInt(parts[i], 16);
    if (isNaN(val) || val < 0 || val > 255) {
      throw new Error(`Invalid MAC address byte: ${parts[i]}`);
    }
    bytes[i] = val;
  }
  return bytes;
}

// ---------------------------------------------------------------------------
// Ethernet Frame Parsing
// ---------------------------------------------------------------------------

/**
 * Parse raw Ethernet frame bytes into a structured EthernetFrame.
 *
 * Ethernet II header: 6 bytes dest MAC + 6 bytes src MAC + 2 bytes EtherType + payload
 */
export function parseEthernetFrame(
  buffer: ArrayBuffer,
  channel: number,
  timestamp: number,
): EthernetParseResult {
  const raw = new Uint8Array(buffer);

  if (buffer.byteLength < MIN_ETHERNET_HEADER_SIZE) {
    return {
      kind: 'error',
      rawBytes: raw,
      error: `Frame too short: ${buffer.byteLength} bytes (minimum ${MIN_ETHERNET_HEADER_SIZE})`,
    };
  }

  const view = new DataView(buffer);

  const destMAC = formatMAC(raw, 0);
  const srcMAC = formatMAC(raw, 6);
  const etherType = view.getUint16(12, false); // big-endian

  const payload = raw.slice(MIN_ETHERNET_HEADER_SIZE);

  const frame: EthernetFrame = {
    type: 'ethernet',
    timestamp,
    channel,
    direction: 'rx',
    data: raw,
    etherType,
  };

  const header: ParsedEthernetHeader = {
    destMAC,
    srcMAC,
    etherType,
    payload,
  };

  return { kind: 'frame', frame, header };
}

// ---------------------------------------------------------------------------
// DoIP Header Parsing (ISO 13400)
// ---------------------------------------------------------------------------

/**
 * Decode a DoIP header from an Ethernet payload.
 *
 * DoIP header layout (8 bytes, big-endian):
 *   [0]    Protocol version (0x02 = ISO 13400-2:2012, 0x03 = ISO 13400-2:2019)
 *   [1]    Inverse protocol version (~version)
 *   [2-3]  Payload type (uint16)
 *   [4-7]  Payload length (uint32)
 */
export function parseDoIPHeader(payload: Uint8Array): DoIPParseResult {
  if (payload.length < DOIP_HEADER_SIZE) {
    return {
      kind: 'error',
      error: `DoIP payload too short: ${payload.length} bytes (minimum ${DOIP_HEADER_SIZE})`,
    };
  }

  // Create a copy to ensure we have a properly aligned buffer
  const aligned = new Uint8Array(payload.length);
  aligned.set(payload);
  const view = new DataView(aligned.buffer);

  const protocolVersion = view.getUint8(0);
  const inverseVersion = view.getUint8(1);

  // Validate version/inverse relationship
  if ((protocolVersion ^ 0xff) !== inverseVersion) {
    return {
      kind: 'error',
      error: `DoIP version mismatch: version=0x${protocolVersion.toString(16).padStart(2, '0')}, inverse=0x${inverseVersion.toString(16).padStart(2, '0')} (expected 0x${(protocolVersion ^ 0xff).toString(16).padStart(2, '0')})`,
    };
  }

  const payloadType = view.getUint16(2, false); // big-endian
  const payloadLength = view.getUint32(4, false); // big-endian

  const payloadTypeName = DOIP_PAYLOAD_TYPE_NAMES.get(payloadType)
    ?? `Unknown (0x${payloadType.toString(16).padStart(4, '0')})`;

  // Extract DoIP payload (after the 8-byte header)
  const doipPayload = aligned.slice(DOIP_HEADER_SIZE, DOIP_HEADER_SIZE + payloadLength);

  return {
    kind: 'header',
    header: {
      protocolVersion,
      inverseVersion,
      payloadType,
      payloadTypeName,
      payloadLength,
      payload: doipPayload,
    },
  };
}

// ---------------------------------------------------------------------------
// SOME/IP Header Parsing
// ---------------------------------------------------------------------------

/**
 * Decode a SOME/IP header from an Ethernet payload.
 *
 * SOME/IP header layout (16 bytes, big-endian):
 *   [0-1]   Service ID (uint16)
 *   [2-3]   Method ID (uint16)
 *   [4-7]   Length (uint32) — length of payload + 8 bytes (client ID through return code)
 *   [8-9]   Client ID (uint16)
 *   [10-11]  Session ID (uint16)
 *   [12]    Protocol version (uint8)
 *   [13]    Interface version (uint8)
 *   [14]    Message type (uint8)
 *   [15]    Return code (uint8)
 */
export function parseSOMEIPHeader(payload: Uint8Array): SOMEIPParseResult {
  if (payload.length < SOMEIP_HEADER_SIZE) {
    return {
      kind: 'error',
      error: `SOME/IP payload too short: ${payload.length} bytes (minimum ${SOMEIP_HEADER_SIZE})`,
    };
  }

  // Create a copy to ensure we have a properly aligned buffer
  const aligned = new Uint8Array(payload.length);
  aligned.set(payload);
  const view = new DataView(aligned.buffer);

  const serviceId = view.getUint16(0, false);
  const methodId = view.getUint16(2, false);
  const length = view.getUint32(4, false);
  const clientId = view.getUint16(8, false);
  const sessionId = view.getUint16(10, false);
  const protocolVersion = view.getUint8(12);
  const interfaceVersion = view.getUint8(13);
  const messageType = view.getUint8(14);
  const returnCode = view.getUint8(15);

  const messageTypeName = SOMEIP_MESSAGE_TYPE_NAMES.get(messageType)
    ?? `Unknown (0x${messageType.toString(16).padStart(2, '0')})`;

  // SOME/IP length field includes 8 bytes (client ID through return code) + actual payload
  // So actual payload starts at offset 16 and has length = (length - 8) bytes
  const payloadDataLength = length >= 8 ? length - 8 : 0;
  const someipPayload = aligned.slice(SOMEIP_HEADER_SIZE, SOMEIP_HEADER_SIZE + payloadDataLength);

  return {
    kind: 'header',
    header: {
      serviceId,
      methodId,
      length,
      clientId,
      sessionId,
      protocolVersion,
      interfaceVersion,
      messageType,
      messageTypeName,
      returnCode,
      payload: someipPayload,
    },
  };
}

// ---------------------------------------------------------------------------
// Serialization (for round-trip testing)
// ---------------------------------------------------------------------------

/**
 * Serialize an Ethernet frame header back to raw bytes.
 */
export function serializeEthernetFrame(header: ParsedEthernetHeader): ArrayBuffer {
  const totalLength = MIN_ETHERNET_HEADER_SIZE + header.payload.length;
  const buffer = new ArrayBuffer(totalLength);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // Dest MAC
  const destBytes = parseMAC(header.destMAC);
  bytes.set(destBytes, 0);

  // Src MAC
  const srcBytes = parseMAC(header.srcMAC);
  bytes.set(srcBytes, 6);

  // EtherType (big-endian)
  view.setUint16(12, header.etherType, false);

  // Payload
  bytes.set(header.payload, MIN_ETHERNET_HEADER_SIZE);

  return buffer;
}

/**
 * Serialize a DoIP header + payload back to raw bytes.
 */
export function serializeDoIPHeader(header: DoIPHeader): Uint8Array {
  const totalLength = DOIP_HEADER_SIZE + header.payload.length;
  const buffer = new ArrayBuffer(totalLength);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  view.setUint8(0, header.protocolVersion);
  view.setUint8(1, header.inverseVersion);
  view.setUint16(2, header.payloadType, false);
  view.setUint32(4, header.payloadLength, false);

  bytes.set(header.payload, DOIP_HEADER_SIZE);

  return bytes;
}

/**
 * Serialize a SOME/IP header + payload back to raw bytes.
 */
export function serializeSOMEIPHeader(header: SOMEIPHeader): Uint8Array {
  const totalLength = SOMEIP_HEADER_SIZE + header.payload.length;
  const buffer = new ArrayBuffer(totalLength);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  view.setUint16(0, header.serviceId, false);
  view.setUint16(2, header.methodId, false);
  view.setUint32(4, header.length, false);
  view.setUint16(8, header.clientId, false);
  view.setUint16(10, header.sessionId, false);
  view.setUint8(12, header.protocolVersion);
  view.setUint8(13, header.interfaceVersion);
  view.setUint8(14, header.messageType);
  view.setUint8(15, header.returnCode);

  bytes.set(header.payload, SOMEIP_HEADER_SIZE);

  return bytes;
}
