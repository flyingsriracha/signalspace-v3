import { describe, it, expect, beforeEach } from 'vitest';
import { useSignalWatchStore } from './signal-watch';
import { useDatabaseStore } from './database';
import type { TimestampedFrame, CANFrame } from '@/types/frames';
import type { DBCDatabase, DBCMessage, DBCSignal } from '@/lib/parsers/dbc';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDBCSignal(overrides: Partial<DBCSignal> = {}): DBCSignal {
  return {
    name: 'Speed',
    startBit: 0,
    bitLength: 8,
    byteOrder: 'intel',
    isSigned: false,
    factor: 1,
    offset: 0,
    min: 0,
    max: 255,
    unit: 'km/h',
    receivers: [],
    ...overrides,
  };
}

function makeDBCMessage(id: number, name: string, signals: DBCSignal[]): DBCMessage {
  return { id, name, dlc: 8, transmitter: 'ECU', signals };
}

function makeDB(messages: DBCMessage[]): DBCDatabase {
  const msgMap = new Map<number, DBCMessage>();
  for (const m of messages) msgMap.set(m.id, m);
  return {
    version: '1.0',
    messages: msgMap,
    nodes: [],
    valueTables: new Map(),
    attributes: new Map(),
    comments: new Map(),
    newSymbols: [],
  };
}

function makeCANFrame(seq: number, overrides?: Partial<CANFrame>): TimestampedFrame {
  return {
    type: 'can',
    timestamp: 1000 + seq,
    channel: 0,
    direction: 'rx',
    id: 0x100,
    extended: false,
    data: new Uint8Array([50, 0, 0, 0, 0, 0, 0, 0]),
    dlc: 8,
    sequenceNumber: seq,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  useSignalWatchStore.setState({
    watchedSignals: new Map(),
    config: { signals: [], groups: new Map(), refreshRate: 30 },
    groupByMessage: false,
    visualizationQueue: new Set(),
  });
  useDatabaseStore.getState().unloadDatabase();
});

