/**
 * DBC File Parser and Serializer — Component 4
 *
 * Wraps the `dbc-can` npm package's internal PEG parser for in-memory
 * string-based parsing (no filesystem dependency). Provides a custom
 * in-memory serializer for round-trip testing.
 *
 * Exports: parseDBCFile, serializeDBCFile
 */

// We import the internal PEG-based line parser from dbc-can.
// The DbcParser class accepts a single line string and produces an AST node.
import DbcParser from 'dbc-can/lib/parser/dbcParser';

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

export interface DBCDatabase {
  version: string;
  messages: Map<number, DBCMessage>;
  nodes: string[];
  valueTables: Map<string, Map<number, string>>;
  attributes: Map<string, DBCAttribute>;
  comments: Map<string, string>;
  newSymbols: string[];
}

export interface DBCMessage {
  id: number;
  name: string;
  dlc: number;
  transmitter: string;
  signals: DBCSignal[];
}

export interface DBCSignal {
  name: string;
  startBit: number;
  bitLength: number;
  byteOrder: 'intel' | 'motorola';
  isSigned: boolean;
  factor: number;
  offset: number;
  min: number;
  max: number;
  unit: string;
  receivers: string[];
  valueTable?: Map<number, string>;
  multiplexIndicator?: string;
}

export interface DBCAttribute {
  name: string;
  type: 'Global' | 'Message' | 'Signal' | 'Node' | 'EnvironmentVariable';
  dataType: 'FLOAT' | 'STRING' | 'ENUM' | 'INT' | 'HEX';
  defaultValue: string | null;
  value: string | null;
  options: string[] | null;
  min: number | null;
  max: number | null;
}

export interface DBCParseError {
  line: number;
  column: number;
  message: string;
}

export interface DBCParseResult {
  database: DBCDatabase | null;
  errors: DBCParseError[];
}

// ---------------------------------------------------------------------------
// Internal dbc-can DbcData type (mirrors the library's internal structure)
// ---------------------------------------------------------------------------

interface DbcCanSignal {
  name: string;
  multiplex: string | null;
  startBit: number;
  length: number;
  endian: 'Intel' | 'Motorola';
  signed: boolean;
  factor: number;
  offset: number;
  min: number;
  max: number;
  unit: string;
  receivingNodes: string[];
  description: string | null;
  valueTable: Map<number, string> | null;
  attributes: Map<string, DbcCanAttribute>;
  dataType?: string;
}

interface DbcCanMessage {
  name: string;
  id: number;
  dlc: number;
  sendingNode: string | null;
  signals: Map<string, DbcCanSignal>;
  description: string | null;
  attributes: Map<string, DbcCanAttribute>;
  signalGroups: Map<string, unknown>;
}

interface DbcCanAttribute {
  name: string;
  type: 'Global' | 'Message' | 'Signal' | 'Node' | 'EnvironmentVariable';
  dataType: 'FLOAT' | 'STRING' | 'ENUM' | 'INT' | 'HEX';
  value: string | null;
  defaultValue: string | null;
  options: string[] | null;
  min: number | null;
  max: number | null;
}

interface DbcCanNode {
  name: string;
  description: string | null;
  attributes: Map<string, DbcCanAttribute>;
}

interface DbcCanData {
  version: string | null;
  messages: Map<string, DbcCanMessage>;
  description: string | null;
  busSpeed: number | null;
  nodes: Map<string, DbcCanNode>;
  valueTables: Map<string, Map<number, string>> | null;
  attributes: Map<string, DbcCanAttribute>;
  newSymbols: string[];
  environmentVariables: Map<string, unknown>;
  networkBridges: Map<number, string[]>;
}


// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

function initDbcData(): DbcCanData {
  return {
    version: null,
    messages: new Map(),
    description: null,
    busSpeed: null,
    nodes: new Map(),
    valueTables: new Map(),
    attributes: new Map(),
    newSymbols: [],
    environmentVariables: new Map(),
    networkBridges: new Map(),
  };
}

