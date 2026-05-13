/**
 * DBC Loader — Auto-generate VirtualBusConfig from a DBCDatabase
 *
 * Converts a parsed DBC database into a VirtualBusConfig where each
 * DBC message becomes a SimulatedMessage and each DBC signal becomes
 * a SignalSimConfig with min/max from the DBC signal definition.
 *
 * Requirements: 27.3
 */

import type { DBCDatabase } from '@/lib/parsers/dbc';
import type {
  VirtualBusConfig,
  SimulatedMessage,
  SignalSimConfig,
  SimulationPattern,
} from './types';

/** Default cycle time for simulated messages (10 Hz). */
const DEFAULT_CYCLE_TIME_MS = 100;

/** Default sine frequency in Hz. */
const DEFAULT_SINE_FREQUENCY_HZ = 1;

/**
 * Build a default SimulationPattern for a signal.
 * Default is 'sine' at 1 Hz; caller can override via defaultPattern.
 */
function buildDefaultPattern(defaultPattern?: SimulationPattern): SimulationPattern {
  if (defaultPattern) return defaultPattern;
  return { type: 'sine', frequencyHz: DEFAULT_SINE_FREQUENCY_HZ };
}

/**
 * Convert a DBCDatabase into a VirtualBusConfig.
 *
 * Each DBC message becomes a SimulatedMessage with its signals configured
 * for simulation using the signal's min/max range from the DBC definition.
 *
 * @param db - Parsed DBC database
 * @param defaultPattern - Optional default pattern for all signals (defaults to sine at 1 Hz)
 * @returns A VirtualBusConfig ready to be started by VirtualBusEngine
 */
export function loadDBC(
  db: DBCDatabase,
  defaultPattern?: SimulationPattern,
): VirtualBusConfig {
  const messages: SimulatedMessage[] = [];

  for (const [, dbcMsg] of db.messages) {
    const signals: SignalSimConfig[] = dbcMsg.signals.map((dbcSig) => ({
      signalName: dbcSig.name,
      pattern: buildDefaultPattern(defaultPattern),
      minValue: dbcSig.min,
      maxValue: dbcSig.max,
    }));

    const simMsg: SimulatedMessage = {
      messageId: dbcMsg.id,
      extended: dbcMsg.id > 0x7FF,
      dlc: dbcMsg.dlc,
      cycleTimeMs: DEFAULT_CYCLE_TIME_MS,
      signals,
      isFD: false,
    };

    messages.push(simMsg);
  }

  return {
    busId: `dbc-${db.version || 'virtual'}`,
    name: `DBC Virtual Bus`,
    channelCount: 2,
    messages,
    noise: {
      errorRate: 0,
      busOffProbability: 0,
      dropRate: 0,
    },
    active: false,
  };
}
