/**
 * Sidebar Zustand Store
 *
 * Manages sidebar width and collapsed state.
 * Persisted to localStorage under 'ss-sidebar' key.
 *
 * Requirements: 3.2, 3.6 (GUI Redesign v2)
 */

import { create } from 'zustand';

export const MIN_WIDTH = 180;
export const MAX_WIDTH = 320;

const STORAGE_KEY = 'ss-sidebar';

interface PersistedSidebar {
  width: number;
  collapsed: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function loadPersistedState(): PersistedSidebar {
  if (typeof window === 'undefined') {
    return { width: 220, collapsed: false };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        width: clamp(Number(parsed.width) || 220, MIN_WIDTH, MAX_WIDTH),
        collapsed: Boolean(parsed.collapsed),
      };
    }
  } catch {
    // Corrupted or missing — use defaults
  }
  return { width: 220, collapsed: false };
}

function persist(state: PersistedSidebar): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ width: state.width, collapsed: state.collapsed }));
  } catch {
    // Storage full or unavailable
  }
}

export interface SidebarState {
  width: number;
  collapsed: boolean;
  setWidth: (w: number) => void;
  toggle: () => void;
  setCollapsed: (c: boolean) => void;
}

const initial = loadPersistedState();

export const useSidebarStore = create<SidebarState>((set) => ({
  width: initial.width,
  collapsed: initial.collapsed,

  setWidth: (w) =>
    set((state) => {
      const clamped = clamp(w, MIN_WIDTH, MAX_WIDTH);
      persist({ width: clamped, collapsed: state.collapsed });
      return { width: clamped };
    }),

  toggle: () =>
    set((state) => {
      const next = !state.collapsed;
      persist({ width: state.width, collapsed: next });
      return { collapsed: next };
    }),

  setCollapsed: (c) =>
    set((state) => {
      persist({ width: state.width, collapsed: c });
      return { collapsed: c };
    }),
}));
