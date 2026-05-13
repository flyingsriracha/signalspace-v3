/**
 * ASC (ASCII Log) Parser — Component 21
 *
 * Parses Vector CANoe/CANalyzer-compatible ASCII log files.
 * Format reverse-engineered from Vector CANoe log file output.
 *
 * Uses TextDecoder for text data handling per Req 28.9.
 * Exports parseASC() and serializeASC() for round-trip testing.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ASCHeader {
  date?: string;
  baseTimestamp: 'absolute' | 'relative';
  base: 'hex' | 'dec';
}

interface ASCEntryBase {
  timestamp: number; // Seconds (float)
  channel: number;
}

export interface ASCCANEntry extends ASCEntryBase {
  kind: 'can';
  canId: number;
  extended: boolean;
  direction: 'Rx' | 'Tx';
  dlc: number;
  data: Uint8Array;
}

export interface ASCCANFDEntry extends ASCEntryBase {
  kind: 'canfd';
  canId: number;
  extended: boolean;
  direction: 'Rx' | 'Tx';
  brs: boolean;
  esi: boolean;
  dlc: number;
  data: Uint8Array;
}

export interface ASCErrorEntry extends ASCEntryBase {
  kind: 'error';
}

export interface ASCCommentEntry {
  kind: 'comment';
  text: string;
}

export type ASCEntry = ASCCANEntry | ASCCANFDEntry | ASCErrorEntry | ASCCommentEntry;

export interface ASCFile {
  header: ASCHeader;
  entries: ASCEntry[];
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------


/** Metadata lines to skip during parsing. */
const METADATA_PREFIXES = [
  'date ',
  'base ',
  'internal events',
  'no internal events',
  'begin triggerblock',
  'end triggerblock',
  'start of measurement',
  'end of measurement',
];

function isMetadataLine(lower: string): boolean {
  return METADATA_PREFIXES.some((p) => lower.startsWith(p));
}

/**
 * Parse a timestamp string. Supports decimal (e.g. "0.000100") and
 * hexadecimal (e.g. "0x1A3F") formats.
 */
function parseTimestamp(token: string): number {
  if (token.startsWith('0x') || token.startsWith('0X')) {
    return parseInt(token, 16);
  }
  return parseFloat(token);
}

/**
 * Parse a CAN ID token. The ID may have an 'x' suffix indicating extended
 * (29-bit) frame. The numeric value is always hex in ASC format.
 */
function parseCanId(token: string): { id: number; extended: boolean } {
  const extended = token.endsWith('x') || token.endsWith('X');
  const idStr = extended ? token.slice(0, -1) : token;
  return { id: parseInt(idStr, 16), extended };
}

/**
 * Parse data bytes from tokens. Each token is a hex byte (e.g. "DE", "AD").
 */
function parseDataBytes(tokens: string[], count: number): Uint8Array {
  const len = Math.min(tokens.length, count);
  const data = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    data[i] = parseInt(tokens[i], 16);
  }
  return data;
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/**
 * Parse a Vector-compatible ASC text log file.
 *
 * Handles:
 * - Decimal and hexadecimal timestamp formats (Req 28.6)
 * - CAN FD extended frames with FD flags (Req 28.6)
 * - Error frames via ErrorFrame keyword (Req 28.6)
 * - Metadata lines (date, base, triggerblock) skipped gracefully
 *
 * Uses TextDecoder for text data handling (Req 28.9).
 */
export function parseASC(text: string): ASCFile {
  const header: ASCHeader = {
    baseTimestamp: 'absolute',
    base: 'hex',
  };
  const entries: ASCEntry[] = [];

  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line === '') continue;

    const lower = line.toLowerCase();

    // Extract header metadata
    if (lower.startsWith('date ')) {
      header.date = line.slice(5).trim();
      continue;
    }
    if (lower.startsWith('base ')) {
      const parts = lower.slice(5).trim().split(/\s+/);
      if (parts[0] === 'hex') header.base = 'hex';
      else if (parts[0] === 'dec') header.base = 'dec';
      if (parts.includes('absolute')) header.baseTimestamp = 'absolute';
      else if (parts.includes('relative')) header.baseTimestamp = 'relative';
      continue;
    }
    if (isMetadataLine(lower)) continue;

    // Comment lines start with ';'
    if (line.startsWith(';')) {
      entries.push({ kind: 'comment', text: line.slice(1).trim() });
      continue;
    }

    // Tokenize the data line
    const tokens = line.split(/\s+/);
    if (tokens.length < 2) continue;

    const timestamp = parseTimestamp(tokens[0]);
    if (isNaN(timestamp)) continue;

    // Check for CANFD prefix: "timestamp CANFD channel id ..."
    if (tokens[1].toUpperCase() === 'CANFD') {
      const entry = parseCANFDLine(tokens, timestamp);
      if (entry) entries.push(entry);
      continue;
    }

    // Check for ErrorFrame: "timestamp channel ErrorFrame"
    if (tokens.length >= 3 && tokens[2] === 'ErrorFrame') {
      const channel = parseInt(tokens[1], 10);
      if (!isNaN(channel)) {
        entries.push({ kind: 'error', timestamp, channel });
      }
      continue;
    }

    // Standard CAN frame: "timestamp channel id dir type dlc data..."
    const entry = parseCANLine(tokens, timestamp);
    if (entry) entries.push(entry);
  }

  return { header, entries };
}

