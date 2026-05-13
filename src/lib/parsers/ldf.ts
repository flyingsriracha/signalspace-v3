/**
 * LDF File Parser and Serializer — Component 4
 *
 * Custom TypeScript parser for LIN Description Files (LDF).
 * Parses LIN_protocol_version, LIN_language_version, LIN_speed,
 * Nodes, Signals, Frames, Schedule_tables, Signal_encoding_type,
 * and Signal_representation sections.
 *
 * Reference: others/libs/canmatrix/ LDF parsing patterns.
 *
 * Exports: parseLDFFile, serializeLDFFile
 */

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

export interface LDFSignal {
  name: string;
  bitSize: number;
  initValue: number;
  publisher: string;
  subscribers: string[];
}

export interface LDFFrameSignalMapping {
  signalName: string;
  bitOffset: number;
}

export interface LDFFrame {
  name: string;
  id: number;
  publisher: string;
  size: number;
  signals: LDFFrameSignalMapping[];
}

export interface LDFScheduleEntry { frameName: string; delayMs: number; }
export interface LDFScheduleTable { name: string; entries: LDFScheduleEntry[]; }

export interface LDFEncodingValue { type: 'logical'; value: number; description: string; }
export interface LDFEncodingPhysical { type: 'physical'; min: number; max: number; scale: number; offset: number; unit: string; }
export type LDFEncodingEntry = LDFEncodingValue | LDFEncodingPhysical;
export interface LDFSignalEncoding { name: string; values: LDFEncodingEntry[]; }
export interface LDFSignalRepresentation { encodingName: string; signalNames: string[]; }
export interface LDFMasterNodeConfig { timeBaseMs: number; jitterMs: number; }

export interface LDFDatabase {
  protocolVersion: string;
  languageVersion: string;
  speed: number;
  masterNode: string;
  masterConfig: LDFMasterNodeConfig;
  slaveNodes: string[];
  signals: LDFSignal[];
  frames: LDFFrame[];
  scheduleTables: LDFScheduleTable[];
  signalEncodings: LDFSignalEncoding[];
  signalRepresentations: LDFSignalRepresentation[];
}

export interface LDFParseError { line: number; message: string; }
export interface LDFParseResult { database: LDFDatabase | null; errors: LDFParseError[]; }

// ---------------------------------------------------------------------------
// Parser internals
// ---------------------------------------------------------------------------

interface ParserState { lines: string[]; pos: number; errors: LDFParseError[]; }

function skipWhitespaceAndComments(state: ParserState): void {
  while (state.pos < state.lines.length) {
    const line = state.lines[state.pos].trim();
    if (line === '' || line.startsWith('//')) { state.pos++; continue; }
    if (line.startsWith('/*')) {
      while (state.pos < state.lines.length) {
        if (state.lines[state.pos].includes('*/')) { state.pos++; break; }
        state.pos++;
      }
      continue;
    }
    break;
  }
}

/** Collect lines from current position through balanced braces. Assumes opening `{` is on or after current line. */
function collectSectionBody(state: ParserState): string[] {
  const body: string[] = [];
  let depth = 0;
  while (state.pos < state.lines.length) {
    const line = state.lines[state.pos];
    for (const ch of line) {
      if (ch === '{') depth++;
      if (ch === '}') depth--;
    }
    body.push(line);
    state.pos++;
    if (depth <= 0) break;
  }
  return body;
}

function parseNumber(s: string): number {
  const t = s.trim();
  if (t.startsWith('0x') || t.startsWith('0X')) return parseInt(t, 16);
  return parseFloat(t);
}

// ---------------------------------------------------------------------------
// Section parsers
// ---------------------------------------------------------------------------

