'use client';

/**
 * useVirtualBus — Auto-start virtual CAN bus demo mode
 *
 * Spawns a VirtualBusWorker on mount, starts a default demo config
 * with simulated CAN messages, and pipes generated frames into the
 * hardware store. Computes bus statistics at 1Hz and seeds demo
 * signals into the signal watch store.
 *
 * Requirements: 27.1, 27.2, 27.9, 6.1, 6.2, 6.3
 */

import { useEffect, useRef, useCallback } from 'react';
import { useHardwareStore } from '@/stores/hardware';
import { useSignalWatchStore } from '@/stores/signal-watch';
import { BusStatisticsCollector } from '@/lib/protocols/bus-statistics';
import { extractSignal } from '@/lib/protocols/signal-decoder';
import type { DBCSignal } from '@/lib/parsers/dbc';
import type {
  VirtualBusWorkerCommand,
  VirtualBusWorkerEvent,
  VirtualBusConfig,
} from '@/lib/virtual-bus/types';
import type { TimestampedFrame } from '@/types/frames';
import { SIGNAL_SCENARIOS } from '@/lib/virtual-bus/signal-generator';
import type { SignalScenario } from '@/lib/virtual-bus/signal-generator';

/** Sequence counter for assigning sequenceNumber to incoming frames. */
let seq = 0;

/** Default demo virtual bus config with realistic automotive signals. */
const DEMO_BUS_CONFIG: VirtualBusConfig = {
  busId: 'demo-vbus',
  name: 'Demo Virtual CAN',
  channelCount: 2,
  active: true,
  noise: { errorRate: 0, busOffProbability: 0, dropRate: 0 },
  messages: [
    {
      messageId: 0x100,
      extended: false,
      dlc: 8,
      cycleTimeMs: 20,
      isFD: false,
      signals: [
        {
          signalName: 'EngineRPM',
          pattern: { type: 'sine', frequencyHz: 0.3 },
          minValue: 800,
          maxValue: 6500,
        },
        {
          signalName: 'EngineTemp',
          pattern: { type: 'ramp', periodMs: 30000 },
          minValue: 60,
          maxValue: 105,
        },
      ],
    },
    {
      messageId: 0x200,
      extended: false,
      dlc: 8,
      cycleTimeMs: 50,
      isFD: false,
      signals: [
        {
          signalName: 'VehicleSpeed',
          pattern: { type: 'sine', frequencyHz: 0.1 },
          minValue: 0,
          maxValue: 220,
        },
      ],
    },
    {
      messageId: 0x300,
      extended: false,
      dlc: 8,
      cycleTimeMs: 100,
      isFD: false,
      signals: [
        {
          signalName: 'SteeringAngle',
          pattern: { type: 'sine', frequencyHz: 0.5 },
          minValue: -540,
          maxValue: 540,
        },
      ],
    },
    {
      messageId: 0x400,
      extended: false,
      dlc: 8,
      cycleTimeMs: 200,
      isFD: false,
      signals: [
        {
          signalName: 'BrakePress',
          pattern: { type: 'step', stepValues: [0, 30, 80, 100, 50, 0], intervalMs: 2000 },
          minValue: 0,
          maxValue: 100,
        },
      ],
    },
    {
      messageId: 0x500,
      extended: false,
      dlc: 8,
      cycleTimeMs: 500,
      isFD: false,
      signals: [
        {
          signalName: 'BatteryVoltage',
          pattern: { type: 'sine', frequencyHz: 0.05 },
          minValue: 11.5,
          maxValue: 14.8,
        },
      ],
    },
  ],
};

export interface UseVirtualBusReturn {
  running: boolean;
  stop: () => void;
  restart: () => void;
  /** Switch to a signal generator scenario by ID */
  loadScenario: (scenarioId: string) => void;
  /** Currently active scenario ID, or null for default demo */
  activeScenarioId: string | null;
  /** Available scenarios */
  scenarios: SignalScenario[];
}

/** Signal name → message config mapping for demo signal extraction. */
const DEMO_SIGNAL_MAP = new Map(
  DEMO_BUS_CONFIG.messages.flatMap((msg) =>
    msg.signals.map((sig) => [sig.signalName, { messageId: msg.messageId, msg, sig }] as const),
  ),
);

/** Seed demo signals into the signal watch store. */
function seedDemoSignals(config: VirtualBusConfig): void {
  const swStore = useSignalWatchStore.getState();
  for (const m of config.messages) {
    for (const s of m.signals) {
      swStore.addSignal(s.signalName, `Msg_0x${m.messageId.toString(16).toUpperCase()}`);
    }
  }
}

/**
 * Extract demo signal values directly from virtual bus frame data.
 * The virtual bus engine encodes signals as float32 at sequential 4-byte
 * offsets (little-endian) when no DBC metadata is present. When DBC metadata
 * IS present (signal generator scenarios), the signal decoder extracts values
 * using proper bit positions.
 */
