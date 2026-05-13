/**
 * Project Zustand Store
 *
 * Manages project configuration lifecycle: save (JSON download),
 * load (file picker), dirty tracking, and missing hardware detection.
 *
 * Requirements: 13.2, 13.3, 13.7
 */

import { create } from 'zustand';
import {
  serializeProjectConfig,
  deserializeProjectConfig,
} from '@/lib/config/project';
import type { ProjectConfiguration, HardwareConfig } from '@/lib/config/types';
import { useHardwareStore } from '@/stores/hardware';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface MissingHardwareEntry {
  adapterId: string;
  protocol: string;
}

interface ProjectState {
  /** Currently loaded project configuration, or null if none loaded. */
  currentProject: ProjectConfiguration | null;

  /** True when the project has unsaved changes. */
  isDirty: boolean;

  /** Hardware referenced by the project but not currently connected. */
  missingHardware: MissingHardwareEntry[];

  /** Serialize the current project and trigger a browser file download. */
  saveProject: () => void;

  /** Deserialize a JSON string, validate, restore settings, and detect missing hardware. */
  loadProject: (json: string) => void;

  /** Compare project hardware config against connected adapters. */
  getMissingHardware: (hardware: HardwareConfig[]) => MissingHardwareEntry[];

  /** Mark the project as having unsaved changes. */
  markDirty: () => void;

  /** Clear the current project. */
  clearProject: () => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Trigger a browser download of a text blob.
 * Extracted for testability — tests can override via dependency injection.
 */
export function triggerDownload(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useProjectStore = create<ProjectState>((set, get) => ({
  currentProject: null,
  isDirty: false,
  missingHardware: [],

  saveProject: () => {
    const { currentProject } = get();
    if (!currentProject) return;

    const json = serializeProjectConfig(currentProject);
    const safeName = currentProject.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `${safeName}.signalspace.json`;
    triggerDownload(json, filename);
    set({ isDirty: false });
  },

  loadProject: (json: string) => {
    const config = deserializeProjectConfig(json);
    const missing = get().getMissingHardware(config.hardware);
    set({
      currentProject: config,
      isDirty: false,
      missingHardware: missing,
    });
  },

  getMissingHardware: (hardware: HardwareConfig[]): MissingHardwareEntry[] => {
    const connectedIds = new Set(
      useHardwareStore.getState().adapters.map((a) => a.adapterId),
    );
    return hardware
      .filter((hw) => !connectedIds.has(hw.adapterId))
      .map((hw) => ({ adapterId: hw.adapterId, protocol: hw.protocol }));
  },

  markDirty: () => set({ isDirty: true }),

  clearProject: () =>
    set({ currentProject: null, isDirty: false, missingHardware: [] }),
}));
