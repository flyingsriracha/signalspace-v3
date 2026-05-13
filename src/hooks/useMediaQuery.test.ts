/**
 * Tests for useMediaQuery and useIsMobile hooks
 *
 * Requirements: 21.13
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useMediaQuery, useIsMobile } from './useMediaQuery';

// ---------------------------------------------------------------------------
// matchMedia mock
// ---------------------------------------------------------------------------

interface MockMQL {
  matches: boolean;
  media: string;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
}

let mockMQL: MockMQL;
let changeHandler: ((e: { matches: boolean }) => void) | null = null;

beforeEach(() => {
  mockMQL = {
    matches: false,
    media: '',
    addEventListener: vi.fn((event: string, handler: (e: { matches: boolean }) => void) => {
      if (event === 'change') changeHandler = handler;
    }),
    removeEventListener: vi.fn(() => {
      changeHandler = null;
    }),
  };

  vi.stubGlobal('matchMedia', vi.fn((query: string) => {
    mockMQL.media = query;
    return mockMQL;
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  changeHandler = null;
});

// ---------------------------------------------------------------------------
// useMediaQuery
// ---------------------------------------------------------------------------

describe('useMediaQuery', () => {
  it('returns false when query does not match', () => {
    mockMQL.matches = false;
    const { result } = renderHook(() => useMediaQuery('(max-width: 767px)'));
    expect(result.current).toBe(false);
  });

  it('returns true when query matches', () => {
    mockMQL.matches = true;
    const { result } = renderHook(() => useMediaQuery('(max-width: 767px)'));
    expect(result.current).toBe(true);
  });

  it('updates when media query changes', () => {
    mockMQL.matches = false;
    const { result } = renderHook(() => useMediaQuery('(max-width: 767px)'));
    expect(result.current).toBe(false);

    act(() => {
      mockMQL.matches = true;
      changeHandler?.({ matches: true });
    });
    expect(result.current).toBe(true);
  });

  it('cleans up listener on unmount', () => {
    const { unmount } = renderHook(() => useMediaQuery('(max-width: 767px)'));
    expect(mockMQL.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    unmount();
    expect(mockMQL.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
  });

  it('passes the correct query string to matchMedia', () => {
    renderHook(() => useMediaQuery('(min-width: 1024px)'));
    expect(window.matchMedia).toHaveBeenCalledWith('(min-width: 1024px)');
  });
});

// ---------------------------------------------------------------------------
// useIsMobile
// ---------------------------------------------------------------------------

describe('useIsMobile', () => {
  it('returns true when viewport is narrow', () => {
    mockMQL.matches = true;
    const { result } = renderHook(() => useIsMobile());
    expect(result.current).toBe(true);
    expect(window.matchMedia).toHaveBeenCalledWith('(max-width: 767px)');
  });

  it('returns false when viewport is wide', () => {
    mockMQL.matches = false;
    const { result } = renderHook(() => useIsMobile());
    expect(result.current).toBe(false);
  });
});
