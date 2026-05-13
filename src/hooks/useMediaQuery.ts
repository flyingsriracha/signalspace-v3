'use client';

/**
 * useMediaQuery — Reactive CSS media query hook
 *
 * Returns true when the given media query matches.
 * Uses window.matchMedia with an event listener for live updates.
 *
 * Requirements: 21.13
 */

import { useState, useEffect, useCallback } from 'react';

export function useMediaQuery(query: string): boolean {
  const getMatch = useCallback((): boolean => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia(query).matches;
  }, [query]);

  const [matches, setMatches] = useState(getMatch);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const mql = window.matchMedia(query);
    setMatches(mql.matches);

    const handler = (e: MediaQueryListEvent) => setMatches(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, [query]);

  return matches;
}

/** Convenience: true when viewport width < 768px. */
export function useIsMobile(): boolean {
  return useMediaQuery('(max-width: 767px)');
}
