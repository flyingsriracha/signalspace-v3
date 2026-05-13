/**
 * MDF4 Writer — Component 7
 *
 * Produces valid ASAM MDF4 binary files with proper block structure.
 * Designed to run in a Web Worker for recording sessions.
 *
 * Binary layout:
 *   [ID block 64B] → [HD block] → [FH block] →
 *   [DG → CG → CN... → TX...] per group → [DT blocks]
 *
 * All blocks 8-byte aligned, links are absolute 64-bit offsets, little-endian.
 */

import {
  BLOCK_ID,
  BLOCK_SIZE,
  LINK_COUNT,
  CN_TYPE,
  CN_SYNC_TYPE,
  BUS_TYPE,
  DZ_ZIP_TYPE,
  createDefaultIdentification,
  createDefaultHeader,
  align8,
} from './types';

import type {
  MDF4Header,
  MDF4Identification,
  MDF4Conversion,
  BusType,
  CompressionMode,
} from './types';

import { deflate } from 'pako';

// ---------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------

/** Channel definition used when adding a channel group. */
export interface ChannelDefinition {
  name: string;
  dataType: number;
  byteOffset: number;
  bitOffset: number;
  bitCount: number;
  unit: string;
  channelType?: number;
  syncType?: number;
  conversion?: MDF4Conversion;
}

/** Internal channel group state tracking records and channel metadata. */
interface ChannelGroupState {
  name: string;
  channels: ChannelDefinition[];
  recordSize: number;
  records: Uint8Array[];
  busType: BusType;
}


// ---------------------------------------------------------------------------
// Binary writing helpers
// ---------------------------------------------------------------------------

/** Write a fixed-length ASCII string into a DataView, zero-padded. */
function writeString(view: DataView, offset: number, str: string, len: number): void {
  for (let i = 0; i < len; i++) {
    view.setUint8(offset + i, i < str.length ? str.charCodeAt(i) : 0);
  }
}

/** Write the common block header: id(4) + reserved(4) + blockLen(u64) + linkCount(u64). */
function writeBlockHeader(
  view: DataView,
  offset: number,
  id: string,
  blockLen: number,
  linkCount: number,
): void {
  for (let i = 0; i < 4; i++) {
    view.setUint8(offset + i, id.charCodeAt(i));
  }
  view.setUint32(offset + 4, 0, true);
  view.setBigUint64(offset + 8, BigInt(blockLen), true);
  view.setBigUint64(offset + 16, BigInt(linkCount), true);
}

/** Write a 64-bit link (absolute offset) at the given position. */
function writeLink(view: DataView, offset: number, target: number): void {
  view.setBigUint64(offset, BigInt(target), true);
}

/** Encode a string as a TX block and return its bytes. */
function buildTXBlock(text: string): Uint8Array {
  const encoder = new TextEncoder();
  const encoded = encoder.encode(text);
  const dataLen = encoded.length + 1; // +1 for null terminator
  const blockLen = align8(BLOCK_SIZE.COMMON_HEADER + dataLen);
  const buf = new Uint8Array(blockLen);
  const dv = new DataView(buf.buffer);
  writeBlockHeader(dv, 0, BLOCK_ID.TX, blockLen, 0);
  buf.set(encoded, BLOCK_SIZE.COMMON_HEADER);
  return buf;
}

/**
 * Build a CC (Channel Conversion) block for the given MDF4Conversion.
 * Returns null for identity (cc_type=0) since no CC block is needed.
 *
 * CC block layout:
 *   common_header(24) + links(N*8) + cc_type(1) + cc_precision(1) +
 *   cc_flags(2) + cc_ref_count(2) + cc_val_count(2) +
 *   cc_phy_range_min(8) + cc_phy_range_max(8) + cc_val(valCount*8)
 */
