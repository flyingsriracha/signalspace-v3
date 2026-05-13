/**
 * Desktop Presets — Workspace Module
 *
 * Built-in presets (Measurement, Analysis, Diagnostics) and helper
 * functions for creating and applying desktop presets.
 *
 * Requirements: 13.8
 */

import type { DesktopPreset, WorkspaceLayout } from '@/lib/config/types';

// ---------------------------------------------------------------------------
// Built-in Presets
// ---------------------------------------------------------------------------

const MEASUREMENT_PRESET: DesktopPreset = {
  name: 'Measurement',
  description: 'Message window, visualization, and signal watch for live measurement sessions',
  dockviewLayout: {
    grid: {
      root: { type: 'branch', data: [
        { type: 'leaf', data: { id: 'message-window', views: ['message-window'] } },
        { type: 'leaf', data: { id: 'visualization', views: ['visualization'] } },
        { type: 'leaf', data: { id: 'signal-watch', views: ['signal-watch'] } },
      ]},
      orientation: 'HORIZONTAL',
    },
    panels: {
      'message-window': { id: 'message-window', contentComponent: 'message-window', title: 'Message Window' },
      'visualization': { id: 'visualization', contentComponent: 'visualization', title: 'Visualization' },
      'signal-watch': { id: 'signal-watch', contentComponent: 'signal-watch', title: 'Signal Watch' },
    },
  },
  panelConfigs: {
    'message-window': { displayMode: 'append', timestampMode: 'absolute', numericMode: 'hexadecimal' },
    'visualization': { timeWindow: 10, refreshRate: 30 },
    'signal-watch': { refreshRate: 10 },
  },
};

const ANALYSIS_PRESET: DesktopPreset = {
  name: 'Analysis',
  description: 'Visualization, replay, and signal watch for offline data analysis',
  dockviewLayout: {
    grid: {
      root: { type: 'branch', data: [
        { type: 'leaf', data: { id: 'visualization', views: ['visualization'] } },
        { type: 'leaf', data: { id: 'replay', views: ['replay'] } },
        { type: 'leaf', data: { id: 'signal-watch', views: ['signal-watch'] } },
      ]},
      orientation: 'HORIZONTAL',
    },
    panels: {
      'visualization': { id: 'visualization', contentComponent: 'visualization', title: 'Visualization' },
      'replay': { id: 'replay', contentComponent: 'replay', title: 'Replay' },
      'signal-watch': { id: 'signal-watch', contentComponent: 'signal-watch', title: 'Signal Watch' },
    },
  },
  panelConfigs: {
    'visualization': { timeWindow: 60, refreshRate: 30 },
    'replay': { speed: 1, loop: false },
    'signal-watch': { refreshRate: 10 },
  },
};

const DIAGNOSTICS_PRESET: DesktopPreset = {
  name: 'Diagnostics',
  description: 'Message window and filter panel for diagnostic workflows',
  dockviewLayout: {
    grid: {
      root: { type: 'branch', data: [
        { type: 'leaf', data: { id: 'message-window', views: ['message-window'] } },
        { type: 'leaf', data: { id: 'filter-panel', views: ['filter-panel'] } },
      ]},
      orientation: 'HORIZONTAL',
    },
    panels: {
      'message-window': { id: 'message-window', contentComponent: 'message-window', title: 'Message Window' },
      'filter-panel': { id: 'filter-panel', contentComponent: 'filter-panel', title: 'Filter Panel' },
    },
  },
  panelConfigs: {
    'message-window': { displayMode: 'overwrite', timestampMode: 'absolute', numericMode: 'hexadecimal' },
    'filter-panel': {},
  },
};

/**
 * The three built-in desktop presets shipped with SignalSpace.
 * These cannot be removed by the user.
 */
export const BUILT_IN_PRESETS: readonly DesktopPreset[] = [
  MEASUREMENT_PRESET,
  ANALYSIS_PRESET,
  DIAGNOSTICS_PRESET,
] as const;

/** Set of built-in preset names for quick lookup. */
export const BUILT_IN_PRESET_NAMES: ReadonlySet<string> = new Set(
  BUILT_IN_PRESETS.map((p) => p.name),
);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Create a new desktop preset from a layout and panel configs.
 */
export function createPreset(
  name: string,
  layout: Record<string, unknown>,
  panelConfigs: Record<string, Record<string, unknown>>,
): DesktopPreset {
  return {
    name,
    dockviewLayout: structuredClone(layout),
    panelConfigs: structuredClone(panelConfigs),
  };
}

/**
 * Convert a DesktopPreset into a WorkspaceLayout that can be applied
 * to the dockview layout manager.
 */
export function applyPreset(preset: DesktopPreset): WorkspaceLayout {
  return {
    dockviewLayout: structuredClone(preset.dockviewLayout),
    activePreset: preset.name,
  };
}
