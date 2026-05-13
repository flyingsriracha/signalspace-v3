/**
 * Scripting Zustand Store
 *
 * Manages script editor state: code, execution state, and console output.
 *
 * Requirements: 18.1, 18.4, 18.5
 */

import { create } from 'zustand';
import type { ScriptState, ScriptConsoleEntry } from '@/lib/scripting/types';

// ---------------------------------------------------------------------------
// Store state
// ---------------------------------------------------------------------------

export interface ScriptingStoreState {
  scriptCode: string;
  state: ScriptState;
  consoleOutput: ScriptConsoleEntry[];

  // Actions
  setCode: (code: string) => void;
  setState: (state: ScriptState) => void;
  addConsoleEntry: (entry: ScriptConsoleEntry) => void;
  clearConsole: () => void;
}

/** Maximum console entries to retain (prevents unbounded memory growth). */
const MAX_CONSOLE_ENTRIES = 1000;

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useScriptingStore = create<ScriptingStoreState>((set) => ({
  scriptCode: '',
  state: 'idle',
  consoleOutput: [],

  setCode: (code: string) => set({ scriptCode: code }),

  setState: (state: ScriptState) => set({ state }),

  addConsoleEntry: (entry: ScriptConsoleEntry) =>
    set((prev) => {
      const next = [...prev.consoleOutput, entry];
      if (next.length > MAX_CONSOLE_ENTRIES) {
        return { consoleOutput: next.slice(next.length - MAX_CONSOLE_ENTRIES) };
      }
      return { consoleOutput: next };
    }),

  clearConsole: () => set({ consoleOutput: [] }),
}));