function parseNodesSection(
  body: string[],
  errors: LDFParseError[],
  startLine: number,
): { masterNode: string; masterConfig: LDFMasterNodeConfig; slaveNodes: string[] } {
  const flat = body.join(' ');
  let masterNode = '';
  let masterConfig: LDFMasterNodeConfig = { timeBaseMs: 5, jitterMs: 0.1 };
  const slaveNodes: string[] = [];

  // Master: name, time_base ms, jitter ms ;
  const masterMatch = /Master\s*:\s*(\w+)\s*,\s*([\d.]+)\s*ms\s*,\s*([\d.]+)\s*ms\s*;/.exec(flat);
  if (masterMatch) {
    masterNode = masterMatch[1];
    masterConfig = { timeBaseMs: parseFloat(masterMatch[2]), jitterMs: parseFloat(masterMatch[3]) };
  } else {
    const simpleMatch = /Master\s*:\s*(\w+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*;/.exec(flat);
    if (simpleMatch) {
      masterNode = simpleMatch[1];
      masterConfig = { timeBaseMs: parseFloat(simpleMatch[2]), jitterMs: parseFloat(simpleMatch[3]) };
    } else {
      errors.push({ line: startLine, message: 'Failed to parse Master node definition' });
    }
  }

  const slavesMatch = /Slaves\s*:\s*([^;]+);/.exec(flat);
  if (slavesMatch) {
    slaveNodes.push(...slavesMatch[1].split(',').map((s) => s.trim()).filter((s) => s.length > 0));
  }

  return { masterNode, masterConfig, slaveNodes };
}

function parseSignalsSection(body: string[]): LDFSignal[] {
  const signals: LDFSignal[] = [];
  const flat = body.join('\n');
  const re = /(\w+)\s*:\s*(\d+)\s*,\s*([\d.xXa-fA-F]+)\s*,\s*(\w+)\s*(?:,\s*([^;]+))?\s*;/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(flat)) !== null) {
    // Skip section keyword matches
    if (m[1] === 'Signals') continue;
    const initValue = parseNumber(m[3]);
    const subscribers = m[5] ? m[5].split(',').map((s) => s.trim()).filter((s) => s.length > 0) : [];
    signals.push({ name: m[1], bitSize: parseInt(m[2], 10), initValue: isNaN(initValue) ? 0 : initValue, publisher: m[4], subscribers });
  }
  return signals;
}

function parseFramesSection(body: string[]): LDFFrame[] {
  const frames: LDFFrame[] = [];
  const flat = body.join('\n');
  // Remove outer Frames { ... } wrapper
  const outerMatch = /Frames\s*\{([\s\S]*)\}\s*$/.exec(flat);
  const inner = outerMatch ? outerMatch[1] : flat;
  const frameRe = /(\w+)\s*:\s*([\d.xXa-fA-F]+)\s*,\s*(\w+)\s*,\s*(\d+)\s*\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = frameRe.exec(inner)) !== null) {
    const signals: LDFFrameSignalMapping[] = [];
    const sigRe = /(\w+)\s*,\s*(\d+)\s*;/g;
    let sm: RegExpExecArray | null;
    while ((sm = sigRe.exec(m[5])) !== null) {
      signals.push({ signalName: sm[1], bitOffset: parseInt(sm[2], 10) });
    }
    frames.push({ name: m[1], id: parseNumber(m[2]), publisher: m[3], size: parseInt(m[4], 10), signals });
  }
  return frames;
}

function parseScheduleTablesSection(body: string[]): LDFScheduleTable[] {
  const tables: LDFScheduleTable[] = [];
  const flat = body.join('\n');
  const outerMatch = /Schedule_tables\s*\{([\s\S]*)\}\s*$/.exec(flat);
  const inner = outerMatch ? outerMatch[1] : flat;
  const tableRe = /(\w+)\s*\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = tableRe.exec(inner)) !== null) {
    const entries: LDFScheduleEntry[] = [];
    const entryRe = /(\w+)\s+delay\s+([\d.]+)\s*ms\s*;/g;
    let em: RegExpExecArray | null;
    while ((em = entryRe.exec(m[2])) !== null) {
      entries.push({ frameName: em[1], delayMs: parseFloat(em[2]) });
    }
    tables.push({ name: m[1], entries });
  }
  return tables;
}

