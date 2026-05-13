/**
 * A2L File Parser and Serializer — Component 4
 *
 * Custom TypeScript parser for ASAM MCD-2 MC (A2L) files up to v1.71.
 * Parses PROJECT → MODULE → MEASUREMENT, CHARACTERISTIC, COMPU_METHOD,
 * RECORD_LAYOUT, MOD_PAR, and IF_DATA blocks.
 *
 * Reference: others/libs/a2lfile/ (Rust) for tokenizer/parser/writer patterns.
 *
 * Exports: parseA2LFile, serializeA2LFile
 */

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

export interface A2LFile {
  project: string;
  module: string;
  measurements: Map<string, A2LMeasurement>;
  characteristics: Map<string, A2LCharacteristic>;
  compuMethods: Map<string, A2LCompuMethod>;
  recordLayouts: Map<string, A2LRecordLayout>;
  modPar: A2LModPar | null;
  ifDataBlocks: A2LIfData[];
}

export interface A2LMeasurement {
  name: string;
  longIdentifier: string;
  dataType: string;
  conversion: string;
  resolution: number;
  accuracy: number;
  lowerLimit: number;
  upperLimit: number;
  address: number;
}

export type CharacteristicType = 'VALUE' | 'CURVE' | 'MAP' | 'CUBOID' | 'VAL_BLK';

export interface A2LCharacteristic {
  name: string;
  longIdentifier: string;
  type: CharacteristicType;
  address: number;
  deposit: string;
  maxDiff: number;
  conversion: string;
  lowerLimit: number;
  upperLimit: number;
}

export type ConversionMethodType = 'IDENTICAL' | 'LINEAR' | 'RAT_FUNC' | 'TAB_INTP' | 'TAB_NOINTP' | 'TAB_VERB' | 'FORM';

export interface A2LCompuMethod {
  name: string;
  longIdentifier: string;
  conversionType: ConversionMethodType;
  format: string;
  unit: string;
  coeffs?: { a: number; b: number; c: number; d: number; e: number; f: number };
  compuTabRef?: string;
  formula?: string;
}

export interface A2LRecordLayout {
  name: string;
  fncValues?: {
    position: number;
    dataType: string;
    indexMode: string;
    addressType: string;
  };
  axisPtsX?: { position: number; dataType: string; indexIncr: string; addressing: string };
  axisPtsY?: { position: number; dataType: string; indexIncr: string; addressing: string };
  noAxisPtsX?: { position: number; dataType: string };
  noAxisPtsY?: { position: number; dataType: string };
}

export interface A2LModPar {
  comment: string;
  addresses: number[];
  epk?: string;
  supplier?: string;
  customer?: string;
  customerNo?: string;
  user?: string;
  phoneNo?: string;
  cpuType?: string;
  noOfInterfaces?: number;
  ecuCalibrationOffset?: number;
  systemConstants: Map<string, string>;
}

export interface A2LIfData {
  name: string;
  content: string;
}

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

const enum TokenType {
  String,
  Identifier,
  Number,
  Begin,
  End,
  Slash,
}

interface Token {
  type: TokenType;
  value: string;
  line: number;
}

