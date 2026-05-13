/**
 * Theme Zustand Store — Component 20.3
 *
 * Manages the active theme and colorblind mode flag.
 * Initialized from localStorage; persists changes automatically.
 *
 * Requirements: 21.5, 21.6, 21.7
 */

import { create } from 'zustand';
import type { ThemeChoice } from '@/lib/config/types';
import { applyTheme, getStoredTheme, storeTheme } from '@/lib/themes/theme-manager';

interface ThemeState {
  theme: ThemeChoice;
  colorblindMode: boolean;
  setTheme: (theme: ThemeChoice) => void;
  toggleColorblindMode: () => void;
}

export const useThemeStore = create<ThemeState>((set) => ({
  theme: getStoredTheme(),
  colorblindMode: false,

  setTheme: (theme) => {
    applyTheme(theme);
    storeTheme(theme);
    set({ theme });
  },

  toggleColorblindMode: () =>
    set((state) => ({ colorblindMode: !state.colorblindMode })),
}));
