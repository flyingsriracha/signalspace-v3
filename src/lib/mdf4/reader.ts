/**
 * MDF4 Reader — Component 7
 *
 * Parses ASAM MDF4 binary files produced by MDF4Writer back into
 * the in-memory MDF4File structure. Uses DataView for all binary reads.
 *
 * Binary layout expected:
 *   [ID block 64B] → [HD block] → [FH block chain] →
 *   [DG → CG → CN... → TX...] per group → [DT blocks]
 */

import {
  BLOCK_ID,
  BLOCK_SIZE,
  LINK_COUNT,
  CN_DATA_TYPE,
  DZ_ZIP_TYPE,
  MDF4Error,
  align8,
} from './types';

import type {
  MDF4File,
  MDF4Identification,
  MDF4Header,
  MDF4FileHistory,
  MDF4DataGroup,
  MDF4ChannelGroup,
  MDF4Channel,
  MDF4SourceInfo,
  MDF4Conversion,
  ChannelDataType,
  ChannelType,
  SyncType,
  BusType,
} from './types';

import { MDF4Writer } from './writer';
import type { ChannelDefinition } from './writer';
import { untransposeData } from './writer';

import { inflate } from 'pako';

// ---------------------------------------------------------------------------
// Binary reading helpers
// ---------------------------------------------------------------------------

