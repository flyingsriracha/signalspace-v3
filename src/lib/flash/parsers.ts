/**
 * Firmware File Parsers — Intel HEX, S-Record, Binary
 *
 * All parsers export parse() and serialize() for round-trip testing.
 * Uses nrf-intel-hex npm package for Intel HEX format.
 *
 * Validates: Requirements 23.1
 */

import MemoryMap from 'nrf-intel-hex';
import type { FirmwareFile, MemoryBlock } from './types';
import { FlashParseError } from './types';

// ---------------------------------------------------------------------------
// Intel HEX
// ---------------------------------------------------------------------------

/**
 * Parse Intel HEX content into a FirmwareFile.
 * Handles all 6 record types (00–05):
 *   00: Data, 01: EOF, 02: Extended Segment Address,
 *   03: Start Segment Address, 04: Extended Linear Address,
 *   05: Start Linear Address
 *
 * Validates checksums per line, detects missing EOF, and merges
 * overlapping ranges (later records overwrite earlier).
 */
export function parseIntelHex(content: string): FirmwareFile {
  if (!content.trim()) {
    throw new FlashParseError('Intel HEX: empty input');
  }

  // Pre-validate: check for EOF record and validate checksums line-by-line
  const lines = content.split(/\r?\n/);
  let hasEOF = false;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const trimmed = lines[lineIdx].trim();
    if (!trimmed || !trimmed.startsWith(':')) continue;
    const hex = trimmed.slice(1);
    if (hex.length < 10) continue;

    // Validate checksum
    const bytes: number[] = [];
    for (let i = 0; i < hex.length; i += 2) {
      bytes.push(parseInt(hex.slice(i, i + 2), 16));
    }
    const sum = bytes.reduce((acc, b) => acc + b, 0) & 0xff;
    if (sum !== 0) {
      const expected = computeIntelHexChecksum(bytes.slice(0, -1));
      throw new FlashParseError(
        `Invalid checksum: expected 0x${expected.toString(16).toUpperCase().padStart(2, '0')}, ` +
        `got 0x${bytes[bytes.length - 1].toString(16).toUpperCase().padStart(2, '0')}`,
        lineIdx + 1,
      );
    }

    const recordType = parseInt(hex.slice(6, 8), 16);
    if (recordType === 0x01) hasEOF = true;
  }

  if (!hasEOF) {
    throw new FlashParseError('Missing EOF record (type 01)');
  }

  // Use nrf-intel-hex for the main parsing (handles type 00/01/02/04)
  // Falls back to manual merge if nrf-intel-hex throws on overlapping data
  let memMap: MemoryMap;
  try {
    memMap = MemoryMap.fromHex(content);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // nrf-intel-hex throws on overlapping/duplicate data — fall back to manual merge
    if (msg.includes('Overlapping') || msg.includes('overlap') || msg.includes('Duplicated') || msg.includes('duplicated')) {
      memMap = mergeOverlappingHex(lines);
    } else {
      throw new FlashParseError(msg);
    }
  }

  const blocks: MemoryBlock[] = [];
  let totalBytes = 0;

  for (const [address, data] of memMap) {
    blocks.push({ startAddress: address, data: new Uint8Array(data) });
    totalBytes += data.length;
  }

  // Extract entry point from type 05 (Start Linear Address) or type 03 (Start Segment Address)
  const entryPoint = extractEntryPoint(content);

  return {
    format: 'intel_hex',
    blocks,
    ...(entryPoint !== undefined && { entryPoint }),
    totalBytes,
  };
}

/**
 * Extract entry point from Intel HEX records.
 * Type 05 (Start Linear Address): 32-bit EIP
 * Type 03 (Start Segment Address): (CS << 4) + IP
 * Type 05 takes precedence over type 03 if both present.
 */
