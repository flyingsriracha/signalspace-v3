/**
 * Project Configuration Serialization/Deserialization — Component 9
 *
 * Exports `serializeProjectConfig()` and `deserializeProjectConfig()`
 * for round-trip JSON persistence of the full project configuration.
 *
 * Requirements: 13.1, 13.4, 13.5
 */

import type { ProjectConfiguration, ThemeChoice } from './types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CURRENT_VERSION = '1.0.0';

const VALID_THEMES: ReadonlySet<ThemeChoice> = new Set(['light', 'dark', 'dark-blue']);

const VALID_DB_TYPES: ReadonlySet<string> = new Set(['dbc', 'ldf', 'a2l', 'arxml']);

const VALID_DISPLAY_MODES: ReadonlySet<string> = new Set(['append', 'overwrite']);

const VALID_TIMESTAMP_MODES: ReadonlySet<string> = new Set(['system', 'absolute', 'relative']);

const VALID_NUMERIC_MODES: ReadonlySet<string> = new Set(['decimal', 'hexadecimal']);

const VALID_FILTER_TYPES: ReadonlySet<string> = new Set(['pass', 'stop']);

const VALID_XCP_TRANSPORTS: ReadonlySet<string> = new Set(['can', 'ethernet']);

const VALID_EASING_TYPES: ReadonlySet<string> = new Set(['spring']);


// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

/**
 * Serialize a `ProjectConfiguration` to a formatted JSON string.
 *
 * @throws {Error} if the configuration fails validation.
 */
export function serializeProjectConfig(config: ProjectConfiguration): string {
  validateProjectConfig(config);
  return JSON.stringify(config, null, 2);
}

// ---------------------------------------------------------------------------
// Deserialization
// ---------------------------------------------------------------------------

/**
 * Deserialize a JSON string into a validated `ProjectConfiguration`.
 *
 * @throws {Error} if the JSON is malformed or the configuration is invalid.
 */
export function deserializeProjectConfig(json: string): ProjectConfiguration {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('Invalid JSON: unable to parse project configuration');
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('Project configuration must be a JSON object');
  }

  const obj = raw as Record<string, unknown>;
  const config = buildProjectConfig(obj);
  validateProjectConfig(config);
  return config;
}

// ---------------------------------------------------------------------------
// Builder — coerce parsed JSON into typed ProjectConfiguration
// ---------------------------------------------------------------------------

function buildProjectConfig(obj: Record<string, unknown>): ProjectConfiguration {
  return {
    version: requireString(obj, 'version'),
    name: requireString(obj, 'name'),
    hardware: requireArray(obj, 'hardware').map(validateHardwareConfig),
    databases: requireArray(obj, 'databases').map(validateDatabaseConfig),
    filters: requireArray(obj, 'filters').map(validateFilterRule),
    messageWindow: validateMessageWindowConfig(requireObject(obj, 'messageWindow')),
    visualization: validateVisualizationConfig(requireObject(obj, 'visualization')),
    workspace: validateWorkspaceLayout(requireObject(obj, 'workspace')),
    desktopPresets: requireArray(obj, 'desktopPresets').map(validateDesktopPreset),
    theme: validateTheme(obj.theme),
    signalWatch: validateSignalWatchConfig(requireObject(obj, 'signalWatch')),
    ...(obj.xcpSession !== undefined && obj.xcpSession !== null
      ? { xcpSession: validateXCPSessionConfig(requireObject(obj, 'xcpSession')) }
      : {}),
  };
}


// ---------------------------------------------------------------------------
// Sub-validators
// ---------------------------------------------------------------------------

function validateHardwareConfig(raw: unknown): ProjectConfiguration['hardware'][number] {
  const obj = asObject(raw, 'hardware entry');
  return {
    adapterId: requireString(obj, 'adapterId'),
    protocol: requireString(obj, 'protocol'),
    ...(obj.canBaudRate !== undefined ? { canBaudRate: requireNumber(obj, 'canBaudRate') } : {}),
    ...(obj.canFdArbitrationRate !== undefined ? { canFdArbitrationRate: requireNumber(obj, 'canFdArbitrationRate') } : {}),
    ...(obj.canFdDataRate !== undefined ? { canFdDataRate: requireNumber(obj, 'canFdDataRate') } : {}),
    ...(obj.linBaudRate !== undefined ? { linBaudRate: requireNumber(obj, 'linBaudRate') } : {}),
  };
}

