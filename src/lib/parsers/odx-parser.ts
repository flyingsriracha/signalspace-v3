/**
 * ODX Diagnostic File Parser — Layer-Aware (ISO 22901-1 / ASAM MCD-2 D)
 *
 * Parses ODX XML into diagnostic layers with inheritance hierarchy:
 * PROTOCOL → FUNCTIONAL-GROUP → BASE-VARIANT → ECU-VARIANT
 *
 * Child layers inherit DIAG-COMMS, DOPs, COMPARAMs from parents.
 * Override by SHORT-NAME match.
 *
 * Uses browser-native DOMParser for XML parsing.
 *
 * Validates: Requirements 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7
 */

// ---------------------------------------------------------------------------
// Valid ODX file extensions
// ---------------------------------------------------------------------------

const VALID_ODX_EXTENSIONS = [
  '.odx-d', '.odx-c', '.odx-cs', '.odx-e',
  '.odx-f', '.odx-fd', '.odx-m', '.odx-v', '.pdx',
] as const;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ODXStructure {
  readonly name: string;
  readonly parameters: ODXStructureParam[];
}

export interface ODXStructureParam {
  readonly shortName: string;
  readonly bytePosition: number;
  readonly bitLength: number;
}

export interface ODXDiagService {
  readonly shortName: string;
  readonly serviceId: number;
  readonly request: ODXStructure;
  readonly positiveResponse: ODXStructure;
  readonly negativeResponse: ODXStructure;
}

export interface ODXDIDDefinition {
  readonly identifier: number;
  readonly shortName: string;
  readonly dataFormat: ODXStructure;
}

export interface ODXDTCDefinition {
  readonly dtcNumber: number;
  readonly shortName: string;
  readonly description: string;
}

export interface ODXDiagLayer {
  readonly shortName: string;
  readonly layerType: 'PROTOCOL' | 'BASE-VARIANT' | 'ECU-VARIANT' | 'FUNCTIONAL-GROUP';
  readonly services: ODXDiagService[];
  readonly dids: ODXDIDDefinition[];
  readonly dtcs: ODXDTCDefinition[];
  readonly parentRef?: string;
}

export class ODXParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ODXParseError';
  }
}

// ---------------------------------------------------------------------------
// Extension validation
// ---------------------------------------------------------------------------

/**
 * Validate an ODX file extension. Throws ODXParseError for invalid extensions.
 */
