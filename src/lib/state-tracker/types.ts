/**
 * State Tracker Types — Component 20 (State Tracker and Event Analysis)
 *
 * Type definitions for tracking discrete signal state transitions
 * on a shared timeline.
 *
 * Requirements: 20.1, 20.2, 20.3, 20.4
 */

// ---------------------------------------------------------------------------
// State Definitions
// ---------------------------------------------------------------------------

/** A discrete state derived from a value table in the Database_File. */
export interface StateDefinition {
  /** The numeric value that maps to this state. */
  readonly value: number;
  /** Human-readable label (e.g., "Off", "Running", "Error"). */
  readonly label: string;
  /** CSS color for the horizontal bar segment. */
  readonly color: string;
}

/** A signal registered for state tracking. */
export interface TrackedSignal {
  /** Signal name from the database. */
  readonly signalName: string;
  /** Parent message name. */
  readonly messageName: string;
  /** Discrete states from the value table. */
  readonly states: StateDefinition[];
}

// ---------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------

/** A recorded state transition at a specific point in time. */
export interface StateTransition {
  /** Timestamp (same timebase as frame timestamps). */
  readonly timestamp: number;
  /** Previous state value (NaN for the initial observation). */
  readonly fromState: number;
  /** New state value. */
  readonly toState: number;
}

/** All tracking data for a single signal. */
export interface StateTrackEntry {
  /** The tracked signal definition. */
  readonly signal: TrackedSignal;
  /** Chronologically ordered list of transitions. */
  readonly transitions: StateTransition[];
  /** The most recently observed state value (NaN if no data yet). */
  currentState: number;
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Configuration for the State Tracker view. */
export interface StateTrackerConfig {
  /** Signals to track. */
  readonly trackedSignals: TrackedSignal[];
  /** Optional visible time range for the timeline. */
  readonly timeRange?: { start: number; end: number };
}

// ---------------------------------------------------------------------------
// Trigger Conditions (Requirement 20.5)
// ---------------------------------------------------------------------------

/** A condition that matches a specific state transition on a signal. */
export interface TriggerCondition {
  /** Unique identifier for this condition. */
  readonly id: string;
  /** Signal name to watch for transitions. */
  readonly signalName: string;
  /** State value the signal must transition FROM. */
  readonly fromState: number;
  /** State value the signal must transition TO. */
  readonly toState: number;
  /** Whether this condition is currently active. */
  readonly enabled: boolean;
}

/** Actions that can be performed when a trigger fires. */
export type TriggerAction = 'highlight' | 'start-recording' | 'stop-recording';

/** A rule combining a trigger condition with one or more actions. */
export interface TriggerRule {
  /** The condition that must be met. */
  readonly condition: TriggerCondition;
  /** Actions to perform when the condition matches. */
  readonly actions: TriggerAction[];
}

/** A recorded trigger event when a rule's condition matched a transition. */
export interface TriggerEvent {
  /** ID of the rule that matched (same as condition.id). */
  readonly ruleId: string;
  /** Timestamp of the matching transition. */
  readonly timestamp: number;
  /** Signal that transitioned. */
  readonly signalName: string;
  /** State value transitioned from. */
  readonly fromState: number;
  /** State value transitioned to. */
  readonly toState: number;
}