function extractEntryPoint(content: string): number | undefined {
  const lines = content.split(/\r?\n/);
  let segmentEntry: number | undefined;
  let linearEntry: number | undefined;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith(':')) continue;
    const hex = trimmed.slice(1);
    if (hex.length < 10) continue;

    const recordType = parseInt(hex.slice(6, 8), 16);
    const byteCount = parseInt(hex.slice(0, 2), 16);

    if (recordType === 0x05 && byteCount === 4) {
      // Start Linear Address: 32-bit EIP
      linearEntry = parseInt(hex.slice(8, 16), 16) >>> 0;
    } else if (recordType === 0x03 && byteCount === 4) {
      // Start Segment Address: CS:IP → (CS << 4) + IP
      const cs = parseInt(hex.slice(8, 12), 16);
      const ip = parseInt(hex.slice(12, 16), 16);
      segmentEntry = ((cs << 4) + ip) >>> 0;
    }
  }

  // Type 05 takes precedence
  return linearEntry ?? segmentEntry;
}


/**
 * Serialize a FirmwareFile back to Intel HEX format.
 * Uses nrf-intel-hex MemoryMap for serialization, then appends
 * Start Linear Address record (type 05) if entryPoint is set.
 */
export function serializeIntelHex(firmware: FirmwareFile): string {
  const memMap = new MemoryMap();
  for (const block of firmware.blocks) {
    memMap.set(block.startAddress, block.data);
  }

  let hex = memMap.asHexString();

  if (firmware.entryPoint !== undefined) {
    // Remove existing EOF record, insert type 05, then re-add EOF
    hex = hex.replace(/:00000001FF\s*$/i, '').trimEnd();
    hex += '\n' + buildStartLinearAddressRecord(firmware.entryPoint);
    hex += '\n:00000001FF\n';
  }

  return hex;
}

/**
 * Build Intel HEX Start Linear Address record (type 05).
 * :04000005XXXXXXXXCC
 */
function buildStartLinearAddressRecord(address: number): string {
  const bytes = [
    0x04,                       // byte count
    0x00, 0x00,                 // address field (always 0000)
    0x05,                       // record type
    (address >>> 24) & 0xff,
    (address >>> 16) & 0xff,
    (address >>> 8) & 0xff,
    address & 0xff,
  ];
  const checksum = computeIntelHexChecksum(bytes);
  bytes.push(checksum);
  return ':' + bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
}

/**
 * Manual Intel HEX parser with last-write-wins overlap semantics.
 * Used as fallback when nrf-intel-hex rejects overlapping data records.
 */
function mergeOverlappingHex(lines: string[]): MemoryMap {
  const dataMap = new Map<number, number>(); // address → byte value (last write wins)
  let baseAddress = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith(':')) continue;
    const hex = trimmed.slice(1);
    if (hex.length < 10) continue;

    const byteCount = parseInt(hex.slice(0, 2), 16);
    const offset = parseInt(hex.slice(2, 6), 16);
    const recordType = parseInt(hex.slice(6, 8), 16);

    if (recordType === 0x00) {
      // Data record — write bytes at baseAddress + offset
      const addr = baseAddress + offset;
      for (let i = 0; i < byteCount; i++) {
        dataMap.set(addr + i, parseInt(hex.slice(8 + i * 2, 10 + i * 2), 16));
      }
    } else if (recordType === 0x02) {
      // Extended Segment Address
      baseAddress = parseInt(hex.slice(8, 12), 16) << 4;
    } else if (recordType === 0x04) {
      // Extended Linear Address
      baseAddress = parseInt(hex.slice(8, 12), 16) << 16;
    }
  }

  // Convert sparse map to contiguous MemoryMap blocks
  if (dataMap.size === 0) return new MemoryMap();

  const sortedAddrs = [...dataMap.keys()].sort((a, b) => a - b);
  const memMap = new MemoryMap();
  let blockStart = sortedAddrs[0];
  let blockBytes: number[] = [dataMap.get(blockStart)!];

  for (let i = 1; i < sortedAddrs.length; i++) {
    const addr = sortedAddrs[i];
    if (addr === blockStart + blockBytes.length) {
      blockBytes.push(dataMap.get(addr)!);
    } else {
      memMap.set(blockStart, new Uint8Array(blockBytes));
      blockStart = addr;
      blockBytes = [dataMap.get(addr)!];
    }
  }
  memMap.set(blockStart, new Uint8Array(blockBytes));

  return memMap;
}

