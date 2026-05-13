/**
 * DTC (Diagnostic Trouble Code) Zustand Store
 *
 * Manages DTC list, diagnostic session state, loading/error states,
 * and TesterPresent configuration.
 *
 * Requirements: 16.3, 16.4, 16.5
 */

import { create } from 'zustand';
import type { DTCEntry, DTCListConfig } from '@/lib/uds/dtc-types';
import type { UDSSessionTypeValue } from '@/lib/uds/types';
import { UDSSessionType } from '@/lib/uds/types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DiagSessionState = 'inactive' | 'active' | 'connecting' | 'error';

interface DTCStoreState {
  dtcList: DTCEntry[];
  sessionState: DiagSessionState;
  sessionType: UDSSessionTypeValue;
  testerPresentActive: boolean;
  config: DTCListConfig;
  loading: boolean;
  error: string | null;

  setDTCList: (dtcs: DTCEntry[]) => void;
  clearDTCList: () => void;
  setSessionState: (state: DiagSessionState) => void;
  setSessionType: (type: UDSSessionTypeValue) => void;
  setTesterPresentActive: (active: boolean) => void;
  setConfig: (config: Partial<DTCListConfig>) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  reset: () => void;
}

// ---------------------------------------------------------------------------
// Default config
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: DTCListConfig = {
  autoRefreshIntervalMs: 5000,
  statusMaskFilter: 0xff,
  testerPresentIntervalMs: 2000,
};

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useDTCStore = create<DTCStoreState>((set, get) => ({
  dtcList: [],
  sessionState: 'inactive',
  sessionType: UDSSessionType.Default,
  testerPresentActive: false,
  config: { ...DEFAULT_CONFIG },
  loading: false,
  error: null,

  setDTCList: (dtcs) => set({ dtcList: dtcs, error: null }),

  clearDTCList: () => set({ dtcList: [] }),

  setSessionState: (state) => set({ sessionState: state }),

  setSessionType: (type) => set({ sessionType: type }),

  setTesterPresentActive: (active) => set({ testerPresentActive: active }),

  setConfig: (partial) => {
    const { config } = get();
    set({ config: { ...config, ...partial } });
  },

  setLoading: (loading) => set({ loading }),

  setError: (error) => set({ error, loading: false }),

  reset: () =>
    set({
      dtcList: [],
      sessionState: 'inactive',
      sessionType: UDSSessionType.Default,
      testerPresentActive: false,
      config: { ...DEFAULT_CONFIG },
      loading: false,
      error: null,
    }),
}));
