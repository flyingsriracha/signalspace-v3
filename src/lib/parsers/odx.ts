/**
 * ODX/PDX Diagnostic Description File Parser & Serializer (ISO 22901-1)
 *
 * Parses ODX XML files into structured data for symbolic DID, DTC, and routine names.
 * PDX files are ZIP containers with ODX XML files inside.
 *
 * Uses DOMParser (browser API) for XML parsing.
 *
 * Validates: Requirements 16.7
 */

import type {
  ODXDatabase,
  ODXDataIdentifier,
  ODXDiagnosticTroubleCode,
  ODXRoutine,
  ODXDiagService,
  ODXStructure,
  ODXParameter,
  ODXParseError,
  ODXParseResult,
} from './odx-types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Get text content of the first matching child element, or fallback. */
function getChildText(parent: Element, tagName: string, fallback: string = ''): string {
  const el = parent.getElementsByTagName(tagName)[0];
  return el?.textContent?.trim() ?? fallback;
}

/** Parse a hex string (with or without 0x prefix) to a number. Returns NaN on failure. */
function parseHexOrDecimal(value: string): number {
  const trimmed = value.trim();
  if (trimmed.startsWith('0x') || trimmed.startsWith('0X')) {
    return parseInt(trimmed, 16);
  }
  const dec = parseInt(trimmed, 10);
  if (!isNaN(dec)) return dec;
  return parseInt(trimmed, 16);
}

// ---------------------------------------------------------------------------
// Parse: ODX XML → ODXDatabase
// ---------------------------------------------------------------------------

/**
 * Parse an ODX XML string into an ODXDatabase.
 *
 * Handles the key ODX elements:
 * - DIAG-COMM — diagnostic services (DIDs, routines)
 * - DTC-DOP / DTC — DTC definitions with code and description
 * - DATA-OBJECT-PROP — data object properties (DIDs)
 * - STRUCTURE — data structures for request/response
 */
export function parseODXFile(xmlText: string): ODXParseResult {
  const errors: ODXParseError[] = [];
  const dids = new Map<number, ODXDataIdentifier>();
  const dtcs = new Map<number, ODXDiagnosticTroubleCode>();
  const routines = new Map<number, ODXRoutine>();
  const services: ODXDiagService[] = [];

  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');

  // Check for XML parse errors
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    errors.push({
      message: `XML parse error: ${parseError.textContent?.trim() ?? 'Unknown error'}`,
    });
    return { database: { dids, dtcs, routines, services }, errors };
  }

  try {
    parseDiagComms(doc, dids, routines, services, errors);
    parseDTCs(doc, dtcs, errors);
    parseDataObjectProps(doc, dids, errors);
  } catch (err) {
    errors.push({
      message: err instanceof Error ? err.message : String(err),
    });
  }

  return { database: { dids, dtcs, routines, services }, errors };
}

// ---------------------------------------------------------------------------
// DIAG-COMM parsing — diagnostic services, DIDs, routines
// ---------------------------------------------------------------------------

function parseDiagComms(
  doc: Document,
  dids: Map<number, ODXDataIdentifier>,
  routines: Map<number, ODXRoutine>,
  services: ODXDiagService[],
  errors: ODXParseError[],
): void {
  const diagComms = doc.getElementsByTagName('DIAG-COMM');

  for (let i = 0; i < diagComms.length; i++) {
    const dc = diagComms[i];
    try {
      const name = getChildText(dc, 'SHORT-NAME');
      const description = getChildText(dc, 'LONG-NAME') || getChildText(dc, 'DESC');
      const semantic = dc.getAttribute('SEMANTIC') ?? getChildText(dc, 'SEMANTIC');

      // Extract service ID from request params
      const serviceId = extractServiceId(dc);

      const service: ODXDiagService = {
        name,
        serviceId,
        description,
      };
      services.push(service);

      // Classify by semantic or service ID
      if (semantic === 'DATA-IDENTIFIER' || semantic === 'READ' || serviceId === 0x22 || serviceId === 0x2e) {
        const didId = extractDIDId(dc);
        if (!isNaN(didId)) {
          dids.set(didId, { id: didId, name, description, structure: extractStructure(dc) });
        }
      } else if (semantic === 'ROUTINE' || serviceId === 0x31) {
        const routineId = extractRoutineId(dc);
        if (!isNaN(routineId)) {
          routines.set(routineId, { id: routineId, name, description });
        }
      }
    } catch (err) {
      errors.push({
        message: `Error parsing DIAG-COMM: ${err instanceof Error ? err.message : String(err)}`,
        element: 'DIAG-COMM',
      });
    }
  }
}