describe('useSignalWatchStore', () => {
  describe('addSignal / removeSignal', () => {
    it('adds a signal to the watch list', () => {
      const { addSignal } = useSignalWatchStore.getState();
      addSignal('Speed', 'EngineData');

      const { watchedSignals, config } = useSignalWatchStore.getState();
      expect(watchedSignals.size).toBe(1);
      expect(watchedSignals.has('Speed')).toBe(true);
      expect(config.signals).toContain('Speed');

      const entry = watchedSignals.get('Speed')!;
      expect(entry.signalName).toBe('Speed');
      expect(entry.messageName).toBe('EngineData');
      expect(entry.currentRaw).toBe(0);
      expect(entry.currentEngineering).toBe(0);
    });

    it('does not add duplicate signals', () => {
      const { addSignal } = useSignalWatchStore.getState();
      addSignal('Speed', 'EngineData');
      addSignal('Speed', 'EngineData');

      const { watchedSignals } = useSignalWatchStore.getState();
      expect(watchedSignals.size).toBe(1);
    });

    it('removes a signal from the watch list', () => {
      const store = useSignalWatchStore.getState();
      store.addSignal('Speed', 'EngineData');
      store.addSignal('RPM', 'EngineData');

      useSignalWatchStore.getState().removeSignal('Speed');

      const { watchedSignals, config } = useSignalWatchStore.getState();
      expect(watchedSignals.size).toBe(1);
      expect(watchedSignals.has('Speed')).toBe(false);
      expect(watchedSignals.has('RPM')).toBe(true);
      expect(config.signals).not.toContain('Speed');
      expect(config.signals).toContain('RPM');
    });

    it('removing a non-existent signal is a no-op', () => {
      const store = useSignalWatchStore.getState();
      store.addSignal('Speed', 'EngineData');
      store.removeSignal('NonExistent');

      expect(useSignalWatchStore.getState().watchedSignals.size).toBe(1);
    });

    it('looks up unit from loaded database when adding', () => {
      const sig = makeDBCSignal({ name: 'Speed', unit: 'km/h' });
      const msg = makeDBCMessage(0x100, 'EngineData', [sig]);
      const db = makeDB([msg]);
      useDatabaseStore.getState().loadDatabase(db);

      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');

      const entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.unit).toBe('km/h');
    });
  });

  describe('updateSignalValues', () => {
    it('updates raw and engineering values from a frame', () => {
      const sig = makeDBCSignal({ name: 'Speed', factor: 0.5, offset: 0, unit: 'km/h' });
      const msg = makeDBCMessage(0x100, 'EngineData', [sig]);
      const db = makeDB([msg]);
      useDatabaseStore.getState().loadDatabase(db);

      const store = useSignalWatchStore.getState();
      store.addSignal('Speed', 'EngineData');

      const frame = makeCANFrame(1, {
        id: 0x100,
        data: new Uint8Array([100, 0, 0, 0, 0, 0, 0, 0]),
      });
      useSignalWatchStore.getState().updateSignalValues(frame);

      const entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.currentRaw).toBe(100);
      expect(entry.currentEngineering).toBe(50);
    });

    it('tracks min and max observed engineering values', () => {
      const sig = makeDBCSignal({ name: 'Speed', factor: 1, offset: 0 });
      const msg = makeDBCMessage(0x100, 'EngineData', [sig]);
      const db = makeDB([msg]);
      useDatabaseStore.getState().loadDatabase(db);

      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');

      useSignalWatchStore.getState().updateSignalValues(
        makeCANFrame(1, { id: 0x100, data: new Uint8Array([50, 0, 0, 0, 0, 0, 0, 0]) }),
      );
      let entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.min).toBe(50);
      expect(entry.max).toBe(50);

      useSignalWatchStore.getState().updateSignalValues(
        makeCANFrame(2, { id: 0x100, data: new Uint8Array([100, 0, 0, 0, 0, 0, 0, 0]) }),
      );
      entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.min).toBe(50);
      expect(entry.max).toBe(100);

      useSignalWatchStore.getState().updateSignalValues(
        makeCANFrame(3, { id: 0x100, data: new Uint8Array([20, 0, 0, 0, 0, 0, 0, 0]) }),
      );
      entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.min).toBe(20);
      expect(entry.max).toBe(100);
    });

    it('updates lastChanged timestamp when raw value changes', () => {
      const sig = makeDBCSignal({ name: 'Speed', factor: 1, offset: 0 });
      const msg = makeDBCMessage(0x100, 'EngineData', [sig]);
      const db = makeDB([msg]);
      useDatabaseStore.getState().loadDatabase(db);

      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');

      useSignalWatchStore.getState().updateSignalValues(
        makeCANFrame(1, { id: 0x100, timestamp: 5000, data: new Uint8Array([50, 0, 0, 0, 0, 0, 0, 0]) }),
      );
      let entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.lastChanged).toBe(5000);

      useSignalWatchStore.getState().updateSignalValues(
        makeCANFrame(2, { id: 0x100, timestamp: 6000, data: new Uint8Array([50, 0, 0, 0, 0, 0, 0, 0]) }),
      );
      entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.lastChanged).toBe(5000);

      useSignalWatchStore.getState().updateSignalValues(
        makeCANFrame(3, { id: 0x100, timestamp: 7000, data: new Uint8Array([60, 0, 0, 0, 0, 0, 0, 0]) }),
      );
      entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.lastChanged).toBe(7000);
    });

    it('ignores frames with no matching watched signals', () => {
      const sig = makeDBCSignal({ name: 'Speed' });
      const msg = makeDBCMessage(0x100, 'EngineData', [sig]);
      const db = makeDB([msg]);
      useDatabaseStore.getState().loadDatabase(db);

      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');

      useSignalWatchStore.getState().updateSignalValues(
        makeCANFrame(1, { id: 0x200, data: new Uint8Array([99, 0, 0, 0, 0, 0, 0, 0]) }),
      );

      const entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.currentRaw).toBe(0);
    });

    it('ignores ethernet frames', () => {
      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');

      const ethFrame: TimestampedFrame = {
        type: 'ethernet',
        timestamp: 1000,
        channel: 0,
        direction: 'rx',
        data: new Uint8Array([0x00]),
        etherType: 0x0800,
        sequenceNumber: 1,
      };

      useSignalWatchStore.getState().updateSignalValues(ethFrame);
      const entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.currentRaw).toBe(0);
    });
  });

  describe('clearAll', () => {
    it('removes all watched signals', () => {
      const store = useSignalWatchStore.getState();
      store.addSignal('Speed', 'EngineData');
      store.addSignal('RPM', 'EngineData');

      useSignalWatchStore.getState().clearAll();

      const { watchedSignals, config } = useSignalWatchStore.getState();
      expect(watchedSignals.size).toBe(0);
      expect(config.signals.length).toBe(0);
    });

    it('preserves refreshRate after clear', () => {
      useSignalWatchStore.setState({
        config: { signals: ['Speed'], groups: new Map(), refreshRate: 60 },
      });

      useSignalWatchStore.getState().clearAll();

      expect(useSignalWatchStore.getState().config.refreshRate).toBe(60);
    });
  });

  describe('resetMinMax', () => {
    it('resets min and max to current engineering value', () => {
      const sig = makeDBCSignal({ name: 'Speed', factor: 1, offset: 0 });
      const msg = makeDBCMessage(0x100, 'EngineData', [sig]);
      const db = makeDB([msg]);
      useDatabaseStore.getState().loadDatabase(db);

      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');

      useSignalWatchStore.getState().updateSignalValues(
        makeCANFrame(1, { id: 0x100, data: new Uint8Array([20, 0, 0, 0, 0, 0, 0, 0]) }),
      );
      useSignalWatchStore.getState().updateSignalValues(
        makeCANFrame(2, { id: 0x100, data: new Uint8Array([80, 0, 0, 0, 0, 0, 0, 0]) }),
      );

      let entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.min).toBe(20);
      expect(entry.max).toBe(80);
      expect(entry.currentEngineering).toBe(80);

      useSignalWatchStore.getState().resetMinMax();

      entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.min).toBe(80);
      expect(entry.max).toBe(80);
    });
  });

  describe('signal grouping (Req 17.5)', () => {
    it('setGroupByMessage assigns messageName as group to all signals', () => {
      const store = useSignalWatchStore.getState();
      store.addSignal('Speed', 'EngineData');
      store.addSignal('Temp', 'SensorData');

      useSignalWatchStore.getState().setGroupByMessage(true);

      const { watchedSignals, groupByMessage } = useSignalWatchStore.getState();
      expect(groupByMessage).toBe(true);
      expect(watchedSignals.get('Speed')!.group).toBe('EngineData');
      expect(watchedSignals.get('Temp')!.group).toBe('SensorData');
    });

    it('setGroupByMessage(false) clears group from all signals', () => {
      const store = useSignalWatchStore.getState();
      store.addSignal('Speed', 'EngineData');
      useSignalWatchStore.getState().setGroupByMessage(true);
      useSignalWatchStore.getState().setGroupByMessage(false);

      const { watchedSignals, groupByMessage } = useSignalWatchStore.getState();
      expect(groupByMessage).toBe(false);
      expect(watchedSignals.get('Speed')!.group).toBeUndefined();
    });

    it('addSignal auto-assigns group when groupByMessage is active', () => {
      useSignalWatchStore.getState().setGroupByMessage(true);
      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');

      const entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.group).toBe('EngineData');
    });

    it('addSignal does not assign group when groupByMessage is off', () => {
      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');

      const entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.group).toBeUndefined();
    });

    it('createGroup adds a new empty group', () => {
      useSignalWatchStore.getState().createGroup('MyGroup');

      const { config } = useSignalWatchStore.getState();
      expect(config.groups.has('MyGroup')).toBe(true);
      expect(config.groups.get('MyGroup')).toEqual([]);
    });

    it('createGroup is a no-op for existing group', () => {
      useSignalWatchStore.getState().createGroup('MyGroup');
      useSignalWatchStore.getState().createGroup('MyGroup');

      expect(useSignalWatchStore.getState().config.groups.size).toBe(1);
    });

    it('setSignalGroup assigns a signal to a group', () => {
      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');
      useSignalWatchStore.getState().setSignalGroup('Speed', 'CustomGroup');

      const entry = useSignalWatchStore.getState().watchedSignals.get('Speed')!;
      expect(entry.group).toBe('CustomGroup');
    });

    it('setSignalGroup is a no-op for non-existent signal', () => {
      useSignalWatchStore.getState().setSignalGroup('NonExistent', 'Group');
      expect(useSignalWatchStore.getState().watchedSignals.size).toBe(0);
    });

    it('removeGroup unassigns signals and deletes the group', () => {
      useSignalWatchStore.getState().createGroup('MyGroup');
      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');
      useSignalWatchStore.getState().setSignalGroup('Speed', 'MyGroup');

      useSignalWatchStore.getState().removeGroup('MyGroup');

      const { config, watchedSignals } = useSignalWatchStore.getState();
      expect(config.groups.has('MyGroup')).toBe(false);
      expect(watchedSignals.get('Speed')!.group).toBeUndefined();
    });

    it('removeGroup is a no-op for non-existent group', () => {
      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');
      useSignalWatchStore.getState().removeGroup('NonExistent');

      expect(useSignalWatchStore.getState().watchedSignals.size).toBe(1);
    });
  });

  describe('visualization queue (Req 17.4)', () => {
    it('addToVisualization adds a watched signal to the queue', () => {
      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');
      useSignalWatchStore.getState().addToVisualization('Speed');

      const { visualizationQueue } = useSignalWatchStore.getState();
      expect(visualizationQueue.has('Speed')).toBe(true);
    });

    it('addToVisualization ignores non-watched signals', () => {
      useSignalWatchStore.getState().addToVisualization('NonExistent');

      const { visualizationQueue } = useSignalWatchStore.getState();
      expect(visualizationQueue.size).toBe(0);
    });

    it('removeFromVisualization removes a signal from the queue', () => {
      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');
      useSignalWatchStore.getState().addToVisualization('Speed');
      useSignalWatchStore.getState().removeFromVisualization('Speed');

      const { visualizationQueue } = useSignalWatchStore.getState();
      expect(visualizationQueue.has('Speed')).toBe(false);
    });

    it('clearAll also clears the visualization queue', () => {
      useSignalWatchStore.getState().addSignal('Speed', 'EngineData');
      useSignalWatchStore.getState().addToVisualization('Speed');
      useSignalWatchStore.getState().clearAll();

      const { visualizationQueue } = useSignalWatchStore.getState();
      expect(visualizationQueue.size).toBe(0);
    });
  });
});
