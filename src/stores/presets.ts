/**
 * Presets Zustand Store
 *
 * Manages desktop presets: built-in + user custom presets,
 * switching, import/export as JSON.
 *
 * Requirements: 13.8
 */

import { create } from 'zustand';
import type { DesktopPreset } from '@/lib/config/types';
import { BUILT_IN_PRESETS, BUILT_IN_PRESET_NAMES } from '@/lib/workspace/presets';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface PresetState {
  /** All available presets (built-in first, then user custom). */
  presets: DesktopPreset[];

  /** Name of the currently active preset, or null if none. */
  activePreset: string | null;

  /** Add a user-created preset. Throws if name collides with built-in. */
  addPreset: (preset: DesktopPreset) => void;

  /** Remove a user preset by name. Built-in presets cannot be removed. */
  removePreset: (name: string) => void;

  /** Switch the active preset by name. */
  switchPreset: (name: string) => void;

  /** Export a preset as a JSON string. Returns empty string if not found. */
  exportPreset: (name: string) => string;

  /** Import a preset from a JSON string. Throws on invalid JSON. */
  importPreset: (json: string) => void;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function isValidPreset(value: unknown): value is DesktopPreset {
  if (typeof value !== 'object' || value === null) return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.name === 'string' &&
    obj.name.length > 0 &&
    typeof obj.dockviewLayout === 'object' &&
    obj.dockviewLayout !== null &&
    typeof obj.panelConfigs === 'object' &&
    obj.panelConfigs !== null
  );
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const usePresetStore = create<PresetState>((set, get) => ({
  presets: [...BUILT_IN_PRESETS],
  activePreset: null,

  addPreset: (preset) => {
    if (BUILT_IN_PRESET_NAMES.has(preset.name)) {
      throw new Error(`Cannot add preset "${preset.name}": name is reserved for a built-in preset`);
    }
    const { presets } = get();
    // Replace if a user preset with the same name already exists
    const filtered = presets.filter(
      (p) => p.name !== preset.name || BUILT_IN_PRESET_NAMES.has(p.name),
    );
    set({ presets: [...filtered, structuredClone(preset)] });
  },

  removePreset: (name) => {
    if (BUILT_IN_PRESET_NAMES.has(name)) return; // silently ignore built-in removal
    const { presets, activePreset } = get();
    set({
      presets: presets.filter((p) => p.name !== name),
      activePreset: activePreset === name ? null : activePreset,
    });
  },

  switchPreset: (name) => {
    const { presets } = get();
    const found = presets.find((p) => p.name === name);
    if (!found) {
      throw new Error(`Preset "${name}" not found`);
    }
    set({ activePreset: name });
  },

  exportPreset: (name) => {
    const { presets } = get();
    const found = presets.find((p) => p.name === name);
    if (!found) return '';
    return JSON.stringify(found, null, 2);
  },

  importPreset: (json) => {
    const parsed: unknown = JSON.parse(json);
    if (!isValidPreset(parsed)) {
      throw new Error('Invalid preset format: must have name, dockviewLayout, and panelConfigs');
    }
    get().addPreset(parsed);
  },
}));