function tokenize(content: string): Token[] {
  const tokens: Token[] = [];
  let pos = 0;
  let line = 1;
  const len = content.length;

  while (pos < len) {
    const ch = content[pos];

    // Newlines
    if (ch === '\n') {
      line++;
      pos++;
      continue;
    }
    if (ch === '\r') {
      pos++;
      if (pos < len && content[pos] === '\n') pos++;
      line++;
      continue;
    }

    // Whitespace
    if (ch === ' ' || ch === '\t') {
      pos++;
      continue;
    }

    // Line comment
    if (ch === '/' && pos + 1 < len && content[pos + 1] === '/') {
      pos += 2;
      while (pos < len && content[pos] !== '\n' && content[pos] !== '\r') pos++;
      continue;
    }

    // Block comment
    if (ch === '/' && pos + 1 < len && content[pos + 1] === '*') {
      pos += 2;
      while (pos + 1 < len && !(content[pos] === '*' && content[pos + 1] === '/')) {
        if (content[pos] === '\n') line++;
        else if (content[pos] === '\r') {
          line++;
          if (pos + 1 < len && content[pos + 1] === '\n') pos++;
        }
        pos++;
      }
      pos += 2; // skip */
      continue;
    }

    // Quoted string
    if (ch === '"') {
      pos++;
      let str = '';
      while (pos < len && content[pos] !== '"') {
        if (content[pos] === '\\' && pos + 1 < len) {
          const next = content[pos + 1];
          if (next === '"' || next === '\\') {
            str += next;
            pos += 2;
            continue;
          }
          if (next === 'n') { str += '\n'; pos += 2; continue; }
          if (next === 't') { str += '\t'; pos += 2; continue; }
        }
        if (content[pos] === '\n') line++;
        str += content[pos];
        pos++;
      }
      pos++; // skip closing "
      tokens.push({ type: TokenType.String, value: str, line });
      continue;
    }

    // /begin and /end
    if (ch === '/') {
      const rest = content.slice(pos + 1, pos + 6);
      if (rest.startsWith('begin')) {
        const afterBegin = content[pos + 6];
        if (afterBegin === ' ' || afterBegin === '\t' || afterBegin === '\n' || afterBegin === '\r') {
          tokens.push({ type: TokenType.Begin, value: '/begin', line });
          pos += 6;
          continue;
        }
      }
      if (rest.startsWith('end')) {
        const afterEnd = content[pos + 4];
        if (afterEnd === undefined || afterEnd === ' ' || afterEnd === '\t' || afterEnd === '\n' || afterEnd === '\r') {
          tokens.push({ type: TokenType.End, value: '/end', line });
          pos += 4;
          continue;
        }
      }
      tokens.push({ type: TokenType.Slash, value: '/', line });
      pos++;
      continue;
    }

    // Number or identifier/keyword
    if (isIdentStart(ch) || ch === '-' || ch === '+' || isDigit(ch)) {
      const start = pos;
      // Check if it's a number (starts with digit, or sign followed by digit/0x)
      if (isDigit(ch) || ((ch === '-' || ch === '+') && pos + 1 < len && (isDigit(content[pos + 1]) || content[pos + 1] === '.'))) {
        pos++;
        // Hex prefix
        if ((content[start] === '0') && pos < len && (content[pos] === 'x' || content[pos] === 'X')) {
          pos++;
          while (pos < len && isHexDigit(content[pos])) pos++;
        } else {
          while (pos < len && (isDigit(content[pos]) || content[pos] === '.')) pos++;
          // Scientific notation
          if (pos < len && (content[pos] === 'e' || content[pos] === 'E')) {
            pos++;
            if (pos < len && (content[pos] === '+' || content[pos] === '-')) pos++;
            while (pos < len && isDigit(content[pos])) pos++;
          }
        }
        tokens.push({ type: TokenType.Number, value: content.slice(start, pos), line });
      } else {
        // Identifier
        while (pos < len && isIdentChar(content[pos])) pos++;
        const word = content.slice(start, pos);
        tokens.push({ type: TokenType.Identifier, value: word, line });
      }
      continue;
    }

    // Skip unknown characters
    pos++;
  }

  return tokens;
}

function isDigit(c: string): boolean {
  return c >= '0' && c <= '9';
}

function isHexDigit(c: string): boolean {
  return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
}

function isIdentStart(c: string): boolean {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';
}