function parseSignalEncodingTypesSection(body: string[]): LDFSignalEncoding[] {
  const encodings: LDFSignalEncoding[] = [];
  const flat = body.join('\n');
  const outerMatch = /Signal_encoding_type\s*\{([\s\S]*)\}\s*$/.exec(flat);
  const inner = outerMatch ? outerMatch[1] : flat;
  const encRe = /(\w+)\s*\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = encRe.exec(inner)) !== null) {
    const values: LDFEncodingEntry[] = [];
    // Parse logical and physical values in a single pass to preserve source order
    const valRe = /(logical_value|physical_value)\s*,\s*([^;]*);/g;
    let vm: RegExpExecArray | null;
    while ((vm = valRe.exec(m[2])) !== null) {
      const kind = vm[1];
      const args = vm[2].trim();
      if (kind === 'logical_value') {
        const logMatch = /^(\d+)\s*,\s*"([^"]*)"/.exec(args);
        if (logMatch) {
          values.push({ type: 'logical', value: parseInt(logMatch[1], 10), description: logMatch[2] });
        }
      } else {
        const physMatch = /^([\d.eE+-]+)\s*,\s*([\d.eE+-]+)\s*,\s*([\d.eE+-]+)\s*,\s*([\d.eE+-]+)\s*,\s*"([^"]*)"/.exec(args);
        if (physMatch) {
          values.push({ type: 'physical', min: parseFloat(physMatch[1]), max: parseFloat(physMatch[2]), scale: parseFloat(physMatch[3]), offset: parseFloat(physMatch[4]), unit: physMatch[5] });
        }
      }
    }
    encodings.push({ name: m[1], values });
  }
  return encodings;
}

function parseSignalRepresentationSection(body: string[]): LDFSignalRepresentation[] {
  const reps: LDFSignalRepresentation[] = [];
  const flat = body.join('\n');
  const repRe = /(\w+)\s*:\s*([^;]+);/g;
  let m: RegExpExecArray | null;
  while ((m = repRe.exec(flat)) !== null) {
    if (m[1] === 'Signal_representation') continue;
    reps.push({ encodingName: m[1], signalNames: m[2].split(',').map((s) => s.trim()).filter((s) => s.length > 0) });
  }
  return reps;
}

// ---------------------------------------------------------------------------
// Main Parser
// ---------------------------------------------------------------------------

/**
 * Parse LDF (LIN Description File) text format into a structured LDFDatabase.
 */
