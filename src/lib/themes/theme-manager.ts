/**
 * Theme Manager — Component 20.3
 *
 * Applies CSS custom properties to document.documentElement,
 * reads/writes the user's theme choice to localStorage.
 *
 * Requirements: 21.5, 21.6
 */

import type { ThemeChoice } from '@/lib/config/types';
import { THEMES } from './theme-definitions';

const STORAGE_KEY = 'ss-theme';
const DEFAULT_THEME: ThemeChoice = 'light';

/**
 * Apply a theme by setting all its CSS custom properties on
 * `document.documentElement`. Also sets a `data-theme` attribute
 * for any selectors that need it.
 */
export function applyTheme(theme: ThemeChoice): void {
  const definition = THEMES[theme];
  if (!definition) return;

  const root = document.documentElement;
  for (const [prop, value] of Object.entries(definition.properties)) {
    root.style.setProperty(prop, value);
  }
  root.setAttribute('data-theme', theme);
}

/**
 * Read the persisted theme from localStorage.
 * Returns 'light' if nothing is stored or the value is invalid.
 */
export function getStoredTheme(): ThemeChoice {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'dark-blue') {
      return stored;
    }
  } catch {
    // localStorage may be unavailable (SSR, privacy mode)
  }
  return DEFAULT_THEME;
}

/**
 * Persist the user's theme choice to localStorage.
 */
export function storeTheme(theme: ThemeChoice): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Silently ignore — localStorage may be unavailable
  }
}

/**
 * Return the CSS custom property map for a given theme.
 */
export function getThemeProperties(theme: ThemeChoice): Record<string, string> {
  return { ...THEMES[theme].properties };
}
