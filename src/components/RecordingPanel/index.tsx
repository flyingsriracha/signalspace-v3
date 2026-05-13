/**
 * RecordingPanel Component
 *
 * Provides Record/Stop button, recording duration display, frame count,
 * a Save button for local file download of MDF4 recordings, and a
 * BLF/ASC log file import section.
 *
 * Requirements: 8.1, 8.3, 8.6, 28.3, 28.7
 */

'use client';

import { useEffect, useRef, useCallback } from 'react';
import { useRecordingStore } from '@/stores/recording';
import { saveToFile, generateFilename } from '@/lib/mdf4/save';
import { useImportLog } from '@/hooks/useImportLog';
import { cn } from '@/lib/utils';

/** Format seconds as MM:SS. */
function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function RecordingPanel() {
  const {
    isRecording,
    recordingDuration,
    recordedFrameCount,
    recordingBuffer,
    startRecording,
    stopRecording,
    updateDuration,
  } = useRecordingStore();

  const {
    status: importStatus,
    progress: importProgress,
    filename: importFilename,
    frameCount: importFrameCount,
    error: importError,
    importFile,
    reset: resetImport,
  } = useImportLog();

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isRecording) {
      timerRef.current = setInterval(() => updateDuration(), 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [isRecording, updateDuration]);

  const handleToggleRecording = () => {
    if (isRecording) stopRecording();
    else startRecording();
  };

  const handleSave = async () => {
    if (!recordingBuffer) return;
    await saveToFile(recordingBuffer, generateFilename());
  };

  const handleImportClick = useCallback(() => {
    importInputRef.current?.click();
  }, []);

  const handleImportFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      await importFile(file);
      if (importInputRef.current) importInputRef.current.value = '';
    },
    [importFile],
  );

  const isImporting = importStatus === 'reading' || importStatus === 'parsing';

  return (
    <div className="flex flex-col gap-3 p-3 h-full bg-[var(--ss-surface)] text-[var(--ss-text)] text-[13px] font-[var(--ss-font-ui)]">
      {/* Recording Section */}
      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ss-text-muted)]">Recording</div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleToggleRecording}
          aria-label={isRecording ? 'Stop recording' : 'Start recording'}
          className={cn(
            'px-3 py-1.5 rounded-[var(--ss-radius-sm)] text-[12px] font-medium border-none cursor-pointer transition-all duration-[120ms]',
            isRecording
              ? 'bg-[var(--ss-border)] text-white hover:opacity-80'
              : 'bg-[var(--ss-err)] text-white hover:opacity-90',
          )}
        >
          {isRecording ? '⏹ Stop' : '⏺ Record'}
        </button>

        {recordingBuffer && !isRecording && (
          <button
            type="button"
            onClick={handleSave}
            aria-label="Save recording as MDF4"
            className="px-3 py-1.5 rounded-[var(--ss-radius-sm)] text-[12px] font-medium border-none cursor-pointer bg-[var(--ss-accent)] text-white hover:opacity-90 transition-all duration-[120ms]"
          >
            💾 Save MDF4
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1 text-[12px]">
        <div className="flex justify-between">
          <span className="text-[var(--ss-text-muted)]">Duration</span>
          <span className="font-mono tabular-nums font-medium">{formatDuration(recordingDuration)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--ss-text-muted)]">Frames</span>
          <span className="font-mono tabular-nums font-medium">{recordedFrameCount.toLocaleString()}</span>
        </div>
        {isRecording && (
          <div className="flex items-center gap-1.5 text-[var(--ss-err)] text-[11px] font-medium mt-1">
            <span className="w-2 h-2 rounded-full bg-[var(--ss-err)] animate-[ss-pulse_1.5s_infinite]" />
            Recording…
          </div>
        )}
      </div>

      {/* Divider */}
      <div className="h-px bg-[var(--ss-border-lt)]" />

      {/* Import Section */}
      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ss-text-muted)]">Import Log</div>

      <div className="flex gap-2 items-center">
        <button
          type="button"
          onClick={handleImportClick}
          disabled={isImporting}
          aria-label="Import BLF or ASC log file"
          className={cn(
            'px-3 py-1.5 rounded-[var(--ss-radius-sm)] text-[12px] font-medium cursor-pointer transition-all duration-[120ms]',
            'bg-[var(--ss-surface-alt)] text-[var(--ss-text)] border border-[var(--ss-border)]',
            'hover:bg-[var(--ss-surface-elevated)]',
            isImporting && 'opacity-40 pointer-events-none',
          )}
        >
          📂 Import BLF / ASC
        </button>
        <input
          ref={importInputRef}
          type="file"
          accept=".blf,.asc"
          onChange={handleImportFileChange}
          className="hidden"
          aria-hidden="true"
        />
        {(importStatus === 'complete' || importStatus === 'error') && (
          <button
            type="button"
            onClick={resetImport}
            aria-label="Reset import"
            className="px-2 py-1 text-[var(--ss-text-muted)] hover:text-[var(--ss-text)] cursor-pointer bg-transparent border-none text-sm"
          >
            ✕
          </button>
        )}
      </div>

      {isImporting && (
        <div className="flex flex-col gap-1" role="status" aria-label="Import progress">
          <span className="text-[11px] text-[var(--ss-text-muted)]">
            {importStatus === 'reading' ? 'Reading file…' : `Parsing ${importFilename ?? 'file'}…`}
            {importProgress ? ` ${importProgress.percent}%` : ''}
          </span>
          {importProgress && (
            <div className="h-1.5 rounded-full bg-[var(--ss-border)] overflow-hidden">
              <div
                role="progressbar"
                aria-valuenow={importProgress.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-full rounded-full bg-[var(--ss-accent)] transition-[width] duration-300"
                style={{ width: `${importProgress.percent}%` }}
              />
            </div>
          )}
          {importProgress && importProgress.estimatedTimeRemaining > 0 && (
            <span className="text-[11px] text-[var(--ss-text-muted)]">
              ~{Math.ceil(importProgress.estimatedTimeRemaining)}s remaining
            </span>
          )}
        </div>
      )}

      {importStatus === 'complete' && (
        <div className="text-[11px] text-[var(--ss-ok)] font-medium" role="status">
          ✓ Imported {importFrameCount.toLocaleString()} frames
          {importFilename ? ` from ${importFilename}` : ''}
        </div>
      )}

      {importError && (
        <div className="text-[11px] text-[var(--ss-err)] p-2 rounded-[var(--ss-radius-sm)] bg-[var(--ss-err)]/10 border border-[var(--ss-err)]/20" role="alert">
          {importError}
        </div>
      )}
    </div>
  );
}