export function parseLDFFile(content: string): LDFParseResult {
  const state: ParserState = {
    lines: content.split('\n'),
    pos: 0,
    errors: [],
  };

  const db: LDFDatabase = {
    protocolVersion: '',
    languageVersion: '',
    speed: 0,
    masterNode: '',
    masterConfig: { timeBaseMs: 5, jitterMs: 0.1 },
    slaveNodes: [],
    signals: [],
    frames: [],
    scheduleTables: [],
    signalEncodings: [],
    signalRepresentations: [],
  };

  while (state.pos < state.lines.length) {
    skipWhitespaceAndComments(state);
    if (state.pos >= state.lines.length) break;

    const line = state.lines[state.pos].trim();

    // LIN_protocol_version
    if (line.startsWith('LIN_protocol_version')) {
      const match = /LIN_protocol_version\s*=\s*"([^"]*)"/.exec(line);
      if (match) { db.protocolVersion = match[1]; }
      else { state.errors.push({ line: state.pos + 1, message: 'Failed to parse LIN_protocol_version' }); }
      state.pos++;
      continue;
    }

    // LIN_language_version
    if (line.startsWith('LIN_language_version')) {
      const match = /LIN_language_version\s*=\s*"([^"]*)"/.exec(line);
      if (match) { db.languageVersion = match[1]; }
      else { state.errors.push({ line: state.pos + 1, message: 'Failed to parse LIN_language_version' }); }
      state.pos++;
      continue;
    }

    // LIN_speed
    if (line.startsWith('LIN_speed')) {
      const match = /LIN_speed\s*=\s*([\d.]+)\s*kbps/.exec(line);
      if (match) { db.speed = parseFloat(match[1]); }
      else { state.errors.push({ line: state.pos + 1, message: 'Failed to parse LIN_speed' }); }
      state.pos++;
      continue;
    }

    // Nodes section
    if (/^Nodes\s*\{/.test(line) || line === 'Nodes') {
      const startLine = state.pos + 1;
      if (!line.includes('{')) { state.pos++; }
      const body = collectSectionBody(state);
      const result = parseNodesSection(body, state.errors, startLine);
      db.masterNode = result.masterNode;
      db.masterConfig = result.masterConfig;
      db.slaveNodes = result.slaveNodes;
      continue;
    }

    // Signals section (but not Signal_encoding_type or Signal_representation)
    if (/^Signals\s*\{/.test(line) || (line === 'Signals')) {
      if (!line.includes('{')) { state.pos++; }
      const body = collectSectionBody(state);
      db.signals = parseSignalsSection(body);
      continue;
    }

    // Frames section
    if (/^Frames\s*\{/.test(line) || line === 'Frames') {
      if (!line.includes('{')) { state.pos++; }
      const body = collectSectionBody(state);
      db.frames = parseFramesSection(body);
      continue;
    }

    // Schedule_tables section
    if (line.startsWith('Schedule_tables')) {
      if (!line.includes('{')) { state.pos++; }
      const body = collectSectionBody(state);
      db.scheduleTables = parseScheduleTablesSection(body);
      continue;
    }

    // Signal_encoding_type section
    if (line.startsWith('Signal_encoding_type')) {
      if (!line.includes('{')) { state.pos++; }
      const body = collectSectionBody(state);
      db.signalEncodings = parseSignalEncodingTypesSection(body);
      continue;
    }

    // Signal_representation section
    if (line.startsWith('Signal_representation')) {
      if (!line.includes('{')) { state.pos++; }
      const body = collectSectionBody(state);
      db.signalRepresentations = parseSignalRepresentationSection(body);
      continue;
    }

    // Skip unrecognized lines
    state.pos++;
  }

  return { database: db, errors: state.errors };
}

// ---------------------------------------------------------------------------
// Serializer
// ---------------------------------------------------------------------------

/**
 * Serialize an LDFDatabase back to valid LDF text format.
 */
export function serializeLDFFile(db: LDFDatabase): string {
  const lines: string[] = [];

  lines.push(`LIN_protocol_version = "${db.protocolVersion}" ;`);
  lines.push(`LIN_language_version = "${db.languageVersion}" ;`);
  lines.push(`LIN_speed = ${db.speed} kbps ;`);
  lines.push('');

  // Nodes
  lines.push('Nodes {');
  lines.push(`  Master: ${db.masterNode}, ${db.masterConfig.timeBaseMs} ms, ${db.masterConfig.jitterMs} ms ;`);
  if (db.slaveNodes.length > 0) {
    lines.push(`  Slaves: ${db.slaveNodes.join(', ')} ;`);
  }
  lines.push('}');
  lines.push('');

  // Signals
  if (db.signals.length > 0) {
    lines.push('Signals {');
    for (const sig of db.signals) {
      const subs = sig.subscribers.length > 0 ? ', ' + sig.subscribers.join(', ') : '';
      lines.push(`  ${sig.name}: ${sig.bitSize}, ${sig.initValue}, ${sig.publisher}${subs} ;`);
    }
    lines.push('}');
    lines.push('');
  }

  // Frames
  if (db.frames.length > 0) {
    lines.push('Frames {');
    for (const frame of db.frames) {
      lines.push(`  ${frame.name}: ${frame.id}, ${frame.publisher}, ${frame.size} {`);
      for (const mapping of frame.signals) {
        lines.push(`    ${mapping.signalName}, ${mapping.bitOffset} ;`);
      }
      lines.push('  }');
    }
    lines.push('}');
    lines.push('');
  }

  // Schedule_tables
  if (db.scheduleTables.length > 0) {
    lines.push('Schedule_tables {');
    for (const table of db.scheduleTables) {
      lines.push(`  ${table.name} {`);
      for (const entry of table.entries) {
        lines.push(`    ${entry.frameName} delay ${entry.delayMs} ms ;`);
      }
      lines.push('  }');
    }
    lines.push('}');
    lines.push('');
  }

  // Signal_encoding_type
  if (db.signalEncodings.length > 0) {
    lines.push('Signal_encoding_type {');
    for (const enc of db.signalEncodings) {
      lines.push(`  ${enc.name} {`);
      for (const val of enc.values) {
        if (val.type === 'logical') {
          lines.push(`    logical_value, ${val.value}, "${val.description}" ;`);
        } else {
          lines.push(`    physical_value, ${val.min}, ${val.max}, ${val.scale}, ${val.offset}, "${val.unit}" ;`);
        }
      }
      lines.push('  }');
    }
    lines.push('}');
    lines.push('');
  }

  // Signal_representation
  if (db.signalRepresentations.length > 0) {
    lines.push('Signal_representation {');
    for (const rep of db.signalRepresentations) {
      lines.push(`  ${rep.encodingName}: ${rep.signalNames.join(', ')} ;`);
    }
    lines.push('}');
    lines.push('');
  }

  return lines.join('\n');
}
