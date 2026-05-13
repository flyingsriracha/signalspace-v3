/**
 * A2L IF_DATA Parser — Recursive-Descent Parser for XCP Interface Data
 *
 * Extracts transport layer configuration, DAQ events, and memory segments
 * from IF_DATA sections in A2L files. IF_DATA uses A2ML grammar, not
 * standard A2L keywords, requiring a custom parser.
 *
 * Validates: Requirements 12.1, 12.2, 12.6
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface A2LIfData {
  transportLayer: 'CAN' | 'ETHERNET' | 'USB';
  canIdMaster: number;
  canIdSlave: number;
  maxCto: number;
  maxDto: number;
  byteOrder: 'little-endian' | 'big-endian';
  daqEvents: A2LDaqEvent[];
  memorySegments: A2LMemorySegment[];
}

export interface A2LDaqEvent {
  name: string;
  channelNumber: number;
  cycleTimeMs: number;
}

export interface A2LMemorySegment {
  name: string;
  startAddress: number;
  size: number;
  memoryType: 'RAM' | 'ROM' | 'FLASH';
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/**
 * Parse IF_DATA XCP section from A2L content.
 * Returns null if no IF_DATA XCP section is found.
 * Logs warning and returns null for malformed A2ML.
 */
export function parseA2LIfData(a2lContent: string): A2LIfData | null {
  // Find IF_DATA XCP block
  const ifDataMatch = a2lContent.match(/\/begin\s+IF_DATA\s+XCP\b([\s\S]*?)\/end\s+IF_DATA/i);
  if (!ifDataMatch) return null;

  const block = ifDataMatch[1];

  try {
    const transportLayer = extractTransportLayer(block);
    const canIds = extractCanIds(block);
    const ctoDto = extractCtoDto(block);
    const byteOrder = extractByteOrder(block);
    const daqEvents = extractDaqEvents(block);
    const memorySegments = extractMemorySegments(block);

    return {
      transportLayer,
      canIdMaster: canIds.master,
      canIdSlave: canIds.slave,
      maxCto: ctoDto.maxCto,
      maxDto: ctoDto.maxDto,
      byteOrder,
      daqEvents,
      memorySegments,
    };
  } catch (err) {
    console.warn('A2L IF_DATA parse warning:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/**
 * Serialize A2LIfData back to IF_DATA XCP block string for round-trip testing.
 */
export function serializeA2LIfData(ifData: A2LIfData): string {
  const lines: string[] = [];
  lines.push('/begin IF_DATA XCP');

  // Protocol layer
  lines.push(`  /begin PROTOCOL_LAYER`);
  lines.push(`    0x0100 /* version */`);
  lines.push(`    1000 /* T1 */`);
  lines.push(`    2000 /* T2 */`);
  lines.push(`    0 /* T3 */`);
  lines.push(`    0 /* T4 */`);
  lines.push(`    0 /* T5 */`);
  lines.push(`    0 /* T6 */`);
  lines.push(`    0 /* T7 */`);
  lines.push(`    ${ifData.maxCto} /* MAX_CTO */`);
  lines.push(`    ${ifData.maxDto} /* MAX_DTO */`);
  lines.push(`    ${ifData.byteOrder === 'little-endian' ? 'BYTE_ORDER_MSB_LAST' : 'BYTE_ORDER_MSB_FIRST'}`);
  lines.push(`  /end PROTOCOL_LAYER`);

  // Transport layer
  if (ifData.transportLayer === 'CAN') {
    lines.push(`  /begin XCP_ON_CAN`);
    lines.push(`    0x0100 /* version */`);
    lines.push(`    CAN_ID_MASTER 0x${ifData.canIdMaster.toString(16).toUpperCase()}`);
    lines.push(`    CAN_ID_SLAVE 0x${ifData.canIdSlave.toString(16).toUpperCase()}`);
    lines.push(`    BAUDRATE 500000`);
    lines.push(`  /end XCP_ON_CAN`);
  } else if (ifData.transportLayer === 'ETHERNET') {
    lines.push(`  /begin XCP_ON_TCP_IP`);
    lines.push(`    0x0100`);
    lines.push(`    PORT 5555`);
    lines.push(`    ADDRESS "0.0.0.0"`);
    lines.push(`  /end XCP_ON_TCP_IP`);
  } else {
    lines.push(`  /begin XCP_ON_USB`);
    lines.push(`    0x0100`);
    lines.push(`  /end XCP_ON_USB`);
  }

  // DAQ events
  if (ifData.daqEvents.length > 0) {
    lines.push(`  /begin DAQ`);
    lines.push(`    DYNAMIC 0 0 0 OPTIMISATION_TYPE_DEFAULT ADDRESS_EXTENSION_FREE IDENTIFICATION_FIELD_TYPE_RELATIVE_BYTE GRANULARITY_ODT_ENTRY_SIZE_DAQ_BYTE 0x0 OVERLOAD_INDICATION_PID`);
    for (const evt of ifData.daqEvents) {
      lines.push(`    /begin EVENT`);
      lines.push(`      "${evt.name}" "${evt.name}" ${evt.channelNumber} DAQ ${evt.cycleTimeMs > 0 ? Math.round(evt.cycleTimeMs * 100) : 0} ${evt.cycleTimeMs > 0 ? 1 : 0} 0 0`);
      lines.push(`    /end EVENT`);
    }
    lines.push(`  /end DAQ`);
  }

  // Memory segments
  for (const seg of ifData.memorySegments) {
    const memTypeNum = seg.memoryType === 'RAM' ? 1 : seg.memoryType === 'ROM' ? 2 : 3;
    lines.push(`  /begin SEGMENT`);
    lines.push(`    "${seg.name}" ${memTypeNum} 0x${seg.startAddress.toString(16).toUpperCase()} ${seg.size} -1 -1 -1 -1 -1`);
    lines.push(`  /end SEGMENT`);
  }

  lines.push('/end IF_DATA');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Extraction helpers
// ---------------------------------------------------------------------------

function extractTransportLayer(block: string): 'CAN' | 'ETHERNET' | 'USB' {
  if (/XCP_ON_CAN\b/i.test(block)) return 'CAN';
  if (/XCP_ON_TCP_IP\b|XCP_ON_UDP_IP\b|XCP_ON_ETHERNET\b/i.test(block)) return 'ETHERNET';
  if (/XCP_ON_USB\b/i.test(block)) return 'USB';
  return 'CAN'; // default
}

function extractCanIds(block: string): { master: number; slave: number } {
  const masterMatch = block.match(/CAN_ID_MASTER\s+(0x[0-9a-fA-F]+|\d+)/i);
  const slaveMatch = block.match(/CAN_ID_SLAVE\s+(0x[0-9a-fA-F]+|\d+)/i);
  return {
    master: masterMatch ? parseIntAuto(masterMatch[1]) : 0,
    slave: slaveMatch ? parseIntAuto(slaveMatch[1]) : 0,
  };
}

function extractCtoDto(block: string): { maxCto: number; maxDto: number } {
  // PROTOCOL_LAYER contains MAX_CTO and MAX_DTO as positional params
  // Format: version T1 T2 T3 T4 T5 T6 T7 MAX_CTO MAX_DTO BYTE_ORDER
  const protocolMatch = block.match(/\/begin\s+PROTOCOL_LAYER\b([\s\S]*?)\/end\s+PROTOCOL_LAYER/i);
  if (protocolMatch) {
    const tokens = tokenize(protocolMatch[1]);
    // Positional: [version, T1, T2, T3, T4, T5, T6, T7, MAX_CTO, MAX_DTO, ...]
    if (tokens.length >= 10) {
      return {
        maxCto: parseIntAuto(tokens[8]),
        maxDto: parseIntAuto(tokens[9]),
      };
    }
  }

  // Fallback: look for explicit keywords
  const ctoMatch = block.match(/MAX_CTO\s+(0x[0-9a-fA-F]+|\d+)/i);
  const dtoMatch = block.match(/MAX_DTO\s+(0x[0-9a-fA-F]+|\d+)/i);
  return {
    maxCto: ctoMatch ? parseIntAuto(ctoMatch[1]) : 8,
    maxDto: dtoMatch ? parseIntAuto(dtoMatch[1]) : 8,
  };
}

function extractByteOrder(block: string): 'little-endian' | 'big-endian' {
  if (/BYTE_ORDER_MSB_LAST/i.test(block)) return 'little-endian';
  if (/BYTE_ORDER_MSB_FIRST/i.test(block)) return 'big-endian';
  return 'little-endian'; // default Intel byte order
}

function extractDaqEvents(block: string): A2LDaqEvent[] {
  const events: A2LDaqEvent[] = [];
  const eventRegex = /\/begin\s+EVENT\b([\s\S]*?)\/end\s+EVENT/gi;
  let match: RegExpExecArray | null;

  while ((match = eventRegex.exec(block)) !== null) {
    const tokens = tokenize(match[1]);
    if (tokens.length >= 5) {
      const name = unquote(tokens[0]);
      const channelNumber = parseIntAuto(tokens[2]);
      // Cycle time is in units of 10µs (ASAM convention), convert to ms
      const rawCycleTime = parseIntAuto(tokens[4]);
      const cycleTimeMs = rawCycleTime / 100;
      events.push({ name, channelNumber, cycleTimeMs });
    }
  }

  return events;
}

function extractMemorySegments(block: string): A2LMemorySegment[] {
  const segments: A2LMemorySegment[] = [];
  const segRegex = /\/begin\s+SEGMENT\b([\s\S]*?)\/end\s+SEGMENT/gi;
  let match: RegExpExecArray | null;

  while ((match = segRegex.exec(block)) !== null) {
    const tokens = tokenize(match[1]);
    if (tokens.length >= 4) {
      const name = unquote(tokens[0]);
      const memTypeNum = parseIntAuto(tokens[1]);
      const startAddress = parseIntAuto(tokens[2]);
      const size = parseIntAuto(tokens[3]);
      const memoryType: A2LMemorySegment['memoryType'] =
        memTypeNum === 1 ? 'RAM' : memTypeNum === 2 ? 'ROM' : 'FLASH';
      segments.push({ name, startAddress, size, memoryType });
    }
  }

  return segments;
}

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

/** Tokenize A2L content: handles quoted strings, hex numbers, identifiers. */
function tokenize(text: string): string[] {
  const tokens: string[] = [];
  const regex = /"[^"]*"|\/\*[^*]*\*\/|[^\s/]+/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const tok = m[0];
    // Skip comments
    if (tok.startsWith('/*')) continue;
    tokens.push(tok);
  }
  return tokens;
}

function unquote(s: string): string {
  if (s.startsWith('"') && s.endsWith('"')) return s.slice(1, -1);
  return s;
}

function parseIntAuto(s: string): number {
  if (s.startsWith('0x') || s.startsWith('0X')) return parseInt(s, 16);
  return parseInt(s, 10);
}
