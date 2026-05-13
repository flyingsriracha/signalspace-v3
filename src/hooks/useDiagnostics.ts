/**
 * useDiagnostics Hook
 *
 * Manages UDS diagnostic session lifecycle, DTC reading/clearing,
 * and auto TesterPresent at configurable interval.
 *
 * Requirements: 16.3, 16.4, 16.5
 */

import { useCallback, useRef } from 'react';
import { useDTCStore } from '@/stores/dtc';
import type { UDSModule } from '@/lib/uds/module';
import type { DTCEntry, DTCStatusMaskValue } from '@/lib/uds/dtc-types';
import { DTCStatusMask } from '@/lib/uds/dtc-types';
import { UDSSessionType } from '@/lib/uds/types';
import { formatNegativeResponse } from '@/lib/uds/nrc';

// ---------------------------------------------------------------------------
// DTC response parsing helpers
// ---------------------------------------------------------------------------

/**
 * Parse ReadDTCInformation (0x19) sub-function 0x02 response data
 * into DTCEntry objects. Response format: [subFunction, statusAvailMask,
 * (dtcHighByte, dtcMidByte, dtcLowByte, statusByte)...]
 */
function parseDTCListResponse(data: Uint8Array): DTCEntry[] {
  const entries: DTCEntry[] = [];
  if (data.length < 2) return entries;

  for (let i = 2; i + 3 < data.length; i += 4) {
    const dtcCode = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    const statusByte = data[i + 3];

    let statusMask: DTCStatusMaskValue = DTCStatusMask.testFailed;
    if (statusByte & DTCStatusMask.confirmedDTC) {
      statusMask = DTCStatusMask.confirmedDTC;
    } else if (statusByte & DTCStatusMask.pendingDTC) {
      statusMask = DTCStatusMask.pendingDTC;
    }

    entries.push({ dtcCode, statusByte, statusMask });
  }

  return entries;
}

export { parseDTCListResponse };

// ---------------------------------------------------------------------------
// Hook types
// ---------------------------------------------------------------------------

export interface UseDiagnosticsOptions {
  udsModule: UDSModule;
}

export interface UseDiagnosticsReturn {
  startDiagnosticSession: (sessionType: number) => Promise<void>;
  stopDiagnosticSession: () => Promise<void>;
  readDTCs: (statusMask?: number) => Promise<DTCEntry[]>;
  clearDTCs: (group?: number) => Promise<void>;
}

// ---------------------------------------------------------------------------
// Hook implementation
// ---------------------------------------------------------------------------

export function useDiagnostics(
  options: UseDiagnosticsOptions,
): UseDiagnosticsReturn {
  const { udsModule } = options;
  const moduleRef = useRef(udsModule);
  moduleRef.current = udsModule;

  const startDiagnosticSession = useCallback(
    async (sessionType: number) => {
      const store = useDTCStore.getState();
      store.setLoading(true);
      store.setSessionState('connecting');

      try {
        const response = await moduleRef.current.diagnosticSessionControl(sessionType);

        if (response.type === 'negative') {
          const msg = formatNegativeResponse(0x10, response.nrc);
          store.setError(msg);
          store.setSessionState('error');
          return;
        }

        store.setSessionType(sessionType as 0x01 | 0x02 | 0x03);
        store.setSessionState('active');
        store.setLoading(false);

        // Start auto TesterPresent (Req 16.5)
        const intervalMs = store.config.testerPresentIntervalMs;
        moduleRef.current.startTesterPresent(intervalMs);
        store.setTesterPresentActive(true);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        store.setError(message);
        store.setSessionState('error');
      }
    },
    [],
  );

  const stopDiagnosticSession = useCallback(async () => {
    const store = useDTCStore.getState();

    // Stop TesterPresent
    moduleRef.current.stopTesterPresent();
    store.setTesterPresentActive(false);

    try {
      // Revert to default session
      await moduleRef.current.diagnosticSessionControl(UDSSessionType.Default);
      store.setSessionType(UDSSessionType.Default);
      store.setSessionState('inactive');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      store.setError(message);
      store.setSessionState('error');
    }
  }, []);

  const readDTCs = useCallback(async (statusMask?: number): Promise<DTCEntry[]> => {
    const store = useDTCStore.getState();
    const mask = statusMask ?? store.config.statusMaskFilter;
    store.setLoading(true);

    try {
      // Sub-function 0x02: reportDTCByStatusMask
      const maskData = new Uint8Array([mask]);
      const response = await moduleRef.current.readDTCInformation(0x02, maskData);

      if (response.type === 'negative') {
        const msg = formatNegativeResponse(0x19, response.nrc);
        store.setError(msg);
        return [];
      }

      const entries = parseDTCListResponse(response.data);
      store.setDTCList(entries);
      store.setLoading(false);
      return entries;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      store.setError(message);
      return [];
    }
  }, []);

  const clearDTCs = useCallback(async (group?: number) => {
    const store = useDTCStore.getState();
    store.setLoading(true);

    try {
      const response = await moduleRef.current.clearDTC(group ?? 0xffffff);

      if (response.type === 'negative') {
        const msg = formatNegativeResponse(0x14, response.nrc);
        store.setError(msg);
        return;
      }

      store.clearDTCList();
      store.setLoading(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      store.setError(message);
    }
  }, []);

  return {
    startDiagnosticSession,
    stopDiagnosticSession,
    readDTCs,
    clearDTCs,
  };
}
