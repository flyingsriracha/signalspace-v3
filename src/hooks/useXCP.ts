/**
 * useXCP Hook
 *
 * React hook wrapping the XCP Zustand store. Provides XCP session
 * lifecycle management with human-readable error code display.
 *
 * Requirements: 11.1, 11.5, 11.6
 */

import { useCallback, useRef } from 'react';
import { useXCPStore, formatXCPError } from '@/stores/xcp';
import { XCPModule } from '@/lib/xcp/module';
import type {
  XCPSession,
  XCPTransport,
  XCPTransportConfig,
  DAQListConfig,
  MeasuredParameter,
} from '@/lib/xcp/types';
import type { A2LFile, A2LMeasurement, A2LCharacteristic } from '@/lib/parsers/a2l';

// ---------------------------------------------------------------------------
// Hook return type
// ---------------------------------------------------------------------------

export interface UseXCPReturn {
  /** Current XCP session (null when disconnected). */
  session: XCPSession | null;
  /** Loaded A2L file data. */
  a2lFile: A2LFile | null;
  /** Measurements extracted from A2L. */
  measurements: A2LMeasurement[];
  /** Characteristics extracted from A2L. */
  characteristics: A2LCharacteristic[];
  /** Active DAQ list configurations. */
  daqLists: DAQListConfig[];
  /** Latest measured values from DAQ. */
  measuredValues: Map<string, MeasuredParameter>;
  /** Current error message (with XCP error code name). */
  error: string | null;
  /** Whether an async operation is in progress. */
  loading: boolean;

  // Actions
  loadA2L: (content: string) => void;
  connect: (config: XCPTransportConfig, transport: XCPTransport) => Promise<void>;
  disconnect: () => Promise<void>;
  configureDaq: (lists: DAQListConfig[]) => Promise<void>;
  startDaq: () => Promise<void>;
  stopDaq: () => Promise<void>;
  readParameter: (address: number, size: number) => Promise<Uint8Array | null>;
  writeParameter: (address: number, data: Uint8Array) => Promise<boolean>;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useXCP(): UseXCPReturn {
  const moduleRef = useRef(new XCPModule());

  const session = useXCPStore((s) => s.session);
  const a2lFile = useXCPStore((s) => s.a2lFile);
  const measurements = useXCPStore((s) => s.measurements);
  const characteristics = useXCPStore((s) => s.characteristics);
  const daqLists = useXCPStore((s) => s.daqLists);
  const measuredValues = useXCPStore((s) => s.measuredValues);
  const error = useXCPStore((s) => s.error);
  const loading = useXCPStore((s) => s.loading);

  const loadA2L = useCallback((content: string) => {
    useXCPStore.getState().loadA2L(content);
  }, []);

  const connect = useCallback(
    async (config: XCPTransportConfig, transport: XCPTransport) => {
      const store = useXCPStore.getState();
      await store.connect(config, transport, moduleRef.current);

      // Register DAQ data callback to update measured values
      moduleRef.current.onDaqData((params: MeasuredParameter[]) => {
        useXCPStore.getState().updateMeasuredValues(params);
      });
    },
    [],
  );

  const disconnect = useCallback(async () => {
    const store = useXCPStore.getState();
    await store.disconnect(moduleRef.current);
    // Create fresh module for next connection
    moduleRef.current = new XCPModule();
  }, []);

  const configureDaq = useCallback(async (lists: DAQListConfig[]) => {
    const store = useXCPStore.getState();
    await store.configureDaq(lists, moduleRef.current);
  }, []);

  const startDaq = useCallback(async () => {
    const store = useXCPStore.getState();
    await store.startDaq(moduleRef.current);
  }, []);

  const stopDaq = useCallback(async () => {
    const store = useXCPStore.getState();
    await store.stopDaq(moduleRef.current);
  }, []);

  const readParameter = useCallback(
    async (address: number, size: number) => {
      const store = useXCPStore.getState();
      return store.readParameter(address, size, moduleRef.current);
    },
    [],
  );

  const writeParameter = useCallback(
    async (address: number, data: Uint8Array) => {
      const store = useXCPStore.getState();
      return store.writeParameter(address, data, moduleRef.current);
    },
    [],
  );

  return {
    session,
    a2lFile,
    measurements,
    characteristics,
    daqLists,
    measuredValues,
    error,
    loading,
    loadA2L,
    connect,
    disconnect,
    configureDaq,
    startDaq,
    stopDaq,
    readParameter,
    writeParameter,
  };
}

export { formatXCPError };
