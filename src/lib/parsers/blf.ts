/**
 * BLF (Binary Logging Format) Parser — Component 21
 *
 * Parses Vector BLF binary log files used by CANoe/CANalyzer.
 * Format reverse-engineered from:
 *   - Technica-Engineering/vector_blf (C++, binlog API v7.1.0)
 *   - Wireshark wiretap/blf.c (C)
 *   - SavvyCAN blfhandler.cpp (C++/Qt)
 *
 * Uses ArrayBuffer/DataView for all binary data handling.
 * Zlib decompression via browser DecompressionStream API,
 * with fallback that skips compressed containers if unavailable.
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** File-level magic: "BLF0" as little-endian uint32 */
const BLF_FILE_SIGNATURE = 0x30464C42;

/** Object-level magic: "LOBJ" as little-endian uint32 */
const BLF_OBJ_SIGNATURE = 0x4A424F4C;

/** BLF file header size (fixed at 144 bytes). */
const BLF_FILE_HEADER_SIZE = 144;

/** Object type codes */
const OBJ_TYPE_CAN_MESSAGE = 0x01;
const OBJ_TYPE_LIN_MESSAGE = 0x06;
const OBJ_TYPE_LOG_CONTAINER = 0x0A;
const OBJ_TYPE_CAN_ERROR_EXT = 0x49;
const OBJ_TYPE_ETHERNET_FRAME = 0x4B;
const OBJ_TYPE_CAN_FD_MESSAGE = 0x56;

/** Compression methods */
const COMPRESSION_NONE = 0;
const COMPRESSION_ZLIB = 2;

/** Base object header: sig(4)+headerSize(2)+headerVersion(2)+objSize(4)+objType(4) */
const OBJ_HEADER_BASE_SIZE = 16;

/** V1 header extension: flags(4)+clientIdx(2)+objVer(2)+timestamp(8) */
const OBJ_HEADER_V1_SIZE = 16;

/** Container header extension: compressionMethod(2)+pad(6)+uncompressedSize(4)+pad(4) */
const CONTAINER_HEADER_SIZE = 16;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface BLFFileHeader {
  signature: 'BLF0';
  headerSize: number;
  apiVersion: string;
  platform: number;
  creationFlags: number;
  measurementStartTime: Date;
  lastObjectTimestamp: Date;
  objectCount: number;
}

export interface BLFLogContainer {
  compressionMethod: 'none' | 'zlib';
  uncompressedSize: number;
  compressedSize: number;
  data: ArrayBuffer;
}

export type BLFObjectType =
  | 'CAN_MESSAGE'
  | 'CAN_FD_MESSAGE'
  | 'CAN_ERROR_EXT'
  | 'LIN_MESSAGE'
  | 'ETHERNET_FRAME'
  | 'UNKNOWN';

interface BLFObjectBase {
  type: BLFObjectType;
  timestamp: number; // nanoseconds since measurement start
}

export interface BLFCANMessage extends BLFObjectBase {
  type: 'CAN_MESSAGE';
  channel: number;
  dlc: number;
  flags: number;
  id: number;
  data: Uint8Array;
}

export interface BLFCANFDMessage extends BLFObjectBase {
  type: 'CAN_FD_MESSAGE';
  channel: number;
  dlc: number;
  validPayloadLength: number;
  txCount: number;
  id: number;
  frameLength: number;
  flags: number;
  brs: number;
  data: Uint8Array;
}

export interface BLFCANErrorExt extends BLFObjectBase {
  type: 'CAN_ERROR_EXT';
  channel: number;
  length: number;
  flags: number;
  id: number;
  data: Uint8Array;
}

export interface BLFLINMessage extends BLFObjectBase {
  type: 'LIN_MESSAGE';
  channel: number;
  id: number;
  dlc: number;
  data: Uint8Array;
  checksum: number;
}

export interface BLFEthernetFrame extends BLFObjectBase {
  type: 'ETHERNET_FRAME';
  channel: number;
  data: Uint8Array;
}

export interface BLFUnknownObject extends BLFObjectBase {
  type: 'UNKNOWN';
  objectTypeCode: number;
  data: Uint8Array;
}

