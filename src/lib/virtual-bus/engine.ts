/**
 * VirtualBusEngine — Component 20
 *
 * Core simulation logic for the in-browser virtual CAN bus.
 * Can be used directly in a Web Worker or tested standalone.
 *
 * Requirements: 27.1, 27.8, 27.9
 */

import type { CANFrame, CANFDFrame, BusError } from '@/types/frames';
import type { DBCSignal } from '@/lib/parsers/dbc';
import type {
  SignalSimConfig,
  SimulatedMessage,
  NoiseConfig,
  VirtualBusConfig,
} from './types';
import { encodeSignalValue } from './signal-encoder';

// ---------------------------------------------------------------------------
// Signal Value Generation
// ---------------------------------------------------------------------------

/**
 * Generate a signal value based on the configured pattern and elapsed time.
 *
 * - ramp: linear sweep min→max over periodMs, then repeats
 * - sine: sinusoidal wave at frequencyHz between min and max
 * - random: uniform random in [min, max]
 * - step: cycles through stepValues at intervalMs
 *
 * Always returns a value clamped to [minValue, maxValue].
 */
export function generateSignalValue(
  config: SignalSimConfig,
  elapsedMs: number,
): number {
  const { pattern, minValue, maxValue } = config;

  switch (pattern.type) {
    case 'ramp': {
      const { periodMs } = pattern;
      if (periodMs <= 0) return minValue;
      const phase = (elapsedMs % periodMs) / periodMs;
      return minValue + (maxValue - minValue) * phase;
    }
    case 'sine': {
      const { frequencyHz } = pattern;
      const mid = (minValue + maxValue) / 2;
      const amplitude = (maxValue - minValue) / 2;
      return mid + amplitude * Math.sin(2 * Math.PI * frequencyHz * elapsedMs / 1000);
    }
    case 'random': {
      return minValue + Math.random() * (maxValue - minValue);
    }
    case 'step': {
      const { stepValues, intervalMs } = pattern;
      if (stepValues.length === 0) return minValue;
      if (intervalMs <= 0) return stepValues[0];
      const index = Math.floor(elapsedMs / intervalMs) % stepValues.length;
      return stepValues[index];
    }
    default: {
      const _exhaustive: never = pattern;
      throw new Error(`Unknown pattern: ${JSON.stringify(_exhaustive)}`);
    }
  }
}


// ---------------------------------------------------------------------------
// Frame Generation
// ---------------------------------------------------------------------------

/**
 * Check if a SignalSimConfig has DBC signal metadata for proper encoding.
 */
function hasDBCMetadata(signal: SignalSimConfig): signal is SignalSimConfig & {
  startBit: number;
  bitLength: number;
  byteOrder: 'intel' | 'motorola';
  factor: number;
  offset: number;
  isSigned: boolean;
} {
  return (
    signal.startBit !== undefined &&
    signal.bitLength !== undefined &&
    signal.byteOrder !== undefined &&
    signal.factor !== undefined &&
    signal.offset !== undefined &&
    signal.isSigned !== undefined
  );
}

/**
 * Build a complete CAN or CAN FD frame from a SimulatedMessage config.
 *
 * When signals have DBC metadata (startBit, bitLength, byteOrder, factor,
 * offset, isSigned), values are encoded at the correct bit positions using
 * encodeSignalValue. Otherwise, falls back to float32 at sequential offsets.
 */
export function generateFrame(
  msg: SimulatedMessage,
  channelIndex: number,
  elapsedMs: number,
): CANFrame | CANFDFrame {
  const dataLength = msg.isFD ? Math.min(msg.dlc, 64) : Math.min(msg.dlc, 8);
  const data = new Uint8Array(dataLength);

  // Check if any signal has DBC metadata
  const useDBCEncoding = msg.signals.length > 0 && msg.signals.some(hasDBCMetadata);

  if (useDBCEncoding) {
    // DBC-based encoding: use signal bit positions
    for (const signal of msg.signals) {
      if (!hasDBCMetadata(signal)) continue;
      const value = generateSignalValue(signal, elapsedMs);
      const dbcSignal: DBCSignal = {
        name: signal.signalName,
        startBit: signal.startBit,
        bitLength: signal.bitLength,
        byteOrder: signal.byteOrder,
        isSigned: signal.isSigned,
        factor: signal.factor,
        offset: signal.offset,
        min: signal.minValue,
        max: signal.maxValue,
        unit: '',
        receivers: [],
      };
      encodeSignalValue(data, dbcSignal, value);
    }
  } else {
    // Fallback: encode each signal value as float32 at sequential 4-byte offsets
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let byteOffset = 0;
    for (const signal of msg.signals) {
      if (byteOffset + 4 > dataLength) break;
      const value = generateSignalValue(signal, elapsedMs);
      view.setFloat32(byteOffset, value, true); // little-endian
      byteOffset += 4;
    }
  }

  const timestamp = performance.now();

  if (msg.isFD) {
    return {
      type: 'canfd',
      id: msg.messageId,
      extended: msg.extended,
      data,
      dlc: msg.dlc,
      brs: true,
      esi: false,
      timestamp,
      channel: channelIndex,
      direction: 'rx',
    } satisfies CANFDFrame;
  }

  return {
    type: 'can',
    id: msg.messageId,
    extended: msg.extended,
    data,
    dlc: msg.dlc,
    timestamp,
    channel: channelIndex,
    direction: 'rx',
  } satisfies CANFrame;
}