function buildCCBlock(conv: MDF4Conversion): Uint8Array | null {
  if (conv.ccType === 0) return null; // Identity needs no CC block

  let valCount = 0;
  const linkCount = 4; // name, unit, comment, inverse — no extra refs for numeric types

  switch (conv.ccType) {
    case 1: valCount = 2; break;  // offset, factor
    case 2: valCount = 6; break;  // p1–p6
    case 4: case 5: valCount = conv.keys.length + conv.values.length; break;
    case 6: valCount = conv.lowerKeys.length + conv.upperKeys.length + conv.values.length + 1; break;
    default: valCount = 0; break;
  }

  const dataSize = 8 + valCount * 8; // 8 bytes fixed (type+precision+flags+refCount+valCount) + 16 bytes phy range + vals
  const blockLen = align8(BLOCK_SIZE.COMMON_HEADER + linkCount * 8 + 16 + dataSize);
  const buf = new Uint8Array(blockLen);
  const dv = new DataView(buf.buffer);

  writeBlockHeader(dv, 0, BLOCK_ID.CC, blockLen, linkCount);

  // Links (all zero — no name/unit/comment/inverse TX blocks for now)
  const linksBase = BLOCK_SIZE.COMMON_HEADER;
  for (let i = 0; i < linkCount; i++) {
    writeLink(dv, linksBase + i * 8, 0);
  }

  const dataBase = linksBase + linkCount * 8;
  dv.setUint8(dataBase, conv.ccType);       // cc_type
  dv.setUint8(dataBase + 1, 0);             // cc_precision
  dv.setUint16(dataBase + 2, 0, true);      // cc_flags
  dv.setUint16(dataBase + 4, 0, true);      // cc_ref_count
  dv.setUint16(dataBase + 6, valCount, true); // cc_val_count
  dv.setFloat64(dataBase + 8, 0, true);     // cc_phy_range_min
  dv.setFloat64(dataBase + 16, 0, true);    // cc_phy_range_max

  const valBase = dataBase + 24;

  switch (conv.ccType) {
    case 1:
      dv.setFloat64(valBase, conv.offset, true);
      dv.setFloat64(valBase + 8, conv.factor, true);
      break;
    case 2:
      dv.setFloat64(valBase, conv.p1, true);
      dv.setFloat64(valBase + 8, conv.p2, true);
      dv.setFloat64(valBase + 16, conv.p3, true);
      dv.setFloat64(valBase + 24, conv.p4, true);
      dv.setFloat64(valBase + 32, conv.p5, true);
      dv.setFloat64(valBase + 40, conv.p6, true);
      break;
    case 4: case 5:
      for (let i = 0; i < conv.keys.length; i++) {
        dv.setFloat64(valBase + i * 8, conv.keys[i], true);
      }
      for (let i = 0; i < conv.values.length; i++) {
        dv.setFloat64(valBase + (conv.keys.length + i) * 8, conv.values[i], true);
      }
      break;
    case 6:
      // Interleaved: [default, lower0, upper0, val0, lower1, upper1, val1, ...]
      dv.setFloat64(valBase, conv.defaultValue, true);
      for (let i = 0; i < conv.lowerKeys.length; i++) {
        dv.setFloat64(valBase + 8 + i * 24, conv.lowerKeys[i], true);
        dv.setFloat64(valBase + 16 + i * 24, conv.upperKeys[i], true);
        dv.setFloat64(valBase + 24 + i * 24, conv.values[i], true);
      }
      break;
  }

  return buf;
}

/**
 * Transpose a flat data buffer from row-major to column-major order.
 * This groups same-offset bytes across records together, improving
 * deflate compression ratio for structured data.
 *
 * Matches asammdf's transposition: reshape(rows, cols).T.ravel()
 * where rows = number of records, cols = record size (param).
 */
export function transposeData(data: Uint8Array, rows: number, cols: number): Uint8Array {
  const fullSize = rows * cols;
  const result = new Uint8Array(data.byteLength);

  // Transpose the full rows×cols portion
  let dst = 0;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      result[dst++] = data[r * cols + c];
    }
  }

  // Copy any trailing bytes that don't fit the matrix (shouldn't happen with aligned records)
  if (fullSize < data.byteLength) {
    result.set(data.subarray(fullSize), fullSize);
  }

  return result;
}

/**
 * Un-transpose a column-major buffer back to row-major order.
 * Inverse of transposeData: reshape(cols, rows).T.ravel()
 */
