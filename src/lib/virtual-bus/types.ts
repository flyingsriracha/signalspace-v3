/**
 * Virtual Bus Types — Component 20
 *
 * Type definitions for the in-browser virtual CAN bus that generates
 * simulated frames without physical hardware. The virtual bus runs in
 * a Web Worker with the same architecture as real WebUSB drivers.
 *
 * Requirements: 27.2 (message config), 27.7 (noise/error injection)
 */

import type { CANFrame, CANFDFrame, BusError } from '@/types/frames';

// ---------------------------------------------------------------------------
// Simulation Patterns (discriminated union)
// ---------------------------------------------------------------------------

/** Linear sweep between min and max values over a configurable period. */
export interface RampPattern {
  type: 'ramp';
  /** Period in milliseconds for one full min→max sweep. */
  periodMs: number;
}

/** Sinusoidal wave with configurable frequency and amplitude. */
export interface SinePattern {
  type: 'sine';
  /** Frequency in Hz. */
  frequencyHz: number;
}

/** Random values within the signal's defined [minValue, maxValue] range. */
export interface RandomPattern {
  type: 'random';
}

/** Discrete state transitions at configurable intervals. */
export interface StepPattern {
  type: 'step';
  /** Discrete values to cycle through. */
  stepValues: number[];
  /** Interval in milliseconds between state transitions. */
  intervalMs: number;
}

/**
 * Discriminated union for signal value generation patterns.
 * Each pattern drives how a simulated signal's value evolves over time.
 */
export type SimulationPattern = RampPattern | SinePattern | RandomPattern | StepPattern;

// ---------------------------------------------------------------------------
// Signal Simulation Config
// ---------------------------------------------------------------------------

/** Configuration for simulating a single signal within a message. */
export interface SignalSimConfig {
  /** Signal name (must match a signal in the loaded DBC, if any). */
  signalName: string;
  /** Value generation pattern. */
  pattern: SimulationPattern;
  /** Minimum value for the signal output range. */
  minValue: number;
  /** Maximum value for the signal output range. */
  maxValue: number;

  // Optional DBC signal metadata for proper bit-level encoding.
  // When present, generateFrame uses encodeSignalValue instead of float32.

  /** DBC signal start bit position. */
  startBit?: number;
  /** DBC signal bit length. */
  bitLength?: number;
  /** DBC signal byte order. */
  byteOrder?: 'intel' | 'motorola';
  /** DBC signal factor for linear conversion. */
  factor?: number;
  /** DBC signal offset for linear conversion. */
  offset?: number;
  /** Whether the DBC signal is signed. */
  isSigned?: boolean;
}

// ---------------------------------------------------------------------------
// Simulated Message
// ---------------------------------------------------------------------------

/** Configuration for a single CAN message to simulate. */
export interface SimulatedMessage {
  /** CAN message ID. */
  messageId: number;
  /** Whether this is an extended (29-bit) CAN ID. */
  extended: boolean;
  /** Data Length Code. */
  dlc: number;
  /** Cycle time in milliseconds (1–10000). */
  cycleTimeMs: number;
  /** Signal simulation configurations for this message. */
  signals: SignalSimConfig[];
  /** Whether this message uses CAN FD framing. */
  isFD: boolean;
}

// ---------------------------------------------------------------------------
// Noise & Error Injection Config (Req 27.7)
// ---------------------------------------------------------------------------

/** Noise and error injection configuration for robustness testing. */
export interface NoiseConfig {
  /** Probability of a bit error per frame (0–1). */
  errorRate: number;
  /** Probability of a bus-off event (0–1). */
  busOffProbability: number;
  /** Probability of dropping a frame, capped at 50% (0–0.5). */
  dropRate: number;
}

// ---------------------------------------------------------------------------
// Virtual Bus Config (Req 27.2)
// ---------------------------------------------------------------------------

/** Top-level configuration for a virtual CAN bus instance. */
export interface VirtualBusConfig {
  /** Unique identifier for this virtual bus. */
  busId: string;
  /** Human-readable name for the virtual bus. */
  name: string;
  /** Number of independent virtual CAN channels (minimum 2, per Req 27.8). */
  channelCount: number;
  /** Messages to simulate on this virtual bus. */
  messages: SimulatedMessage[];
  /** Noise and error injection settings. */
  noise: NoiseConfig;
  /** Whether the virtual bus is currently active. */
  active: boolean;
}

// ---------------------------------------------------------------------------
// Worker Commands (main thread → virtual bus worker)
// ---------------------------------------------------------------------------

/** Start the virtual bus simulation with the given config. */
export interface StartCommand {
  type: 'start';
  config: VirtualBusConfig;
}

/** Stop the virtual bus simulation. */
export interface StopCommand {
  type: 'stop';
  busId: string;
}

/** Inject a manual frame onto the virtual bus. */
export interface InjectCommand {
  type: 'inject';
  busId: string;
  frame: CANFrame | CANFDFrame;
}

/** Update the simulation config while running. */
export interface UpdateConfigCommand {
  type: 'updateConfig';
  busId: string;
  config: VirtualBusConfig;
}

/**
 * Discriminated union for commands sent from the main thread
 * to the virtual bus Web Worker.
 */
export type VirtualBusWorkerCommand =
  | StartCommand
  | StopCommand
  | InjectCommand
  | UpdateConfigCommand;

// ---------------------------------------------------------------------------
// Worker Events (virtual bus worker → main thread)
// ---------------------------------------------------------------------------

/** A generated CAN frame from the simulation. */
export interface FrameEvent {
  type: 'frame';
  busId: string;
  frame: CANFrame | CANFDFrame;
}

/** A simulated bus error event. */
export interface ErrorEvent {
  type: 'error';
  busId: string;
  error: BusError;
}

/** Simulation started confirmation. */
export interface StartedEvent {
  type: 'started';
  busId: string;
}

/** Simulation stopped confirmation. */
export interface StoppedEvent {
  type: 'stopped';
  busId: string;
}

/**
 * Discriminated union for events sent from the virtual bus
 * Web Worker back to the main thread.
 */
export type VirtualBusWorkerEvent =
  | FrameEvent
  | ErrorEvent
  | StartedEvent
  | StoppedEvent;