function extractServiceId(dc: Element): number {
  // Look for SERVICE-ID or CODED-CONST with BYTE-POSITION=0
  const serviceIdEl = dc.getElementsByTagName('SERVICE-ID')[0];
  if (serviceIdEl?.textContent) {
    return parseHexOrDecimal(serviceIdEl.textContent);
  }

  // Look in request params for coded constant at byte 0
  const codedConsts = dc.getElementsByTagName('CODED-CONST');
  for (let i = 0; i < codedConsts.length; i++) {
    const cc = codedConsts[i];
    const bytePos = cc.getAttribute('BYTE-POSITION') ?? getChildText(cc, 'BYTE-POSITION');
    if (bytePos === '0') {
      const value = cc.getAttribute('CODED-VALUE') ?? getChildText(cc, 'CODED-VALUE');
      if (value) return parseHexOrDecimal(value);
    }
  }

  return 0;
}

function extractDIDId(dc: Element): number {
  // Look for DID-REF, DATA-IDENTIFIER, or coded constant at byte 1-2
  const didRef = dc.getElementsByTagName('DID-REF')[0];
  if (didRef?.textContent) return parseHexOrDecimal(didRef.textContent);

  const dataId = dc.getElementsByTagName('DATA-IDENTIFIER')[0];
  if (dataId?.textContent) return parseHexOrDecimal(dataId.textContent);

  // Look for coded constant at byte position 1 (DID high byte)
  const codedConsts = dc.getElementsByTagName('CODED-CONST');
  for (let i = 0; i < codedConsts.length; i++) {
    const cc = codedConsts[i];
    const bytePos = cc.getAttribute('BYTE-POSITION') ?? getChildText(cc, 'BYTE-POSITION');
    if (bytePos === '1') {
      const value = cc.getAttribute('CODED-VALUE') ?? getChildText(cc, 'CODED-VALUE');
      if (value) return parseHexOrDecimal(value);
    }
  }

  return NaN;
}

function extractRoutineId(dc: Element): number {
  const routineId = dc.getElementsByTagName('ROUTINE-ID')[0];
  if (routineId?.textContent) return parseHexOrDecimal(routineId.textContent);

  // Look for coded constant at byte position 1 (routine ID)
  const codedConsts = dc.getElementsByTagName('CODED-CONST');
  for (let i = 0; i < codedConsts.length; i++) {
    const cc = codedConsts[i];
    const bytePos = cc.getAttribute('BYTE-POSITION') ?? getChildText(cc, 'BYTE-POSITION');
    if (bytePos === '1') {
      const value = cc.getAttribute('CODED-VALUE') ?? getChildText(cc, 'CODED-VALUE');
      if (value) return parseHexOrDecimal(value);
    }
  }

  return NaN;
}

// ---------------------------------------------------------------------------
// DTC parsing — DTC-DOP and standalone DTC elements
// ---------------------------------------------------------------------------

function parseDTCs(
  doc: Document,
  dtcs: Map<number, ODXDiagnosticTroubleCode>,
  errors: ODXParseError[],
): void {
  // Parse DTC-DOP elements (ODX standard DTC container)
  const dtcDops = doc.getElementsByTagName('DTC-DOP');
  for (let i = 0; i < dtcDops.length; i++) {
    const dtcDop = dtcDops[i];
    const dtcElements = dtcDop.getElementsByTagName('DTC');
    for (let j = 0; j < dtcElements.length; j++) {
      try {
        parseSingleDTC(dtcElements[j], dtcs);
      } catch (err) {
        errors.push({
          message: `Error parsing DTC: ${err instanceof Error ? err.message : String(err)}`,
          element: 'DTC',
        });
      }
    }
  }

  // Also parse standalone DTC elements not inside DTC-DOP
  const allDtcs = doc.getElementsByTagName('DTC');
  for (let i = 0; i < allDtcs.length; i++) {
    try {
      parseSingleDTC(allDtcs[i], dtcs);
    } catch (err) {
      errors.push({
        message: `Error parsing DTC: ${err instanceof Error ? err.message : String(err)}`,
        element: 'DTC',
      });
    }
  }
}

function parseSingleDTC(dtcEl: Element, dtcs: Map<number, ODXDiagnosticTroubleCode>): void {
  const name = getChildText(dtcEl, 'SHORT-NAME');
  const description = getChildText(dtcEl, 'LONG-NAME') || getChildText(dtcEl, 'DESC');
  const codeStr = getChildText(dtcEl, 'TROUBLE-CODE') || getChildText(dtcEl, 'DISPLAY-TROUBLE-CODE');
  const faultMemory = getChildText(dtcEl, 'FAULT-MEMORY') || undefined;

  if (!codeStr) return;

  const code = parseHexOrDecimal(codeStr);
  if (isNaN(code)) return;

  // Don't overwrite if already parsed (DTC-DOP takes priority)
  if (!dtcs.has(code)) {
    dtcs.set(code, { code, name, description, faultMemory });
  }
}