export type BLFLogObject =
  | BLFCANMessage
  | BLFCANFDMessage
  | BLFCANErrorExt
  | BLFLINMessage
  | BLFEthernetFrame
  | BLFUnknownObject;

export interface BLFFile {
  header: BLFFileHeader;
  objects: BLFLogObject[];
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Parse a Windows SYSTEMTIME (16 bytes, LE) into a JS Date.
 *  All-zero SYSTEMTIME is treated as an invalid (NaN) date. */
function parseSystemTime(view: DataView, offset: number): Date {
  const year = view.getUint16(offset, true);
  const month = view.getUint16(offset + 2, true);
  const day = view.getUint16(offset + 6, true);
  const hour = view.getUint16(offset + 8, true);
  const minute = view.getUint16(offset + 10, true);
  const second = view.getUint16(offset + 12, true);
  const ms = view.getUint16(offset + 14, true);
  // All-zero SYSTEMTIME → invalid date (round-trips NaN dates)
  if (year === 0 && month === 0 && day === 0 && hour === 0 && minute === 0 && second === 0 && ms === 0) {
    return new Date(NaN);
  }
  return new Date(year, month - 1, day, hour, minute, second, ms);
}

/** Parse the BLF file header (144 bytes). */
export function parseFileHeader(view: DataView): BLFFileHeader {
  if (view.byteLength < BLF_FILE_HEADER_SIZE) {
    throw new Error(
      `BLF file too small: expected at least ${BLF_FILE_HEADER_SIZE} bytes, got ${view.byteLength}`
    );
  }
  const sig = view.getUint32(0, true);
  if (sig !== BLF_FILE_SIGNATURE) {
    throw new Error(
      `Invalid BLF signature: expected 0x${BLF_FILE_SIGNATURE.toString(16)}, got 0x${sig.toString(16)}`
    );
  }
  const headerSize = view.getUint32(4, true);
  const platform = view.getUint8(8);
  const appVerMajor = view.getUint8(9);
  const appVerMinor = view.getUint8(10);
  const appVerBuild = view.getUint8(11);
  const apiVersion = `${appVerMajor}.${appVerMinor}.${appVerBuild}`;
  const creationFlags = view.getUint32(12, true);
  const objectCount = view.getUint32(40, true);
  const measurementStartTime = parseSystemTime(view, 48);
  const lastObjectTimestamp = parseSystemTime(view, 64);
  return {
    signature: 'BLF0',
    headerSize,
    apiVersion,
    platform,
    creationFlags,
    measurementStartTime,
    lastObjectTimestamp,
    objectCount,
  };
}

/** Parse an object header base (16 bytes). Returns null if invalid. */
function parseObjectHeaderBase(
  view: DataView,
  offset: number
): { headerSize: number; headerVersion: number; objSize: number; objType: number } | null {
  if (offset + OBJ_HEADER_BASE_SIZE > view.byteLength) return null;
  const sig = view.getUint32(offset, true);
  if (sig !== BLF_OBJ_SIGNATURE) return null;
  return {
    headerSize: view.getUint16(offset + 4, true),
    headerVersion: view.getUint16(offset + 6, true),
    objSize: view.getUint32(offset + 8, true),
    objType: view.getUint32(offset + 12, true),
  };
}

/** Read V1 timestamp (8 bytes at base+24). */
function readV1Timestamp(view: DataView, baseOffset: number): number {
  const tsOffset = baseOffset + OBJ_HEADER_BASE_SIZE + 8;
  if (tsOffset + 8 > view.byteLength) return 0;
  const lo = view.getUint32(tsOffset, true);
  const hi = view.getUint32(tsOffset + 4, true);
  return hi * 0x100000000 + lo;
}

/** Align up to next multiple of 4. */
function align4(n: number): number {
  return n % 4 === 0 ? n : n + (4 - (n % 4));
}

// ---------------------------------------------------------------------------
// Object parsers
// ---------------------------------------------------------------------------

function parseCANMessage(view: DataView, off: number, len: number, ts: number): BLFCANMessage {
  const channel = view.getUint16(off, true);
  const dlc = view.getUint8(off + 2);
  const flags = view.getUint8(off + 3);
  const id = view.getUint32(off + 4, true);
  const payloadLen = Math.min(dlc, 8, len - 8);
  const data = new Uint8Array(Math.max(0, payloadLen));
  for (let i = 0; i < data.length; i++) data[i] = view.getUint8(off + 8 + i);
  return { type: 'CAN_MESSAGE', timestamp: ts, channel, dlc, flags, id, data };
}

function parseCANFDMessage(view: DataView, off: number, len: number, ts: number): BLFCANFDMessage {
  const channel = view.getUint16(off, true);
  const dlc = view.getUint8(off + 2);
  const validPayloadLength = view.getUint8(off + 3);
  const txCount = view.getUint32(off + 4, true);
  const id = view.getUint32(off + 8, true);
  const frameLength = view.getUint32(off + 12, true);
  const flags = view.getUint32(off + 16, true);
  const brs = view.getUint32(off + 20, true);
  const payloadLen = Math.min(validPayloadLength, 64, len - 24);
  const data = new Uint8Array(Math.max(0, payloadLen));
  for (let i = 0; i < data.length; i++) data[i] = view.getUint8(off + 24 + i);
  return {
    type: 'CAN_FD_MESSAGE', timestamp: ts, channel, dlc,
    validPayloadLength, txCount, id, frameLength, flags, brs, data,
  };
}

function parseCANErrorExt(view: DataView, off: number, len: number, ts: number): BLFCANErrorExt {
  const channel = view.getUint16(off, true);
  const length = view.getUint16(off + 2, true);
  const flags = view.getUint32(off + 4, true);
  const id = view.getUint32(off + 16, true);
  const payloadLen = Math.min(length, Math.max(0, len - 22));
  const data = new Uint8Array(Math.max(0, payloadLen));
  for (let i = 0; i < data.length; i++) data[i] = view.getUint8(off + 22 + i);
  return { type: 'CAN_ERROR_EXT', timestamp: ts, channel, length, flags, id, data };
}

function parseLINMessage(view: DataView, off: number, _len: number, ts: number): BLFLINMessage {
  const channel = view.getUint16(off, true);
  const id = view.getUint8(off + 2);
  const dlc = view.getUint8(off + 3);
  const payloadLen = Math.min(dlc, 8);
  const data = new Uint8Array(payloadLen);
  for (let i = 0; i < payloadLen; i++) data[i] = view.getUint8(off + 4 + i);
  const checksum = view.getUint8(off + 12);
  return { type: 'LIN_MESSAGE', timestamp: ts, channel, id, dlc, data, checksum };
}

function parseEthernetFrame(view: DataView, off: number, len: number, ts: number): BLFEthernetFrame {
  const channel = view.getUint16(off, true);
  const payloadLen = Math.max(0, len - 2);
  const data = new Uint8Array(payloadLen);
  for (let i = 0; i < payloadLen; i++) data[i] = view.getUint8(off + 2 + i);
  return { type: 'ETHERNET_FRAME', timestamp: ts, channel, data };
}

/** Parse a single log object from data at the given offset. */
function parseLogObject(
  view: DataView, offset: number, objType: number,
  objSize: number, headerSize: number, timestamp: number
): BLFLogObject {
  const dataOffset = offset + headerSize;
  const dataLen = objSize - headerSize;
  switch (objType) {
    case OBJ_TYPE_CAN_MESSAGE:
      return parseCANMessage(view, dataOffset, dataLen, timestamp);
    case OBJ_TYPE_CAN_FD_MESSAGE:
      return parseCANFDMessage(view, dataOffset, dataLen, timestamp);
    case OBJ_TYPE_CAN_ERROR_EXT:
      return parseCANErrorExt(view, dataOffset, dataLen, timestamp);
    case OBJ_TYPE_LIN_MESSAGE:
      return parseLINMessage(view, dataOffset, dataLen, timestamp);
    case OBJ_TYPE_ETHERNET_FRAME:
      return parseEthernetFrame(view, dataOffset, dataLen, timestamp);
    default: {
      console.log(`BLF: skipping unsupported object type 0x${objType.toString(16)}`);
      const payloadLen = Math.max(0, dataLen);
      const data = new Uint8Array(payloadLen);
      for (let i = 0; i < payloadLen; i++) data[i] = view.getUint8(dataOffset + i);
      return { type: 'UNKNOWN', timestamp, objectTypeCode: objType, data };
    }
  }
}

/** Extract log objects from uncompressed container data. */
function extractObjectsFromData(
  buffer: ArrayBuffer, offset: number, length: number
): BLFLogObject[] {
  const objects: BLFLogObject[] = [];
  const end = Math.min(buffer.byteLength, offset + length);
  const view = new DataView(buffer, 0, end);
  let pos = offset;
  const innerHeaderSize = OBJ_HEADER_BASE_SIZE + OBJ_HEADER_V1_SIZE;

  while (pos + innerHeaderSize <= end) {
    const base = parseObjectHeaderBase(view, pos);
    if (!base) { pos += 4; continue; }
    if (base.objSize < OBJ_HEADER_BASE_SIZE || pos + base.objSize > end) break;

    const timestamp = readV1Timestamp(view, pos);
    if (base.objType !== OBJ_TYPE_LOG_CONTAINER) {
      objects.push(
        parseLogObject(view, pos, base.objType, base.objSize, innerHeaderSize, timestamp)
      );
    }
    pos += align4(base.objSize);
  }
  return objects;
}

/** Decompress zlib data via browser DecompressionStream. Returns null if unavailable. */
async function decompressZlib(compressed: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') {
    console.log('BLF: DecompressionStream not available, skipping compressed container');
    return null;
  }
  try {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    const reader = ds.readable.getReader();
    writer.write(compressed as Uint8Array<ArrayBuffer>);
    writer.close();

    const chunks: Uint8Array[] = [];
    let totalLength = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      totalLength += value.byteLength;
    }
    const result = new Uint8Array(totalLength);
    let off = 0;
    for (const chunk of chunks) { result.set(chunk, off); off += chunk.byteLength; }
    return result;
  } catch {
    console.log('BLF: zlib decompression failed, skipping container');
    return null;
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Parse a Vector BLF binary file (synchronous — skips compressed containers).
 * For full support including zlib-compressed LOG_CONTAINERs, use parseBLFAsync.
 */
export function parseBLF(buffer: ArrayBuffer): BLFFile {
  if (!buffer || buffer.byteLength === 0) {
    throw new Error('BLF: empty or null buffer');
  }
  const view = new DataView(buffer);
  const header = parseFileHeader(view);
  const objects: BLFLogObject[] = [];
  let pos = header.headerSize;

  while (pos + OBJ_HEADER_BASE_SIZE < buffer.byteLength) {
    const base = parseObjectHeaderBase(view, pos);
    if (!base) { pos += 4; continue; }
    if (base.objSize < OBJ_HEADER_BASE_SIZE || pos + base.objSize > buffer.byteLength) break;

    if (base.objType === OBJ_TYPE_LOG_CONTAINER) {
      const cOff = pos + OBJ_HEADER_BASE_SIZE;
      const compressionMethod = view.getUint16(cOff, true);
      const containerDataOffset = pos + OBJ_HEADER_BASE_SIZE + CONTAINER_HEADER_SIZE;
      const containerDataLen = base.objSize - OBJ_HEADER_BASE_SIZE - CONTAINER_HEADER_SIZE;

      if (compressionMethod === COMPRESSION_NONE) {
        objects.push(...extractObjectsFromData(buffer, containerDataOffset, containerDataLen));
      } else {
        console.log('BLF: skipping compressed container in sync parse (use parseBLFAsync)');
      }
    } else {
      const timestamp = readV1Timestamp(view, pos);
      const innerHeaderSize = OBJ_HEADER_BASE_SIZE + OBJ_HEADER_V1_SIZE;
      objects.push(parseLogObject(view, pos, base.objType, base.objSize, innerHeaderSize, timestamp));
    }
    pos += align4(base.objSize);
  }
  return { header, objects };
}

/**
 * Parse a Vector BLF binary file with async zlib decompression support.
 * Uses browser DecompressionStream API for compressed LOG_CONTAINERs.
 */
export async function parseBLFAsync(buffer: ArrayBuffer): Promise<BLFFile> {
  if (!buffer || buffer.byteLength === 0) {
    throw new Error('BLF: empty or null buffer');
  }
  const view = new DataView(buffer);
  const header = parseFileHeader(view);
  const objects: BLFLogObject[] = [];
  let pos = header.headerSize;

  while (pos + OBJ_HEADER_BASE_SIZE < buffer.byteLength) {
    const base = parseObjectHeaderBase(view, pos);
    if (!base) { pos += 4; continue; }
    if (base.objSize < OBJ_HEADER_BASE_SIZE || pos + base.objSize > buffer.byteLength) break;

    if (base.objType === OBJ_TYPE_LOG_CONTAINER) {
      const cOff = pos + OBJ_HEADER_BASE_SIZE;
      const compressionMethod = view.getUint16(cOff, true);
      const containerDataOffset = pos + OBJ_HEADER_BASE_SIZE + CONTAINER_HEADER_SIZE;
      const containerDataLen = base.objSize - OBJ_HEADER_BASE_SIZE - CONTAINER_HEADER_SIZE;

      if (compressionMethod === COMPRESSION_NONE) {
        objects.push(...extractObjectsFromData(buffer, containerDataOffset, containerDataLen));
      } else if (compressionMethod === COMPRESSION_ZLIB) {
        const compressed = new Uint8Array(buffer, containerDataOffset, containerDataLen);
        const decompressed = await decompressZlib(compressed);
        if (decompressed) {
          const decompBuf = decompressed.buffer.byteLength === decompressed.length
            ? decompressed.buffer as ArrayBuffer
            : (decompressed.buffer as ArrayBuffer).slice(
                decompressed.byteOffset,
                decompressed.byteOffset + decompressed.byteLength
              );
          objects.push(...extractObjectsFromData(decompBuf, 0, decompressed.byteLength));
        }
      } else {
        console.log(`BLF: unknown compression method ${compressionMethod}, skipping container`);
      }
    } else {
      const timestamp = readV1Timestamp(view, pos);
      const innerHeaderSize = OBJ_HEADER_BASE_SIZE + OBJ_HEADER_V1_SIZE;
      objects.push(parseLogObject(view, pos, base.objType, base.objSize, innerHeaderSize, timestamp));
    }
    pos += align4(base.objSize);
  }
  return { header, objects };
}

// ---------------------------------------------------------------------------
// Serializer helpers
// ---------------------------------------------------------------------------

/** Write a Windows SYSTEMTIME (16 bytes, LE) from a JS Date.
 *  Invalid (NaN) dates are written as all-zeros. */
function writeSystemTime(view: DataView, offset: number, date: Date): void {
  if (Number.isNaN(date.getTime())) {
    for (let i = 0; i < 16; i += 2) view.setUint16(offset + i, 0, true);
    return;
  }
  view.setUint16(offset, date.getFullYear(), true);
  view.setUint16(offset + 2, date.getMonth() + 1, true);  // 1-based month
  view.setUint16(offset + 4, date.getDay(), true);         // dayOfWeek
  view.setUint16(offset + 6, date.getDate(), true);
  view.setUint16(offset + 8, date.getHours(), true);
  view.setUint16(offset + 10, date.getMinutes(), true);
  view.setUint16(offset + 12, date.getSeconds(), true);
  view.setUint16(offset + 14, date.getMilliseconds(), true);
}

/** Compute the payload size for a given BLF log object. */
function objectPayloadSize(obj: BLFLogObject): number {
  switch (obj.type) {
    case 'CAN_MESSAGE':     return 8 + obj.data.length;  // channel(2)+dlc(1)+flags(1)+id(4)+data
    case 'CAN_FD_MESSAGE':  return 24 + obj.data.length; // channel(2)+dlc(1)+vpl(1)+txCount(4)+id(4)+frameLen(4)+flags(4)+brs(4)+data
    case 'CAN_ERROR_EXT':   return 22 + obj.data.length; // channel(2)+length(2)+flags(4)+pad(8)+id(4)+extDataOffset(2)+data
    case 'LIN_MESSAGE':     return 13;                   // channel(2)+id(1)+dlc(1)+data(8)+checksum(1)
    case 'ETHERNET_FRAME':  return 2 + obj.data.length;  // channel(2)+data
    case 'UNKNOWN':         return obj.data.length;
  }
}

/** Get the BLF object type code for a log object. */
function objectTypeCode(obj: BLFLogObject): number {
  switch (obj.type) {
    case 'CAN_MESSAGE':     return OBJ_TYPE_CAN_MESSAGE;
    case 'CAN_FD_MESSAGE':  return OBJ_TYPE_CAN_FD_MESSAGE;
    case 'CAN_ERROR_EXT':   return OBJ_TYPE_CAN_ERROR_EXT;
    case 'LIN_MESSAGE':     return OBJ_TYPE_LIN_MESSAGE;
    case 'ETHERNET_FRAME':  return OBJ_TYPE_ETHERNET_FRAME;
    case 'UNKNOWN':         return obj.objectTypeCode;
  }
}

/** Write the inner object LOBJ header (base + V1) and payload into a DataView. */
function writeInnerObject(view: DataView, off: number, obj: BLFLogObject): number {
  const payloadSize = objectPayloadSize(obj);
  const innerObjSize = OBJ_HEADER_BASE_SIZE + OBJ_HEADER_V1_SIZE + payloadSize;

  // Base header: LOBJ signature
  view.setUint32(off, BLF_OBJ_SIGNATURE, true);
  view.setUint16(off + 4, OBJ_HEADER_BASE_SIZE, true);  // headerSize
  view.setUint16(off + 6, 1, true);                      // headerVersion = 1
  view.setUint32(off + 8, innerObjSize, true);            // objSize
  view.setUint32(off + 12, objectTypeCode(obj), true);    // objType

  // V1 extension: flags(4) + clientIdx(2) + objVer(2) + timestamp(8)
  const v1Off = off + OBJ_HEADER_BASE_SIZE;
  view.setUint32(v1Off, 0, true);      // flags
  view.setUint16(v1Off + 4, 0, true);  // clientIdx
  view.setUint16(v1Off + 6, 0, true);  // objVer
  // timestamp as 64-bit LE
  const ts = obj.timestamp;
  view.setUint32(v1Off + 8, ts & 0xFFFFFFFF, true);
  view.setUint32(v1Off + 12, Math.floor(ts / 0x100000000), true);

  // Payload
  const pOff = off + OBJ_HEADER_BASE_SIZE + OBJ_HEADER_V1_SIZE;
  writeObjectPayload(view, pOff, obj);

  return innerObjSize;
}

/** Write the object-specific payload bytes. */
function writeObjectPayload(view: DataView, off: number, obj: BLFLogObject): void {
  switch (obj.type) {
    case 'CAN_MESSAGE':
      view.setUint16(off, obj.channel, true);
      view.setUint8(off + 2, obj.dlc);
      view.setUint8(off + 3, obj.flags);
      view.setUint32(off + 4, obj.id, true);
      for (let i = 0; i < obj.data.length; i++) view.setUint8(off + 8 + i, obj.data[i]);
      break;

    case 'CAN_FD_MESSAGE':
      view.setUint16(off, obj.channel, true);
      view.setUint8(off + 2, obj.dlc);
      view.setUint8(off + 3, obj.validPayloadLength);
      view.setUint32(off + 4, obj.txCount, true);
      view.setUint32(off + 8, obj.id, true);
      view.setUint32(off + 12, obj.frameLength, true);
      view.setUint32(off + 16, obj.flags, true);
      view.setUint32(off + 20, obj.brs, true);
      for (let i = 0; i < obj.data.length; i++) view.setUint8(off + 24 + i, obj.data[i]);
      break;

    case 'CAN_ERROR_EXT':
      view.setUint16(off, obj.channel, true);
      view.setUint16(off + 2, obj.length, true);
      view.setUint32(off + 4, obj.flags, true);
      // 8 bytes padding (offsets 8-15) — zeroed by default in ArrayBuffer
      view.setUint32(off + 16, obj.id, true);
      // 2 bytes extDataOffset (offsets 20-21) — zero
      for (let i = 0; i < obj.data.length; i++) view.setUint8(off + 22 + i, obj.data[i]);
      break;

    case 'LIN_MESSAGE':
      view.setUint16(off, obj.channel, true);
      view.setUint8(off + 2, obj.id);
      view.setUint8(off + 3, obj.dlc);
      for (let i = 0; i < Math.min(obj.data.length, 8); i++) view.setUint8(off + 4 + i, obj.data[i]);
      view.setUint8(off + 12, obj.checksum);
      break;

    case 'ETHERNET_FRAME':
      view.setUint16(off, obj.channel, true);
      for (let i = 0; i < obj.data.length; i++) view.setUint8(off + 2 + i, obj.data[i]);
      break;

    case 'UNKNOWN':
      for (let i = 0; i < obj.data.length; i++) view.setUint8(off + i, obj.data[i]);
      break;
  }
}

// ---------------------------------------------------------------------------
// Public serializer
// ---------------------------------------------------------------------------

/**
 * Serialize a BLFFile to a valid BLF binary ArrayBuffer.
 * Each object is wrapped in an uncompressed LOG_CONTAINER (compressionMethod=0).
 * Containers are 4-byte aligned.
 */
export function serializeBLF(file: BLFFile): ArrayBuffer {
  // First pass: compute total buffer size
  let totalSize = BLF_FILE_HEADER_SIZE;
  for (const obj of file.objects) {
    const payloadSize = objectPayloadSize(obj);
    const innerObjSize = OBJ_HEADER_BASE_SIZE + OBJ_HEADER_V1_SIZE + payloadSize;
    const containerObjSize = OBJ_HEADER_BASE_SIZE + CONTAINER_HEADER_SIZE + innerObjSize;
    totalSize += align4(containerObjSize);
  }

  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);

  // --- Write file header (144 bytes) ---
  const hdr = file.header;
  view.setUint32(0, BLF_FILE_SIGNATURE, true);
  view.setUint32(4, hdr.headerSize, true);

  // apiVersion → platform(1) + major(1) + minor(1) + build(1)
  view.setUint8(8, hdr.platform);
  const verParts = hdr.apiVersion.split('.').map(Number);
  view.setUint8(9, verParts[0] ?? 0);
  view.setUint8(10, verParts[1] ?? 0);
  view.setUint8(11, verParts[2] ?? 0);

  view.setUint32(12, hdr.creationFlags, true);

  // objectCount at offset 40
  view.setUint32(40, hdr.objectCount, true);

  // measurementStartTime at offset 48 (SYSTEMTIME, 16 bytes)
  writeSystemTime(view, 48, hdr.measurementStartTime);

  // lastObjectTimestamp at offset 64 (SYSTEMTIME, 16 bytes)
  writeSystemTime(view, 64, hdr.lastObjectTimestamp);

  // --- Write objects, each wrapped in an uncompressed LOG_CONTAINER ---
  let pos = BLF_FILE_HEADER_SIZE;
  for (const obj of file.objects) {
    const payloadSize = objectPayloadSize(obj);
    const innerObjSize = OBJ_HEADER_BASE_SIZE + OBJ_HEADER_V1_SIZE + payloadSize;
    const containerObjSize = OBJ_HEADER_BASE_SIZE + CONTAINER_HEADER_SIZE + innerObjSize;

    // Container base header
    view.setUint32(pos, BLF_OBJ_SIGNATURE, true);
    view.setUint16(pos + 4, OBJ_HEADER_BASE_SIZE, true);  // headerSize
    view.setUint16(pos + 6, 1, true);                      // headerVersion = 1
    view.setUint32(pos + 8, containerObjSize, true);        // objSize
    view.setUint32(pos + 12, OBJ_TYPE_LOG_CONTAINER, true); // objType = 0x0A

    // Container header extension (16 bytes)
    const cOff = pos + OBJ_HEADER_BASE_SIZE;
    view.setUint16(cOff, COMPRESSION_NONE, true);  // compressionMethod = 0
    // 6 bytes padding — zeroed by default
    view.setUint32(cOff + 8, innerObjSize, true);  // uncompressedSize
    // 4 bytes padding — zeroed by default

    // Inner object
    writeInnerObject(view, pos + OBJ_HEADER_BASE_SIZE + CONTAINER_HEADER_SIZE, obj);

    pos += align4(containerObjSize);
  }

  return buffer;
}
