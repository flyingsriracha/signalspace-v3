/**
 * useSignalWatchUpdater — rAF-based update loop for Signal Watch
 *
 * Throttles UI updates to the display refresh rate using requestAnimationFrame.
 * Tracks previous signal values via refs to detect changes without triggering
 * excessive React re-renders. Exposes which signals are currently highlighted.
 *
 * Requirements: 17.2, 17.3, 17.6
 */

import { useEffect, useRef, useCallback, useState } from 'react';
import { useSignalWatchStore } from '@/stores/signal-watch';

/** Duration in ms for the change highlight effect. */
export const HIGHLIGHT_DURATION_MS = 300;

/**
 * Hook that drives rAF-based polling of the signal watch store and
 * tracks which signals changed between render cycles.
 *
 * Returns `getHighlightedSignals()` which the component calls during
 * render to determine which rows need the highlight class.
 */
export function useSignalWatchUpdater(): {
  getHighlightedSignals: () => Set<string>;
} {
  /** Previous raw values keyed by signal name — used for change detection. */
  const prevRawRef = useRef<Map<string, number>>(new Map());

  /** Timestamps of when each signal last changed — drives highlight duration. */
  const changedTimestampsRef = useRef<Map<string, number>>(new Map());

  /** rAF handle for cleanup. */
  const rafIdRef = useRef(0);

  /** Counter state used solely to force React re-renders from the rAF loop. */
  const [, setTick] = useState(0);

  const getHighlightedSignals = useCallback((): Set<string> => {
    const now = performance.now();
    const result = new Set<string>();
    const timestamps = changedTimestampsRef.current;
    for (const [name, ts] of timestamps) {
      if (now - ts < HIGHLIGHT_DURATION_MS) {
        result.add(name);
      } else {
        timestamps.delete(name);
      }
    }
    return result;
  }, []);

  useEffect(() => {
    let mounted = true;

    const loop = () => {
      if (!mounted) return;

      const { watchedSignals } = useSignalWatchStore.getState();
      const prevRaw = prevRawRef.current;
      const timestamps = changedTimestampsRef.current;
      const now = performance.now();
      let anyChange = false;

      for (const [name, entry] of watchedSignals) {
        const prev = prevRaw.get(name);
        if (prev !== undefined && prev !== entry.currentRaw) {
          timestamps.set(name, now);
          anyChange = true;
        }
        prevRaw.set(name, entry.currentRaw);
      }

      // Clean up removed signals
      for (const name of prevRaw.keys()) {
        if (!watchedSignals.has(name)) {
          prevRaw.delete(name);
          timestamps.delete(name);
        }
      }

      // Force re-render when values changed or highlights are still fading
      if (anyChange || timestamps.size > 0) {
        setTick((t) => t + 1);
      }

      rafIdRef.current = requestAnimationFrame(loop);
    };

    rafIdRef.current = requestAnimationFrame(loop);

    return () => {
      mounted = false;
      cancelAnimationFrame(rafIdRef.current);
    };
  }, []);

  return { getHighlightedSignals };
}