// ---------------------------------------------------------------------------
// DATA-OBJECT-PROP parsing — additional DID definitions
// ---------------------------------------------------------------------------

function parseDataObjectProps(
  doc: Document,
  dids: Map<number, ODXDataIdentifier>,
  errors: ODXParseError[],
): void {
  const dops = doc.getElementsByTagName('DATA-OBJECT-PROP');
  for (let i = 0; i < dops.length; i++) {
    const dop = dops[i];
    try {
      const name = getChildText(dop, 'SHORT-NAME');
      const description = getChildText(dop, 'LONG-NAME') || getChildText(dop, 'DESC');

      const didIdStr = getChildText(dop, 'DATA-IDENTIFIER');
      if (didIdStr) {
        const didId = parseHexOrDecimal(didIdStr);
        if (!isNaN(didId) && !dids.has(didId)) {
          dids.set(didId, {
            id: didId,
            name,
            description,
            structure: extractStructure(dop),
          });
        }
      }
    } catch (err) {
      errors.push({
        message: `Error parsing DATA-OBJECT-PROP: ${err instanceof Error ? err.message : String(err)}`,
        element: 'DATA-OBJECT-PROP',
      });
    }
  }
}

// ---------------------------------------------------------------------------
// STRUCTURE extraction
// ---------------------------------------------------------------------------

function extractStructure(parent: Element): ODXStructure | undefined {
  const structEl = parent.getElementsByTagName('STRUCTURE')[0];
  if (!structEl) return undefined;

  const name = getChildText(structEl, 'SHORT-NAME');
  const parameters: ODXParameter[] = [];

  const params = structEl.getElementsByTagName('PARAM');
  for (let i = 0; i < params.length; i++) {
    const p = params[i];
    const paramName = getChildText(p, 'SHORT-NAME');
    const bytePosStr = p.getAttribute('BYTE-POSITION') ?? getChildText(p, 'BYTE-POSITION');
    const bitLenStr = p.getAttribute('BIT-LENGTH') ?? getChildText(p, 'BIT-LENGTH');
    const desc = getChildText(p, 'LONG-NAME') || getChildText(p, 'DESC');

    parameters.push({
      name: paramName,
      bytePosition: bytePosStr ? parseInt(bytePosStr, 10) : 0,
      bitLength: bitLenStr ? parseInt(bitLenStr, 10) : 8,
      description: desc,
    });
  }

  return { name, parameters };
}

// ---------------------------------------------------------------------------
// Serialize: ODXDatabase → ODX XML string
// ---------------------------------------------------------------------------

/** Escape XML special characters. */
function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function serializeODXFile(db: ODXDatabase): string {
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push('<ODX version="2.2.0">');
  lines.push('  <COMPARAM-SPEC>');
  lines.push('    <DIAG-COMMS>');

  // Serialize DIDs as DIAG-COMM elements
  for (const [, did] of db.dids) {
    lines.push(`      <DIAG-COMM SEMANTIC="DATA-IDENTIFIER">`);
    lines.push(`        <SHORT-NAME>${escapeXml(did.name)}</SHORT-NAME>`);
    lines.push(`        <LONG-NAME>${escapeXml(did.description)}</LONG-NAME>`);
    lines.push(`        <DATA-IDENTIFIER>${did.id}</DATA-IDENTIFIER>`);
    if (did.structure) {
      serializeStructure(did.structure, lines, 8);
    }
    lines.push(`      </DIAG-COMM>`);
  }

  // Serialize routines as DIAG-COMM elements
  for (const [, routine] of db.routines) {
    lines.push(`      <DIAG-COMM SEMANTIC="ROUTINE">`);
    lines.push(`        <SHORT-NAME>${escapeXml(routine.name)}</SHORT-NAME>`);
    lines.push(`        <LONG-NAME>${escapeXml(routine.description)}</LONG-NAME>`);
    lines.push(`        <ROUTINE-ID>${routine.id}</ROUTINE-ID>`);
    lines.push(`      </DIAG-COMM>`);
  }

  // Serialize remaining services (not already covered by DIDs/routines)
  for (const svc of db.services) {
    const isDid = [...db.dids.values()].some((d) => d.name === svc.name);
    const isRoutine = [...db.routines.values()].some((r) => r.name === svc.name);
    if (!isDid && !isRoutine) {
      lines.push(`      <DIAG-COMM>`);
      lines.push(`        <SHORT-NAME>${escapeXml(svc.name)}</SHORT-NAME>`);
      lines.push(`        <LONG-NAME>${escapeXml(svc.description)}</LONG-NAME>`);
      lines.push(`        <SERVICE-ID>${svc.serviceId}</SERVICE-ID>`);
      lines.push(`      </DIAG-COMM>`);
    }
  }

  lines.push('    </DIAG-COMMS>');

  // Serialize DTCs
  if (db.dtcs.size > 0) {
    lines.push('    <DTC-DOP>');
    for (const [, dtc] of db.dtcs) {
      lines.push('      <DTC>');
      lines.push(`        <SHORT-NAME>${escapeXml(dtc.name)}</SHORT-NAME>`);
      lines.push(`        <LONG-NAME>${escapeXml(dtc.description)}</LONG-NAME>`);
      lines.push(`        <TROUBLE-CODE>${dtc.code}</TROUBLE-CODE>`);
      if (dtc.faultMemory) {
        lines.push(`        <FAULT-MEMORY>${escapeXml(dtc.faultMemory)}</FAULT-MEMORY>`);
      }
      lines.push('      </DTC>');
    }
    lines.push('    </DTC-DOP>');
  }

  lines.push('  </COMPARAM-SPEC>');
  lines.push('</ODX>');

  return lines.join('\n');
}

