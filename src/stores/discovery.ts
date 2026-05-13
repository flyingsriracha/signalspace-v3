/**
 * Signal Discovery Zustand Store
 *
 * Manages discovery session state, discovered signals, and user edits.
 * Wired to the SignalDiscovery UI panel.
 *
 * Requirements: 29.1, 29.2, 29.8, 29.9, 29.10
 */

import { create } from 'zustand';
import type { DiscoveredSignal } from '@/lib/signal-discovery/types';

// ---------------------------------------------------------------------------
// DiscoverySession — tracks an active discovery run
// ---------------------------------------------------------------------------

export interface DiscoverySession {
  id: string;
  canIds: number[];
  timeRange: { start: number; end: number };
  signals: DiscoveredSignal[];
  previousSessions: string[];
}

// ---------------------------------------------------------------------------
// Conflict — flagged when incremental merge detects boundary differences
// ---------------------------------------------------------------------------

export interface DiscoveryConflict {
  signalId: string;
  existingSignal: DiscoveredSignal;
  newSignal: DiscoveredSignal;
  resolved: boolean;
}

// ---------------------------------------------------------------------------
// Store interface
// ---------------------------------------------------------------------------

interface DiscoveryState {
  discoverySession: DiscoverySession | null;
  discoveredSignals: DiscoveredSignal[];
  conflicts: DiscoveryConflict[];
  selectedCanId: number | null;
  selectedByteIndex: number | null;

  // Session lifecycle
  startSession: (session: DiscoverySession) => void;
  clearSession: () => void;

  // Signal management
  setDiscoveredSignals: (signals: DiscoveredSignal[]) => void;
  updateSignal: (id: string, updates: Partial<DiscoveredSignal>) => void;
  deleteSignal: (id: string) => void;
  mergeSignals: (idA: string, idB: string) => void;
  splitSignal: (id: string, splitBit: number) => void;

  // Incremental discovery (Req 29.10)
  mergeNewResults: (newSignals: DiscoveredSignal[], sessionId: string) => void;
  resolveConflict: (signalId: string, choice: 'keep' | 'replace') => void;

  // UI selection
  selectCanId: (canId: number | null) => void;
  selectByteIndex: (byteIndex: number | null) => void;
}


// ---------------------------------------------------------------------------
// Helper: check if two signals overlap in bit space for the same CAN ID
// ---------------------------------------------------------------------------

