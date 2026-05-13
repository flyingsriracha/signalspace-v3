/**
 * DBC Generator — Component 22
 *
 * Converts discovered signals into a valid DBC file using the existing
 * serializeDBCFile() serializer. Groups signals by CAN ID, computes
 * message DLC from signal extents, and maps discovery types to DBC types.
 */

import { serializeDBCFile, type DBCDatabase, type DBCMessage, type DBCSignal } from '../parsers/dbc';
import type { DiscoveredSignal } from './types';

/**
 * Compute the minimum number of bytes required to contain a signal.
 * For Intel (little-endian): startBit is LSB, bits grow toward MSB.
 * For Motorola (big-endian): startBit is MSB in DBC bit numbering.
 */
function computeSignalByteExtent(signal: DiscoveredSignal): number {
  if (signal.byteOrder === 'little_endian') {
    // Intel: startBit is LSB position, bits grow upward
    const lastBit = signal.startBit + signal.bitLength - 1;
    return Math.floor(lastBit / 8) + 1;
  }
  // Motorola: startBit is MSB in DBC numbering (row-major, MSB first)
  // The MSB byte is floor(startBit / 8), bits extend toward lower bytes
  const msbByte = Math.floor(signal.startBit / 8);
  const msbBitInByte = signal.startBit % 8;
  // Bits available in the MSB byte (from msbBitInByte down to 0)
  const bitsInFirstByte = msbBitInByte + 1;
  if (signal.bitLength <= bitsInFirstByte) {
    return msbByte + 1;
  }
  const remainingBits = signal.bitLength - bitsInFirstByte;
  const additionalBytes = Math.ceil(remainingBits / 8);
  return msbByte + 1 + additionalBytes;
}

/**
 * Exports discovered signals as a valid DBC file.
 * Auto-generated signal names are editable before export.
 */
export class DBCGenerator {
  /**
   * Generate a valid DBC file string from an array of discovered signals.
   *
   * Signals are grouped by CAN ID into DBC messages. Each message gets
   * an auto-generated name (e.g., "Msg_0x1A0") and a DLC computed from
   * the maximum byte extent of its signals.
   */
  generate(signals: DiscoveredSignal[]): string {
    const db = this.buildDatabase(signals);
    return serializeDBCFile(db);
  }

  /**
   * Build a DBCDatabase from discovered signals (exposed for testing).
   */
  buildDatabase(signals: DiscoveredSignal[]): DBCDatabase {
    // Group signals by CAN ID
    const grouped = new Map<number, DiscoveredSignal[]>();
    for (const sig of signals) {
      const list = grouped.get(sig.canId);
      if (list) {
        list.push(sig);
      } else {
        grouped.set(sig.canId, [sig]);
      }
    }

    const messages = new Map<number, DBCMessage>();

    for (const [canId, discoveredSignals] of grouped) {
      const dbcSignals: DBCSignal[] = discoveredSignals.map((ds) =>
        this.toDBCSignal(ds),
      );

      // Compute DLC as max byte extent across all signals, clamped to 8
      let dlc = 0;
      for (const ds of discoveredSignals) {
        const extent = computeSignalByteExtent(ds);
        if (extent > dlc) {
          dlc = extent;
        }
      }
      dlc = Math.min(Math.max(dlc, 1), 8);

      const msgName = `Msg_0x${canId.toString(16).toUpperCase()}`;

      messages.set(canId, {
        id: canId,
        name: msgName,
        dlc,
        transmitter: 'Vector__XXX',
        signals: dbcSignals,
      });
    }

    return {
      version: '',
      messages,
      nodes: [],
      valueTables: new Map(),
      attributes: new Map(),
      comments: new Map(),
      newSymbols: [],
    };
  }

  private toDBCSignal(ds: DiscoveredSignal): DBCSignal {
    return {
      name: ds.name,
      startBit: ds.startBit,
      bitLength: ds.bitLength,
      byteOrder: ds.byteOrder === 'little_endian' ? 'intel' : 'motorola',
      isSigned: false,
      factor: ds.suggestedFactor,
      offset: ds.suggestedOffset,
      min: ds.observedMin,
      max: ds.observedMax,
      unit: '',
      receivers: [],
    };
  }
}
