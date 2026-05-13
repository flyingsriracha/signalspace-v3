'use client';

/**
 * Flash Workflow Panel
 *
 * Guided ECU flash workflow: file picker, memory map, configuration,
 * confirmation dialog, progress bar with state indicators.
 * Registered as 'flash-workflow' panel type in workspace.
 *
 * Requirements: 23.3
 */

import { useCallback, useRef, type ChangeEvent, type KeyboardEvent } from 'react';
import { useFlashStore } from '@/stores/flash';
import type { FirmwareFile, FlashConfig, FlashProgress, FlashState, MemoryBlock } from '@/lib/flash/types';
import { parseIntelHex, parseSRecord, parseBinaryFile } from '@/lib/flash/parsers';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ACCEPTED_EXTENSIONS = '.hex,.ihex,.s19,.srec,.s28,.s37,.mot,.bin';

const STATE_LABELS: Record<FlashState, string> = {
  idle: 'Idle',
  entering_programming: 'Entering Programming Session',
  security_unlocking: 'Security Unlocking',
  erasing: 'Erasing Memory',
  transferring: 'Transferring Data',
  verifying: 'Verifying Checksum',
  resetting: 'Resetting ECU',
  complete: 'Complete',
  error: 'Error',
};

const HEX_EXTENSIONS = ['.hex', '.ihex'];
const SREC_EXTENSIONS = ['.s19', '.srec', '.s28', '.s37', '.mot'];
const BIN_EXTENSIONS = ['.bin'];

function getFileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot).toLowerCase() : '';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatAddress(addr: number): string {
  return '0x' + addr.toString(16).toUpperCase().padStart(8, '0');
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function FilePicker({
  selectedFile,
  onFileChange,
  disabled,
}: {
  selectedFile: File | null;
  onFileChange: (file: File | null) => void;
  disabled: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0] ?? null;
      onFileChange(file);
    },
    [onFileChange],
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLButtonElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        inputRef.current?.click();
      }
    },
    [],
  );

  return (
    <div className="flex flex-col gap-2" data-testid="flash-file-picker">
      <label
        className="text-sm font-medium"
        style={{ color: 'var(--ss-text)' }}
        htmlFor="flash-file-input"
      >
        Firmware File
      </label>
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          id="flash-file-input"
          data-testid="flash-file-input"
          type="file"
          accept={ACCEPTED_EXTENSIONS}
          onChange={handleChange}
          disabled={disabled}
          className="sr-only"
          aria-label="Select firmware file"
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          data-testid="flash-browse-btn"
          className="rounded px-3 py-1.5 text-sm font-medium transition-colors
            focus:outline-none focus:ring-2 focus:ring-offset-1
            disabled:opacity-50 disabled:cursor-not-allowed"
          style={{
            backgroundColor: 'var(--ss-accent)',
            color: 'var(--ss-bg)',
          }}
          aria-label="Browse for firmware file"
        >
          Browse…
        </button>
        <span
          className="text-sm truncate max-w-[200px]"
          style={{ color: 'var(--ss-text)' }}
          data-testid="flash-filename"
          title={selectedFile?.name}
        >
          {selectedFile ? selectedFile.name : 'No file selected'}
        </span>
      </div>
    </div>
  );
}