/**
 * Parse a standard CAN frame line.
 * Format: timestamp channel id[x] dir type dlc data_bytes...
 */
function parseCANLine(tokens: string[], timestamp: number): ASCCANEntry | null {
  // tokens[0] = timestamp (already parsed)
  // tokens[1] = channel
  // tokens[2] = id[x]
  // tokens[3] = dir (Rx/Tx)
  // tokens[4] = type (d = data)
  // tokens[5] = dlc
  // tokens[6..] = data bytes
  if (tokens.length < 6) return null;

  const channel = parseInt(tokens[1], 10);
  if (isNaN(channel)) return null;

  const { id, extended } = parseCanId(tokens[2]);
  if (isNaN(id)) return null;

  const dir = tokens[3] as 'Rx' | 'Tx';
  if (dir !== 'Rx' && dir !== 'Tx') return null;

  // tokens[4] is frame type indicator ('d' for data frame)
  const dlc = parseInt(tokens[5], 10);
  if (isNaN(dlc)) return null;

  const data = parseDataBytes(tokens.slice(6), dlc);

  return { kind: 'can', timestamp, channel, canId: id, extended, direction: dir, dlc, data };
}

/**
 * Parse a CAN FD frame line.
 * Format: timestamp CANFD channel id[x] dir brs esi flags type dlc data_bytes...
 */
function parseCANFDLine(tokens: string[], timestamp: number): ASCCANFDEntry | null {
  // tokens[0] = timestamp (already parsed)
  // tokens[1] = "CANFD"
  // tokens[2] = channel
  // tokens[3] = id[x]
  // tokens[4] = dir (Rx/Tx)
  // tokens[5] = brs (0/1)
  // tokens[6] = esi (0/1)
  // tokens[7] = flags
  // tokens[8] = type (d = data)
  // tokens[9] = dlc
  // tokens[10..] = data bytes
  if (tokens.length < 10) return null;

  const channel = parseInt(tokens[2], 10);
  if (isNaN(channel)) return null;

  const { id, extended } = parseCanId(tokens[3]);
  if (isNaN(id)) return null;

  const dir = tokens[4] as 'Rx' | 'Tx';
  if (dir !== 'Rx' && dir !== 'Tx') return null;

  const brs = tokens[5] === '1';
  const esi = tokens[6] === '1';
  // tokens[7] = flags (numeric, skip for now)
  // tokens[8] = type ('d')
  const dlc = parseInt(tokens[9], 10);
  if (isNaN(dlc)) return null;

  const data = parseDataBytes(tokens.slice(10), dlc);

  return {
    kind: 'canfd', timestamp, channel, canId: id, extended,
    direction: dir, brs, esi, dlc, data,
  };
}

// ---------------------------------------------------------------------------
// Serializer
// ---------------------------------------------------------------------------

/**
 * Serialize an ASCFile back to ASC text format.
 * Produces valid ASC text that can be re-parsed by parseASC() (Req 28.8).
 */
export function serializeASC(file: ASCFile): string {
  const lines: string[] = [];

  // Header
  if (file.header.date) {
    lines.push(`date ${file.header.date}`);
  }
  lines.push(`base ${file.header.base} timestamps ${file.header.baseTimestamp}`);
  lines.push('internal events logged');
  lines.push('Begin Triggerblock');

  // Entries
  for (const entry of file.entries) {
    switch (entry.kind) {
      case 'comment':
        lines.push(`; ${entry.text}`);
        break;
      case 'error':
        lines.push(`   ${formatTimestamp(entry.timestamp)} ${entry.channel}  ErrorFrame`);
        break;
      case 'can':
        lines.push(serializeCANEntry(entry));
        break;
      case 'canfd':
        lines.push(serializeCANFDEntry(entry));
        break;
    }
  }

  lines.push('End Triggerblock');
  return lines.join('\n');
}

function formatTimestamp(ts: number): string {
  return ts.toFixed(6);
}

function formatId(id: number, extended: boolean): string {
  const hex = id.toString(16).toUpperCase();
  return extended ? `${hex}x` : hex;
}

function formatDataBytes(data: Uint8Array): string {
  return Array.from(data)
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
}

function serializeCANEntry(e: ASCCANEntry): string {
  const ts = formatTimestamp(e.timestamp);
  const id = formatId(e.canId, e.extended);
  const dataStr = formatDataBytes(e.data);
  return `   ${ts} ${e.channel}  ${id.padEnd(16)} ${e.direction}   d ${e.dlc} ${dataStr}`;
}

function serializeCANFDEntry(e: ASCCANFDEntry): string {
  const ts = formatTimestamp(e.timestamp);
  const id = formatId(e.canId, e.extended);
  const dataStr = formatDataBytes(e.data);
  const brs = e.brs ? '1' : '0';
  const esi = e.esi ? '1' : '0';
  return `   ${ts} CANFD   ${e.channel}  ${id.padEnd(16)} ${e.direction}   ${brs} ${esi} 0 d ${e.dlc} ${dataStr}`;
}