function updateDemoSignalValues(frame: TimestampedFrame, config: VirtualBusConfig): void {
  if (frame.type === 'ethernet') return;
  const swStore = useSignalWatchStore.getState();
  const { watchedSignals } = swStore;
  if (watchedSignals.size === 0) return;

  // Find which demo message this frame belongs to
  const msgConfig = config.messages.find((m) => m.messageId === frame.id);
  if (!msgConfig) return;

  // Check if signals have DBC metadata (signal generator scenarios)
  const hasDBCMeta = msgConfig.signals.length > 0 && msgConfig.signals[0].startBit !== undefined;

  let changed = false;
  const next = new Map(watchedSignals);

  if (hasDBCMeta) {
    // DBC-based extraction using signal-decoder
    for (const s of msgConfig.signals) {
      const entry = next.get(s.signalName);
      if (!entry || s.startBit === undefined || s.bitLength === undefined) continue;

      const dbcSig: DBCSignal = {
        name: s.signalName,
        startBit: s.startBit,
        bitLength: s.bitLength,
        byteOrder: s.byteOrder ?? 'intel',
        isSigned: s.isSigned ?? false,
        factor: s.factor ?? 1,
        offset: s.offset ?? 0,
        min: s.minValue,
        max: s.maxValue,
        unit: '',
        receivers: [],
      };
      const extracted = extractSignal(frame.data, dbcSig);
      const value = extracted.physical;

      const newMin = Math.min(entry.min === Infinity ? value : entry.min, value);
      const newMax = Math.max(entry.max === -Infinity ? value : entry.max, value);
      const valueChanged = value !== entry.currentRaw;

      next.set(s.signalName, {
        ...entry,
        currentRaw: extracted.raw,
        currentEngineering: value,
        min: newMin,
        max: newMax,
        lastChanged: valueChanged ? frame.timestamp : entry.lastChanged,
      });
      changed = true;
    }
  } else {
    // Float32 fallback path (original demo config)
    const view = new DataView(frame.data.buffer, frame.data.byteOffset, frame.data.byteLength);
    let byteOffset = 0;

    for (const s of msgConfig.signals) {
      if (byteOffset + 4 > frame.data.byteLength) break;
      const entry = next.get(s.signalName);
      if (!entry) { byteOffset += 4; continue; }

      const value = view.getFloat32(byteOffset, true);
      byteOffset += 4;

      const newMin = Math.min(entry.min === Infinity ? value : entry.min, value);
      const newMax = Math.max(entry.max === -Infinity ? value : entry.max, value);
      const valueChanged = value !== entry.currentRaw;

      next.set(s.signalName, {
        ...entry,
        currentRaw: value,
        currentEngineering: value,
        min: newMin,
        max: newMax,
        lastChanged: valueChanged ? frame.timestamp : entry.lastChanged,
      });
      changed = true;
    }
  }

  if (changed) {
    useSignalWatchStore.setState({ watchedSignals: next });
  }
}

export function useVirtualBus(): UseVirtualBusReturn {
  const workerRef = useRef<Worker | null>(null);
  const runningRef = useRef(false);
  const statsCollectorRef = useRef<BusStatisticsCollector | null>(null);
  const statsTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeConfigRef = useRef<VirtualBusConfig>(DEMO_BUS_CONFIG);
  const activeScenarioRef = useRef<string | null>(null);

  const startWorker = useCallback(() => {
    if (workerRef.current) return;

    const config = activeConfigRef.current;

    // Initialize bus statistics collector
    const collector = new BusStatisticsCollector();
    statsCollectorRef.current = collector;

    // Push statistics to store at 1Hz
    statsTimerRef.current = setInterval(() => {
      const stats = collector.getStatistics();
      if (stats.size > 0) {
        useHardwareStore.getState().updateBusStatistics(stats);
      }
    }, 1000);

    // Seed demo signals into signal watch
    seedDemoSignals(config);

    try {
      const worker = new Worker(
        new URL('@/workers/virtual-bus-worker.ts', import.meta.url),
        { type: 'module' },
      );
      workerRef.current = worker;

      worker.onmessage = (e: MessageEvent<VirtualBusWorkerEvent>) => {
        const event = e.data;
        const store = useHardwareStore.getState();

        switch (event.type) {
          case 'frame': {
            const frame: TimestampedFrame = {
              ...event.frame,
              sequenceNumber: ++seq,
            };
            store.addFrame(frame);
            collector.recordFrame(frame);
            updateDemoSignalValues(frame, activeConfigRef.current);
            break;
          }
          case 'error':
            store.addError(event.error);
            collector.recordError(event.error);
            break;
          case 'started':
            runningRef.current = true;
            store.setVirtualBusActive(event.busId, true);
            store.startMeasurement();
            break;
          case 'stopped':
            runningRef.current = false;
            store.setVirtualBusActive(event.busId, false);
            break;
        }
      };

      // Register the bus in the store and start simulation
      useHardwareStore.getState().addVirtualBus(config);
      const cmd: VirtualBusWorkerCommand = { type: 'start', config };
      worker.postMessage(cmd);
    } catch {
      console.warn('VirtualBusWorker not available');
    }
  }, []);

  const stopWorker = useCallback(() => {
    const worker = workerRef.current;
    if (!worker) return;
    const cmd: VirtualBusWorkerCommand = { type: 'stop', busId: activeConfigRef.current.busId };
    worker.postMessage(cmd);
    worker.terminate();
    workerRef.current = null;
    runningRef.current = false;

    // Clean up statistics
    if (statsTimerRef.current) {
      clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }
    statsCollectorRef.current = null;
  }, []);

  const loadScenario = useCallback((scenarioId: string) => {
    const scenario = SIGNAL_SCENARIOS.find((s) => s.id === scenarioId);
    if (!scenario) return;

    // Stop current simulation
    stopWorker();

    // Clear existing signal watch entries
    useSignalWatchStore.getState().clearAll();

    // Set new config and start
    activeConfigRef.current = scenario.build();
    activeScenarioRef.current = scenarioId;
    startWorker();
  }, [stopWorker, startWorker]);

  useEffect(() => {
    startWorker();
    return () => stopWorker();
  }, [startWorker, stopWorker]);

  return {
    running: runningRef.current,
    stop: stopWorker,
    restart: () => { stopWorker(); startWorker(); },
    loadScenario,
    activeScenarioId: activeScenarioRef.current,
    scenarios: SIGNAL_SCENARIOS,
  };
}