function MemoryMap({ firmware }: { firmware: FirmwareFile }) {
  return (
    <div data-testid="flash-memory-map" className="flex flex-col gap-1">
      <h3
        className="text-sm font-medium"
        style={{ color: 'var(--ss-text)' }}
      >
        Memory Map ({firmware.blocks.length} block{firmware.blocks.length !== 1 ? 's' : ''})
      </h3>
      <div
        className="rounded border text-xs"
        style={{ borderColor: 'var(--ss-border)' }}
        role="table"
        aria-label="Memory blocks"
      >
        <div
          className="flex gap-4 px-3 py-1.5 font-medium border-b"
          style={{ borderColor: 'var(--ss-border)', backgroundColor: 'var(--ss-surface)' }}
          role="row"
        >
          <span className="w-28" role="columnheader">Start Address</span>
          <span className="w-28" role="columnheader">End Address</span>
          <span className="w-20" role="columnheader">Size</span>
        </div>
        {firmware.blocks.map((block: MemoryBlock, i: number) => (
          <div
            key={i}
            className="flex gap-4 px-3 py-1 font-mono"
            style={{ color: 'var(--ss-text)' }}
            role="row"
            data-testid="flash-memory-block"
          >
            <span className="w-28" role="cell">{formatAddress(block.startAddress)}</span>
            <span className="w-28" role="cell">
              {formatAddress(block.startAddress + block.data.length - 1)}
            </span>
            <span className="w-20" role="cell">{formatBytes(block.data.length)}</span>
          </div>
        ))}
      </div>
      <div className="text-xs" style={{ color: 'var(--ss-text)' }}>
        Total: {formatBytes(firmware.totalBytes)}
        {firmware.entryPoint !== undefined && (
          <span className="ml-3">Entry: {formatAddress(firmware.entryPoint)}</span>
        )}
      </div>
    </div>
  );
}

function FlashConfigPanel({
  config,
  onUpdate,
  disabled,
}: {
  config: FlashConfig;
  onUpdate: (updates: Partial<FlashConfig>) => void;
  disabled: boolean;
}) {
  return (
    <div data-testid="flash-config" className="flex flex-col gap-2">
      <h3 className="text-sm font-medium" style={{ color: 'var(--ss-text)' }}>
        Flash Configuration
      </h3>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <label className="flex items-center gap-2" style={{ color: 'var(--ss-text)' }}>
          Security Level
          <input
            type="number"
            min={1}
            max={255}
            value={config.securityLevel}
            onChange={(e) => onUpdate({ securityLevel: Number(e.target.value) })}
            disabled={disabled}
            className="w-16 rounded border px-1.5 py-0.5 text-xs
              focus:outline-none focus:ring-2 focus:ring-offset-1"
            style={{
              borderColor: 'var(--ss-border)',
              backgroundColor: 'var(--ss-bg)',
              color: 'var(--ss-text)',
            }}
            aria-label="Security level"
          />
        </label>
        <label className="flex items-center gap-2" style={{ color: 'var(--ss-text)' }}>
          Block Size
          <input
            type="number"
            min={16}
            max={4096}
            step={16}
            value={config.blockTransferSize}
            onChange={(e) => onUpdate({ blockTransferSize: Number(e.target.value) })}
            disabled={disabled}
            className="w-20 rounded border px-1.5 py-0.5 text-xs
              focus:outline-none focus:ring-2 focus:ring-offset-1"
            style={{
              borderColor: 'var(--ss-border)',
              backgroundColor: 'var(--ss-bg)',
              color: 'var(--ss-text)',
            }}
            aria-label="Block transfer size"
          />
        </label>
        <label className="flex items-center gap-2" style={{ color: 'var(--ss-text)' }}>
          <input
            type="checkbox"
            checked={config.eraseMemory}
            onChange={(e) => onUpdate({ eraseMemory: e.target.checked })}
            disabled={disabled}
            className="rounded focus:ring-2 focus:ring-offset-1"
            aria-label="Erase memory before flash"
          />
          Erase Memory
        </label>
        <label className="flex items-center gap-2" style={{ color: 'var(--ss-text)' }}>
          <input
            type="checkbox"
            checked={config.verifyChecksum}
            onChange={(e) => onUpdate({ verifyChecksum: e.target.checked })}
            disabled={disabled}
            className="rounded focus:ring-2 focus:ring-offset-1"
            aria-label="Verify checksum after flash"
          />
          Verify Checksum
        </label>
        <label className="flex items-center gap-2" style={{ color: 'var(--ss-text)' }}>
          <input
            type="checkbox"
            checked={config.resetAfterFlash}
            onChange={(e) => onUpdate({ resetAfterFlash: e.target.checked })}
            disabled={disabled}
            className="rounded focus:ring-2 focus:ring-offset-1"
            aria-label="Reset ECU after flash"
          />
          Reset After Flash
        </label>
      </div>
    </div>
  );
}

