/**
 * Filter Zustand Store
 *
 * Wraps the FilterEngine class and exposes reactive state + actions
 * for the FilterPanel UI and Message Window display pipeline.
 *
 * Requirements: 7.2, 7.4
 */

import { create } from 'zustand';
import { FilterEngine, type FilterRule, type FilterCriteria, type FilterType } from '@/lib/filters';
import type { TimestampedFrame } from '@/types/frames';

interface FilterState {
  /** All filter rules, sorted by priority (ascending). */
  rules: FilterRule[];

  /** Add a new filter rule. */
  addRule: (rule: FilterRule) => void;

  /** Remove a filter rule by id. */
  removeRule: (id: string) => void;

  /** Enable a filter rule by id. */
  enableRule: (id: string) => void;

  /** Disable a filter rule by id (keeps definition). */
  disableRule: (id: string) => void;

  /** Update the priority of a rule. */
  setRulePriority: (id: string, priority: number) => void;

  /** Remove all filter rules. */
  clearRules: () => void;

  /** Apply active filters to a frame array, returning only passing frames. */
  applyFilters: (frames: TimestampedFrame[]) => TimestampedFrame[];
}

const engine = new FilterEngine();

/** Snapshot the engine rules into a new sorted array for React reactivity. */
function snapshot(): FilterRule[] {
  return engine.getRules();
}

export const useFilterStore = create<FilterState>((set) => ({
  rules: [],

  addRule: (rule) => {
    engine.addRule(rule);
    set({ rules: snapshot() });
  },

  removeRule: (id) => {
    engine.removeRule(id);
    set({ rules: snapshot() });
  },

  enableRule: (id) => {
    engine.enableRule(id);
    set({ rules: snapshot() });
  },

  disableRule: (id) => {
    engine.disableRule(id);
    set({ rules: snapshot() });
  },

  setRulePriority: (id, priority) => {
    engine.setRulePriority(id, priority);
    set({ rules: snapshot() });
  },

  clearRules: () => {
    engine.clearRules();
    set({ rules: snapshot() });
  },

  applyFilters: (frames) => engine.applyFilters(frames),
}));

export type { FilterRule, FilterCriteria, FilterType };