function isIdentChar(c: string): boolean {
  return isIdentStart(c) || isDigit(c) || c === '.' || c === '[' || c === ']';
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

interface ParserState {
  tokens: Token[];
  pos: number;
}

function peek(state: ParserState): Token | undefined {
  return state.tokens[state.pos];
}

function advance(state: ParserState): Token {
  return state.tokens[state.pos++];
}

function expectBegin(state: ParserState, keyword: string): void {
  const begin = advance(state);
  if (begin.type !== TokenType.Begin) {
    throw new Error(`Expected /begin at line ${begin.line}, got ${begin.value}`);
  }
  const kw = advance(state);
  if (kw.value !== keyword) {
    throw new Error(`Expected ${keyword} at line ${kw.line}, got ${kw.value}`);
  }
}

function expectEnd(state: ParserState, keyword: string): void {
  const end = advance(state);
  if (end.type !== TokenType.End) {
    throw new Error(`Expected /end at line ${end.line}, got ${end.value}`);
  }
  const kw = advance(state);
  if (kw.value !== keyword) {
    throw new Error(`Expected ${keyword} at line ${kw.line}, got ${kw.value}`);
  }
}

function readString(state: ParserState): string {
  const tok = advance(state);
  return tok.value;
}

function readIdentifier(state: ParserState): string {
  const tok = advance(state);
  return tok.value;
}

function readNumber(state: ParserState): number {
  const tok = advance(state);
  const v = tok.value;
  if (v.startsWith('0x') || v.startsWith('0X')) {
    return parseInt(v, 16);
  }
  return parseFloat(v);
}

function isAtBegin(state: ParserState, keyword?: string): boolean {
  const t = peek(state);
  if (!t || t.type !== TokenType.Begin) return false;
  if (keyword && state.tokens[state.pos + 1]?.value !== keyword) return false;
  return true;
}

function isAtEnd(state: ParserState): boolean {
  const t = peek(state);
  return t !== undefined && t.type === TokenType.End;
}

/** Skip an entire /begin ... /end block we don't care about. */
function skipBlock(state: ParserState): void {
  const kw = advance(state); // keyword after /begin
  let depth = 1;
  while (state.pos < state.tokens.length && depth > 0) {
    const t = advance(state);
    if (t.type === TokenType.Begin) depth++;
    else if (t.type === TokenType.End) {
      advance(state); // consume the keyword after /end
      depth--;
    }
  }
  void kw;
}

/** Collect raw content of an IF_DATA block as a string. */
function collectIfDataContent(state: ParserState): string {
  const parts: string[] = [];
  let depth = 1;
  while (state.pos < state.tokens.length && depth > 0) {
    const t = peek(state);
    if (!t) break;
    if (t.type === TokenType.Begin) {
      advance(state);
      parts.push('/begin');
      depth++;
    } else if (t.type === TokenType.End) {
      depth--;
      if (depth === 0) break;
      advance(state);
      const kw = advance(state);
      parts.push('/end ' + kw.value);
    } else {
      advance(state);
      if (t.type === TokenType.String) {
        parts.push(`"${escapeA2LString(t.value)}"`);
      } else {
        parts.push(t.value);
      }
    }
  }
  return parts.join(' ');
}


// ---------------------------------------------------------------------------
// Block Parsers
// ---------------------------------------------------------------------------

const VALID_CHARACTERISTIC_TYPES = new Set(['VALUE', 'CURVE', 'MAP', 'CUBOID', 'VAL_BLK']);
const VALID_CONVERSION_TYPES = new Set(['IDENTICAL', 'LINEAR', 'RAT_FUNC', 'TAB_INTP', 'TAB_NOINTP', 'TAB_VERB', 'FORM']);

function parseMeasurement(state: ParserState): A2LMeasurement {
  // MEASUREMENT name longIdentifier dataType conversion resolution accuracy lowerLimit upperLimit
  const name = readIdentifier(state);
  const longIdentifier = readString(state);
  const dataType = readIdentifier(state);
  const conversion = readIdentifier(state);
  const resolution = readNumber(state);
  const accuracy = readNumber(state);
  const lowerLimit = readNumber(state);
  const upperLimit = readNumber(state);

  let address = 0;

  // Parse optional sub-blocks until /end MEASUREMENT
  while (!isAtEnd(state)) {
    const t = peek(state);
    if (!t) break;
    if (t.type === TokenType.Begin) {
      advance(state); // consume /begin
      const blockKw = peek(state);
      if (blockKw?.value === 'IF_DATA') {
        skipBlock(state);
      } else {
        skipBlock(state);
      }
    } else if (t.type === TokenType.Identifier && t.value === 'ECU_ADDRESS') {
      advance(state);
      address = readNumber(state);
    } else {
      // Skip unknown keywords with their values until next keyword or /end
      advance(state);
    }
  }

  return { name, longIdentifier, dataType, conversion, resolution, accuracy, lowerLimit, upperLimit, address };
}

function parseCharacteristic(state: ParserState): A2LCharacteristic {
  // CHARACTERISTIC name longIdentifier type address deposit maxDiff conversion lowerLimit upperLimit
  const name = readIdentifier(state);
  const longIdentifier = readString(state);
  const typeStr = readIdentifier(state);
  const type: CharacteristicType = VALID_CHARACTERISTIC_TYPES.has(typeStr)
    ? (typeStr as CharacteristicType)
    : 'VALUE';
  const address = readNumber(state);
  const deposit = readIdentifier(state);
  const maxDiff = readNumber(state);
  const conversion = readIdentifier(state);
  const lowerLimit = readNumber(state);
  const upperLimit = readNumber(state);

  // Skip optional sub-blocks until /end CHARACTERISTIC
  while (!isAtEnd(state)) {
    const t = peek(state);
    if (!t) break;
    if (t.type === TokenType.Begin) {
      advance(state);
      skipBlock(state);
    } else {
      advance(state);
    }
  }

  return { name, longIdentifier, type, address, deposit, maxDiff, conversion, lowerLimit, upperLimit };
}

function parseCompuMethod(state: ParserState): A2LCompuMethod {
  // COMPU_METHOD name longIdentifier conversionType format unit
  const name = readIdentifier(state);
  const longIdentifier = readString(state);
  const convTypeStr = readIdentifier(state);
  const conversionType: ConversionMethodType = VALID_CONVERSION_TYPES.has(convTypeStr)
    ? (convTypeStr as ConversionMethodType)
    : 'IDENTICAL';
  const format = readString(state);
  const unit = readString(state);

  let coeffs: A2LCompuMethod['coeffs'];
  let compuTabRef: string | undefined;
  let formula: string | undefined;

  // Parse optional sub-blocks
  while (!isAtEnd(state)) {
    const t = peek(state);
    if (!t) break;
    if (t.type === TokenType.Identifier && t.value === 'COEFFS') {
      advance(state);
      const a = readNumber(state);
      const b = readNumber(state);
      const c = readNumber(state);
      const d = readNumber(state);
      const e = readNumber(state);
      const f = readNumber(state);
      coeffs = { a, b, c, d, e, f };
    } else if (t.type === TokenType.Identifier && t.value === 'COMPU_TAB_REF') {
      advance(state);
      compuTabRef = readIdentifier(state);
    } else if (t.type === TokenType.Begin) {
      advance(state);
      const blockKw = peek(state);
      if (blockKw?.value === 'FORMULA') {
        advance(state); // consume FORMULA
        formula = readString(state);
        // Skip until /end FORMULA
        while (!isAtEnd(state)) {
          const inner = peek(state);
          if (!inner) break;
          if (inner.type === TokenType.Begin) { advance(state); skipBlock(state); }
          else advance(state);
        }
        expectEnd(state, 'FORMULA');
      } else {
        skipBlock(state);
      }
    } else {
      advance(state);
    }
  }

  const result: A2LCompuMethod = { name, longIdentifier, conversionType, format, unit };
  if (coeffs) result.coeffs = coeffs;
  if (compuTabRef) result.compuTabRef = compuTabRef;
  if (formula) result.formula = formula;
  return result;
}

function parseRecordLayout(state: ParserState): A2LRecordLayout {
  const name = readIdentifier(state);
  const layout: A2LRecordLayout = { name };

  while (!isAtEnd(state)) {
    const t = peek(state);
    if (!t) break;
    if (t.type === TokenType.Identifier && t.value === 'FNC_VALUES') {
      advance(state);
      layout.fncValues = {
        position: readNumber(state),
        dataType: readIdentifier(state),
        indexMode: readIdentifier(state),
        addressType: readIdentifier(state),
      };
    } else if (t.type === TokenType.Identifier && t.value === 'AXIS_PTS_X') {
      advance(state);
      layout.axisPtsX = {
        position: readNumber(state),
        dataType: readIdentifier(state),
        indexIncr: readIdentifier(state),
        addressing: readIdentifier(state),
      };
    } else if (t.type === TokenType.Identifier && t.value === 'AXIS_PTS_Y') {
      advance(state);
      layout.axisPtsY = {
        position: readNumber(state),
        dataType: readIdentifier(state),
        indexIncr: readIdentifier(state),
        addressing: readIdentifier(state),
      };
    } else if (t.type === TokenType.Identifier && t.value === 'NO_AXIS_PTS_X') {
      advance(state);
      layout.noAxisPtsX = {
        position: readNumber(state),
        dataType: readIdentifier(state),
      };
    } else if (t.type === TokenType.Identifier && t.value === 'NO_AXIS_PTS_Y') {
      advance(state);
      layout.noAxisPtsY = {
        position: readNumber(state),
        dataType: readIdentifier(state),
      };
    } else if (t.type === TokenType.Begin) {
      advance(state);
      skipBlock(state);
    } else {
      advance(state);
    }
  }

  return layout;
}

function parseModPar(state: ParserState): A2LModPar {
  const comment = readString(state);
  const modPar: A2LModPar = {
    comment,
    addresses: [],
    systemConstants: new Map(),
  };

  while (!isAtEnd(state)) {
    const t = peek(state);
    if (!t) break;
    if (t.type === TokenType.Identifier) {
      switch (t.value) {
        case 'EPK': advance(state); modPar.epk = readString(state); break;
        case 'SUPPLIER': advance(state); modPar.supplier = readString(state); break;
        case 'CUSTOMER': advance(state); modPar.customer = readString(state); break;
        case 'CUSTOMER_NO': advance(state); modPar.customerNo = readString(state); break;
        case 'USER': advance(state); modPar.user = readString(state); break;
        case 'PHONE_NO': advance(state); modPar.phoneNo = readString(state); break;
        case 'CPU_TYPE': advance(state); modPar.cpuType = readString(state); break;
        case 'NO_OF_INTERFACES': advance(state); modPar.noOfInterfaces = readNumber(state); break;
        case 'ECU_CALIBRATION_OFFSET': advance(state); modPar.ecuCalibrationOffset = readNumber(state); break;
        case 'ADDR_EPK': advance(state); modPar.addresses.push(readNumber(state)); break;
        default: advance(state); break;
      }
    } else if (t.type === TokenType.Begin) {
      advance(state);
      const blockKw = peek(state);
      if (blockKw?.value === 'SYSTEM_CONSTANT') {
        advance(state); // consume SYSTEM_CONSTANT
        const scName = readString(state);
        const scValue = readString(state);
        modPar.systemConstants.set(scName, scValue);
        expectEnd(state, 'SYSTEM_CONSTANT');
      } else if (blockKw?.value === 'MEMORY_SEGMENT') {
        skipBlock(state);
      } else if (blockKw?.value === 'MEMORY_LAYOUT') {
        skipBlock(state);
      } else if (blockKw?.value === 'CALIBRATION_METHOD') {
        skipBlock(state);
      } else {
        skipBlock(state);
      }
    } else {
      advance(state);
    }
  }

  return modPar;
}

function parseModule(state: ParserState, file: A2LFile): void {
  file.module = readIdentifier(state);
  readString(state); // long identifier — skip

  while (!isAtEnd(state)) {
    const t = peek(state);
    if (!t) break;

    if (t.type === TokenType.Begin) {
      advance(state); // consume /begin
      const blockKw = peek(state);
      if (!blockKw) break;

      switch (blockKw.value) {
        case 'MEASUREMENT': {
          advance(state);
          const m = parseMeasurement(state);
          expectEnd(state, 'MEASUREMENT');
          file.measurements.set(m.name, m);
          break;
        }
        case 'CHARACTERISTIC': {
          advance(state);
          const c = parseCharacteristic(state);
          expectEnd(state, 'CHARACTERISTIC');
          file.characteristics.set(c.name, c);
          break;
        }
        case 'COMPU_METHOD': {
          advance(state);
          const cm = parseCompuMethod(state);
          expectEnd(state, 'COMPU_METHOD');
          file.compuMethods.set(cm.name, cm);
          break;
        }
        case 'RECORD_LAYOUT': {
          advance(state);
          const rl = parseRecordLayout(state);
          expectEnd(state, 'RECORD_LAYOUT');
          file.recordLayouts.set(rl.name, rl);
          break;
        }
        case 'MOD_PAR': {
          advance(state);
          file.modPar = parseModPar(state);
          expectEnd(state, 'MOD_PAR');
          break;
        }
        case 'IF_DATA': {
          advance(state);
          const ifName = readIdentifier(state);
          const ifContent = collectIfDataContent(state);
          expectEnd(state, 'IF_DATA');
          file.ifDataBlocks.push({ name: ifName, content: ifContent });
          break;
        }
        default:
          skipBlock(state);
          break;
      }
    } else {
      // Skip keywords outside blocks (e.g., A2ML_VERSION)
      advance(state);
    }
  }
}

// ---------------------------------------------------------------------------
// Public API: parseA2LFile
// ---------------------------------------------------------------------------

export function parseA2LFile(content: string): A2LFile {
  const tokens = tokenize(content);
  const state: ParserState = { tokens, pos: 0 };

  const file: A2LFile = {
    project: '',
    module: '',
    measurements: new Map(),
    characteristics: new Map(),
    compuMethods: new Map(),
    recordLayouts: new Map(),
    modPar: null,
    ifDataBlocks: [],
  };

  // Skip ASAP2_VERSION if present
  while (state.pos < tokens.length) {
    const t = peek(state);
    if (!t) break;

    if (t.type === TokenType.Identifier && t.value === 'ASAP2_VERSION') {
      advance(state);
      readNumber(state); // major
      readNumber(state); // minor
      continue;
    }

    if (t.type === TokenType.Identifier && t.value === 'A2ML_VERSION') {
      advance(state);
      readNumber(state);
      readNumber(state);
      continue;
    }

    if (isAtBegin(state, 'PROJECT')) {
      advance(state); // /begin
      advance(state); // PROJECT
      file.project = readIdentifier(state);
      readString(state); // long identifier — skip

      // Inside PROJECT, look for MODULE
      while (!isAtEnd(state) && state.pos < tokens.length) {
        const pt = peek(state);
        if (!pt) break;
        if (isAtBegin(state, 'MODULE')) {
          advance(state); // /begin
          advance(state); // MODULE
          parseModule(state, file);
          expectEnd(state, 'MODULE');
        } else if (isAtBegin(state, 'HEADER')) {
          advance(state);
          skipBlock(state);
        } else if (pt.type === TokenType.Begin) {
          advance(state);
          skipBlock(state);
        } else {
          advance(state);
        }
      }
      expectEnd(state, 'PROJECT');
    } else {
      advance(state);
    }
  }

  return file;
}


// ---------------------------------------------------------------------------
// Serializer helpers
// ---------------------------------------------------------------------------

function escapeA2LString(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t');
}

function formatNumber(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) <= 0xFFFFFFFF && n >= 0) {
    return n.toString();
  }
  if (Number.isInteger(n)) {
    return n.toString();
  }
  return n.toString();
}