function validateDatabaseConfig(raw: unknown): ProjectConfiguration['databases'][number] {
  const obj = asObject(raw, 'database entry');
  const dbType = requireString(obj, 'type');
  if (!VALID_DB_TYPES.has(dbType)) {
    throw new Error(`Invalid database type "${dbType}", expected one of: ${[...VALID_DB_TYPES].join(', ')}`);
  }
  return {
    filename: requireString(obj, 'filename'),
    type: dbType as ProjectConfiguration['databases'][number]['type'],
    ...(obj.content !== undefined ? { content: requireString(obj, 'content') } : {}),
  };
}

function validateFilterRule(raw: unknown): ProjectConfiguration['filters'][number] {
  const obj = asObject(raw, 'filter rule');
  const filterType = requireString(obj, 'type');
  if (!VALID_FILTER_TYPES.has(filterType)) {
    throw new Error(`Invalid filter type "${filterType}", expected "pass" or "stop"`);
  }
  const criteria = asObject(obj.criteria, 'filter criteria');
  return {
    id: requireString(obj, 'id'),
    name: requireString(obj, 'name'),
    type: filterType as 'pass' | 'stop',
    enabled: requireBoolean(obj, 'enabled'),
    priority: requireNumber(obj, 'priority'),
    criteria: {
      ...(criteria.idMin !== undefined ? { idMin: requireNumber(criteria, 'idMin') } : {}),
      ...(criteria.idMax !== undefined ? { idMax: requireNumber(criteria, 'idMax') } : {}),
      ...(criteria.channel !== undefined ? { channel: requireNumber(criteria, 'channel') } : {}),
      ...(criteria.direction !== undefined ? { direction: requireString(criteria, 'direction') as 'rx' | 'tx' } : {}),
      ...(criteria.frameType !== undefined ? { frameType: requireString(criteria, 'frameType') as 'can' | 'canfd' | 'lin' | 'ethernet' } : {}),
    },
  };
}

function validateMessageWindowConfig(obj: Record<string, unknown>): ProjectConfiguration['messageWindow'] {
  const displayMode = requireString(obj, 'displayMode');
  if (!VALID_DISPLAY_MODES.has(displayMode)) {
    throw new Error(`Invalid displayMode "${displayMode}"`);
  }
  const timestampMode = requireString(obj, 'timestampMode');
  if (!VALID_TIMESTAMP_MODES.has(timestampMode)) {
    throw new Error(`Invalid timestampMode "${timestampMode}"`);
  }
  const numericMode = requireString(obj, 'numericMode');
  if (!VALID_NUMERIC_MODES.has(numericMode)) {
    throw new Error(`Invalid numericMode "${numericMode}"`);
  }
  return {
    displayMode: displayMode as 'append' | 'overwrite',
    timestampMode: timestampMode as 'system' | 'absolute' | 'relative',
    numericMode: numericMode as 'decimal' | 'hexadecimal',
    maxEntries: requireNumber(obj, 'maxEntries'),
    refreshThrottle: requireNumber(obj, 'refreshThrottle'),
  };
}

function validateVisualizationConfig(obj: Record<string, unknown>): ProjectConfiguration['visualization'] {
  const signals = requireArray(obj, 'signals').map((s) => {
    const so = asObject(s, 'signal trace config');
    return {
      signalName: requireString(so, 'signalName'),
      color: requireString(so, 'color'),
      yAxisId: requireString(so, 'yAxisId'),
      ...(so.yMin !== undefined ? { yMin: requireNumber(so, 'yMin') } : {}),
      ...(so.yMax !== undefined ? { yMax: requireNumber(so, 'yMax') } : {}),
      ...(so.timeAxisId !== undefined ? { timeAxisId: requireString(so, 'timeAxisId') } : {}),
    };
  });
  const easingObj = asObject(obj.easingConfig, 'easingConfig');
  const easingType = requireString(easingObj, 'type');
  if (!VALID_EASING_TYPES.has(easingType)) {
    throw new Error(`Invalid easing type "${easingType}"`);
  }
  return {
    signals,
    timeWindow: requireNumber(obj, 'timeWindow'),
    refreshRate: requireNumber(obj, 'refreshRate'),
    easingConfig: {
      type: easingType as 'spring',
      stiffness: requireNumber(easingObj, 'stiffness'),
      damping: requireNumber(easingObj, 'damping'),
      mass: requireNumber(easingObj, 'mass'),
    },
    touchEnabled: requireBoolean(obj, 'touchEnabled'),
  };
}

function validateWorkspaceLayout(obj: Record<string, unknown>): ProjectConfiguration['workspace'] {
  return {
    dockviewLayout: asObject(obj.dockviewLayout, 'dockviewLayout') as Record<string, unknown>,
    ...(obj.activePreset !== undefined ? { activePreset: requireString(obj, 'activePreset') } : {}),
  };
}

