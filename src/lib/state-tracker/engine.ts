/**
 * State Tracker Engine — Component 20 (State Tracker and Event Analysis)
 *
 * Pure logic for tracking discrete signal state transitions.
 * No UI dependencies — used by both live measurement and offline replay.
 *
 * Requirements: 20.1, 20.2, 20.3, 20.4
 */

import type {
  TrackedSignal,
  StateTransition,
  StateTrackEntry,
  TriggerEvent,
} from './types';
import { TriggerEngine } from './trigger-engine';

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

export class StateTrackerEngine {
  private readonly entries = new Map<string, StateTrackEntry>();
  private triggerEngine: TriggerEngine | null = null;

  /**
   * Attach a TriggerEngine so that transitions are automatically evaluated
   * against registered trigger rules.
   */
  setTriggerEngine(engine: TriggerEngine | null): void {
    this.triggerEngine = engine;
  }

  /**
   * Return the attached TriggerEngine, or null.
   */
  getTriggerEngine(): TriggerEngine | null {
    return this.triggerEngine;
  }

  /**
   * Register a signal for state tracking.
   * If the signal is already tracked, this is a no-op.
   */
  addSignal(signal: TrackedSignal): void {
    if (this.entries.has(signal.signalName)) return;
    this.entries.set(signal.signalName, {
      signal,
      transitions: [],
      currentState: NaN,
    });
  }

  /**
   * Unregister a signal and discard its tracked data.
   */
  removeSignal(signalName: string): void {
    this.entries.delete(signalName);
  }

  /**
   * Record a new value observation for a tracked signal.
   * A transition is recorded only when the value differs from the
   * current state (or when this is the first observation).
   *
   * When a TriggerEngine is attached, transitions are automatically
   * evaluated against registered trigger rules.
   */
  processValue(signalName: string, timestamp: number, value: number): TriggerEvent[] {
    const entry = this.entries.get(signalName);
    if (!entry) return [];

    if (Number.isNaN(entry.currentState)) {
      // First observation — record initial transition
      const fromState = NaN;
      entry.transitions.push({ timestamp, fromState, toState: value });
      entry.currentState = value;
      return this.triggerEngine?.evaluateTransition(signalName, timestamp, fromState, value) ?? [];
    }

    if (value !== entry.currentState) {
      const fromState = entry.currentState;
      entry.transitions.push({ timestamp, fromState, toState: value });
      entry.currentState = value;
      return this.triggerEngine?.evaluateTransition(signalName, timestamp, fromState, value) ?? [];
    }

    return [];
  }

  /**
   * Return all recorded transitions for a signal.
   * Returns an empty array if the signal is not tracked.
   */
  getTransitions(signalName: string): readonly StateTransition[] {
    return this.entries.get(signalName)?.transitions ?? [];
  }

  /**
   * Return the entry for a tracked signal, or undefined.
   */
  getEntry(signalName: string): StateTrackEntry | undefined {
    return this.entries.get(signalName);
  }

  /**
   * Return all tracked entries.
   */
  getEntries(): readonly StateTrackEntry[] {
    return Array.from(this.entries.values());
  }

  /**
   * Binary search to find the state value at a given timestamp.
   *
   * Returns the `toState` of the last transition whose timestamp
   * is ≤ the query time. Returns `NaN` if the signal has no data
   * or the query time is before the first observation.
   */
  getStateAtTime(signalName: string, timestamp: number): number {
    const entry = this.entries.get(signalName);
    if (!entry || entry.transitions.length === 0) return NaN;

    const transitions = entry.transitions;

    // Before first observation
    if (timestamp < transitions[0].timestamp) return NaN;

    // Binary search: find the last transition with ts <= timestamp
    let lo = 0;
    let hi = transitions.length - 1;

    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (transitions[mid].timestamp <= timestamp) {
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    // hi is now the index of the last transition with ts <= timestamp
    return transitions[hi].toState;
  }

  /**
   * Reset all tracked data while keeping signal registrations.
   */
  clear(): void {
    for (const entry of this.entries.values()) {
      entry.transitions.length = 0;
      entry.currentState = NaN;
    }
  }

  /**
   * Return the names of all tracked signals.
   */
  getTrackedSignalNames(): string[] {
    return Array.from(this.entries.keys());
  }
}
