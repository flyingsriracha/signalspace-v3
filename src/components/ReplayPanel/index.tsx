/**
 * ReplayPanel — Offline MDF4 replay controls.
 *
 * Provides:
 * - File loading via File System Access API (with <input> fallback)
 * - Play / Pause / Stop controls
 * - Timeline seek slider
 * - Playback speed selector (0.5x, 1x, 2x, 5x, 10x)
 * - Progress display (current time / total duration)
 *
 * Requirements: 12.1, 12.2, 12.3
 */

'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useReplayStore } from '@/stores/replay';

const SPEED_OPTIONS = [0.5, 1, 2, 5, 10] as const;

/** Format milliseconds as MM:SS.mmm */
function formatTime(ms: number): string {
  const totalSeconds = ms / 1000;
  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  const frac = Math.floor(ms % 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(frac).padStart(3, '0')}`;
}

export function ReplayPanel() {
  const {
    state, currentMs, durationMs, playbackSpeed,
    loadFile, play, pause, seek, setPlaybackSpeed, stop, syncProgress,
  } = useReplayStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const syncTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (state === 'playing') {
      syncTimerRef.current = setInterval(syncProgress, 66);
    } else if (syncTimerRef.current) {
      clearInterval(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    return () => { if (syncTimerRef.current) clearInterval(syncTimerRef.current); };
  }, [state, syncProgress]);

  const handleLoadFile = useCallback(async () => {
    if ('showOpenFilePicker' in window) {
      try {
        const [handle] = await (window as unknown as {
          showOpenFilePicker: (opts: {
            types: Array<{ description: string; accept: Record<string, string[]> }>;
          }) => Promise<FileSystemFileHandle[]>;
        }).showOpenFilePicker({
          types: [{ description: 'MDF4 Files', accept: { 'application/octet-stream': ['.mf4', '.mdf'] } }],
        });
        const file = await handle.getFile();
        const buffer = await file.arrayBuffer();
        loadFile(buffer);
        return;
      } catch { /* User cancelled or API unavailable */ }
    }
    fileInputRef.current?.click();
  }, [loadFile]);

  const handleFileInputChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const buffer = await file.arrayBuffer();
      loadFile(buffer);
      e.target.value = '';
    },
    [loadFile],
  );

  const handlePlayPause = useCallback(() => {
    if (state === 'playing') pause(); else play();
  }, [state, play, pause]);

  const handleSeek = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => { seek(Number(e.target.value)); },
    [seek],
  );

  const handleSpeedChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => { setPlaybackSpeed(Number(e.target.value)); },
    [setPlaybackSpeed],
  );

  const isLoaded = state !== 'idle';
  const isPlaying = state === 'playing';
  const progressPct = durationMs > 0 ? (currentMs / durationMs) * 100 : 0;

  return (
    <div className="flex flex-col gap-3 p-3 h-full font-[family-name:var(--ss-font-ui)] text-[var(--ss-text)] bg-[var(--ss-surface)]">
      {/* Header */}
      <div className="flex items-center justify-between">
        <span className="font-semibold text-sm">Replay</span>
        {isLoaded && (
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--ss-accent)] text-white">
            {isPlaying ? '▶ Playing' : '⏸ Paused'}
          </span>
        )}
      </div>

      {/* Hidden file input fallback */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".mf4,.mdf"
        onChange={handleFileInputChange}
        className="hidden"
        data-testid="replay-file-input"
        aria-label="Load MDF4 file"
      />

      {/* Load / Stop controls */}
      <div className="flex gap-2 items-center">
        <button
          type="button"
          onClick={handleLoadFile}
          className="px-3 py-1.5 rounded-[var(--ss-radius-sm)] border-none cursor-pointer font-medium text-[13px] bg-[var(--ss-accent)] text-white hover:bg-[var(--ss-accent-hover)] transition-colors"
          aria-label="Load MDF4 file"
          data-testid="replay-load-btn"
        >
          📂 Load MDF4
        </button>
        {isLoaded && (
          <button
            type="button"
            onClick={stop}
            className="px-3 py-1.5 rounded-[var(--ss-radius-sm)] border-none cursor-pointer font-medium text-[13px] bg-[var(--ss-surface-alt)] text-[var(--ss-text-sec)] hover:bg-[var(--ss-surface-elevated)] transition-colors"
            aria-label="Stop replay"
            data-testid="replay-stop-btn"
          >
            ⏹ Stop
          </button>
        )}
      </div>

      {/* Playback controls */}
      {isLoaded && (
        <>
          <div className="flex gap-2 items-center">
            <button
              type="button"
              onClick={handlePlayPause}
              className="px-3 py-1.5 rounded-[var(--ss-radius-sm)] border-none cursor-pointer font-medium text-[13px] bg-[var(--ss-accent)] text-white hover:bg-[var(--ss-accent-hover)] transition-colors min-w-[90px]"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              data-testid="replay-play-pause-btn"
            >
              {isPlaying ? '⏸ Pause' : '▶ Play'}
            </button>
            <label className="flex items-center gap-1.5 text-xs text-[var(--ss-text-muted)]">
              Speed
              <select
                value={playbackSpeed}
                onChange={handleSpeedChange}
                className="px-2 py-1 rounded-[var(--ss-radius-sm)] border border-[var(--ss-border)] bg-[var(--ss-bg)] text-[var(--ss-text)] text-xs cursor-pointer"
                aria-label="Playback speed"
                data-testid="replay-speed-select"
              >
                {SPEED_OPTIONS.map((s) => (
                  <option key={s} value={s}>{s}x</option>
                ))}
              </select>
            </label>
          </div>

          {/* Timeline slider */}
          <div className="w-full">
            <input
              type="range"
              min={0}
              max={durationMs}
              value={currentMs}
              onChange={handleSeek}
              className="w-full cursor-pointer accent-[var(--ss-accent)]"
              aria-label="Seek timeline"
              data-testid="replay-seek-slider"
            />
          </div>

          {/* Progress display */}
          <div className="flex items-center gap-2 text-xs tabular-nums font-[family-name:var(--ss-font-mono)]">
            <span data-testid="replay-current-time">{formatTime(currentMs)}</span>
            <span className="flex-1 h-1 rounded-sm bg-[var(--ss-border)] overflow-hidden">
              <span
                className="block h-full rounded-sm bg-[var(--ss-accent)] transition-[width] duration-75 ease-linear"
                style={{ width: `${progressPct}%` }}
              />
            </span>
            <span data-testid="replay-duration">{formatTime(durationMs)}</span>
          </div>
        </>
      )}
    </div>
  );
}