function validateDesktopPreset(raw: unknown): ProjectConfiguration['desktopPresets'][number] {
  const obj = asObject(raw, 'desktop preset');
  return {
    name: requireString(obj, 'name'),
    ...(obj.description !== undefined ? { description: requireString(obj, 'description') } : {}),
    dockviewLayout: asObject(obj.dockviewLayout, 'preset dockviewLayout') as Record<string, unknown>,
    panelConfigs: asObject(obj.panelConfigs, 'preset panelConfigs') as Record<string, Record<string, unknown>>,
  };
}

function validateTheme(raw: unknown): ThemeChoice {
  if (typeof raw !== 'string' || !VALID_THEMES.has(raw as ThemeChoice)) {
    throw new Error(`Invalid theme "${String(raw)}", expected one of: ${[...VALID_THEMES].join(', ')}`);
  }
  return raw as ThemeChoice;
}

function validateSignalWatchConfig(obj: Record<string, unknown>): ProjectConfiguration['signalWatch'] {
  const signals = requireArray(obj, 'signals').map((s) => {
    if (typeof s !== 'string') throw new Error('signalWatch.signals entries must be strings');
    return s;
  });
  const groups = asObject(obj.groups, 'signalWatch.groups') as Record<string, unknown>;
  const typedGroups: Record<string, string[]> = {};
  for (const [key, val] of Object.entries(groups)) {
    if (!Array.isArray(val) || !val.every((v) => typeof v === 'string')) {
      throw new Error(`signalWatch.groups["${key}"] must be an array of strings`);
    }
    typedGroups[key] = val as string[];
  }
  return {
    signals,
    groups: typedGroups,
    refreshRate: requireNumber(obj, 'refreshRate'),
  };
}

function validateXCPSessionConfig(obj: Record<string, unknown>): NonNullable<ProjectConfiguration['xcpSession']> {
  const transport = requireString(obj, 'transportLayer');
  if (!VALID_XCP_TRANSPORTS.has(transport)) {
    throw new Error(`Invalid XCP transport "${transport}", expected "can" or "ethernet"`);
  }
  return {
    transportLayer: transport as 'can' | 'ethernet',
    maxCto: requireNumber(obj, 'maxCto'),
    maxDto: requireNumber(obj, 'maxDto'),
    ...(obj.a2lFilename !== undefined ? { a2lFilename: requireString(obj, 'a2lFilename') } : {}),
  };
}


// ---------------------------------------------------------------------------
// Top-level validation
// ---------------------------------------------------------------------------

function validateProjectConfig(config: ProjectConfiguration): void {
  if (!config.version) throw new Error('version is required');
  if (!config.name) throw new Error('name is required');
  if (!VALID_THEMES.has(config.theme)) {
    throw new Error(`Invalid theme "${config.theme}"`);
  }
  if (!Array.isArray(config.hardware)) throw new Error('hardware must be an array');
  if (!Array.isArray(config.databases)) throw new Error('databases must be an array');
  if (!Array.isArray(config.filters)) throw new Error('filters must be an array');
  if (!Array.isArray(config.desktopPresets)) throw new Error('desktopPresets must be an array');
}

// ---------------------------------------------------------------------------
// Primitive extraction helpers
// ---------------------------------------------------------------------------

function asObject(val: unknown, label: string): Record<string, unknown> {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return val as Record<string, unknown>;
}

function requireString(obj: Record<string, unknown>, key: string): string {
  const val = obj[key];
  if (typeof val !== 'string') {
    throw new Error(`"${key}" must be a string, got ${typeof val}`);
  }
  return val;
}

function requireNumber(obj: Record<string, unknown>, key: string): number {
  const val = obj[key];
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new Error(`"${key}" must be a finite number, got ${String(val)}`);
  }
  return val;
}

function requireBoolean(obj: Record<string, unknown>, key: string): boolean {
  const val = obj[key];
  if (typeof val !== 'boolean') {
    throw new Error(`"${key}" must be a boolean, got ${typeof val}`);
  }
  return val;
}

function requireArray(obj: Record<string, unknown>, key: string): unknown[] {
  const val = obj[key];
  if (!Array.isArray(val)) {
    throw new Error(`"${key}" must be an array`);
  }
  return val;
}

function requireObject(obj: Record<string, unknown>, key: string): Record<string, unknown> {
  return asObject(obj[key], key);
}

export { CURRENT_VERSION };