export function untransposeData(data: Uint8Array, rows: number, cols: number): Uint8Array<ArrayBuffer> {
  const fullSize = rows * cols;
  const result = new Uint8Array(data.byteLength);

  let src = 0;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      result[r * cols + c] = data[src++];
    }
  }

  if (fullSize < data.byteLength) {
    result.set(data.subarray(fullSize), fullSize);
  }

  return result;
}


// ---------------------------------------------------------------------------
// MDF4Writer
// ---------------------------------------------------------------------------

/**
 * MDF4Writer accumulates channel groups and records in memory,
 * then produces the complete MDF4 binary ArrayBuffer on `finalize()`.
 */
export class MDF4Writer {
  private identification: MDF4Identification | null = null;
  private header: MDF4Header | null = null;
  private groups: ChannelGroupState[] = [];
  private finalized = false;
  private compression: CompressionMode = 'none';

  /**
   * Initialize a new MDF4 file structure.
   * Optionally accepts header overrides and compression mode.
   */
  create(headerOverrides?: Partial<MDF4Header>, compression: CompressionMode = 'none'): void {
    this.identification = createDefaultIdentification();
    this.header = createDefaultHeader(headerOverrides);
    this.groups = [];
    this.finalized = false;
    this.compression = compression;
  }

  /**
   * Add a channel group with channel definitions.
   * Returns the group index for use with `writeFrame()`.
   */
  addChannelGroup(
    name: string,
    channels: ChannelDefinition[],
    busType: BusType = BUS_TYPE.NONE,
  ): number {
    if (!this.identification) {
      throw new Error('MDF4Writer: call create() before addChannelGroup()');
    }
    if (this.finalized) {
      throw new Error('MDF4Writer: cannot add groups after finalize()');
    }

    let maxEnd = 0;
    for (const ch of channels) {
      const end = ch.byteOffset + Math.ceil((ch.bitOffset + ch.bitCount) / 8);
      if (end > maxEnd) maxEnd = end;
    }
    const recordSize = align8(maxEnd);

    this.groups.push({ name, channels, recordSize, records: [], busType });
    return this.groups.length - 1;
  }

  /**
   * Write a single data record to a channel group.
   * The record must be exactly `recordSize` bytes.
   */
  writeFrame(groupIndex: number, record: Uint8Array): void {
    if (!this.identification) {
      throw new Error('MDF4Writer: call create() before writeFrame()');
    }
    if (this.finalized) {
      throw new Error('MDF4Writer: cannot write after finalize()');
    }
    if (groupIndex < 0 || groupIndex >= this.groups.length) {
      throw new RangeError(`MDF4Writer: invalid group index ${groupIndex}`);
    }

    const group = this.groups[groupIndex];
    if (record.byteLength !== group.recordSize) {
      throw new RangeError(
        `MDF4Writer: record size ${record.byteLength} does not match expected ${group.recordSize}`,
      );
    }

    group.records.push(new Uint8Array(record));
  }

  /**
   * Finalize the file and return the complete MDF4 binary as an ArrayBuffer.
   */
  finalize(): ArrayBuffer {
    if (!this.identification || !this.header) {
      throw new Error('MDF4Writer: call create() before finalize()');
    }
    if (this.finalized) {
      throw new Error('MDF4Writer: already finalized');
    }
    this.finalized = true;

    if (this.compression === 'none') {
      return this.finalizeUncompressed();
    }
    return this.finalizeCompressed();
  }

  /** Finalize with no compression — original DT block path. */
  private finalizeUncompressed(): ArrayBuffer {
    const plan = this.buildLayoutPlan(false);
    const buffer = new ArrayBuffer(plan.totalSize);
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);

    this.writeIDBlock(view);
    this.writeHDBlock(view, plan);
    this.writeFHBlock(view, plan);

    for (let gi = 0; gi < this.groups.length; gi++) {
      this.writeDGBlock(view, plan, gi);
      this.writeCGBlock(view, plan, gi);
      this.writeSIBlock(view, plan, gi);
      this.writeCNBlocks(view, plan, gi);
      this.writeTXBlocks(bytes, plan, gi);
      this.writeCCBlocks(bytes, plan, gi);
      this.writeDTBlock(view, bytes, plan, gi);
    }

