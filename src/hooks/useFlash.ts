/**
 * useFlash Hook
 *
 * React hook wrapping the Flash Zustand store. Provides file parsing
 * and flash execution with a mock transport for now.
 *
 * Requirements: 23.3
 */

import { useCallback, useRef } from 'react';
import { useFlashStore } from '@/stores/flash';
import { parseIntelHex, parseSRecord, parseBinaryFile } from '@/lib/flash/parsers';
import { FlashModule } from '@/lib/flash/module';
import type { UDSTransport } from '@/lib/uds/types';
import type { FirmwareFile, FlashConfig, FlashProgress } from '@/lib/flash/types';

// ---------------------------------------------------------------------------
// File extension helpers
// ---------------------------------------------------------------------------

const HEX_EXTENSIONS = ['.hex', '.ihex'];
const SREC_EXTENSIONS = ['.s19', '.srec', '.s28', '.s37', '.mot'];
const BIN_EXTENSIONS = ['.bin'];

function getFileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot).toLowerCase() : '';
}

// ---------------------------------------------------------------------------
// Mock transport (placeholder until real hardware integration)
// ---------------------------------------------------------------------------

function createMockTransport(): UDSTransport {
  return {
    send: async () => {},
    receive: async () => new Uint8Array([0x50, 0x02]),
  };
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export interface UseFlashReturn {
  selectedFile: File | null;
  firmware: FirmwareFile | null;
  config: FlashConfig;
  progress: FlashProgress | null;
  isFlashing: boolean;
  error: string | null;
  showConfirmDialog: boolean;

  selectFile: (file: File | null) => void;
  parseSelectedFile: () => Promise<void>;
  updateConfig: (updates: Partial<FlashConfig>) => void;
  startFlash: () => Promise<void>;
  cancelFlash: () => void;
  setShowConfirmDialog: (show: boolean) => void;
  resetState: () => void;
}


export function useFlash(): UseFlashReturn {
  const flashModuleRef = useRef<FlashModule | null>(null);

  const selectedFile = useFlashStore((s) => s.selectedFile);
  const firmware = useFlashStore((s) => s.firmware);
  const config = useFlashStore((s) => s.config);
  const progress = useFlashStore((s) => s.progress);
  const isFlashing = useFlashStore((s) => s.isFlashing);
  const error = useFlashStore((s) => s.error);
  const showConfirmDialog = useFlashStore((s) => s.showConfirmDialog);

  const selectFile = useCallback((file: File | null) => {
    useFlashStore.getState().selectFile(file);
  }, []);

  const parseSelectedFile = useCallback(async () => {
    const store = useFlashStore.getState();
    const file = store.selectedFile;
    if (!file) {
      store.setError('No file selected');
      return;
    }

    try {
      const ext = getFileExtension(file.name);

      if (BIN_EXTENSIONS.includes(ext)) {
        const buffer = await file.arrayBuffer();
        const fw = parseBinaryFile(new Uint8Array(buffer));
        store.setFirmware(fw);
        return;
      }

      const text = await file.text();

      if (HEX_EXTENSIONS.includes(ext)) {
        const fw = parseIntelHex(text);
        store.setFirmware(fw);
      } else if (SREC_EXTENSIONS.includes(ext)) {
        const fw = parseSRecord(text);
        store.setFirmware(fw);
      } else {
        store.setError(`Unsupported file format: ${ext}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      store.setError(`Parse error: ${message}`);
    }
  }, []);

  const updateConfig = useCallback(
    (updates: Partial<FlashConfig>) => {
      useFlashStore.getState().updateConfig(updates);
    },
    [],
  );

  const startFlash = useCallback(async () => {
    const store = useFlashStore.getState();
    const fw = store.firmware;
    if (!fw) {
      store.setError('No firmware loaded');
      return;
    }

    store.setIsFlashing(true);
    store.setError(null);
    store.setShowConfirmDialog(false);

    const transport = createMockTransport();
    const module = new FlashModule(transport);
    flashModuleRef.current = module;

    try {
      await module.flash(fw, store.config, (p: FlashProgress) => {
        useFlashStore.getState().setProgress(p);
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      useFlashStore.getState().setError(message);
    } finally {
      module.dispose();
      flashModuleRef.current = null;
      useFlashStore.getState().setIsFlashing(false);
    }
  }, []);

  const cancelFlash = useCallback(() => {
    if (flashModuleRef.current) {
      flashModuleRef.current.cancel();
    }
  }, []);

  const setShowConfirmDialog = useCallback((show: boolean) => {
    useFlashStore.getState().setShowConfirmDialog(show);
  }, []);

  const resetState = useCallback(() => {
    useFlashStore.getState().resetState();
  }, []);

  return {
    selectedFile,
    firmware,
    config,
    progress,
    isFlashing,
    error,
    showConfirmDialog,
    selectFile,
    parseSelectedFile,
    updateConfig,
    startFlash,
    cancelFlash,
    setShowConfirmDialog,
    resetState,
  };
}
