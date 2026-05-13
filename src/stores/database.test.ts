/**
 * Database Store Tests
 *
 * Unit tests for the database Zustand store actions:
 * loadDatabase, unloadDatabase, setInterpretationActive.
 *
 * Requirements: 6.1, 6.3, 6.5
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useDatabaseStore } from './database';
import type { DBCDatabase } from '@/lib/parsers/dbc';

function makeDatabase(): DBCDatabase {
  return {
    version: '1.0',
    messages: new Map(),
    nodes: [],
    valueTables: new Map(),
    attributes: new Map(),
    comments: new Map(),
    newSymbols: [],
  };
}

describe('useDatabaseStore', () => {
  beforeEach(() => {
    const { unloadDatabase } = useDatabaseStore.getState();
    unloadDatabase();
  });

  it('starts with no database and interpretation off', () => {
    const state = useDatabaseStore.getState();
    expect(state.loadedDatabase).toBeNull();
    expect(state.interpretationActive).toBe(false);
  });

  it('loadDatabase sets the database in store and decoder', () => {
    const db = makeDatabase();
    useDatabaseStore.getState().loadDatabase(db);

    const state = useDatabaseStore.getState();
    expect(state.loadedDatabase).toBe(db);
    expect(state.decoder.getLoadedDatabase()).toBe(db);
  });

  it('unloadDatabase clears database and disables interpretation', () => {
    const db = makeDatabase();
    const store = useDatabaseStore.getState();
    store.loadDatabase(db);
    store.setInterpretationActive(true);
    store.unloadDatabase();

    const state = useDatabaseStore.getState();
    expect(state.loadedDatabase).toBeNull();
    expect(state.interpretationActive).toBe(false);
    expect(state.decoder.getLoadedDatabase()).toBeNull();
    expect(state.decoder.isInterpretationActive()).toBe(false);
  });

  it('setInterpretationActive toggles state in store and decoder', () => {
    useDatabaseStore.getState().setInterpretationActive(true);
    expect(useDatabaseStore.getState().interpretationActive).toBe(true);
    expect(useDatabaseStore.getState().decoder.isInterpretationActive()).toBe(true);

    useDatabaseStore.getState().setInterpretationActive(false);
    expect(useDatabaseStore.getState().interpretationActive).toBe(false);
    expect(useDatabaseStore.getState().decoder.isInterpretationActive()).toBe(false);
  });
});