export function computeIntelHexChecksum(bytes: number[]): number {
  const sum = bytes.reduce((acc, b) => acc + b, 0);
  return ((~sum + 1) & 0xff);
}

// ---------------------------------------------------------------------------
// S-Record (Motorola)
// ---------------------------------------------------------------------------

/**
 * Parse Motorola S-Record content into a FirmwareFile.
 *
 * Record types:
 *   S0 = header, S1 = data (16-bit addr), S2 = data (24-bit addr),
 *   S3 = data (32-bit addr), S5 = 16-bit record count,
 *   S6 = 24-bit record count, S7 = end (32-bit start addr),
 *   S8 = end (24-bit start addr), S9 = end (16-bit start addr)
 */
export function parseSRecord(content: string): FirmwareFile {
  if (!content.trim()) {
    throw new Error('S-Record: empty input');
  }

  const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const blocks: MemoryBlock[] = [];
  let entryPoint: number | undefined;

  // Collect raw address+data pairs, then merge contiguous regions
  const rawSegments: { address: number; data: Uint8Array }[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('S') && !trimmed.startsWith('s')) {
      throw new Error(`S-Record: invalid line "${trimmed}"`);
    }

    const recordType = parseInt(trimmed[1], 10);
    const hex = trimmed.slice(2);
    const byteCount = parseInt(hex.slice(0, 2), 16);
    const recordBytes = hexToBytes(hex.slice(2));

    // Validate checksum
    const allBytes = [byteCount, ...recordBytes];
    const sum = allBytes.reduce((acc, b) => acc + b, 0) & 0xff;
    if (sum !== 0xff) {
      throw new Error(`S-Record: checksum error on line "${trimmed}"`);
    }

    // Data bytes = everything except address bytes and checksum byte
    const dataBytes = recordBytes.slice(0, -1); // remove checksum

    switch (recordType) {
      case 0: // S0 header — skip
        break;
      case 1: { // 16-bit address
        const addr = (dataBytes[0] << 8) | dataBytes[1];
        rawSegments.push({ address: addr, data: new Uint8Array(dataBytes.slice(2)) });
        break;
      }
      case 2: { // 24-bit address
        const addr = (dataBytes[0] << 16) | (dataBytes[1] << 8) | dataBytes[2];
        rawSegments.push({ address: addr, data: new Uint8Array(dataBytes.slice(3)) });
        break;
      }
      case 3: { // 32-bit address
        const addr = ((dataBytes[0] << 24) | (dataBytes[1] << 16) | (dataBytes[2] << 8) | dataBytes[3]) >>> 0;
        rawSegments.push({ address: addr, data: new Uint8Array(dataBytes.slice(4)) });
        break;
      }
      case 5: // 16-bit record count — skip
      case 6: // 24-bit record count — skip
        break;
      case 7: { // End, 32-bit start address
        entryPoint = ((dataBytes[0] << 24) | (dataBytes[1] << 16) | (dataBytes[2] << 8) | dataBytes[3]) >>> 0;
        break;
      }
      case 8: { // End, 24-bit start address
        entryPoint = (dataBytes[0] << 16) | (dataBytes[1] << 8) | dataBytes[2];
        break;
      }
      case 9: { // End, 16-bit start address
        entryPoint = (dataBytes[0] << 8) | dataBytes[1];
        break;
      }
      default:
        throw new Error(`S-Record: unknown record type S${recordType}`);
    }
  }

  // Merge contiguous segments into blocks
  mergeSegments(rawSegments, blocks);

  const totalBytes = blocks.reduce((sum, b) => sum + b.data.length, 0);

  return {
    format: 'srec',
    blocks,
    ...(entryPoint !== undefined && { entryPoint }),
    totalBytes,
  };
}

/**
 * Serialize a FirmwareFile back to S-Record format.
 * Uses S3 records (32-bit addresses) for data, S7 for end/entry point.
 */
