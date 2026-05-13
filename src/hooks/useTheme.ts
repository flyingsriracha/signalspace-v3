/**
 * useTheme Hook — Component 20.3
 *
 * Applies the active theme on mount and whenever it changes.
 * Returns the current theme, colorblind mode, and setters.
 *
 * Requirements: 21.5, 21.6, 21.7
 */

import { useEffect } from 'react';
import { useThemeStore } from '@/stores/theme';
import { applyTheme } from '@/lib/themes/theme-manager';
import type { ThemeChoice } from '@/lib/config/types';

export interface UseThemeReturn {
  theme: ThemeChoice;
  colorblindMode: boolean;
  setTheme: (theme: ThemeChoice) => void;
  toggleColorblindMode: () => void;
}

/**
 * React hook that keeps the document's CSS custom properties in sync
 * with the Zustand theme store. Applies the theme on mount and
 * re-applies whenever the theme value changes.
 */
export function useTheme(): UseThemeReturn {
  const theme = useThemeStore((s) => s.theme);
  const colorblindMode = useThemeStore((s) => s.colorblindMode);
  const setTheme = useThemeStore((s) => s.setTheme);
  const toggleColorblindMode = useThemeStore((s) => s.toggleColorblindMode);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  return { theme, colorblindMode, setTheme, toggleColorblindMode };
}
