/**
 * Project Configuration Types — Component 9
 *
 * Type definitions for the complete project configuration including
 * hardware, databases, filters, workspace layout, visualization,
 * theme, desktop presets, signal watch, and XCP session parameters.
 *
 * Requirements: 13.1, 13.4, 13.5
 */

import type { FilterRule } from '@/lib/filters/filter-engine';
import type { VisualizationConfig } from '@/lib/visualization/types';

// ---------------------------------------------------------------------------
// Hardware Configuration
// ---------------------------------------------------------------------------

export interface HardwareConfig {
  adapterId: string;
  protocol: string;
  canBaudRate?: number;
  canFdArbitrationRate?: number;
  canFdDataRate?: number;
  linBaudRate?: number;
}

// ---------------------------------------------------------------------------
// Database Configuration
// ---------------------------------------------------------------------------

export interface DatabaseConfig {
  filename: string;
  type: 'dbc' | 'ldf' | 'a2l' | 'arxml';
  content?: string;
}

// ---------------------------------------------------------------------------
// Message Window Configuration
// ---------------------------------------------------------------------------

export interface MessageWindowConfig {
  displayMode: 'append' | 'overwrite';
  timestampMode: 'system' | 'absolute' | 'relative';
  numericMode: 'decimal' | 'hexadecimal';
  maxEntries: number;
  refreshThrottle: number;
}


// ---------------------------------------------------------------------------
// Workspace & Desktop Presets
// ---------------------------------------------------------------------------

/** Serialized dockview layout stored as a plain JSON-compatible object. */
export interface WorkspaceLayout {
  /** Serialized dockview JSON model. */
  dockviewLayout: Record<string, unknown>;
  /** Name of the currently applied desktop preset, if any. */
  activePreset?: string;
}

export interface DesktopPreset {
  name: string;
  description?: string;
  /** Serialized dockview layout for this preset. */
  dockviewLayout: Record<string, unknown>;
  /** Per-panel configuration keyed by panel id. */
  panelConfigs: Record<string, Record<string, unknown>>;
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

export type ThemeChoice = 'light' | 'dark' | 'dark-blue';

// ---------------------------------------------------------------------------
// Signal Watch Configuration
// ---------------------------------------------------------------------------

export interface SignalWatchConfig {
  signals: string[];
  groups: Record<string, string[]>;
  refreshRate: number;
}

// ---------------------------------------------------------------------------
// XCP Session Configuration (Stable phase)
// ---------------------------------------------------------------------------

export interface XCPSessionConfig {
  transportLayer: 'can' | 'ethernet';
  maxCto: number;
  maxDto: number;
  /** A2L file reference for measurement/calibration definitions. */
  a2lFilename?: string;
}

// ---------------------------------------------------------------------------
// Project Configuration (top-level)
// ---------------------------------------------------------------------------

export interface ProjectConfiguration {
  version: string;
  name: string;
  hardware: HardwareConfig[];
  databases: DatabaseConfig[];
  filters: FilterRule[];
  messageWindow: MessageWindowConfig;
  visualization: VisualizationConfig;
  workspace: WorkspaceLayout;
  desktopPresets: DesktopPreset[];
  theme: ThemeChoice;
  signalWatch: SignalWatchConfig;
  xcpSession?: XCPSessionConfig;
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export const DEFAULT_MESSAGE_WINDOW_CONFIG: MessageWindowConfig = {
  displayMode: 'append',
  timestampMode: 'absolute',
  numericMode: 'hexadecimal',
  maxEntries: 10_000,
  refreshThrottle: 1,
};

export const DEFAULT_SIGNAL_WATCH_CONFIG: SignalWatchConfig = {
  signals: [],
  groups: {},
  refreshRate: 10,
};

export const DEFAULT_WORKSPACE_LAYOUT: WorkspaceLayout = {
  dockviewLayout: {},
};
