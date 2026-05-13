/**
 * Flash Zustand Store
 *
 * Manages flash workflow state: file selection, firmware parsing,
 * flash configuration, progress tracking, and error handling.
 *
 * Requirements: 23.3
 */

import { create } from 'zustand';
import type { FirmwareFile, FlashConfig, FlashProgress } from '@/lib/flash/types';

// ---------------------------------------------------------------------------
// Default config
// ---------------------------------------------------------------------------

export const DEFAULT_FLASH_CONFIG: FlashConfig = {
  securityLevel: 0x01,
  eraseMemory: true,
  verifyChecksum: true,
  resetAfterFlash: true,
  blockTransferSize: 256,
};

// ---------------------------------------------------------------------------
// Store state
// ---------------------------------------------------------------------------

export interface FlashStoreState {
  selectedFile: File | null;
  firmware: FirmwareFile | null;
  config: FlashConfig;
  progress: FlashProgress | null;
  isFlashing: boolean;
  error: string | null;
  showConfirmDialog: boolean;

  // Actions
  selectFile: (file: File | null) => void;
  setFirmware: (firmware: FirmwareFile | null) => void;
  updateConfig: (updates: Partial<FlashConfig>) => void;
  setProgress: (progress: FlashProgress | null) => void;
  setIsFlashing: (flashing: boolean) => void;
  setError: (error: string | null) => void;
  setShowConfirmDialog: (show: boolean) => void;
  resetState: () => void;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useFlashStore = create<FlashStoreState>((set) => ({
  selectedFile: null,
  firmware: null,
  config: { ...DEFAULT_FLASH_CONFIG },
  progress: null,
  isFlashing: false,
  error: null,
  showConfirmDialog: false,

  selectFile: (file) => set({ selectedFile: file, firmware: null, error: null }),

  setFirmware: (firmware) => set({ firmware, error: null }),

  updateConfig: (updates) =>
    set((state) => ({ config: { ...state.config, ...updates } })),

  setProgress: (progress) => set({ progress }),

  setIsFlashing: (isFlashing) => set({ isFlashing }),

  setError: (error) => set({ error, isFlashing: false }),

  setShowConfirmDialog: (show) => set({ showConfirmDialog: show }),

  resetState: () =>
    set({
      selectedFile: null,
      firmware: null,
      config: { ...DEFAULT_FLASH_CONFIG },
      progress: null,
      isFlashing: false,
      error: null,
      showConfirmDialog: false,
    }),
}));
