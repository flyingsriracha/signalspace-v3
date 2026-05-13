/**
 * Database Zustand Store
 *
 * Manages loaded DBC databases and signal interpretation state.
 * Wired to the MessageWindow for decoded signal display.
 *
 * Requirements: 6.1, 6.3, 6.5
 */

import { create } from 'zustand';
import type { DBCDatabase } from '@/lib/parsers/dbc';
import { SignalDecoder } from '@/lib/protocols/signal-decoder';

interface DatabaseState {
  /** The shared SignalDecoder instance. */
  decoder: SignalDecoder;

  /** Whether signal interpretation is active. */
  interpretationActive: boolean;

  /** The currently loaded database (null if none). */
  loadedDatabase: DBCDatabase | null;

  /** Load a DBC database into the decoder. */
  loadDatabase: (db: DBCDatabase) => void;

  /** Unload the current database. */
  unloadDatabase: () => void;

  /** Toggle interpretation on/off without data loss. */
  setInterpretationActive: (active: boolean) => void;
}

const sharedDecoder = new SignalDecoder();

export const useDatabaseStore = create<DatabaseState>((set) => ({
  decoder: sharedDecoder,
  interpretationActive: false,
  loadedDatabase: null,

  loadDatabase: (db) => {
    sharedDecoder.loadDatabase(db);
    set({ loadedDatabase: db });
  },

  unloadDatabase: () => {
    sharedDecoder.unloadDatabase();
    set({ loadedDatabase: null, interpretationActive: false });
    sharedDecoder.setInterpretationActive(false);
  },

  setInterpretationActive: (active) => {
    sharedDecoder.setInterpretationActive(active);
    set({ interpretationActive: active });
  },
}));
