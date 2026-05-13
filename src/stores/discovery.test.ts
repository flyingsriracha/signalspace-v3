/**
 * Discovery Store Tests
 *
 * Unit tests for the Signal Discovery Zustand store:
 * - Session lifecycle (start, clear)
 * - Signal CRUD (update, delete)
 * - Merge and split operations
 * - Incremental discovery with conflict detection
 * - Conflict resolution
 *
 * Requirements: 29.9, 29.10
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useDiscoveryStore, type DiscoverySession } from './discovery';
import type { DiscoveredSignal } from '@/lib/signal-discovery/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeSignal(overrides: Partial<DiscoveredSignal> = {}): DiscoveredSignal {
  return {
    id: 'test_0_8',
    canId: 0x1a0,
    name: 'Signal_1A0_0',
    startBit: 0,
    bitLength: 8,
    byteOrder: 'little_endian',
    signalType: 'continuous',
    suggestedFactor: 1,
    suggestedOffset: 0,
    observedMin: 0,
    observedMax: 255,
    confidence: 0.8,
    userEdited: false,
    ...overrides,
  };
}

function makeSession(signals: DiscoveredSignal[] = []): DiscoverySession {
  return {
    id: 'session_1',
    canIds: [0x1a0],
    timeRange: { start: 0, end: 1000 },
    signals,
    previousSessions: [],
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Discovery Store', () => {
  beforeEach(() => {
    useDiscoveryStore.setState({
      discoverySession: null,
      discoveredSignals: [],
      conflicts: [],
      selectedCanId: null,
      selectedByteIndex: null,
    });
  });

  it('starts a session and populates signals', () => {
    const sig = makeSignal();
    useDiscoveryStore.getState().startSession(makeSession([sig]));

    const state = useDiscoveryStore.getState();
    expect(state.discoverySession).not.toBeNull();
    expect(state.discoverySession!.id).toBe('session_1');
    expect(state.discoveredSignals).toHaveLength(1);
    expect(state.discoveredSignals[0].name).toBe('Signal_1A0_0');
  });

  it('clears session and all state', () => {
    useDiscoveryStore.getState().startSession(makeSession([makeSignal()]));
    useDiscoveryStore.getState().selectCanId(0x1a0);
    useDiscoveryStore.getState().clearSession();

    const state = useDiscoveryStore.getState();
    expect(state.discoverySession).toBeNull();
    expect(state.discoveredSignals).toHaveLength(0);
    expect(state.selectedCanId).toBeNull();
  });

  it('updates a signal and marks it as userEdited', () => {
    useDiscoveryStore.getState().startSession(makeSession([makeSignal()]));
    useDiscoveryStore.getState().updateSignal('test_0_8', { name: 'Renamed' });

    const sig = useDiscoveryStore.getState().discoveredSignals[0];
    expect(sig.name).toBe('Renamed');
    expect(sig.userEdited).toBe(true);
  });

  it('deletes a signal', () => {
    useDiscoveryStore.getState().startSession(makeSession([makeSignal()]));
    useDiscoveryStore.getState().deleteSignal('test_0_8');

    expect(useDiscoveryStore.getState().discoveredSignals).toHaveLength(0);
  });

  it('merges two signals on the same CAN ID', () => {
    const sigA = makeSignal({ id: 'a_0_4', startBit: 0, bitLength: 4, name: 'SigA' });
    const sigB = makeSignal({ id: 'b_4_4', startBit: 4, bitLength: 4, name: 'SigB' });
    useDiscoveryStore.getState().startSession(makeSession([sigA, sigB]));
    useDiscoveryStore.getState().mergeSignals('a_0_4', 'b_4_4');

    const signals = useDiscoveryStore.getState().discoveredSignals;
    expect(signals).toHaveLength(1);
    expect(signals[0].startBit).toBe(0);
    expect(signals[0].bitLength).toBe(8);
    expect(signals[0].userEdited).toBe(true);
  });

  it('does not merge signals on different CAN IDs', () => {
    const sigA = makeSignal({ id: 'a', canId: 0x100 });
    const sigB = makeSignal({ id: 'b', canId: 0x200 });
    useDiscoveryStore.getState().startSession(makeSession([sigA, sigB]));
    useDiscoveryStore.getState().mergeSignals('a', 'b');

    expect(useDiscoveryStore.getState().discoveredSignals).toHaveLength(2);
  });

  it('splits a signal at a valid bit position', () => {
    const sig = makeSignal({ id: 'split_0_16', startBit: 0, bitLength: 16, name: 'Wide' });
    useDiscoveryStore.getState().startSession(makeSession([sig]));
    useDiscoveryStore.getState().splitSignal('split_0_16', 8);

    const signals = useDiscoveryStore.getState().discoveredSignals;
    expect(signals).toHaveLength(2);
    const partA = signals.find((s) => s.startBit === 0);
    const partB = signals.find((s) => s.startBit === 8);
    expect(partA).toBeDefined();
    expect(partA!.bitLength).toBe(8);
    expect(partB).toBeDefined();
    expect(partB!.bitLength).toBe(8);
  });

  it('does not split at invalid bit position', () => {
    const sig = makeSignal({ id: 'nosplit', startBit: 0, bitLength: 8 });
    useDiscoveryStore.getState().startSession(makeSession([sig]));
    useDiscoveryStore.getState().splitSignal('nosplit', 0);
    expect(useDiscoveryStore.getState().discoveredSignals).toHaveLength(1);
    useDiscoveryStore.getState().splitSignal('nosplit', 8);
    expect(useDiscoveryStore.getState().discoveredSignals).toHaveLength(1);
  });

  describe('incremental discovery (Req 29.10)', () => {
    it('adds non-overlapping new signals', () => {
      const existing = makeSignal({ id: 'e_0_8', startBit: 0, bitLength: 8 });
      useDiscoveryStore.getState().startSession(makeSession([existing]));

      const newSig = makeSignal({ id: 'n_16_8', startBit: 16, bitLength: 8, name: 'New' });
      useDiscoveryStore.getState().mergeNewResults([newSig], 'session_2');

      expect(useDiscoveryStore.getState().discoveredSignals).toHaveLength(2);
      expect(useDiscoveryStore.getState().conflicts).toHaveLength(0);
    });

    it('replaces non-user-edited overlapping signals with higher confidence', () => {
      const existing = makeSignal({ id: 'e_0_8', startBit: 0, bitLength: 8, confidence: 0.5 });
      useDiscoveryStore.getState().startSession(makeSession([existing]));

      const newSig = makeSignal({ id: 'n_0_8', startBit: 0, bitLength: 8, confidence: 0.9, name: 'Better' });
      useDiscoveryStore.getState().mergeNewResults([newSig], 'session_2');

      const signals = useDiscoveryStore.getState().discoveredSignals;
      expect(signals).toHaveLength(1);
      expect(signals[0].name).toBe('Better');
    });

    it('flags conflict for user-edited overlapping signals', () => {
      const existing = makeSignal({ id: 'e_0_8', startBit: 0, bitLength: 8, userEdited: true, name: 'MyEdit' });
      useDiscoveryStore.getState().startSession(makeSession([existing]));

      const newSig = makeSignal({ id: 'n_0_8', startBit: 0, bitLength: 8, name: 'NewDetection' });
      useDiscoveryStore.getState().mergeNewResults([newSig], 'session_2');

      expect(useDiscoveryStore.getState().discoveredSignals).toHaveLength(1);
      expect(useDiscoveryStore.getState().discoveredSignals[0].name).toBe('MyEdit');
      expect(useDiscoveryStore.getState().conflicts).toHaveLength(1);
      expect(useDiscoveryStore.getState().conflicts[0].resolved).toBe(false);
    });

    it('resolves conflict with keep', () => {
      const existing = makeSignal({ id: 'e_0_8', startBit: 0, bitLength: 8, userEdited: true, name: 'MyEdit' });
      useDiscoveryStore.getState().startSession(makeSession([existing]));
      const newSig = makeSignal({ id: 'n_0_8', startBit: 0, bitLength: 8, name: 'NewDetection' });
      useDiscoveryStore.getState().mergeNewResults([newSig], 'session_2');

      useDiscoveryStore.getState().resolveConflict('e_0_8', 'keep');

      expect(useDiscoveryStore.getState().discoveredSignals[0].name).toBe('MyEdit');
      expect(useDiscoveryStore.getState().conflicts[0].resolved).toBe(true);
    });

    it('resolves conflict with replace', () => {
      const existing = makeSignal({ id: 'e_0_8', startBit: 0, bitLength: 8, userEdited: true, name: 'MyEdit' });
      useDiscoveryStore.getState().startSession(makeSession([existing]));
      const newSig = makeSignal({ id: 'n_0_16', startBit: 0, bitLength: 16, name: 'NewWider' });
      useDiscoveryStore.getState().mergeNewResults([newSig], 'session_2');

      useDiscoveryStore.getState().resolveConflict('e_0_8', 'replace');

      const signals = useDiscoveryStore.getState().discoveredSignals;
      expect(signals[0].name).toBe('NewWider');
      expect(signals[0].userEdited).toBe(false);
    });

    it('tracks previous session IDs', () => {
      useDiscoveryStore.getState().startSession(makeSession([]));
      useDiscoveryStore.getState().mergeNewResults([], 'session_2');
      useDiscoveryStore.getState().mergeNewResults([], 'session_3');

      const session = useDiscoveryStore.getState().discoverySession;
      expect(session!.previousSessions).toEqual(['session_2', 'session_3']);
    });
  });

  it('selects CAN ID and clears byte index', () => {
    useDiscoveryStore.getState().selectByteIndex(3);
    useDiscoveryStore.getState().selectCanId(0x1a0);

    const state = useDiscoveryStore.getState();
    expect(state.selectedCanId).toBe(0x1a0);
    expect(state.selectedByteIndex).toBeNull();
  });

  it('selects byte index', () => {
    useDiscoveryStore.getState().selectByteIndex(5);
    expect(useDiscoveryStore.getState().selectedByteIndex).toBe(5);
  });
});