/** Check if a line starts with a known DBC keyword (to filter benign parse misses). */
function looksLikeDbcKeyword(line: string): boolean {
  const keywords = [
    'VERSION', 'NS_', 'BS_', 'BU_', 'BO_', 'SG_', 'CM_', 'BA_DEF_DEF_',
    'BA_DEF_', 'BA_', 'VAL_TABLE_', 'VAL_', 'SIG_GROUP_', 'SIG_VALTYPE_',
    'BO_TX_BU_', 'EV_', 'ENVVAR_DATA_',
  ];
  return keywords.some((kw) => line.startsWith(kw));
}

/**
 * Parse DBC file content from a string into a structured DBCDatabase.
 * Uses the dbc-can PEG parser internally, line by line.
 */
export function parseDBCFile(content: string): DBCParseResult {
  const lines = content.split('\n');
  let data = initDbcData();
  const errors: DBCParseError[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    try {
      const parser = new DbcParser(line) as unknown as {
        parseResult: { errs: Array<{ toString(): string }>; ast: unknown };
        updateData: (d: DbcCanData) => DbcCanData;
      };
      const parseErrors = parser.parseResult.errs;
      if (parseErrors.length === 0) {
        data = parser.updateData(data);
      } else {
        const trimmed = line.trim();
        if (trimmed.length > 0 && looksLikeDbcKeyword(trimmed)) {
          errors.push({
            line: i + 1,
            column: 1,
            message: `Syntax error: ${parseErrors.map((e) => e.toString()).join('; ')}`,
          });
        }
      }
    } catch (err) {
      errors.push({
        line: i + 1,
        column: 1,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const database = convertToDBCDatabase(data);
  return { database, errors };
}

/** Convert dbc-can internal data to our public DBCDatabase interface. */
function convertToDBCDatabase(data: DbcCanData): DBCDatabase {
  const messages = new Map<number, DBCMessage>();
  const comments = new Map<string, string>();

  if (data.description) {
    comments.set('', data.description);
  }

  for (const [, msg] of data.messages) {
    const signals: DBCSignal[] = [];
    for (const [, sig] of msg.signals) {
      const signal: DBCSignal = {
        name: sig.name,
        startBit: sig.startBit,
        bitLength: sig.length,
        byteOrder: sig.endian === 'Intel' ? 'intel' : 'motorola',
        isSigned: sig.signed,
        factor: sig.factor,
        offset: sig.offset,
        min: sig.min,
        max: sig.max,
        unit: sig.unit,
        receivers: sig.receivingNodes.filter((n) => n !== ''),
      };
      if (sig.valueTable && sig.valueTable.size > 0) {
        signal.valueTable = new Map(sig.valueTable);
      }
      if (sig.multiplex !== null && sig.multiplex !== '') {
        signal.multiplexIndicator = sig.multiplex;
      }
      if (sig.description) {
        comments.set(`SG_ ${msg.id} ${sig.name}`, sig.description);
      }
      signals.push(signal);
    }

    const message: DBCMessage = {
      id: msg.id,
      name: msg.name,
      dlc: msg.dlc,
      transmitter: msg.sendingNode ?? 'Vector__XXX',
      signals,
    };
    messages.set(msg.id, message);

    if (msg.description) {
      comments.set(`BO_ ${msg.id}`, msg.description);
    }
  }

  const nodes: string[] = [];
  for (const [name, node] of data.nodes) {
    if (name !== '') {
      nodes.push(name);
    }
    if (node.description) {
      comments.set(`BU_ ${name}`, node.description);
    }
  }

  const attributes = new Map<string, DBCAttribute>();
  for (const [name, attr] of data.attributes) {
    attributes.set(name, {
      name: attr.name,
      type: attr.type,
      dataType: attr.dataType,
      defaultValue: attr.defaultValue,
      value: attr.value,
      options: attr.options,
      min: attr.min,
      max: attr.max,
    });
  }

  for (const [, msg] of data.messages) {
    for (const [, attr] of msg.attributes) {
      if (!attributes.has(attr.name)) {
        attributes.set(attr.name, {
          name: attr.name,
          type: attr.type,
          dataType: attr.dataType,
          defaultValue: attr.defaultValue,
          value: attr.value,
          options: attr.options,
          min: attr.min,
          max: attr.max,
        });
      }
    }
    for (const [, sig] of msg.signals) {
      for (const [, attr] of sig.attributes) {
        if (!attributes.has(attr.name)) {
          attributes.set(attr.name, {
            name: attr.name,
            type: attr.type,
            dataType: attr.dataType,
            defaultValue: attr.defaultValue,
            value: attr.value,
            options: attr.options,
            min: attr.min,
            max: attr.max,
          });
        }
      }
    }
  }

  const valueTables = new Map<string, Map<number, string>>();
  if (data.valueTables) {
    for (const [name, table] of data.valueTables) {
      valueTables.set(name, new Map(table));
    }
  }

  return {
    version: data.version ?? '',
    messages,
    nodes,
    valueTables,
    attributes,
    comments,
    newSymbols: [...data.newSymbols],
  };
}


// ---------------------------------------------------------------------------
// Serializer
// ---------------------------------------------------------------------------

function escapeDbcString(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function serializeValueTableEntries(table: Map<number, string>): string {
  const parts: string[] = [];
  for (const [val, desc] of table) {
    parts.push(`${val} "${escapeDbcString(desc)}"`);
  }
  return parts.join(' ') + ' ';
}

function serializeSignal(sig: DBCSignal): string {
  const endian = sig.byteOrder === 'motorola' ? '0' : '1';
  const sign = sig.isSigned ? '-' : '+';
  const nodes = sig.receivers.length > 0 ? sig.receivers.join(',') : 'Vector__XXX';
  const mux = sig.multiplexIndicator ? ` ${sig.multiplexIndicator}` : '';
  return (
    ` SG_ ${sig.name}${mux} : ` +
    `${sig.startBit}|${sig.bitLength}@${endian}${sign} ` +
    `(${sig.factor},${sig.offset}) ` +
    `[${sig.min}|${sig.max}] ` +
    `"${sig.unit}" ${nodes}`
  );
}

function getAttributeTypePrefix(
  type: 'Message' | 'Signal' | 'Node' | 'EnvironmentVariable',
): string {
  switch (type) {
    case 'Message': return 'BO_';
    case 'Signal': return 'SG_';
    case 'Node': return 'BU_';
    case 'EnvironmentVariable': return 'EV_';
  }
}

function serializeAttributeDefinition(attr: DBCAttribute): string {
  const typePrefix = attr.type === 'Global' ? '' : getAttributeTypePrefix(attr.type);
  let line = typePrefix
    ? `BA_DEF_ ${typePrefix} "${attr.name}" ${attr.dataType}`
    : `BA_DEF_ "${attr.name}" ${attr.dataType}`;

  switch (attr.dataType) {
    case 'INT':
    case 'FLOAT':
    case 'HEX':
      line += ` ${attr.min ?? 0} ${attr.max ?? 0};`;
      break;
    case 'ENUM':
      if (attr.options && attr.options.length > 0) {
        const opts = attr.options.map((o) => `"${escapeDbcString(o.trim())}"`).join(',');
        line += ` ${opts};`;
      } else {
        line += ';';
      }
      break;
    case 'STRING':
      line += ' ;';
      break;
  }
  return line;
}

function serializeAttributeDefault(attr: DBCAttribute): string {
  const val = attr.defaultValue ?? '';
  if (attr.dataType === 'STRING' || attr.dataType === 'ENUM') {
    return `BA_DEF_DEF_ "${attr.name}" "${escapeDbcString(val)}";`;
  }
  return `BA_DEF_DEF_ "${attr.name}" ${val};`;
}

function serializeAttributeValue(attr: DBCAttribute): string {
  const val = attr.value ?? '';
  if (attr.dataType === 'STRING') {
    return `BA_ "${attr.name}" "${escapeDbcString(val)}";`;
  }
  return `BA_ "${attr.name}" ${val};`;
}

/**
 * Serialize a DBCDatabase back to valid DBC file text.
 * Produces output compatible with Vector CANdb++ and other DBC tools.
 */
export function serializeDBCFile(db: DBCDatabase): string {
  const lines: string[] = [];

  // VERSION
  lines.push(`VERSION "${db.version}"`);
  lines.push('');

  // NS_ (New Symbols)
  lines.push('NS_:');
  for (const sym of db.newSymbols) {
    lines.push(`\t${sym}`);
  }
  lines.push('');

  // BS_ (Bus Speed)
  lines.push('BS_:');
  lines.push('');

  // BU_ (Nodes)
  if (db.nodes.length > 0) {
    lines.push(`BU_: ${db.nodes.join(' ')}`);
  } else {
    lines.push('BU_:');
  }
  lines.push('');

  // VAL_TABLE_ (Global value tables)
  for (const [name, table] of db.valueTables) {
    const entries = serializeValueTableEntries(table);
    lines.push(`VAL_TABLE_ ${name} ${entries};`);
  }
  if (db.valueTables.size > 0) {
    lines.push('');
  }

  // BO_ + SG_ (Messages and Signals)
  const sortedMessages = [...db.messages.entries()].sort(([a], [b]) => a - b);
  for (const [, msg] of sortedMessages) {
    lines.push(`BO_ ${msg.id} ${msg.name}: ${msg.dlc} ${msg.transmitter}`);
    for (const sig of msg.signals) {
      lines.push(serializeSignal(sig));
    }
    lines.push('');
  }

  // CM_ (Comments)
  const globalComment = db.comments.get('');
  if (globalComment) {
    lines.push(`CM_ "${escapeDbcString(globalComment)}" ;`);
  }
  for (const [key, comment] of db.comments) {
    if (key === '') continue;
    if (key.startsWith('BO_ ')) {
      const id = key.slice(4);
      lines.push(`CM_ BO_ ${id} "${escapeDbcString(comment)}" ;`);
    } else if (key.startsWith('SG_ ')) {
      const rest = key.slice(4);
      const spaceIdx = rest.indexOf(' ');
      const id = rest.slice(0, spaceIdx);
      const sigName = rest.slice(spaceIdx + 1);
      lines.push(`CM_ SG_ ${id} ${sigName} "${escapeDbcString(comment)}" ;`);
    } else if (key.startsWith('BU_ ')) {
      const nodeName = key.slice(4);
      lines.push(`CM_ BU_ ${nodeName} "${escapeDbcString(comment)}" ;`);
    }
  }

  // BA_DEF_ (Attribute definitions)
  for (const [, attr] of db.attributes) {
    lines.push(serializeAttributeDefinition(attr));
  }

  // BA_DEF_DEF_ (Attribute defaults)
  for (const [, attr] of db.attributes) {
    if (attr.defaultValue !== null) {
      lines.push(serializeAttributeDefault(attr));
    }
  }

  // BA_ (Attribute values)
  for (const [, attr] of db.attributes) {
    if (attr.value !== null && attr.value !== attr.defaultValue) {
      lines.push(serializeAttributeValue(attr));
    }
  }
  if (db.attributes.size > 0) {
    lines.push('');
  }

  // VAL_ (Signal value tables)
  for (const [, msg] of sortedMessages) {
    for (const sig of msg.signals) {
      if (sig.valueTable && sig.valueTable.size > 0) {
        const entries = serializeValueTableEntries(sig.valueTable);
        lines.push(`VAL_ ${msg.id} ${sig.name} ${entries};`);
      }
    }
  }

  lines.push('');
  return lines.join('\n');
}
