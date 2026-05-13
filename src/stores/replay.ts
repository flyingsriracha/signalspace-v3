/**
 * Replay Zustand Store
 *
 * Wraps ReplayEngine with reactive state for UI binding.
 * Provides play/pause/seek/load actions and exposes
 * current state, progress, and frames reactively.
 *
 * Requirements: 12.1, 12.2
 */

import { create } from 'zustand';
import { ReplayEngine } from '@/lib/replay/replay-engine';
import type { ReplayState, ReplayFrame } from '@/lib/replay/replay-engine';
import type { TimestampedFrame } from '@/types/frames';

// ---------------------------------------------------------------------------
// Engine singleton (kept outside Zustand to avoid serialization issues)
// ---------------------------------------------------------------------------

const engine = new ReplayEngine();

// ---------------------------------------------------------------------------
// Store interface
// ---------------------------------------------------------------------------

interface ReplayStoreState {
  /** Current engine state. */
  state: ReplayState;
  /** Current playback position in ms. */
  currentMs: number;
  /** Total recording duration in ms. */
  durationMs: number;
  /** All extracted frames from the loaded file. */
  frames: ReplayFrame[];
  /** Playback speed multiplier. */
  playbackSpeed: number;

  /** Load an MDF4 buffer and populate frames. */
  loadFile: (buffer: ArrayBuffer) => void;
  /** Start or resume playback. */
  play: () => void;
  /** Pause playback. */
  pause: () => void;
  /** Seek to a time position in ms. */
  seek: (timeMs: number) => void;
  /** Set playback speed. */
  setPlaybackSpeed: (speed: number) => void;
  /** Stop and reset. */
  stop: () => void;
  /** Register a callback for emitted frames during playback. */
  onFrame: (cb: ((frame: TimestampedFrame) => void) | null) => void;
  /** Sync reactive state from engine (call on interval during playback). */
  syncProgress: () => void;
}

export const useReplayStore = create<ReplayStoreState>((set) => {
  // Wire up progress callback to update store
  engine.setProgressCallback((currentMs, durationMs) => {
    set({ currentMs, durationMs, state: engine.getState() });
  });

  return {
    state: 'idle',
    currentMs: 0,
    durationMs: 0,
    frames: [],
    playbackSpeed: 1,

    loadFile: (buffer: ArrayBuffer) => {
      engine.loadFile(buffer);
      set({
        state: engine.getState(),
        currentMs: 0,
        durationMs: engine.getDuration(),
        frames: engine.getFrames(),
        playbackSpeed: engine.getPlaybackSpeed(),
      });
    },

    play: () => {
      engine.play();
      set({ state: engine.getState() });
    },

    pause: () => {
      engine.pause();
      const { currentMs, durationMs } = engine.getProgress();
      set({ state: engine.getState(), currentMs, durationMs });
    },

    seek: (timeMs: number) => {
      engine.seek(timeMs);
      const { currentMs, durationMs } = engine.getProgress();
      set({ currentMs, durationMs });
    },

    setPlaybackSpeed: (speed: number) => {
      engine.setPlaybackSpeed(speed);
      set({ playbackSpeed: engine.getPlaybackSpeed() });
    },

    stop: () => {
      engine.stop();
      set({
        state: 'idle',
        currentMs: 0,
        durationMs: 0,
        frames: [],
      });
    },

    onFrame: (cb) => {
      engine.setFrameCallback(cb);
    },

    syncProgress: () => {
      const { currentMs, durationMs } = engine.getProgress();
      set({ currentMs, durationMs, state: engine.getState() });
    },
  };
});