    return buffer;
  }

  /** Finalize with DZ compression — two-pass: metadata then compressed data. */
  private finalizeCompressed(): ArrayBuffer {
    // Pass 1: plan metadata layout without data blocks
    const plan = this.buildLayoutPlan(true);
    const metaSize = plan.totalSize; // size of everything except data blocks

    // Pass 2: compress each group's data; fall back to DT when incompressible
    const dataBlocks: Uint8Array[] = [];
    const dataOffsets: number[] = [];
    let dataOffset = metaSize;

    for (let gi = 0; gi < this.groups.length; gi++) {
      const dzBytes = this.buildDZBlock(gi);
      if (dzBytes !== null) {
        // Compression helped — use DZ block
        dataOffsets.push(dataOffset);
        dataBlocks.push(dzBytes);
        dataOffset += dzBytes.byteLength;
      } else {
        // Incompressible fallback — build a DT block instead
        const group = this.groups[gi];
        const rawDataLen = group.recordSize * group.records.length;
        const dtBlockLen = align8(BLOCK_SIZE.COMMON_HEADER + rawDataLen);
        const dtBuf = new Uint8Array(dtBlockLen);
        const dtView = new DataView(dtBuf.buffer);

        writeBlockHeader(dtView, 0, BLOCK_ID.DT, dtBlockLen, 0);

        let writePos = BLOCK_SIZE.COMMON_HEADER;
        for (const record of group.records) {
          dtBuf.set(record, writePos);
          writePos += group.recordSize;
        }

        dataOffsets.push(dataOffset);
        dataBlocks.push(dtBuf);
        dataOffset += dtBuf.byteLength;
      }
    }

    // Allocate final buffer
    const totalSize = dataOffset;
    const buffer = new ArrayBuffer(totalSize);
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);

    // Write metadata blocks
    this.writeIDBlock(view);
    this.writeHDBlock(view, plan);
    this.writeFHBlock(view, plan);

    for (let gi = 0; gi < this.groups.length; gi++) {
      // Patch DG data link to point to data block (DZ or DT)
      plan.groupPlans[gi].dtOffset = dataOffsets[gi];
      this.writeDGBlock(view, plan, gi);
      this.writeCGBlock(view, plan, gi);
      this.writeSIBlock(view, plan, gi);
      this.writeCNBlocks(view, plan, gi);
      this.writeTXBlocks(bytes, plan, gi);
      this.writeCCBlocks(bytes, plan, gi);
    }

    // Write data blocks (DZ or DT)
    for (let gi = 0; gi < dataBlocks.length; gi++) {
      bytes.set(dataBlocks[gi], dataOffsets[gi]);
    }

    return buffer;
  }

  /**
   * Stub for OPFS crash recovery handle.
   * Requires browser Worker context with navigator.storage.getDirectory().
   */
  getOPFSHandle(): FileSystemFileHandle | null {
    return null;
  }


  // -------------------------------------------------------------------------
  // Layout planning
  // -------------------------------------------------------------------------

  private buildLayoutPlan(skipDataBlocks: boolean): LayoutPlan {
    let offset = 0;

    const idOffset = 0;
    offset += BLOCK_SIZE.IDENTIFICATION; // 64

    const hdOffset = offset;
    offset += BLOCK_SIZE.HEADER; // 104

    const fhOffset = offset;
    offset += BLOCK_SIZE.FILE_HISTORY; // 56

    const groupPlans: GroupPlan[] = [];

    for (const group of this.groups) {
      const gp: GroupPlan = {
        dgOffset: 0, cgOffset: 0,
        cnOffsets: [], txNameOffsets: [], txUnitOffsets: [],
        txCgNameOffset: 0, siOffset: 0, txSiNameOffset: 0, txSiPathOffset: 0,
        ccOffsets: [], ccBlocks: [],
        dtOffset: 0, dtSize: 0,
        txNameBlocks: [], txUnitBlocks: [], txCgNameBlock: new Uint8Array(0),
        txSiNameBlock: new Uint8Array(0), txSiPathBlock: new Uint8Array(0),
      };

      gp.dgOffset = offset;
      offset += BLOCK_SIZE.DATA_GROUP;

      gp.cgOffset = offset;
      offset += BLOCK_SIZE.CHANNEL_GROUP;

      // SI block for channel group source info
      gp.siOffset = offset;
      offset += BLOCK_SIZE.SOURCE_INFORMATION;

      for (let ci = 0; ci < group.channels.length; ci++) {
        gp.cnOffsets.push(offset);
        offset += BLOCK_SIZE.CHANNEL;
      }

      for (const ch of group.channels) {
        const tx = buildTXBlock(ch.name);
        gp.txNameBlocks.push(tx);
        gp.txNameOffsets.push(offset);
        offset += tx.byteLength;
      }

      for (const ch of group.channels) {
        const tx = buildTXBlock(ch.unit);
        gp.txUnitBlocks.push(tx);
        gp.txUnitOffsets.push(offset);
        offset += tx.byteLength;
      }

      gp.txCgNameBlock = buildTXBlock(group.name);
      gp.txCgNameOffset = offset;
      offset += gp.txCgNameBlock.byteLength;

      // SI name and path TX blocks
      const siName = group.busType === BUS_TYPE.CAN ? 'CAN' :
                     group.busType === BUS_TYPE.LIN ? 'LIN' :
                     group.busType === BUS_TYPE.ETHERNET ? 'Ethernet' : group.name;
      gp.txSiNameBlock = buildTXBlock(siName);
      gp.txSiNameOffset = offset;
      offset += gp.txSiNameBlock.byteLength;

      gp.txSiPathBlock = buildTXBlock('');
      gp.txSiPathOffset = offset;
      offset += gp.txSiPathBlock.byteLength;

      // CC blocks for channels with conversions
      for (let ci = 0; ci < group.channels.length; ci++) {
        const ch = group.channels[ci];
        if (ch.conversion && ch.conversion.ccType !== 0) {
          const ccBuf = buildCCBlock(ch.conversion);
          if (ccBuf) {
            gp.ccOffsets.push(offset);
            gp.ccBlocks.push(ccBuf);
            offset += ccBuf.byteLength;
          } else {
            gp.ccOffsets.push(0);
            gp.ccBlocks.push(new Uint8Array(0));
          }
        } else {
          gp.ccOffsets.push(0);
          gp.ccBlocks.push(new Uint8Array(0));
        }
      }

      groupPlans.push(gp);
    }

    // DT blocks placed after all metadata (skipped when using DZ compression)
    if (!skipDataBlocks) {
      for (let gi = 0; gi < this.groups.length; gi++) {
        const group = this.groups[gi];
        const gp = groupPlans[gi];
        const dataLen = group.recordSize * group.records.length;
        const dtBlockLen = align8(BLOCK_SIZE.COMMON_HEADER + dataLen);
        gp.dtOffset = offset;
        gp.dtSize = dtBlockLen;
        offset += dtBlockLen;
      }
    }

    return { totalSize: offset, idOffset, hdOffset, fhOffset, groupPlans };
  }


  // -------------------------------------------------------------------------
  // Block writers
  // -------------------------------------------------------------------------

  private writeIDBlock(view: DataView): void {
    const id = this.identification!;
    writeString(view, 0, id.fileId, 8);
    writeString(view, 8, id.formatId, 8);
    writeString(view, 16, id.programId, 8);
    view.setUint16(28, id.versionNumber, true);
    view.setUint16(60, id.unfinalizedFlags, true);
    view.setUint16(62, id.customUnfinalizedFlags, true);
  }

  private writeHDBlock(view: DataView, plan: LayoutPlan): void {
    const off = plan.hdOffset;
    const hdr = this.header!;

    writeBlockHeader(view, off, BLOCK_ID.HD, BLOCK_SIZE.HEADER, LINK_COUNT.HEADER);

    const linksBase = off + BLOCK_SIZE.COMMON_HEADER;
    const firstDG = plan.groupPlans.length > 0 ? plan.groupPlans[0].dgOffset : 0;
    writeLink(view, linksBase, firstDG);
    writeLink(view, linksBase + 8, plan.fhOffset);
    writeLink(view, linksBase + 16, 0);
    writeLink(view, linksBase + 24, 0);
    writeLink(view, linksBase + 32, 0);
    writeLink(view, linksBase + 40, 0);

    const dataBase = linksBase + LINK_COUNT.HEADER * 8;
    view.setBigUint64(dataBase, hdr.startTime, true);
    view.setInt16(dataBase + 8, hdr.tzOffset, true);
    view.setInt16(dataBase + 10, hdr.dstOffset, true);
    view.setUint8(dataBase + 12, hdr.timeFlags);
    view.setUint8(dataBase + 13, hdr.timeQuality);
    view.setUint8(dataBase + 14, hdr.flags);
    view.setFloat64(dataBase + 16, hdr.startAngle, true);
    view.setFloat64(dataBase + 24, hdr.startDistance, true);
  }

  private writeFHBlock(view: DataView, plan: LayoutPlan): void {
    const off = plan.fhOffset;

    writeBlockHeader(view, off, BLOCK_ID.FH, BLOCK_SIZE.FILE_HISTORY, LINK_COUNT.FILE_HISTORY);

    const linksBase = off + BLOCK_SIZE.COMMON_HEADER;
    writeLink(view, linksBase, 0);
    writeLink(view, linksBase + 8, 0);

    const dataBase = linksBase + LINK_COUNT.FILE_HISTORY * 8;
    view.setBigUint64(dataBase, this.header!.startTime, true);
    view.setInt16(dataBase + 8, this.header!.tzOffset, true);
    view.setInt16(dataBase + 10, this.header!.dstOffset, true);
    view.setUint8(dataBase + 12, this.header!.timeFlags);
  }

  private writeDGBlock(view: DataView, plan: LayoutPlan, gi: number): void {
    const gp = plan.groupPlans[gi];
    const off = gp.dgOffset;

    writeBlockHeader(view, off, BLOCK_ID.DG, BLOCK_SIZE.DATA_GROUP, LINK_COUNT.DATA_GROUP);

    const linksBase = off + BLOCK_SIZE.COMMON_HEADER;
    const nextDG = gi + 1 < plan.groupPlans.length ? plan.groupPlans[gi + 1].dgOffset : 0;
    writeLink(view, linksBase, nextDG);
    writeLink(view, linksBase + 8, gp.cgOffset);
    writeLink(view, linksBase + 16, gp.dtOffset);
    writeLink(view, linksBase + 24, 0);

    const dataBase = linksBase + LINK_COUNT.DATA_GROUP * 8;
    view.setUint8(dataBase, 0);
  }

  private writeCGBlock(view: DataView, plan: LayoutPlan, gi: number): void {
    const gp = plan.groupPlans[gi];
    const group = this.groups[gi];
    const off = gp.cgOffset;

    writeBlockHeader(view, off, BLOCK_ID.CG, BLOCK_SIZE.CHANNEL_GROUP, LINK_COUNT.CHANNEL_GROUP);

    const linksBase = off + BLOCK_SIZE.COMMON_HEADER;
    writeLink(view, linksBase, 0);
    const firstCN = gp.cnOffsets.length > 0 ? gp.cnOffsets[0] : 0;
    writeLink(view, linksBase + 8, firstCN);
    writeLink(view, linksBase + 16, gp.txCgNameOffset);
    writeLink(view, linksBase + 24, gp.siOffset);  // cg_si_acq_source → SI block
    writeLink(view, linksBase + 32, 0);
    writeLink(view, linksBase + 40, 0);

    const dataBase = linksBase + LINK_COUNT.CHANNEL_GROUP * 8;
    view.setBigUint64(dataBase, 0n, true);
    view.setBigUint64(dataBase + 8, BigInt(group.records.length), true);
    view.setUint16(dataBase + 16, 0, true);
    view.setUint16(dataBase + 18, 0, true);
    view.setUint32(dataBase + 20, 0, true);
    view.setUint32(dataBase + 24, group.recordSize, true);
    view.setUint32(dataBase + 28, 0, true);
  }

  private writeCNBlocks(view: DataView, plan: LayoutPlan, gi: number): void {
    const gp = plan.groupPlans[gi];
    const group = this.groups[gi];

    for (let ci = 0; ci < group.channels.length; ci++) {
      const ch = group.channels[ci];
      const off = gp.cnOffsets[ci];

      writeBlockHeader(view, off, BLOCK_ID.CN, BLOCK_SIZE.CHANNEL, LINK_COUNT.CHANNEL);

      const linksBase = off + BLOCK_SIZE.COMMON_HEADER;
      const nextCN = ci + 1 < gp.cnOffsets.length ? gp.cnOffsets[ci + 1] : 0;
      writeLink(view, linksBase, nextCN);
      writeLink(view, linksBase + 8, 0);
      writeLink(view, linksBase + 16, gp.txNameOffsets[ci]);
      writeLink(view, linksBase + 24, 0);
      const ccOffset = gp.ccOffsets[ci] || 0;
      writeLink(view, linksBase + 32, ccOffset);  // CN link[4] = conversion
      writeLink(view, linksBase + 40, 0);
      writeLink(view, linksBase + 48, gp.txUnitOffsets[ci]);
      writeLink(view, linksBase + 56, 0);

      const dataBase = linksBase + LINK_COUNT.CHANNEL * 8;
      view.setUint8(dataBase, ch.channelType ?? CN_TYPE.FIXED_LENGTH);
      view.setUint8(dataBase + 1, ch.syncType ?? CN_SYNC_TYPE.NONE);
      view.setUint8(dataBase + 2, ch.dataType);
      view.setUint8(dataBase + 3, ch.bitOffset);
      view.setUint32(dataBase + 4, ch.byteOffset, true);
      view.setUint32(dataBase + 8, ch.bitCount, true);
    }
  }

  private writeTXBlocks(bytes: Uint8Array, plan: LayoutPlan, gi: number): void {
    const gp = plan.groupPlans[gi];
    for (let ci = 0; ci < gp.txNameBlocks.length; ci++) {
      bytes.set(gp.txNameBlocks[ci], gp.txNameOffsets[ci]);
    }
    for (let ci = 0; ci < gp.txUnitBlocks.length; ci++) {
      bytes.set(gp.txUnitBlocks[ci], gp.txUnitOffsets[ci]);
    }
    bytes.set(gp.txCgNameBlock, gp.txCgNameOffset);
    bytes.set(gp.txSiNameBlock, gp.txSiNameOffset);
    bytes.set(gp.txSiPathBlock, gp.txSiPathOffset);
  }

  private writeCCBlocks(bytes: Uint8Array, plan: LayoutPlan, gi: number): void {
    const gp = plan.groupPlans[gi];
    for (let ci = 0; ci < gp.ccBlocks.length; ci++) {
      if (gp.ccOffsets[ci] !== 0 && gp.ccBlocks[ci].byteLength > 0) {
        bytes.set(gp.ccBlocks[ci], gp.ccOffsets[ci]);
      }
    }
  }

  private writeSIBlock(view: DataView, plan: LayoutPlan, gi: number): void {
    const gp = plan.groupPlans[gi];
    const group = this.groups[gi];
    const off = gp.siOffset;

    writeBlockHeader(view, off, BLOCK_ID.SI, BLOCK_SIZE.SOURCE_INFORMATION, LINK_COUNT.SOURCE_INFORMATION);

    const linksBase = off + BLOCK_SIZE.COMMON_HEADER;
    writeLink(view, linksBase, gp.txSiNameOffset);      // si_tx_name
    writeLink(view, linksBase + 8, gp.txSiPathOffset);  // si_tx_path
    writeLink(view, linksBase + 16, 0);                  // si_md_comment (none)

    const dataBase = linksBase + LINK_COUNT.SOURCE_INFORMATION * 8;
    // si_type: 2=BUS for CAN/LIN/etc, 0=OTHER otherwise
    const siType = group.busType !== BUS_TYPE.NONE ? 2 : 0;
    view.setUint8(dataBase, siType);
    // si_bus_type
    view.setUint8(dataBase + 1, group.busType);
    // si_flags
    view.setUint8(dataBase + 2, 0);
    // reserved (5 bytes) — already zeroed
  }

  private writeDTBlock(
    view: DataView,
    bytes: Uint8Array,
    plan: LayoutPlan,
    gi: number,
  ): void {
    const gp = plan.groupPlans[gi];
    const group = this.groups[gi];
    const off = gp.dtOffset;

    writeBlockHeader(view, off, BLOCK_ID.DT, gp.dtSize, 0);

    let writePos = off + BLOCK_SIZE.COMMON_HEADER;
    for (const record of group.records) {
      bytes.set(record, writePos);
      writePos += group.recordSize;
    }
  }

  /**
   * Build a complete DZ block as a Uint8Array for the given group.
   * Handles both plain deflate and transposed deflate compression.
   *
   * Returns `null` when compressed data is not smaller than the original,
   * signaling that the caller should fall back to an uncompressed DT block.
   *
   * DZ block binary layout (per asammdf FMT_DZ_COMMON):
   *   common_header(24) + original_type(2) + zip_type(1) + reserved(1) +
   *   param(4) + original_size(8) + zip_size(8) + compressed_data(zip_size)
   */
  private buildDZBlock(gi: number): Uint8Array | null {
    const group = this.groups[gi];

    // Assemble raw data bytes
    const originalSize = group.recordSize * group.records.length;
    const rawData = new Uint8Array(originalSize);
    let pos = 0;
    for (const record of group.records) {
      rawData.set(record, pos);
      pos += group.recordSize;
    }

    const useTranspose = this.compression === 'transposed_deflate';
    const zipType = useTranspose ? DZ_ZIP_TYPE.TRANSPOSED_DEFLATE : DZ_ZIP_TYPE.DEFLATE;
    const param = useTranspose ? group.recordSize : 0;

    // Transpose if needed: reshape (rows=records, cols=recordSize) then transpose
    let dataToCompress: Uint8Array;
    if (useTranspose && group.records.length > 0) {
      dataToCompress = transposeData(rawData, group.records.length, group.recordSize);
    } else {
      dataToCompress = rawData;
    }

    // Compress with deflate
    const compressed = deflate(dataToCompress);

    // Incompressible fallback: if total DZ block >= total DT block, signal DT fallback.
    // DZ header is 48 bytes (vs 24 for DT), so even slightly smaller compressed data
    // can result in a larger overall block.
    const dzBlockLen = align8(BLOCK_SIZE.DZ_COMMON + compressed.byteLength);
    const dtBlockLen = align8(BLOCK_SIZE.COMMON_HEADER + originalSize);
    if (dzBlockLen >= dtBlockLen) {
      return null;
    }

    // Build the DZ block
    const buf = new Uint8Array(dzBlockLen);
    const dv = new DataView(buf.buffer);

    // Common header: id(4) + reserved(4) + blockLen(8) + linkCount(8)
    writeBlockHeader(dv, 0, BLOCK_ID.DZ, dzBlockLen, 0);

    // DZ-specific fields after common header (offset 24)
    // original_type: 2 bytes ASCII — "DT"
    dv.setUint8(24, 0x44); // 'D'
    dv.setUint8(25, 0x54); // 'T'
    // zip_type: 1 byte
    dv.setUint8(26, zipType);
    // reserved1: 1 byte
    dv.setUint8(27, 0);
    // param: 4 bytes (record size for transposed, 0 for plain)
    dv.setUint32(28, param, true);
    // original_size: 8 bytes
    dv.setBigUint64(32, BigInt(originalSize), true);
    // zip_size: 8 bytes
    dv.setBigUint64(40, BigInt(compressed.byteLength), true);

    // Compressed data starts at offset 48 (DZ_COMMON_SIZE)
    buf.set(compressed, BLOCK_SIZE.DZ_COMMON);

    return buf;
  }
}

// ---------------------------------------------------------------------------
// Layout plan types (internal)
// ---------------------------------------------------------------------------

interface GroupPlan {
  dgOffset: number;
  cgOffset: number;
  cnOffsets: number[];
  txNameOffsets: number[];
  txUnitOffsets: number[];
  txCgNameOffset: number;
  siOffset: number;
  txSiNameOffset: number;
  txSiPathOffset: number;
  ccOffsets: number[];
  ccBlocks: Uint8Array[];
  dtOffset: number;
  dtSize: number;
  txNameBlocks: Uint8Array[];
  txUnitBlocks: Uint8Array[];
  txCgNameBlock: Uint8Array;
  txSiNameBlock: Uint8Array;
  txSiPathBlock: Uint8Array;
}

interface LayoutPlan {
  totalSize: number;
  idOffset: number;
  hdOffset: number;
  fhOffset: number;
  groupPlans: GroupPlan[];
}