/** Read a fixed-length ASCII string, stopping at null or end. */
function readString(view: DataView, offset: number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++) {
    const c = view.getUint8(offset + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

/** Read a fixed-length ASCII string preserving trailing spaces (for ID block). */
function readStringRaw(view: DataView, offset: number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++) {
    s += String.fromCharCode(view.getUint8(offset + i));
  }
  return s;
}

/** Read a null-terminated UTF-8 string from a TX block. */
function readTXBlock(view: DataView, txOffset: number): string {
  if (txOffset === 0) return '';
  const id = readString(view, txOffset, 4);
  if (id !== BLOCK_ID.TX.slice(0, 4)) return '';
  const blockLen = Number(view.getBigUint64(txOffset + 8, true));
  const dataStart = txOffset + BLOCK_SIZE.COMMON_HEADER;
  const dataLen = blockLen - BLOCK_SIZE.COMMON_HEADER;
  const bytes = new Uint8Array(view.buffer, view.byteOffset + dataStart, dataLen);
  const decoder = new TextDecoder();
  const decoded = decoder.decode(bytes);
  const nullIdx = decoded.indexOf('\0');
  return nullIdx >= 0 ? decoded.slice(0, nullIdx) : decoded;
}

/** Read a 64-bit link (absolute offset). */
function readLink(view: DataView, offset: number): number {
  return Number(view.getBigUint64(offset, true));
}


// ---------------------------------------------------------------------------
// MDF4Reader
// ---------------------------------------------------------------------------

/**
 * MDF4Reader parses a complete MDF4 binary ArrayBuffer into the
 * in-memory MDF4File structure, and provides methods to extract
 * channel data and timestamps from parsed files.
 */
export class MDF4Reader {
  /** Parse a complete MDF4 binary into the in-memory structure. */
  parse(buffer: ArrayBuffer): MDF4File {
    const view = new DataView(buffer);
    const identification = this.readIDBlock(view);
    const header = this.readHDBlock(view);
    const fileHistory = this.readFileHistoryChain(view);
    const dataGroups = this.readDataGroupChain(view);
    return { identification, header, fileHistory, dataGroups };
  }

  /** Extract channel data by group index and channel name. */
  getChannelData(
    file: MDF4File,
    groupIndex: number,
    channelName: string,
  ): Float64Array | Float32Array | Uint8Array {
    if (groupIndex < 0 || groupIndex >= file.dataGroups.length) {
      throw new RangeError(`Invalid group index ${groupIndex}`);
    }
    const dg = file.dataGroups[groupIndex];
    if (dg.channelGroups.length === 0) {
      throw new Error(`No channel groups in data group ${groupIndex}`);
    }
    const cg = dg.channelGroups[0];
    const channel = cg.channels.find((ch) => ch.name === channelName);
    if (!channel) {
      throw new Error(`Channel "${channelName}" not found in group ${groupIndex}`);
    }
    const cycleCount = Number(cg.cycleCount);
    const dataView = new DataView(dg.data);
    return this.extractChannelValues(dataView, channel, cycleCount, cg.dataBytes);
  }

  /** Extract master channel (timestamp) data. */
  getTimestamps(file: MDF4File, groupIndex: number): Float64Array {
    if (groupIndex < 0 || groupIndex >= file.dataGroups.length) {
      throw new RangeError(`Invalid group index ${groupIndex}`);
    }
    const dg = file.dataGroups[groupIndex];
    if (dg.channelGroups.length === 0) {
      throw new Error(`No channel groups in data group ${groupIndex}`);
    }
    const cg = dg.channelGroups[0];
    const master = cg.channels.find((ch) => ch.channelType === 2);
    if (!master) {
      throw new Error(`No master (timestamp) channel in group ${groupIndex}`);
    }
    const cycleCount = Number(cg.cycleCount);
    const dataView = new DataView(dg.data);
    const result = this.extractChannelValues(dataView, master, cycleCount, cg.dataBytes);
    if (result instanceof Float64Array) return result;
    const f64 = new Float64Array(result.length);
    for (let i = 0; i < result.length; i++) f64[i] = result[i];
    return f64;
  }

  // -----------------------------------------------------------------------
  // Block readers
  // -----------------------------------------------------------------------

  private readIDBlock(view: DataView): MDF4Identification {
    return {
      fileId: readStringRaw(view, 0, 8),
      formatId: readStringRaw(view, 8, 8),
      programId: readStringRaw(view, 16, 8),
      versionNumber: view.getUint16(28, true),
      unfinalizedFlags: view.getUint16(60, true),
      customUnfinalizedFlags: view.getUint16(62, true),
    };
  }

  private readHDBlock(view: DataView): MDF4Header {
    const off = BLOCK_SIZE.IDENTIFICATION; // 64
    const linksBase = off + BLOCK_SIZE.COMMON_HEADER;
    const dataBase = linksBase + LINK_COUNT.HEADER * 8;
    return {
      startTime: view.getBigUint64(dataBase, true),
      tzOffset: view.getInt16(dataBase + 8, true),
      dstOffset: view.getInt16(dataBase + 10, true),
      timeFlags: view.getUint8(dataBase + 12),
      timeQuality: view.getUint8(dataBase + 13),
      flags: view.getUint8(dataBase + 14),
      startAngle: view.getFloat64(dataBase + 16, true),
      startDistance: view.getFloat64(dataBase + 24, true),
      author: '',
      organization: '',
      project: '',
      subject: '',
    };
  }

  private readFileHistoryChain(view: DataView): MDF4FileHistory[] {
    const hdOff = BLOCK_SIZE.IDENTIFICATION;
    const hdLinksBase = hdOff + BLOCK_SIZE.COMMON_HEADER;
    let fhOffset = readLink(view, hdLinksBase + 8); // HD link[1] = firstFH
    const history: MDF4FileHistory[] = [];
    while (fhOffset !== 0) {
      const linksBase = fhOffset + BLOCK_SIZE.COMMON_HEADER;
      const nextFH = readLink(view, linksBase);
      const commentTx = readLink(view, linksBase + 8);
      const dataBase = linksBase + LINK_COUNT.FILE_HISTORY * 8;
      history.push({
        time: view.getBigUint64(dataBase, true),
        tzOffset: view.getInt16(dataBase + 8, true),
        dstOffset: view.getInt16(dataBase + 10, true),
        timeFlags: view.getUint8(dataBase + 12),
        comment: readTXBlock(view, commentTx),
      });
      fhOffset = nextFH;
    }
    return history;
  }

  private readDataGroupChain(view: DataView): MDF4DataGroup[] {
    const hdOff = BLOCK_SIZE.IDENTIFICATION;
    const hdLinksBase = hdOff + BLOCK_SIZE.COMMON_HEADER;
    let dgOffset = readLink(view, hdLinksBase); // HD link[0] = firstDG
    const groups: MDF4DataGroup[] = [];
    while (dgOffset !== 0) {
      groups.push(this.readDGBlock(view, dgOffset));
      const dgLinksBase = dgOffset + BLOCK_SIZE.COMMON_HEADER;
      dgOffset = readLink(view, dgLinksBase); // DG link[0] = nextDG
    }
    return groups;
  }

  private readDGBlock(view: DataView, dgOffset: number): MDF4DataGroup {
    const linksBase = dgOffset + BLOCK_SIZE.COMMON_HEADER;
    const firstCG = readLink(view, linksBase + 8);   // DG link[1]
    const dtOffset = readLink(view, linksBase + 16);  // DG link[2]
    const dataBase = linksBase + LINK_COUNT.DATA_GROUP * 8;
    const recordIdSize = view.getUint8(dataBase);
    const channelGroups = this.readChannelGroupChain(view, firstCG);
    let data = new ArrayBuffer(0);
    if (dtOffset !== 0) {
      data = this.readDataBlock(view, dtOffset);
    }
    return { recordIdSize, channelGroups, data };
  }

  /**
   * Read a data block at the given offset. Handles DT, DZ, DL, and HL block types.
   */
  private readDataBlock(view: DataView, offset: number): ArrayBuffer {
    const blockId = readString(view, offset, 4);

    if (blockId === BLOCK_ID.DZ.slice(0, 4)) {
      return this.readDZBlock(view, offset);
    }

    if (blockId === BLOCK_ID.HL.slice(0, 4)) {
      return this.readHLBlock(view, offset);
    }

    if (blockId === BLOCK_ID.DL.slice(0, 4)) {
      return this.readDLBlock(view, offset);
    }

    // DT block — raw data
    const dtBlockLen = Number(view.getBigUint64(offset + 8, true));
    const dtDataLen = dtBlockLen - BLOCK_SIZE.COMMON_HEADER;
    if (dtDataLen > 0) {
      const dtDataStart = offset + BLOCK_SIZE.COMMON_HEADER;
      return (view.buffer as ArrayBuffer).slice(
        view.byteOffset + dtDataStart,
        view.byteOffset + dtDataStart + dtDataLen,
      );
    }
    return new ArrayBuffer(0);
  }

  /**
   * Read an HL (Header List) block. Unwraps to the first DL block link.
   * HL layout: common_header(24) + hl_dl_first(8) + hl_flags(2) + hl_zip_type(1) + reserved(5)
   */
  private readHLBlock(view: DataView, hlOffset: number): ArrayBuffer {
    const linksBase = hlOffset + BLOCK_SIZE.COMMON_HEADER;
    const firstDL = readLink(view, linksBase);
    if (firstDL === 0) return new ArrayBuffer(0);
    return this.readDLBlock(view, firstDL);
  }

  /**
   * Read a DL (Data List) block chain. Follows linked DL blocks and
   * concatenates all referenced data blocks (DT or DZ).
   *
   * DL layout: common_header(24) + links(N*8) + dl_flags(1) + reserved(3) + dl_count(4)
   * Links: [dl_dl_next, dl_data[0], dl_data[1], ..., dl_data[count-1]]
   */
  private readDLBlock(view: DataView, dlOffset: number): ArrayBuffer {
    const chunks: ArrayBuffer[] = [];
    let offset = dlOffset;

    while (offset !== 0) {
      const linkCount = Number(view.getBigUint64(offset + 16, true));
      const linksBase = offset + BLOCK_SIZE.COMMON_HEADER;
      const nextDL = readLink(view, linksBase); // DL link[0] = next DL

      // Data block links start at link[1]
      for (let i = 1; i < linkCount; i++) {
        const dataBlockOffset = readLink(view, linksBase + i * 8);
        if (dataBlockOffset !== 0) {
          const blockId = readString(view, dataBlockOffset, 4);
          if (blockId === BLOCK_ID.DZ.slice(0, 4)) {
            chunks.push(this.readDZBlock(view, dataBlockOffset));
          } else {
            // DT or other raw data block
            const blockLen = Number(view.getBigUint64(dataBlockOffset + 8, true));
            const dataLen = blockLen - BLOCK_SIZE.COMMON_HEADER;
            if (dataLen > 0) {
              const dataStart = dataBlockOffset + BLOCK_SIZE.COMMON_HEADER;
              chunks.push((view.buffer as ArrayBuffer).slice(
                view.byteOffset + dataStart,
                view.byteOffset + dataStart + dataLen,
              ));
            }
          }
        }
      }

      offset = nextDL;
    }

    // Concatenate all chunks
    if (chunks.length === 0) return new ArrayBuffer(0);
    if (chunks.length === 1) return chunks[0];

    const totalLen = chunks.reduce((sum, c) => sum + c.byteLength, 0);
    const result = new Uint8Array(totalLen);
    let pos = 0;
    for (const chunk of chunks) {
      result.set(new Uint8Array(chunk), pos);
      pos += chunk.byteLength;
    }
    return result.buffer as ArrayBuffer;
  }

  /**
   * Read and decompress a DZ block, returning the original uncompressed data.
   *
   * DZ layout after common header (offset 24):
   *   original_type(2) + zip_type(1) + reserved(1) + param(4) +
   *   original_size(8) + zip_size(8) + compressed_data(zip_size)
   */
  private readDZBlock(view: DataView, dzOffset: number): ArrayBuffer {
    const zipType = view.getUint8(dzOffset + 26);
    const param = view.getUint32(dzOffset + 28, true);
    const originalSize = Number(view.getBigUint64(dzOffset + 32, true));
    const zipSize = Number(view.getBigUint64(dzOffset + 40, true));

    // Reject unsupported compression algorithms (dz_zip_type 2–5)
    const unsupportedAlgorithms: Record<number, string> = {
      2: 'ZStandard',
      3: 'Transposed ZStandard',
      4: 'LZ4',
      5: 'Transposed LZ4',
    };
    if (zipType in unsupportedAlgorithms) {
      throw new MDF4Error(
        `Unsupported compression: ${unsupportedAlgorithms[zipType]} (dz_zip_type=${zipType}). Only deflate (0) and transposed deflate (1) are supported.`,
      );
    }
    if (zipType !== DZ_ZIP_TYPE.DEFLATE && zipType !== DZ_ZIP_TYPE.TRANSPOSED_DEFLATE) {
      throw new MDF4Error(
        `Unknown dz_zip_type=${zipType}. Only deflate (0) and transposed deflate (1) are supported.`,
      );
    }

    // Extract compressed bytes
    const compressedStart = dzOffset + BLOCK_SIZE.DZ_COMMON;
    const compressed = new Uint8Array(
      view.buffer,
      view.byteOffset + compressedStart,
      zipSize,
    );

    // Decompress with error wrapping
    let decompressed: Uint8Array<ArrayBuffer>;
    try {
      decompressed = inflate(compressed) as Uint8Array<ArrayBuffer>;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new MDF4Error(
        `Failed to decompress DZ block at offset 0x${dzOffset.toString(16)}: ${msg}`,
      );
    }

    // Un-transpose if needed (remainder bytes handled by untransposeData)
    if (zipType === DZ_ZIP_TYPE.TRANSPOSED_DEFLATE && param > 0 && originalSize > 0) {
      const cols = param; // record size
      const rows = Math.floor(originalSize / cols);
      decompressed = untransposeData(decompressed, rows, cols);
    }

    return (decompressed.buffer as ArrayBuffer).slice(
      decompressed.byteOffset,
      decompressed.byteOffset + decompressed.byteLength,
    );
  }

  private readChannelGroupChain(view: DataView, cgOffset: number): MDF4ChannelGroup[] {
    const groups: MDF4ChannelGroup[] = [];
    let offset = cgOffset;
    while (offset !== 0) {
      groups.push(this.readCGBlock(view, offset));
      const linksBase = offset + BLOCK_SIZE.COMMON_HEADER;
      offset = readLink(view, linksBase); // CG link[0] = nextCG
    }
    return groups;
  }

  private readCGBlock(view: DataView, cgOffset: number): MDF4ChannelGroup {
    const linksBase = cgOffset + BLOCK_SIZE.COMMON_HEADER;
    const firstCN = readLink(view, linksBase + 8);    // CG link[1]
    const acqNameTx = readLink(view, linksBase + 16); // CG link[2]
    const siOffset = readLink(view, linksBase + 24);  // CG link[3] = si_acq_source
    const dataBase = linksBase + LINK_COUNT.CHANNEL_GROUP * 8;
    const recordId = view.getBigUint64(dataBase, true);
    const cycleCount = view.getBigUint64(dataBase + 8, true);
    const flags = view.getUint16(dataBase + 16, true);
    const dataBytes = view.getUint32(dataBase + 24, true);
    const invalidationBytes = view.getUint32(dataBase + 28, true);
    const name = readTXBlock(view, acqNameTx);
    const channels = this.readChannelChain(view, firstCN);
    const sourceInfo = this.readSIBlock(view, siOffset);
    const cg: MDF4ChannelGroup = { name, recordId, cycleCount, flags, dataBytes, invalidationBytes, channels };
    if (sourceInfo) cg.sourceInfo = sourceInfo;
    return cg;
  }

  private readSIBlock(view: DataView, siOffset: number): MDF4SourceInfo | undefined {
    if (siOffset === 0) return undefined;
    const id = readString(view, siOffset, 4);
    if (id !== BLOCK_ID.SI.slice(0, 4)) return undefined;

    const linksBase = siOffset + BLOCK_SIZE.COMMON_HEADER;
    const nameTx = readLink(view, linksBase);       // SI link[0] = si_tx_name
    const pathTx = readLink(view, linksBase + 8);   // SI link[1] = si_tx_path
    const dataBase = linksBase + LINK_COUNT.SOURCE_INFORMATION * 8;
    const sourceType = view.getUint8(dataBase);
    const busType = view.getUint8(dataBase + 1) as BusType;

    return {
      name: readTXBlock(view, nameTx),
      path: readTXBlock(view, pathTx),
      sourceType,
      busType,
    };
  }

  private readChannelChain(view: DataView, cnOffset: number): MDF4Channel[] {
    const channels: MDF4Channel[] = [];
    let offset = cnOffset;
    while (offset !== 0) {
      channels.push(this.readCNBlock(view, offset));
      const linksBase = offset + BLOCK_SIZE.COMMON_HEADER;
      offset = readLink(view, linksBase); // CN link[0] = nextCN
    }
    return channels;
  }

  private readCNBlock(view: DataView, cnOffset: number): MDF4Channel {
    const linksBase = cnOffset + BLOCK_SIZE.COMMON_HEADER;
    const nameTx = readLink(view, linksBase + 16);  // CN link[2]
    const ccOffset = readLink(view, linksBase + 32); // CN link[4] = conversion
    const unitTx = readLink(view, linksBase + 48);  // CN link[6]
    const dataBase = linksBase + LINK_COUNT.CHANNEL * 8;
    const channel: MDF4Channel = {
      name: readTXBlock(view, nameTx),
      channelType: view.getUint8(dataBase) as ChannelType,
      syncType: view.getUint8(dataBase + 1) as SyncType,
      dataType: view.getUint8(dataBase + 2) as ChannelDataType,
      bitOffset: view.getUint8(dataBase + 3),
      byteOffset: view.getUint32(dataBase + 4, true),
      bitCount: view.getUint32(dataBase + 8, true),
      flags: 0,
      invalidationBitPos: 0,
      precision: 0,
      minRawValue: 0,
      maxRawValue: 0,
      lowerLimit: 0,
      upperLimit: 0,
      lowerExtLimit: 0,
      upperExtLimit: 0,
      unit: readTXBlock(view, unitTx),
    };
    const conversion = this.readCCBlock(view, ccOffset);
    if (conversion) channel.conversion = conversion;
    return channel;
  }

  private readCCBlock(view: DataView, ccOffset: number): MDF4Conversion | undefined {
    if (ccOffset === 0) return undefined;
    const id = readString(view, ccOffset, 4);
    if (id !== BLOCK_ID.CC.slice(0, 4)) return undefined;

    const linkCount = Number(view.getBigUint64(ccOffset + 16, true));
    const dataBase = ccOffset + BLOCK_SIZE.COMMON_HEADER + linkCount * 8;
    const ccType = view.getUint8(dataBase);
    const valCount = view.getUint16(dataBase + 6, true);
    const valBase = dataBase + 24; // after cc_type(1)+precision(1)+flags(2)+refCount(2)+valCount(2)+phyRangeMin(8)+phyRangeMax(8)

    switch (ccType) {
      case 0:
        return { ccType: 0 };
      case 1: {
        const offset = view.getFloat64(valBase, true);
        const factor = view.getFloat64(valBase + 8, true);
        return { ccType: 1, offset, factor };
      }
      case 2: {
        const p1 = view.getFloat64(valBase, true);
        const p2 = view.getFloat64(valBase + 8, true);
        const p3 = view.getFloat64(valBase + 16, true);
        const p4 = view.getFloat64(valBase + 24, true);
        const p5 = view.getFloat64(valBase + 32, true);
        const p6 = view.getFloat64(valBase + 40, true);
        return { ccType: 2, p1, p2, p3, p4, p5, p6 };
      }
      case 4:
      case 5: {
        const n = valCount / 2;
        const keys = new Float64Array(n);
        const values = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          keys[i] = view.getFloat64(valBase + i * 8, true);
        }
        for (let i = 0; i < n; i++) {
          values[i] = view.getFloat64(valBase + (n + i) * 8, true);
        }
        return ccType === 4
          ? { ccType: 4, keys, values }
          : { ccType: 5, keys, values };
      }
      case 6: {
        // Layout: [default, lower0, upper0, val0, lower1, upper1, val1, ...]
        const defaultValue = view.getFloat64(valBase, true);
        const numRanges = Math.floor((valCount - 1) / 3);
        const lowerKeys = new Float64Array(numRanges);
        const upperKeys = new Float64Array(numRanges);
        const values = new Float64Array(numRanges);
        for (let i = 0; i < numRanges; i++) {
          lowerKeys[i] = view.getFloat64(valBase + 8 + i * 24, true);
          upperKeys[i] = view.getFloat64(valBase + 16 + i * 24, true);
          values[i] = view.getFloat64(valBase + 24 + i * 24, true);
        }
        return { ccType: 6, lowerKeys, upperKeys, values, defaultValue };
      }
      default:
        // cc_types 3, 7-11 require text refs (TX block links) — not yet supported in writer
        return { ccType: 0 }; // fall back to identity
    }
  }

  // -----------------------------------------------------------------------
  // Channel data extraction
  // -----------------------------------------------------------------------

  private extractChannelValues(
    dataView: DataView,
    channel: MDF4Channel,
    cycleCount: number,
    recordSize: number,
  ): Float64Array | Float32Array | Uint8Array {
    const { dataType, byteOffset, bitCount } = channel;

    switch (dataType) {
      case CN_DATA_TYPE.FLOAT_LE: {
        if (bitCount === 64) {
          const result = new Float64Array(cycleCount);
          for (let i = 0; i < cycleCount; i++) {
            result[i] = dataView.getFloat64(i * recordSize + byteOffset, true);
          }
          return result;
        }
        if (bitCount === 32) {
          const result = new Float32Array(cycleCount);
          for (let i = 0; i < cycleCount; i++) {
            result[i] = dataView.getFloat32(i * recordSize + byteOffset, true);
          }
          return result;
        }
        throw new Error(`Unsupported FLOAT_LE bitCount: ${bitCount}`);
      }
      case CN_DATA_TYPE.UINT_LE: {
        const result = new Float64Array(cycleCount);
        for (let i = 0; i < cycleCount; i++) {
          const off = i * recordSize + byteOffset;
          if (bitCount === 8) result[i] = dataView.getUint8(off);
          else if (bitCount === 16) result[i] = dataView.getUint16(off, true);
          else if (bitCount === 32) result[i] = dataView.getUint32(off, true);
          else throw new Error(`Unsupported UINT_LE bitCount: ${bitCount}`);
        }
        return result;
      }
      case CN_DATA_TYPE.INT_LE: {
        const result = new Float64Array(cycleCount);
        for (let i = 0; i < cycleCount; i++) {
          const off = i * recordSize + byteOffset;
          if (bitCount === 8) result[i] = dataView.getInt8(off);
          else if (bitCount === 16) result[i] = dataView.getInt16(off, true);
          else if (bitCount === 32) result[i] = dataView.getInt32(off, true);
          else throw new Error(`Unsupported INT_LE bitCount: ${bitCount}`);
        }
        return result;
      }

      case CN_DATA_TYPE.BYTE_ARRAY: {
        const byteLen = Math.ceil(bitCount / 8);
        const result = new Uint8Array(cycleCount * byteLen);
        for (let i = 0; i < cycleCount; i++) {
          const srcOffset = i * recordSize + byteOffset;
          for (let b = 0; b < byteLen; b++) {
            result[i * byteLen + b] = dataView.getUint8(srcOffset + b);
          }
        }
        return result;
      }
      default:
        throw new Error(`Unsupported channel data type: ${dataType}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Convenience functions
// ---------------------------------------------------------------------------

/** Parse an MDF4 binary buffer into the in-memory structure. */
export function parseMDF4(buffer: ArrayBuffer): MDF4File {
  return new MDF4Reader().parse(buffer);
}

/** Serialize an MDF4File back to binary using MDF4Writer. */
export function serializeMDF4(file: MDF4File): ArrayBuffer {
  const writer = new MDF4Writer();
  writer.create({
    startTime: file.header.startTime,
    tzOffset: file.header.tzOffset,
    dstOffset: file.header.dstOffset,
    timeFlags: file.header.timeFlags,
    timeQuality: file.header.timeQuality,
    flags: file.header.flags,
    startAngle: file.header.startAngle,
    startDistance: file.header.startDistance,
    author: file.header.author,
    organization: file.header.organization,
    project: file.header.project,
    subject: file.header.subject,
  });

  for (const dg of file.dataGroups) {
    for (const cg of dg.channelGroups) {
      const channelDefs: ChannelDefinition[] = cg.channels.map((ch) => ({
        name: ch.name,
        dataType: ch.dataType,
        byteOffset: ch.byteOffset,
        bitOffset: ch.bitOffset,
        bitCount: ch.bitCount,
        unit: ch.unit,
        channelType: ch.channelType,
        syncType: ch.syncType,
        conversion: ch.conversion,
      }));

      const gi = writer.addChannelGroup(cg.name, channelDefs);
      const cycleCount = Number(cg.cycleCount);
      const rawData = new Uint8Array(dg.data);
      const alignedSize = align8(cg.dataBytes);

      for (let i = 0; i < cycleCount; i++) {
        const slice = rawData.slice(i * cg.dataBytes, (i + 1) * cg.dataBytes);
        if (slice.byteLength < alignedSize) {
          const padded = new Uint8Array(alignedSize);
          padded.set(slice);
          writer.writeFrame(gi, padded);
        } else {
          writer.writeFrame(gi, slice);
        }
      }
    }
  }

  return writer.finalize();
}