function ConfirmDialog({
  firmware,
  config,
  onConfirm,
  onCancel,
}: {
  firmware: FirmwareFile;
  config: FlashConfig;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      data-testid="flash-confirm-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Confirm flash operation"
    >
      <div
        className="rounded-lg p-4 shadow-lg max-w-sm w-full flex flex-col gap-3"
        style={{ backgroundColor: 'var(--ss-surface)', color: 'var(--ss-text)' }}
      >
        <h3 className="text-sm font-semibold">Confirm Flash</h3>
        <div className="text-xs flex flex-col gap-1">
          <div>Format: {firmware.format}</div>
          <div>Total Size: {formatBytes(firmware.totalBytes)}</div>
          <div>Blocks: {firmware.blocks.length}</div>
          <div>Erase: {config.eraseMemory ? 'Yes' : 'No'}</div>
          <div>Verify: {config.verifyChecksum ? 'Yes' : 'No'}</div>
          <div>Reset: {config.resetAfterFlash ? 'Yes' : 'No'}</div>
          <div>Block Size: {config.blockTransferSize} bytes</div>
        </div>
        <div className="flex gap-2 justify-end">
          <button
            type="button"
            onClick={onCancel}
            data-testid="flash-confirm-cancel"
            className="rounded px-3 py-1 text-xs font-medium border
              focus:outline-none focus:ring-2 focus:ring-offset-1"
            style={{ borderColor: 'var(--ss-border)', color: 'var(--ss-text)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            data-testid="flash-confirm-ok"
            className="rounded px-3 py-1 text-xs font-medium
              focus:outline-none focus:ring-2 focus:ring-offset-1"
            style={{ backgroundColor: 'var(--ss-accent)', color: 'var(--ss-bg)' }}
          >
            Flash
          </button>
        </div>
      </div>
    </div>
  );
}

function ProgressDisplay({ progress }: { progress: FlashProgress }) {
  const percent =
    progress.totalBytes > 0
      ? Math.round((progress.bytesTransferred / progress.totalBytes) * 100)
      : 0;

  const isComplete = progress.state === 'complete';
  const isError = progress.state === 'error';

  return (
    <div data-testid="flash-progress" className="flex flex-col gap-2">
      <h3 className="text-sm font-medium" style={{ color: 'var(--ss-text)' }}>
        Flash Progress
      </h3>
      <div
        className="text-xs font-medium"
        style={{ color: isError ? '#ef4444' : isComplete ? '#22c55e' : 'var(--ss-text)' }}
        data-testid="flash-state-label"
      >
        {STATE_LABELS[progress.state]}
      </div>
      <div
        className="w-full h-2 rounded-full overflow-hidden"
        style={{ backgroundColor: 'var(--ss-border)' }}
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Flash progress"
      >
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${percent}%`,
            backgroundColor: isError ? '#ef4444' : isComplete ? '#22c55e' : 'var(--ss-accent)',
          }}
        />
      </div>
      <div className="flex justify-between text-xs" style={{ color: 'var(--ss-text)' }}>
        <span data-testid="flash-bytes-progress">
          {formatBytes(progress.bytesTransferred)} / {formatBytes(progress.totalBytes)}
        </span>
        <span data-testid="flash-block-progress">
          Block {progress.currentBlock} / {progress.totalBlocks}
        </span>
      </div>
      {progress.errorMessage && (
        <div
          className="text-xs rounded px-2 py-1"
          style={{ backgroundColor: '#fef2f2', color: '#ef4444' }}
          data-testid="flash-progress-error"
          role="alert"
        >
          {progress.errorMessage}
        </div>
      )}
    </div>
  );
}

function ErrorBanner({ error }: { error: string }) {
  return (
    <div
      className="text-xs rounded px-2 py-1.5"
      style={{ backgroundColor: '#fef2f2', color: '#ef4444' }}
      data-testid="flash-error"
      role="alert"
    >
      {error}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Props & Main Component
// ---------------------------------------------------------------------------

export interface FlashWorkflowProps {
  /** Optional callback when flash completes. */
  onFlashComplete?: () => void;
}

export function FlashWorkflow({ onFlashComplete }: FlashWorkflowProps) {
  const selectedFile = useFlashStore((s) => s.selectedFile);
  const firmware = useFlashStore((s) => s.firmware);
  const config = useFlashStore((s) => s.config);
  const progress = useFlashStore((s) => s.progress);
  const isFlashing = useFlashStore((s) => s.isFlashing);
  const error = useFlashStore((s) => s.error);
  const showConfirmDialog = useFlashStore((s) => s.showConfirmDialog);

  const handleFileChange = useCallback((file: File | null) => {
    useFlashStore.getState().selectFile(file);
    if (file) {
      // Auto-parse on selection
      const ext = getFileExtension(file.name);
      const parseFile = async () => {
        try {
          if (BIN_EXTENSIONS.includes(ext)) {
            const buffer = await file.arrayBuffer();
            useFlashStore.getState().setFirmware(parseBinaryFile(new Uint8Array(buffer)));
          } else {
            const text = await file.text();
            if (HEX_EXTENSIONS.includes(ext)) {
              useFlashStore.getState().setFirmware(parseIntelHex(text));
            } else if (SREC_EXTENSIONS.includes(ext)) {
              useFlashStore.getState().setFirmware(parseSRecord(text));
            } else {
              useFlashStore.getState().setError(`Unsupported file format: ${ext}`);
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          useFlashStore.getState().setError(`Parse error: ${msg}`);
        }
      };
      void parseFile();
    }
  }, []);

  const handleFlashClick = useCallback(() => {
    useFlashStore.getState().setShowConfirmDialog(true);
  }, []);

  const handleConfirm = useCallback(() => {
    useFlashStore.getState().setShowConfirmDialog(false);
    // Flash is handled by the useFlash hook or external caller
    // For now, just close the dialog — the parent wires startFlash
    onFlashComplete?.();
  }, [onFlashComplete]);

  const handleCancel = useCallback(() => {
    useFlashStore.getState().setShowConfirmDialog(false);
  }, []);

  const handleReset = useCallback(() => {
    useFlashStore.getState().resetState();
  }, []);

  return (
    <div
      className="flex flex-col gap-4 p-3 h-full overflow-y-auto"
      style={{ backgroundColor: 'var(--ss-bg)', color: 'var(--ss-text)' }}
      data-testid="flash-workflow"
    >
      <h2 className="text-sm font-semibold">ECU Flash</h2>

      <FilePicker
        selectedFile={selectedFile}
        onFileChange={handleFileChange}
        disabled={isFlashing}
      />

      {error && <ErrorBanner error={error} />}

      {firmware && <MemoryMap firmware={firmware} />}

      {firmware && (
        <FlashConfigPanel
          config={config}
          onUpdate={(updates) => useFlashStore.getState().updateConfig(updates)}
          disabled={isFlashing}
        />
      )}

      {progress && <ProgressDisplay progress={progress} />}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleFlashClick}
          disabled={!firmware || isFlashing}
          data-testid="flash-start-btn"
          className="rounded px-3 py-1.5 text-sm font-medium transition-colors
            focus:outline-none focus:ring-2 focus:ring-offset-1
            disabled:opacity-50 disabled:cursor-not-allowed"
          style={{
            backgroundColor: 'var(--ss-accent)',
            color: 'var(--ss-bg)',
          }}
          aria-label="Start flash"
        >
          Flash ECU
        </button>
        <button
          type="button"
          onClick={handleReset}
          disabled={isFlashing}
          data-testid="flash-reset-btn"
          className="rounded px-3 py-1.5 text-sm font-medium border transition-colors
            focus:outline-none focus:ring-2 focus:ring-offset-1
            disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ borderColor: 'var(--ss-border)', color: 'var(--ss-text)' }}
          aria-label="Reset flash state"
        >
          Reset
        </button>
      </div>

      {showConfirmDialog && firmware && (
        <ConfirmDialog
          firmware={firmware}
          config={config}
          onConfirm={handleConfirm}
          onCancel={handleCancel}
        />
      )}
    </div>
  );
}