function signalsOverlap(a: DiscoveredSignal, b: DiscoveredSignal): boolean {
  if (a.canId !== b.canId) return false;
  const aEnd = a.startBit + a.bitLength;
  const bEnd = b.startBit + b.bitLength;
  return a.startBit < bEnd && b.startBit < aEnd;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useDiscoveryStore = create<DiscoveryState>((set) => ({
  discoverySession: null,
  discoveredSignals: [],
  conflicts: [],
  selectedCanId: null,
  selectedByteIndex: null,

  startSession: (session) =>
    set({
      discoverySession: session,
      discoveredSignals: session.signals,
      conflicts: [],
    }),

  clearSession: () =>
    set({
      discoverySession: null,
      discoveredSignals: [],
      conflicts: [],
      selectedCanId: null,
      selectedByteIndex: null,
    }),

  setDiscoveredSignals: (signals) => set({ discoveredSignals: signals }),

  updateSignal: (id, updates) =>
    set((state) => ({
      discoveredSignals: state.discoveredSignals.map((s) =>
        s.id === id ? { ...s, ...updates, userEdited: true } : s,
      ),
    })),

  deleteSignal: (id) =>
    set((state) => ({
      discoveredSignals: state.discoveredSignals.filter((s) => s.id !== id),
    })),

  mergeSignals: (idA, idB) =>
    set((state) => {
      const sigA = state.discoveredSignals.find((s) => s.id === idA);
      const sigB = state.discoveredSignals.find((s) => s.id === idB);
      if (!sigA || !sigB || sigA.canId !== sigB.canId) return state;

      const startBit = Math.min(sigA.startBit, sigB.startBit);
      const endBit = Math.max(
        sigA.startBit + sigA.bitLength,
        sigB.startBit + sigB.bitLength,
      );
      const merged: DiscoveredSignal = {
        ...sigA,
        id: `${sigA.canId.toString(16).toUpperCase()}_${startBit}_${endBit - startBit}`,
        name: sigA.name,
        startBit,
        bitLength: endBit - startBit,
        observedMin: Math.min(sigA.observedMin, sigB.observedMin),
        observedMax: Math.max(sigA.observedMax, sigB.observedMax),
        confidence: Math.max(sigA.confidence, sigB.confidence),
        userEdited: true,
      };

      return {
        discoveredSignals: [
          ...state.discoveredSignals.filter(
            (s) => s.id !== idA && s.id !== idB,
          ),
          merged,
        ],
      };
    }),

  splitSignal: (id, splitBit) =>
    set((state) => {
      const sig = state.discoveredSignals.find((s) => s.id === id);
      if (!sig) return state;
      if (splitBit <= sig.startBit || splitBit >= sig.startBit + sig.bitLength) {
        return state;
      }

      const lenA = splitBit - sig.startBit;
      const lenB = sig.startBit + sig.bitLength - splitBit;
      const canHex = sig.canId.toString(16).toUpperCase();

      const partA: DiscoveredSignal = {
        ...sig,
        id: `${canHex}_${sig.startBit}_${lenA}`,
        name: `${sig.name}_A`,
        bitLength: lenA,
        userEdited: true,
      };
      const partB: DiscoveredSignal = {
        ...sig,
        id: `${canHex}_${splitBit}_${lenB}`,
        name: `${sig.name}_B`,
        startBit: splitBit,
        bitLength: lenB,
        userEdited: true,
      };

      return {
        discoveredSignals: [
          ...state.discoveredSignals.filter((s) => s.id !== id),
          partA,
          partB,
        ],
      };
    }),

  mergeNewResults: (newSignals, sessionId) =>
    set((state) => {
      const existing = [...state.discoveredSignals];
      const newConflicts: DiscoveryConflict[] = [...state.conflicts];
      const toAdd: DiscoveredSignal[] = [];

      for (const ns of newSignals) {
        // Find overlapping existing signal for same CAN ID
        const overlap = existing.find((es) => signalsOverlap(es, ns));

        if (!overlap) {
          // No overlap — add directly
          toAdd.push(ns);
        } else if (overlap.userEdited) {
          // User edited — flag conflict, keep existing
          newConflicts.push({
            signalId: overlap.id,
            existingSignal: overlap,
            newSignal: ns,
            resolved: false,
          });
        } else {
          // Not user-edited — replace with new (higher confidence or newer data)
          const idx = existing.indexOf(overlap);
          existing[idx] = ns.confidence >= overlap.confidence ? ns : overlap;
        }
      }

      // Update session with merge history
      const updatedSession = state.discoverySession
        ? {
            ...state.discoverySession,
            previousSessions: [
              ...state.discoverySession.previousSessions,
              sessionId,
            ],
          }
        : null;

      return {
        discoveredSignals: [...existing, ...toAdd],
        conflicts: newConflicts,
        discoverySession: updatedSession,
      };
    }),

  resolveConflict: (signalId, choice) =>
    set((state) => {
      const conflict = state.conflicts.find(
        (c) => c.signalId === signalId && !c.resolved,
      );
      if (!conflict) return state;

      let signals = state.discoveredSignals;
      if (choice === 'replace') {
        signals = signals.map((s) =>
          s.id === signalId ? { ...conflict.newSignal, userEdited: false } : s,
        );
      }
      // 'keep' — no signal change needed

      return {
        discoveredSignals: signals,
        conflicts: state.conflicts.map((c) =>
          c.signalId === signalId ? { ...c, resolved: true } : c,
        ),
      };
    }),

  selectCanId: (canId) => set({ selectedCanId: canId, selectedByteIndex: null }),
  selectByteIndex: (byteIndex) => set({ selectedByteIndex: byteIndex }),
}));
