/**
 * Signal Watch Zustand Store
 *
 * Manages watched signals, their current values, min/max tracking,
 * signal grouping, and visualization queue.
 * Uses the SignalDecoder from the database store to decode incoming frames.
 *
 * Requirements: 17.1, 17.4, 17.5
 */

import { create } from 'zustand';
import type { TimestampedFrame } from '@/types/frames';
import { useDatabaseStore } from '@/stores/database';
import { extractSignal } from '@/lib/protocols/signal-decoder';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SignalWatchEntry {
  signalName: string;
  messageName: string;
  currentRaw: number;
  currentEngineering: number;
  unit: string;
  min: number;
  max: number;
  lastChanged: number;
  group?: string;
}

export interface SignalWatchConfig {
  signals: string[];
  groups: Map<string, string[]>;
  refreshRate: number;
}

// ---------------------------------------------------------------------------
// Store Interface
// ---------------------------------------------------------------------------

interface SignalWatchState {
  watchedSignals: Map<string, SignalWatchEntry>;
  config: SignalWatchConfig;

  /** Whether auto-group-by-message is active. */
  groupByMessage: boolean;

  /** Signals queued for visualization (Req 17.4). */
  visualizationQueue: Set<string>;

  addSignal: (signalName: string, messageName: string) => void;
  removeSignal: (signalName: string) => void;
  updateSignalValues: (frame: TimestampedFrame) => void;
  clearAll: () => void;
  resetMinMax: () => void;

  /** Grouping actions (Req 17.5). */
  createGroup: (groupName: string) => void;
  removeGroup: (groupName: string) => void;
  setSignalGroup: (signalName: string, groupName: string) => void;
  setGroupByMessage: (enabled: boolean) => void;

  /** Visualization actions (Req 17.4). */
  addToVisualization: (signalName: string) => void;
  removeFromVisualization: (signalName: string) => void;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useSignalWatchStore = create<SignalWatchState>((set, get) => ({
  watchedSignals: new Map(),
  config: {
    signals: [],
    groups: new Map(),
    refreshRate: 30,
  },
  groupByMessage: false,
  visualizationQueue: new Set(),

  addSignal: (signalName, messageName) => {
    const { watchedSignals, config } = get();
    if (watchedSignals.has(signalName)) return;

    // Look up unit from loaded database
    const db = useDatabaseStore.getState().loadedDatabase;
    let unit = '';
    if (db) {
      for (const [, msg] of db.messages) {
        if (msg.name === messageName) {
          const sig = msg.signals.find((s) => s.name === signalName);
          if (sig) {
            unit = sig.unit;
          }
          break;
        }
      }
    }

    const entry: SignalWatchEntry = {
      signalName,
      messageName,
      currentRaw: 0,
      currentEngineering: 0,
      unit,
      min: Infinity,
      max: -Infinity,
      lastChanged: 0,
      group: get().groupByMessage ? messageName : undefined,
    };

    const next = new Map(watchedSignals);
    next.set(signalName, entry);

    set({
      watchedSignals: next,
      config: {
        ...config,
        signals: [...config.signals, signalName],
      },
    });
  },

  removeSignal: (signalName) => {
    const { watchedSignals, config } = get();
    if (!watchedSignals.has(signalName)) return;

    const next = new Map(watchedSignals);
    next.delete(signalName);

    set({
      watchedSignals: next,
      config: {
        ...config,
        signals: config.signals.filter((s) => s !== signalName),
      },
    });
  },

  updateSignalValues: (frame) => {
    if (frame.type === 'ethernet') return;

    const db = useDatabaseStore.getState().loadedDatabase;
    if (!db) return;

    const msg = db.messages.get(frame.id);
    if (!msg) return;

    const { watchedSignals } = get();
    let changed = false;
    const next = new Map(watchedSignals);

    for (const dbcSignal of msg.signals) {
      const entry = next.get(dbcSignal.name);
      if (!entry) continue;

      const extracted = extractSignal(frame.data, dbcSignal);
      const raw = extracted.raw;
      const eng = extracted.physical;

      const prevRaw = entry.currentRaw;
      const newMin = Math.min(entry.min === Infinity ? eng : entry.min, eng);
      const newMax = Math.max(entry.max === -Infinity ? eng : entry.max, eng);
      const valueChanged = raw !== prevRaw;

      const updated: SignalWatchEntry = {
        ...entry,
        currentRaw: raw,
        currentEngineering: eng,
        min: newMin,
        max: newMax,
        lastChanged: valueChanged ? frame.timestamp : entry.lastChanged,
      };

      next.set(dbcSignal.name, updated);
      changed = true;
    }

    if (changed) {
      set({ watchedSignals: next });
    }
  },

  clearAll: () => {
    set({
      watchedSignals: new Map(),
      config: {
        signals: [],
        groups: new Map(),
        refreshRate: get().config.refreshRate,
      },
      visualizationQueue: new Set(),
    });
  },

  resetMinMax: () => {
    const { watchedSignals } = get();
    const next = new Map<string, SignalWatchEntry>();
    for (const [key, entry] of watchedSignals) {
      next.set(key, {
        ...entry,
        min: entry.currentEngineering,
        max: entry.currentEngineering,
      });
    }
    set({ watchedSignals: next });
  },

  // -- Grouping actions (Req 17.5) ------------------------------------------

  createGroup: (groupName) => {
    const { config } = get();
    if (config.groups.has(groupName)) return;
    const nextGroups = new Map(config.groups);
    nextGroups.set(groupName, []);
    set({ config: { ...config, groups: nextGroups } });
  },

  removeGroup: (groupName) => {
    const { config, watchedSignals } = get();
    if (!config.groups.has(groupName)) return;

    // Unassign signals that belonged to this group
    const nextSignals = new Map(watchedSignals);
    for (const [name, entry] of nextSignals) {
      if (entry.group === groupName) {
        nextSignals.set(name, { ...entry, group: undefined });
      }
    }

    const nextGroups = new Map(config.groups);
    nextGroups.delete(groupName);
    set({
      watchedSignals: nextSignals,
      config: { ...config, groups: nextGroups },
    });
  },

  setSignalGroup: (signalName, groupName) => {
    const { watchedSignals } = get();
    const entry = watchedSignals.get(signalName);
    if (!entry) return;

    const next = new Map(watchedSignals);
    next.set(signalName, { ...entry, group: groupName });
    set({ watchedSignals: next });
  },

  setGroupByMessage: (enabled) => {
    const { watchedSignals } = get();
    const next = new Map(watchedSignals);
    for (const [name, entry] of next) {
      next.set(name, {
        ...entry,
        group: enabled ? entry.messageName : undefined,
      });
    }
    set({ watchedSignals: next, groupByMessage: enabled });
  },

  // -- Visualization actions (Req 17.4) ------------------------------------

  addToVisualization: (signalName) => {
    const { visualizationQueue, watchedSignals } = get();
    if (!watchedSignals.has(signalName)) return;
    const next = new Set(visualizationQueue);
    next.add(signalName);
    set({ visualizationQueue: next });
  },

  removeFromVisualization: (signalName) => {
    const { visualizationQueue } = get();
    if (!visualizationQueue.has(signalName)) return;
    const next = new Set(visualizationQueue);
    next.delete(signalName);
    set({ visualizationQueue: next });
  },
}));