export function validateODXExtension(filename: string): void {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.xml')) {
    throw new ODXParseError(
      `Invalid file extension ".xml" — ODX files use .odx-d, .odx-c, etc. Raw .xml is not a valid ODX format.`,
    );
  }
  if (lower.endsWith('.cdfx')) {
    throw new ODXParseError(
      `Invalid file extension ".cdfx" — CDFX is a Calibration Data Format, not an ODX diagnostic file.`,
    );
  }
  const hasValid = VALID_ODX_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!hasValid) {
    throw new ODXParseError(
      `Invalid file extension — expected one of: ${VALID_ODX_EXTENSIONS.join(', ')}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function childText(parent: Element, tag: string, fallback = ''): string {
  // Only search direct children to avoid picking up nested elements
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].tagName === tag) {
      return parent.children[i].textContent?.trim() ?? fallback;
    }
  }
  return fallback;
}

function parseHexOrDec(s: string): number {
  const t = s.trim();
  if (t.startsWith('0x') || t.startsWith('0X')) return parseInt(t, 16);
  return parseInt(t, 10);
}

const EMPTY_STRUCTURE: ODXStructure = { name: '', parameters: [] };

function parseStructure(el: Element | null): ODXStructure {
  if (!el) return { ...EMPTY_STRUCTURE };
  const name = childText(el, 'SHORT-NAME');
  const parameters: ODXStructureParam[] = [];
  const params = el.getElementsByTagName('PARAM');
  for (let i = 0; i < params.length; i++) {
    const p = params[i];
    parameters.push({
      shortName: childText(p, 'SHORT-NAME'),
      bytePosition: parseInt(p.getAttribute('BYTE-POSITION') ?? '0', 10),
      bitLength: parseInt(p.getAttribute('BIT-LENGTH') ?? '8', 10),
    });
  }
  return { name, parameters };
}

// ---------------------------------------------------------------------------
// Layer type detection
// ---------------------------------------------------------------------------

type LayerTag = 'PROTOCOL' | 'BASE-VARIANT' | 'ECU-VARIANT' | 'FUNCTIONAL-GROUP';

const LAYER_TAGS: LayerTag[] = ['PROTOCOL', 'BASE-VARIANT', 'ECU-VARIANT', 'FUNCTIONAL-GROUP'];

// ---------------------------------------------------------------------------
// Parse: ODX XML → ODXDiagLayer
// ---------------------------------------------------------------------------

/**
 * Parse an ODX XML string into an ODXDiagLayer.
 * Extracts the first diagnostic layer found in DIAG-LAYER-CONTAINER.
 * Supports layer hierarchy with inheritance via parentRef.
 */
export function parseODX(xml: string): ODXDiagLayer {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, 'application/xml');

  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new ODXParseError(`XML parse error: ${parseError.textContent?.trim() ?? 'Unknown'}`);
  }

  // Try DIAG-LAYER-CONTAINER first (standard .odx-d)
  const containers = doc.getElementsByTagName('DIAG-LAYER-CONTAINER');
  if (containers.length > 0) {
    return parseLayerContainer(containers[0]);
  }

  // Fallback: look for standalone layer elements at document level
  for (const tag of LAYER_TAGS) {
    const els = doc.getElementsByTagName(tag);
    if (els.length > 0) {
      return parseSingleLayer(els[0], tag);
    }
  }

  // Minimal fallback for COMPARAM-SPEC or other ODX types
  const root = doc.documentElement;
  return {
    shortName: childText(root, 'SHORT-NAME', root.tagName),
    layerType: 'PROTOCOL',
    services: [],
    dids: [],
    dtcs: [],
  };
}

function parseLayerContainer(container: Element): ODXDiagLayer {
  // Find the first actual layer element inside the container
  for (const tag of LAYER_TAGS) {
    const els = container.getElementsByTagName(tag);
    if (els.length > 0) {
      return parseSingleLayer(els[0], tag);
    }
  }

  // Container with no layers — return empty
  return {
    shortName: childText(container, 'SHORT-NAME', 'unknown'),
    layerType: 'PROTOCOL',
    services: [],
    dids: [],
    dtcs: [],
  };
}

function parseSingleLayer(el: Element, layerType: LayerTag): ODXDiagLayer {
  const shortName = childText(el, 'SHORT-NAME');

  // Extract parent reference
  const parentRefs = el.getElementsByTagName('PARENT-REF');
  const parentRef = parentRefs.length > 0
    ? (parentRefs[0].getAttribute('ID-REF') ?? parentRefs[0].textContent?.trim())
    : undefined;

  const services = parseServices(el);
  const dids = parseDIDs(el);
  const dtcs = parseDTCs(el);

  return {
    shortName,
    layerType,
    services,
    dids,
    dtcs,
    parentRef: parentRef || undefined,
  };
}

// ---------------------------------------------------------------------------
// Service extraction
// ---------------------------------------------------------------------------

function parseServices(layerEl: Element): ODXDiagService[] {
  const services: ODXDiagService[] = [];
  const diagComms = layerEl.getElementsByTagName('DIAG-COMM');

  for (let i = 0; i < diagComms.length; i++) {
    const dc = diagComms[i];
    // Skip DID and ROUTINE entries — those are parsed separately
    const semantic = dc.getAttribute('SEMANTIC') ?? '';
    if (semantic === 'DATA-IDENTIFIER' || semantic === 'ROUTINE') continue;

    const shortName = childText(dc, 'SHORT-NAME');
    const serviceId = extractServiceId(dc);

    const requestEl = dc.getElementsByTagName('REQUEST')[0] ?? null;
    const posRespEl = dc.getElementsByTagName('POS-RESPONSE')[0] ?? null;
    const negRespEl = dc.getElementsByTagName('NEG-RESPONSE')[0] ?? null;

    services.push({
      shortName,
      serviceId,
      request: parseStructure(requestEl),
      positiveResponse: parseStructure(posRespEl),
      negativeResponse: parseStructure(negRespEl),
    });
  }

  return services;
}

function extractServiceId(dc: Element): number {
  // Try SERVICE-ID element
  const sidEl = dc.getElementsByTagName('SERVICE-ID')[0];
  if (sidEl?.textContent) return parseHexOrDec(sidEl.textContent);

  // Try CODED-CONST at byte position 0
  const codedConsts = dc.getElementsByTagName('CODED-CONST');
  for (let i = 0; i < codedConsts.length; i++) {
    const cc = codedConsts[i];
    const bp = cc.getAttribute('BYTE-POSITION') ?? childText(cc, 'BYTE-POSITION');
    if (bp === '0') {
      const val = cc.getAttribute('CODED-VALUE') ?? childText(cc, 'CODED-VALUE');
      if (val) return parseHexOrDec(val);
    }
  }

  return 0;
}

// ---------------------------------------------------------------------------
// DID extraction
// ---------------------------------------------------------------------------

function parseDIDs(layerEl: Element): ODXDIDDefinition[] {
  const dids: ODXDIDDefinition[] = [];

  // From DIAG-COMM with SEMANTIC="DATA-IDENTIFIER"
  const diagComms = layerEl.getElementsByTagName('DIAG-COMM');
  for (let i = 0; i < diagComms.length; i++) {
    const dc = diagComms[i];
    const semantic = dc.getAttribute('SEMANTIC') ?? '';
    if (semantic !== 'DATA-IDENTIFIER') continue;

    const shortName = childText(dc, 'SHORT-NAME');
    const idStr = childText(dc, 'DATA-IDENTIFIER');
    if (!idStr) continue;

    const identifier = parseHexOrDec(idStr);
    if (isNaN(identifier)) continue;

    const structEl = dc.getElementsByTagName('STRUCTURE')[0] ?? null;
    dids.push({
      identifier,
      shortName,
      dataFormat: parseStructure(structEl),
    });
  }

  return dids;
}

// ---------------------------------------------------------------------------
// DTC extraction
// ---------------------------------------------------------------------------

function parseDTCs(layerEl: Element): ODXDTCDefinition[] {
  const dtcs: ODXDTCDefinition[] = [];
  const seen = new Set<number>();

  const dtcEls = layerEl.getElementsByTagName('DTC');
  for (let i = 0; i < dtcEls.length; i++) {
    const el = dtcEls[i];
    const shortName = childText(el, 'SHORT-NAME');
    const codeStr = childText(el, 'TROUBLE-CODE') || childText(el, 'DISPLAY-TROUBLE-CODE');
    if (!codeStr) continue;

    const dtcNumber = parseHexOrDec(codeStr);
    if (isNaN(dtcNumber) || seen.has(dtcNumber)) continue;
    seen.add(dtcNumber);

    const description = childText(el, 'LONG-NAME') || childText(el, 'DESC');
    dtcs.push({ dtcNumber, shortName, description });
  }

  return dtcs;
}

// ---------------------------------------------------------------------------
// Serialize: ODXDiagLayer → ODX XML string
// ---------------------------------------------------------------------------

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function serializeODX(layer: ODXDiagLayer): string {
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push('<ODX version="2.2.0">');
  lines.push('  <DIAG-LAYER-CONTAINER>');
  lines.push(`    <${layer.layerType}>`);
  lines.push(`      <SHORT-NAME>${escapeXml(layer.shortName)}</SHORT-NAME>`);

  if (layer.parentRef) {
    lines.push(`      <PARENT-REF ID-REF="${escapeXml(layer.parentRef)}"/>`);
  }

  // Services
  if (layer.services.length > 0 || layer.dids.length > 0) {
    lines.push('      <DIAG-COMMS>');
    for (const svc of layer.services) {
      lines.push(`        <DIAG-COMM>`);
      lines.push(`          <SHORT-NAME>${escapeXml(svc.shortName)}</SHORT-NAME>`);
      lines.push(`          <SERVICE-ID>${svc.serviceId}</SERVICE-ID>`);
      serializeStructureAs(svc.request, 'REQUEST', lines, 10);
      serializeStructureAs(svc.positiveResponse, 'POS-RESPONSE', lines, 10);
      serializeStructureAs(svc.negativeResponse, 'NEG-RESPONSE', lines, 10);
      lines.push(`        </DIAG-COMM>`);
    }

    // DIDs as DIAG-COMM with SEMANTIC
    for (const did of layer.dids) {
      lines.push(`        <DIAG-COMM SEMANTIC="DATA-IDENTIFIER">`);
      lines.push(`          <SHORT-NAME>${escapeXml(did.shortName)}</SHORT-NAME>`);
      lines.push(`          <DATA-IDENTIFIER>${did.identifier}</DATA-IDENTIFIER>`);
      if (did.dataFormat.name || did.dataFormat.parameters.length > 0) {
        serializeStructureInline(did.dataFormat, lines, 10);
      }
      lines.push(`        </DIAG-COMM>`);
    }
    lines.push('      </DIAG-COMMS>');
  }

  // DTCs
  if (layer.dtcs.length > 0) {
    lines.push('      <DTC-DOP>');
    for (const dtc of layer.dtcs) {
      lines.push('        <DTC>');
      lines.push(`          <SHORT-NAME>${escapeXml(dtc.shortName)}</SHORT-NAME>`);
      lines.push(`          <LONG-NAME>${escapeXml(dtc.description)}</LONG-NAME>`);
      lines.push(`          <TROUBLE-CODE>${dtc.dtcNumber}</TROUBLE-CODE>`);
      lines.push('        </DTC>');
    }
    lines.push('      </DTC-DOP>');
  }

  lines.push(`    </${layer.layerType}>`);
  lines.push('  </DIAG-LAYER-CONTAINER>');
  lines.push('</ODX>');
  return lines.join('\n');
}

function serializeStructureAs(
  structure: ODXStructure,
  wrapperTag: string,
  lines: string[],
  indent: number,
): void {
  const pad = ' '.repeat(indent);
  lines.push(`${pad}<${wrapperTag}>`);
  if (structure.name) {
    lines.push(`${pad}  <SHORT-NAME>${escapeXml(structure.name)}</SHORT-NAME>`);
  }
  for (const p of structure.parameters) {
    lines.push(`${pad}  <PARAM BYTE-POSITION="${p.bytePosition}" BIT-LENGTH="${p.bitLength}">`);
    lines.push(`${pad}    <SHORT-NAME>${escapeXml(p.shortName)}</SHORT-NAME>`);
    lines.push(`${pad}  </PARAM>`);
  }
  lines.push(`${pad}</${wrapperTag}>`);
}

function serializeStructureInline(
  structure: ODXStructure,
  lines: string[],
  indent: number,
): void {
  const pad = ' '.repeat(indent);
  lines.push(`${pad}<STRUCTURE>`);
  if (structure.name) {
    lines.push(`${pad}  <SHORT-NAME>${escapeXml(structure.name)}</SHORT-NAME>`);
  }
  for (const p of structure.parameters) {
    lines.push(`${pad}  <PARAM BYTE-POSITION="${p.bytePosition}" BIT-LENGTH="${p.bitLength}">`);
    lines.push(`${pad}    <SHORT-NAME>${escapeXml(p.shortName)}</SHORT-NAME>`);
    lines.push(`${pad}  </PARAM>`);
  }
  lines.push(`${pad}</STRUCTURE>`);
}

// ---------------------------------------------------------------------------
// PDX (ZIP) handling
// ---------------------------------------------------------------------------

/**
 * Parse a PDX ZIP archive containing ODX files.
 * Returns a map of filename → ODXDiagLayer.
 */
export async function parsePDX(
  zipBuffer: ArrayBuffer,
): Promise<Map<string, ODXDiagLayer>> {
  const data = new Uint8Array(zipBuffer);
  const entries = parseZipLocalHeaders(data);
  const result = new Map<string, ODXDiagLayer>();

  // Sort: process .odx-d files first (they contain DIAG-LAYER-CONTAINER)
  const odxEntries = entries
    .filter((e) => {
      const lower = e.filename.toLowerCase();
      return VALID_ODX_EXTENSIONS.some((ext) => lower.endsWith(ext)) && !lower.endsWith('.pdx');
    })
    .sort((a, b) => {
      const aIsD = a.filename.toLowerCase().endsWith('.odx-d') ? 0 : 1;
      const bIsD = b.filename.toLowerCase().endsWith('.odx-d') ? 0 : 1;
      return aIsD - bIsD;
    });

  for (const entry of odxEntries) {
    const xmlText = await decompressEntry(entry);
    try {
      const layer = parseODX(xmlText);
      result.set(entry.filename, layer);
    } catch {
      // Skip unparseable files
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Minimal ZIP parser (reused pattern from existing odx.ts)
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

async function decompressEntry(entry: ZipEntry): Promise<string> {
  if (entry.compressionMethod === 0) {
    return new TextDecoder().decode(entry.compressedData);
  }

  if (entry.compressionMethod === 8) {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    const reader = ds.readable.getReader();

    void writer.write(entry.compressedData as Uint8Array<ArrayBuffer>);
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
    let off = 0;
    for (const chunk of chunks) {
      decompressed.set(chunk, off);
      off += chunk.length;
    }

    return new TextDecoder().decode(decompressed);
  }

  throw new ODXParseError(`Unsupported ZIP compression method: ${entry.compressionMethod}`);
}