function serializeStructure(structure: ODXStructure, lines: string[], indent: number): void {
  const pad = ' '.repeat(indent);
  lines.push(`${pad}<STRUCTURE>`);
  lines.push(`${pad}  <SHORT-NAME>${escapeXml(structure.name)}</SHORT-NAME>`);
  for (const param of structure.parameters) {
    lines.push(`${pad}  <PARAM BYTE-POSITION="${param.bytePosition}" BIT-LENGTH="${param.bitLength}">`);
    lines.push(`${pad}    <SHORT-NAME>${escapeXml(param.name)}</SHORT-NAME>`);
    lines.push(`${pad}    <LONG-NAME>${escapeXml(param.description)}</LONG-NAME>`);
    lines.push(`${pad}  </PARAM>`);
  }
  lines.push(`${pad}</STRUCTURE>`);
}

// ---------------------------------------------------------------------------
// PDX handling — ZIP container with ODX XML files
// ---------------------------------------------------------------------------

/** Detect if data looks like a ZIP file (PDX container). */
export function isPDXFile(data: Uint8Array): boolean {
  // ZIP magic number: PK\x03\x04
  return data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04;
}

/**
 * Extract ODX XML content from a PDX (ZIP) container.
 * Uses a minimal ZIP local file header parser to find .odx files.
 * Returns the text content of the first .odx file found.
 */
export async function extractODXFromPDX(data: Uint8Array): Promise<string> {
  const entries = parseZipLocalHeaders(data);
  const odxEntry = entries.find((e) => e.filename.toLowerCase().endsWith('.odx'));

  if (!odxEntry) {
    throw new Error('No .odx file found in PDX container');
  }

  // Decompress if needed
  if (odxEntry.compressionMethod === 0) {
    // Stored (no compression)
    return new TextDecoder().decode(odxEntry.compressedData);
  }

  if (odxEntry.compressionMethod === 8) {
    // Deflate — use DecompressionStream (browser API)
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    const reader = ds.readable.getReader();

    void writer.write(odxEntry.compressedData as Uint8Array<ArrayBuffer>);
    void writer.close();

    const chunks: Uint8Array[] = [];
    let done = false;
    while (!done) {
      const result = await reader.read();
      if (result.value) chunks.push(result.value as Uint8Array);
      done = result.done;
    }

    const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
    const decompressed = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      decompressed.set(chunk, offset);
      offset += chunk.length;
    }

    return new TextDecoder().decode(decompressed);
  }

  throw new Error(`Unsupported compression method: ${odxEntry.compressionMethod}`);
}

// ---------------------------------------------------------------------------
// Minimal ZIP local file header parser
// ---------------------------------------------------------------------------

interface ZipEntry {
  filename: string;
  compressionMethod: number;
  compressedData: Uint8Array;
}

function parseZipLocalHeaders(data: Uint8Array): ZipEntry[] {
  const entries: ZipEntry[] = [];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 0;

  while (offset + 30 <= data.length) {
    // Check local file header signature: PK\x03\x04
    if (view.getUint32(offset, true) !== 0x04034b50) break;

    const compressionMethod = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const filenameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);

    const filenameBytes = data.subarray(offset + 30, offset + 30 + filenameLen);
    const filename = new TextDecoder().decode(filenameBytes);

    const dataStart = offset + 30 + filenameLen + extraLen;
    const compressedData = data.subarray(dataStart, dataStart + compressedSize);

    entries.push({ filename, compressionMethod, compressedData });
    offset = dataStart + compressedSize;
  }

  return entries;
}