function formatAddress(n: number): string {
  if (n === 0) return '0x0';
  return '0x' + n.toString(16).toUpperCase();
}

function indent(level: number): string {
  return '    '.repeat(level);
}

// ---------------------------------------------------------------------------
// Public API: serializeA2LFile
// ---------------------------------------------------------------------------

export function serializeA2LFile(a2l: A2LFile): string {
  const lines: string[] = [];

  lines.push('ASAP2_VERSION 1 71');
  lines.push('');
  lines.push(`/begin PROJECT ${a2l.project} ""`);

  lines.push(`${indent(1)}/begin MODULE ${a2l.module} ""`);

  // MOD_PAR
  if (a2l.modPar) {
    const mp = a2l.modPar;
    lines.push(`${indent(2)}/begin MOD_PAR "${escapeA2LString(mp.comment)}"`);
    if (mp.cpuType !== undefined) lines.push(`${indent(3)}CPU_TYPE "${escapeA2LString(mp.cpuType)}"`);
    if (mp.epk !== undefined) lines.push(`${indent(3)}EPK "${escapeA2LString(mp.epk)}"`);
    if (mp.supplier !== undefined) lines.push(`${indent(3)}SUPPLIER "${escapeA2LString(mp.supplier)}"`);
    if (mp.customer !== undefined) lines.push(`${indent(3)}CUSTOMER "${escapeA2LString(mp.customer)}"`);
    if (mp.customerNo !== undefined) lines.push(`${indent(3)}CUSTOMER_NO "${escapeA2LString(mp.customerNo)}"`);
    if (mp.user !== undefined) lines.push(`${indent(3)}USER "${escapeA2LString(mp.user)}"`);
    if (mp.phoneNo !== undefined) lines.push(`${indent(3)}PHONE_NO "${escapeA2LString(mp.phoneNo)}"`);
    if (mp.noOfInterfaces !== undefined) lines.push(`${indent(3)}NO_OF_INTERFACES ${mp.noOfInterfaces}`);
    if (mp.ecuCalibrationOffset !== undefined) lines.push(`${indent(3)}ECU_CALIBRATION_OFFSET ${mp.ecuCalibrationOffset}`);
    for (const addr of mp.addresses) {
      lines.push(`${indent(3)}ADDR_EPK ${formatAddress(addr)}`);
    }
    for (const [scName, scValue] of mp.systemConstants) {
      lines.push(`${indent(3)}/begin SYSTEM_CONSTANT "${escapeA2LString(scName)}" "${escapeA2LString(scValue)}"`);
      lines.push(`${indent(3)}/end SYSTEM_CONSTANT`);
    }
    lines.push(`${indent(2)}/end MOD_PAR`);
  }

  // COMPU_METHODs
  for (const [, cm] of a2l.compuMethods) {
    lines.push(`${indent(2)}/begin COMPU_METHOD ${cm.name} "${escapeA2LString(cm.longIdentifier)}" ${cm.conversionType} "${escapeA2LString(cm.format)}" "${escapeA2LString(cm.unit)}"`);
    if (cm.coeffs) {
      lines.push(`${indent(3)}COEFFS ${cm.coeffs.a} ${cm.coeffs.b} ${cm.coeffs.c} ${cm.coeffs.d} ${cm.coeffs.e} ${cm.coeffs.f}`);
    }
    if (cm.compuTabRef) {
      lines.push(`${indent(3)}COMPU_TAB_REF ${cm.compuTabRef}`);
    }
    if (cm.formula) {
      lines.push(`${indent(3)}/begin FORMULA "${escapeA2LString(cm.formula)}"`);
      lines.push(`${indent(3)}/end FORMULA`);
    }
    lines.push(`${indent(2)}/end COMPU_METHOD`);
  }

  // RECORD_LAYOUTs
  for (const [, rl] of a2l.recordLayouts) {
    lines.push(`${indent(2)}/begin RECORD_LAYOUT ${rl.name}`);
    if (rl.fncValues) {
      lines.push(`${indent(3)}FNC_VALUES ${rl.fncValues.position} ${rl.fncValues.dataType} ${rl.fncValues.indexMode} ${rl.fncValues.addressType}`);
    }
    if (rl.axisPtsX) {
      lines.push(`${indent(3)}AXIS_PTS_X ${rl.axisPtsX.position} ${rl.axisPtsX.dataType} ${rl.axisPtsX.indexIncr} ${rl.axisPtsX.addressing}`);
    }
    if (rl.axisPtsY) {
      lines.push(`${indent(3)}AXIS_PTS_Y ${rl.axisPtsY.position} ${rl.axisPtsY.dataType} ${rl.axisPtsY.indexIncr} ${rl.axisPtsY.addressing}`);
    }
    if (rl.noAxisPtsX) {
      lines.push(`${indent(3)}NO_AXIS_PTS_X ${rl.noAxisPtsX.position} ${rl.noAxisPtsX.dataType}`);
    }
    if (rl.noAxisPtsY) {
      lines.push(`${indent(3)}NO_AXIS_PTS_Y ${rl.noAxisPtsY.position} ${rl.noAxisPtsY.dataType}`);
    }
    lines.push(`${indent(2)}/end RECORD_LAYOUT`);
  }

  // MEASUREMENTs
  for (const [, m] of a2l.measurements) {
    lines.push(`${indent(2)}/begin MEASUREMENT ${m.name} "${escapeA2LString(m.longIdentifier)}" ${m.dataType} ${m.conversion} ${formatNumber(m.resolution)} ${formatNumber(m.accuracy)} ${formatNumber(m.lowerLimit)} ${formatNumber(m.upperLimit)}`);
    if (m.address !== 0) {
      lines.push(`${indent(3)}ECU_ADDRESS ${formatAddress(m.address)}`);
    }
    lines.push(`${indent(2)}/end MEASUREMENT`);
  }

  // CHARACTERISTICs
  for (const [, c] of a2l.characteristics) {
    lines.push(`${indent(2)}/begin CHARACTERISTIC ${c.name} "${escapeA2LString(c.longIdentifier)}" ${c.type} ${formatAddress(c.address)} ${c.deposit} ${formatNumber(c.maxDiff)} ${c.conversion} ${formatNumber(c.lowerLimit)} ${formatNumber(c.upperLimit)}`);
    lines.push(`${indent(2)}/end CHARACTERISTIC`);
  }

  // IF_DATA blocks
  for (const ifd of a2l.ifDataBlocks) {
    lines.push(`${indent(2)}/begin IF_DATA ${ifd.name} ${ifd.content}`);
    lines.push(`${indent(2)}/end IF_DATA`);
  }

  lines.push(`${indent(1)}/end MODULE`);
  lines.push('/end PROJECT');
  lines.push('');

  return lines.join('\n');
}
