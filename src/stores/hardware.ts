/**
 * Hardware Zustand Store
 *
 * Manages the list of connected/detected USB hardware adapters,
 * measurement state, frame buffer, and error buffer.
 * Wired to the HardwarePanel UI component and useHardware hook.
 *
 * Requirements: 1.3, 1.1, 1.2, 1.4, 1.10, 2.2
 */

import { create } from 'zustand';
import type { AdapterInfo, AdapterStatus } from '@/lib/webusb/types';
import type { TimestampedFrame, BusError } from '@/types/frames';
import type { BusStatistics } from '@/lib/protocols/bus-statistics';
import type { BridgeStatus, BridgeCapabilities } from '@/lib/bridge/types';
import type { VirtualBusConfig } from '@/lib/virtual-bus/types';

/** Maximum number of frames kept in the buffer to prevent memory issues. */
const MAX_FRAMES = 10_000;

/** Maximum number of errors kept in the buffer. */
const MAX_ERRORS = 100;

interface HardwareState {
  adapters: AdapterInfo[];
  measuring: boolean;
  measurementStartTime: number | null;
  frames: TimestampedFrame[];
  errors: BusError[];
  busStatistics: Map<number, BusStatistics>;
  bridgeStatus: BridgeStatus;
  bridgeCapabilities: BridgeCapabilities | null;

  // Virtual Bus (Req 27.5, 27.6)
  virtualBuses: VirtualBusConfig[];
  virtualBusActive: Map<string, boolean>;

  addAdapter: (info: AdapterInfo) => void;
  removeAdapter: (adapterId: string) => void;
  updateAdapterStatus: (adapterId: string, status: AdapterStatus) => void;
  clearAdapters: () => void;

  startMeasurement: () => void;
  stopMeasurement: () => void;
  addFrame: (frame: TimestampedFrame) => void;
  addError: (error: BusError) => void;
  clearFrames: () => void;
  updateBusStatistics: (stats: Map<number, BusStatistics>) => void;

  setBridgeStatus: (status: BridgeStatus) => void;
  setBridgeCapabilities: (capabilities: BridgeCapabilities | null) => void;

  // Virtual Bus actions
  addVirtualBus: (config: VirtualBusConfig) => void;
  removeVirtualBus: (busId: string) => void;
  setVirtualBusActive: (busId: string, active: boolean) => void;
  updateVirtualBusConfig: (busId: string, config: VirtualBusConfig) => void;
}

export const useHardwareStore = create<HardwareState>((set) => ({
  adapters: [],
  measuring: false,
  measurementStartTime: null,
  frames: [],
  errors: [],
  busStatistics: new Map(),
  bridgeStatus: 'disconnected' as BridgeStatus,
  bridgeCapabilities: null,
  virtualBuses: [],
  virtualBusActive: new Map(),

  addAdapter: (info) =>
    set((state) => {
      if (state.adapters.some((a) => a.adapterId === info.adapterId)) {
        return state;
      }
      return { adapters: [...state.adapters, info] };
    }),

  removeAdapter: (adapterId) =>
    set((state) => ({
      adapters: state.adapters.filter((a) => a.adapterId !== adapterId),
    })),

  updateAdapterStatus: (adapterId, status) =>
    set((state) => ({
      adapters: state.adapters.map((a) =>
        a.adapterId === adapterId ? { ...a, status } : a,
      ),
    })),

  clearAdapters: () => set({ adapters: [] }),

  startMeasurement: () => set({ measuring: true, measurementStartTime: Date.now() }),

  stopMeasurement: () => set({ measuring: false }),

  addFrame: (frame) =>
    set((state) => {
      const next = [...state.frames, frame];
      if (next.length > MAX_FRAMES) {
        return { frames: next.slice(next.length - MAX_FRAMES) };
      }
      return { frames: next };
    }),

  addError: (error) =>
    set((state) => {
      const next = [...state.errors, error];
      if (next.length > MAX_ERRORS) {
        return { errors: next.slice(next.length - MAX_ERRORS) };
      }
      return { errors: next };
    }),

  clearFrames: () => set({ frames: [], busStatistics: new Map() }),

  updateBusStatistics: (stats) => set({ busStatistics: new Map(stats) }),

  setBridgeStatus: (status) => set({ bridgeStatus: status }),

  setBridgeCapabilities: (capabilities) => set({ bridgeCapabilities: capabilities }),

  addVirtualBus: (config) =>
    set((state) => {
      if (state.virtualBuses.some((vb) => vb.busId === config.busId)) {
        return state;
      }
      const nextActive = new Map(state.virtualBusActive);
      nextActive.set(config.busId, config.active);
      return {
        virtualBuses: [...state.virtualBuses, config],
        virtualBusActive: nextActive,
      };
    }),

  removeVirtualBus: (busId) =>
    set((state) => {
      const nextActive = new Map(state.virtualBusActive);
      nextActive.delete(busId);
      return {
        virtualBuses: state.virtualBuses.filter((vb) => vb.busId !== busId),
        virtualBusActive: nextActive,
      };
    }),

  setVirtualBusActive: (busId, active) =>
    set((state) => {
      const nextActive = new Map(state.virtualBusActive);
      nextActive.set(busId, active);
      return { virtualBusActive: nextActive };
    }),

  updateVirtualBusConfig: (busId, config) =>
    set((state) => ({
      virtualBuses: state.virtualBuses.map((vb) =>
        vb.busId === busId ? config : vb,
      ),
    })),
}));
