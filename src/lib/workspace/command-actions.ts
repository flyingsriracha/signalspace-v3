/**
 * Command Actions — Workspace Module
 *
 * Defines all actions available in the Command Bar.
 * Each action has an id, label, category, and optional icon.
 *
 * Requirements: 21.8
 */

import { PANEL_REGISTRY } from './manager';
import { BUILT_IN_PRESETS } from './presets';

export interface CommandAction {
  readonly id: string;
  readonly label: string;
  readonly category: 'panel' | 'measurement' | 'theme' | 'preset';
  readonly icon?: string;
  readonly shortcut?: string;
}

/** Build the full list of command actions from registries. */
export function buildCommandActions(): CommandAction[] {
  const actions: CommandAction[] = [];

  // Panel actions
  for (const reg of PANEL_REGISTRY) {
    actions.push({
      id: `panel:${reg.id}`,
      label: `Open ${reg.title}`,
      category: 'panel',
      icon: reg.icon,
    });
  }

  // Measurement controls
  actions.push(
    { id: 'measurement:start', label: 'Start Measurement', category: 'measurement', icon: 'play', shortcut: 'F5' },
    { id: 'measurement:stop', label: 'Stop Measurement', category: 'measurement', icon: 'square', shortcut: 'F5' },
    { id: 'measurement:record', label: 'Toggle Recording', category: 'measurement', icon: 'circle-dot', shortcut: 'F6' },
  );

  // Theme actions
  actions.push(
    { id: 'theme:light', label: 'Switch to Light Theme', category: 'theme', icon: 'sun' },
    { id: 'theme:dark', label: 'Switch to Dark Theme', category: 'theme', icon: 'moon' },
    { id: 'theme:dark-blue', label: 'Switch to Dark Blue Theme', category: 'theme', icon: 'monitor' },
  );

  // Preset actions
  for (const preset of BUILT_IN_PRESETS) {
    actions.push({
      id: `preset:${preset.name}`,
      label: `Apply ${preset.name} Preset`,
      category: 'preset',
      icon: 'layout-dashboard',
    });
  }

  return actions;
}

/**
 * Parse a command action id to extract the category and value.
 */
export function parseActionId(id: string): { category: string; value: string } {
  const colonIndex = id.indexOf(':');
  if (colonIndex === -1) return { category: id, value: '' };
  return {
    category: id.slice(0, colonIndex),
    value: id.slice(colonIndex + 1),
  };
}