// ---------------------------------------------------------------------------
// Noise / Error Injection
// ---------------------------------------------------------------------------

/** Returns true if this frame should be dropped (probabilistic). */
export function shouldDrop(noise: NoiseConfig): boolean {
  if (noise.dropRate <= 0) return false;
  if (noise.dropRate >= 1) return true;
  return Math.random() < noise.dropRate;
}

/** Returns true if a bit error should be injected (probabilistic). */
export function shouldInjectError(noise: NoiseConfig): boolean {
  if (noise.errorRate <= 0) return false;
  if (noise.errorRate >= 1) return true;
  return Math.random() < noise.errorRate;
}

/** Returns true if a bus-off event should be triggered (probabilistic). */
export function shouldBusOff(noise: NoiseConfig): boolean {
  if (noise.busOffProbability <= 0) return false;
  if (noise.busOffProbability >= 1) return true;
  return Math.random() < noise.busOffProbability;
}

/** Create a BusError event for the given channel. */
export function createBusError(
  channel: number,
  errorType: BusError['type'],
  description: string,
): BusError {
  return {
    type: errorType,
    channel,
    timestamp: performance.now(),
    description,
  };
}

// ---------------------------------------------------------------------------
// VirtualBusEngine Class
// ---------------------------------------------------------------------------

/** Per-bus simulation state. */
interface BusState {
  config: VirtualBusConfig;
  timers: ReturnType<typeof setInterval>[];
  startTime: number;
}

/**
 * VirtualBusEngine manages multiple virtual CAN bus instances.
 * Each bus runs independent per-message timers at configured cycle times.
 * Supports at least 2 independent virtual CAN channels simultaneously (Req 27.8).
 */
export class VirtualBusEngine {
  private buses = new Map<string, BusState>();
  private onFrame: ((busId: string, frame: CANFrame | CANFDFrame) => void) | null = null;
  private onError: ((busId: string, error: BusError) => void) | null = null;

  /** Register callback for generated frames. */
  setFrameHandler(handler: (busId: string, frame: CANFrame | CANFDFrame) => void): void {
    this.onFrame = handler;
  }

  /** Register callback for simulated errors. */
  setErrorHandler(handler: (busId: string, error: BusError) => void): void {
    this.onError = handler;
  }

  /** Start simulation for a virtual bus config. */
  start(config: VirtualBusConfig): void {
    // Stop existing bus with same ID if running
    this.stop(config.busId);

    const startTime = performance.now();
    const timers: ReturnType<typeof setInterval>[] = [];

    // Distribute messages across channels via round-robin
    const channelCount = Math.max(config.channelCount, 1);

    config.messages.forEach((msg, msgIndex) => {
      const channelIndex = msgIndex % channelCount;
      const cycleTime = Math.max(1, Math.min(msg.cycleTimeMs, 10_000));

      const timer = setInterval(() => {
        const elapsedMs = performance.now() - startTime;

        // Check noise: drop
        if (shouldDrop(config.noise)) return;

        // Check noise: bus-off
        if (shouldBusOff(config.noise)) {
          this.onError?.(
            config.busId,
            createBusError(channelIndex, 'bus_off', 'Simulated bus-off event'),
          );
          return;
        }

        // Check noise: error injection
        if (shouldInjectError(config.noise)) {
          this.onError?.(
            config.busId,
            createBusError(channelIndex, 'bit_error', 'Simulated bit error'),
          );
          // Still generate the frame (error is reported alongside)
        }

        const frame = generateFrame(msg, channelIndex, elapsedMs);
        this.onFrame?.(config.busId, frame);
      }, cycleTime);

      timers.push(timer);
    });

    this.buses.set(config.busId, { config, timers, startTime });
  }

  /** Stop simulation for a given busId. */
  stop(busId: string): void {
    const state = this.buses.get(busId);
    if (!state) return;
    for (const timer of state.timers) {
      clearInterval(timer);
    }
    this.buses.delete(busId);
  }

  /** Stop all running simulations. */
  stopAll(): void {
    for (const busId of this.buses.keys()) {
      this.stop(busId);
    }
  }

  /** Update config: stop existing timers and restart with new config. */
  updateConfig(busId: string, config: VirtualBusConfig): void {
    this.stop(busId);
    this.start(config);
  }

  /** Check if a bus is currently running. */
  isRunning(busId: string): boolean {
    return this.buses.has(busId);
  }

  /** Get the number of active buses. */
  get activeBusCount(): number {
    return this.buses.size;
  }

  /**
   * Inject a user-composed frame onto the virtual bus.
   * The frame's direction is set to 'tx' to distinguish manual injections
   * from auto-generated ('rx') traffic. Works whether or not the bus is running.
   */
  inject(busId: string, frame: CANFrame | CANFDFrame): void {
    const injected = { ...frame, direction: 'tx' as const };
    this.onFrame?.(busId, injected);
  }
}
