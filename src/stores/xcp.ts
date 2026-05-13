/**
 * XCP Zustand Store
 *
 * Manages XCP session state, A2L file data, DAQ list configuration,
 * measured values, and calibration parameter read/write.
 *
 * Requirements: 11.1, 11.5, 11.6
 */

import { create } from 'zustand';
import type {
  XCPSession,
  DAQListConfig,
  MeasuredParameter,
  XCPTransport,
  XCPTransportConfig,
} from '@/lib/xcp/types';
import { XCPError, XCPErrorName } from '@/lib/xcp/types';
import type { XCPModule } from '@/lib/xcp/module';
import type { A2LFile, A2LMeasurement, A2LCharacteristic } from '@/lib/parsers/a2l';
import { parseA2LFile } from '@/lib/parsers/a2l';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface XCPStoreState {
  session: XCPSession | null;
  a2lFile: A2LFile | null;
  measurements: A2LMeasurement[];
  characteristics: A2LCharacteristic[];
  daqLists: DAQListConfig[];
  measuredValues: Map<string, MeasuredParameter>;
  error: string | null;
  loading: boolean;

  // Actions
  loadA2L: (content: string) => void;
  connect: (
    config: XCPTransportConfig,
    transport: XCPTransport,
    module: XCPModule,
  ) => Promise<void>;
  disconnect: (module: XCPModule) => Promise<void>;
  configureDaq: (lists: DAQListConfig[], module: XCPModule) => Promise<void>;
  startDaq: (module: XCPModule) => Promise<void>;
  stopDaq: (module: XCPModule) => Promise<void>;
  readParameter: (
    address: number,
    size: number,
    module: XCPModule,
  ) => Promise<Uint8Array | null>;
  writeParameter: (
    address: number,
    data: Uint8Array,
    module: XCPModule,
  ) => Promise<boolean>;
  updateMeasuredValues: (params: MeasuredParameter[]) => void;
  setError: (error: string | null) => void;
  reset: () => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function formatXCPError(err: unknown): string {
  if (err instanceof XCPError) {
    const codeName = XCPErrorName[err.errorCode] ?? `UNKNOWN(0x${err.errorCode.toString(16)})`;
    return `XCP error 0x${err.errorCode.toString(16).toUpperCase()}: ${codeName}`;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return 'Unknown error';
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useXCPStore = create<XCPStoreState>((set, get) => ({
  session: null,
  a2lFile: null,
  measurements: [],
  characteristics: [],
  daqLists: [],
  measuredValues: new Map(),
  error: null,
  loading: false,

  loadA2L: (content: string) => {
    try {
      const a2l = parseA2LFile(content);
      set({
        a2lFile: a2l,
        measurements: Array.from(a2l.measurements.values()),
        characteristics: Array.from(a2l.characteristics.values()),
        error: null,
      });
    } catch (err) {
      set({ error: formatXCPError(err) });
    }
  },

  connect: async (config, transport, module) => {
    set({ loading: true, error: null });
    try {
      const session = await module.connect(config, transport);
      set({ session, loading: false });
    } catch (err) {
      set({ error: formatXCPError(err), loading: false, session: null });
    }
  },

  disconnect: async (module) => {
    set({ loading: true, error: null });
    try {
      const session = get().session;
      if (session?.state === 'daq_running') {
        await module.stopDaq();
      }
      await module.disconnect();
      set({
        session: null,
        daqLists: [],
        measuredValues: new Map(),
        loading: false,
      });
    } catch (err) {
      set({ error: formatXCPError(err), loading: false, session: null });
    }
  },

  configureDaq: async (lists, module) => {
    set({ loading: true, error: null });
    try {
      await module.configureDaq(lists);
      const session = module.getSession();
      set({ daqLists: lists, session: session ? { ...session } : get().session, loading: false });
    } catch (err) {
      set({ error: formatXCPError(err), loading: false });
    }
  },

  startDaq: async (module) => {
    set({ loading: true, error: null });
    try {
      await module.startDaq();
      const session = module.getSession();
      set({ session: session ? { ...session } : get().session, loading: false });
    } catch (err) {
      set({ error: formatXCPError(err), loading: false });
    }
  },

  stopDaq: async (module) => {
    set({ loading: true, error: null });
    try {
      await module.stopDaq();
      const session = module.getSession();
      set({
        session: session ? { ...session } : get().session,
        daqLists: [],
        measuredValues: new Map(),
        loading: false,
      });
    } catch (err) {
      set({ error: formatXCPError(err), loading: false });
    }
  },

  readParameter: async (address, size, module) => {
    set({ error: null });
    try {
      const data = await module.shortUpload(address, size);
      return data;
    } catch (err) {
      set({ error: formatXCPError(err) });
      return null;
    }
  },

  writeParameter: async (address, data, module) => {
    set({ error: null });
    try {
      await module.shortDownload(address, data);
      return true;
    } catch (err) {
      set({ error: formatXCPError(err) });
      return false;
    }
  },

  updateMeasuredValues: (params) => {
    const current = new Map(get().measuredValues);
    for (const p of params) {
      current.set(p.name, p);
    }
    set({ measuredValues: current });
  },

  setError: (error) => set({ error, loading: false }),

  reset: () =>
    set({
      session: null,
      a2lFile: null,
      measurements: [],
      characteristics: [],
      daqLists: [],
      measuredValues: new Map(),
      error: null,
      loading: false,
    }),
}));