export function serializeSRecord(firmware: FirmwareFile): string {
  const lines: string[] = [];

  // S0 header record
  const headerData = new TextEncoder().encode('HDR');
  lines.push(buildSRecord(0, 0, headerData));

  let dataRecordCount = 0;

  for (const block of firmware.blocks) {
    // Split block into 32-byte chunks for S3 records
    const chunkSize = 32;
    for (let offset = 0; offset < block.data.length; offset += chunkSize) {
      const end = Math.min(offset + chunkSize, block.data.length);
      const chunk = block.data.slice(offset, end);
      const address = block.startAddress + offset;
      lines.push(buildSRecord(3, address, chunk));
      dataRecordCount++;
    }
  }

  // S5 record count (if ≤ 0xFFFF)
  if (dataRecordCount <= 0xffff) {
    lines.push(buildSRecord(5, dataRecordCount, new Uint8Array(0)));
  }

  // S7 end record with entry point (or 0)
  const ep = firmware.entryPoint ?? 0;
  lines.push(buildSRecord(7, ep, new Uint8Array(0)));

  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Binary
// ---------------------------------------------------------------------------

/**
 * Wrap raw binary data as a single MemoryBlock FirmwareFile.
 */
export function parseBinaryFile(data: Uint8Array, startAddress: number = 0): FirmwareFile {
  return {
    format: 'binary',
    blocks: [{ startAddress, data: new Uint8Array(data) }],
    totalBytes: data.length,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function hexToBytes(hex: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < hex.length; i += 2) {
    bytes.push(parseInt(hex.slice(i, i + 2), 16));
  }
  return bytes;
}

/**
 * Merge sorted segments into contiguous MemoryBlocks.
 */
function mergeSegments(
  segments: { address: number; data: Uint8Array }[],
  blocks: MemoryBlock[],
): void {
  if (segments.length === 0) return;

  // Sort by address
  segments.sort((a, b) => a.address - b.address);

  let currentAddr = segments[0].address;
  const parts: Uint8Array[] = [segments[0].data];
  let nextExpected = currentAddr + segments[0].data.length;

  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.address === nextExpected) {
      // Contiguous — append
      parts.push(seg.data);
      nextExpected += seg.data.length;
    } else {
      // Gap — flush current block
      blocks.push({ startAddress: currentAddr, data: concatUint8Arrays(parts) });
      currentAddr = seg.address;
      parts.length = 0;
      parts.push(seg.data);
      nextExpected = currentAddr + seg.data.length;
    }
  }

  // Flush last block
  blocks.push({ startAddress: currentAddr, data: concatUint8Arrays(parts) });
}

function concatUint8Arrays(arrays: Uint8Array[]): Uint8Array {
  const totalLength = arrays.reduce((sum, a) => sum + a.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.length;
  }
  return result;
}

/**
 * Build a single S-Record line.
 * @param type Record type (0, 1, 2, 3, 5, 7, 8, 9)
 * @param address Address value
 * @param data Data bytes
 */
function buildSRecord(type: number, address: number, data: Uint8Array): string {
  const addressBytes = srecordAddressBytes(type, address);
  // Byte count = address bytes + data bytes + 1 (checksum)
  const byteCount = addressBytes.length + data.length + 1;
  const allBytes = [byteCount, ...addressBytes, ...data];
  const sum = allBytes.reduce((acc, b) => acc + b, 0);
  const checksum = (~sum) & 0xff;
  allBytes.push(checksum);

  return 'S' + type + allBytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
}

function srecordAddressBytes(type: number, address: number): number[] {
  switch (type) {
    case 0:
    case 1:
    case 5:
    case 9:
      // 16-bit address
      return [(address >> 8) & 0xff, address & 0xff];
    case 2:
    case 8:
    case 6:
      // 24-bit address
      return [(address >> 16) & 0xff, (address >> 8) & 0xff, address & 0xff];
    case 3:
    case 7:
      // 32-bit address
      return [(address >>> 24) & 0xff, (address >> 16) & 0xff, (address >> 8) & 0xff, address & 0xff];
    default:
      return [(address >> 8) & 0xff, address & 0xff];
  }
}
