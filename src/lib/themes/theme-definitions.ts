/**
 * Theme Definitions — Task 13.2
 *
 * Three complete theme definitions (Light, Dark, Dark Blue) implementing
 * the full DesignTokens interface plus backward-compatible extended tokens.
 *
 * Requirements: 5A.2
 */

import type { ThemeChoice } from '@/lib/config/types';
import type { DesignTokens } from './tokens';

/**
 * Extended properties map — DesignTokens core + backward-compatible extras
 * (accent-hover, soft variants, toolbar, viz, trace colors, etc.)
 */
export type ThemeProperties = DesignTokens & Record<string, string>;

export interface ThemeDefinition {
  name: ThemeChoice;
  label: string;
  properties: ThemeProperties;
}

// ---------------------------------------------------------------------------
// Shared constants
// ---------------------------------------------------------------------------

const FONT_MONO = "var(--font-jetbrains), 'JetBrains Mono', 'SF Mono', 'Fira Code', 'Cascadia Code', monospace";
const FONT_UI = "var(--font-inter), 'Inter', 'SF Pro Text', -apple-system, BlinkMacSystemFont, system-ui, sans-serif";
const RADIUS_SM = '4px';
const RADIUS_MD = '8px';
const RADIUS_LG = '12px';

// ---------------------------------------------------------------------------
// Light Theme (default)
// ---------------------------------------------------------------------------

export const LIGHT_THEME: ThemeDefinition = {
  name: 'light',
  label: 'Light',
  properties: {
    // Surfaces (5 levels) — ETAS: clean white/light gray
    '--ss-bg': '#f8f9fa',
    '--ss-surface': '#ffffff',
    '--ss-surface-alt': '#eeeff0',
    '--ss-surface-elevated': '#ffffff',
    '--ss-surface-overlay': '#ffffff',

    // Text (4 levels) — ETAS: dark gray hierarchy
    '--ss-text': '#1e2a36',
    '--ss-text-sec': '#5a646e',
    '--ss-text-muted': '#7b838b',
    '--ss-text-disabled': '#bdc1c5',

    // Accent / semantic (6) — ETAS: deep blue primary, red CTA
    '--ss-accent': '#164293',
    '--ss-ok': '#039c7d',
    '--ss-warn': '#d97706',
    '--ss-err': '#e5004a',
    '--ss-info': '#007bc2',
    '--ss-virtual': '#89037a',

    // Borders (2) — ETAS: neutral gray borders
    '--ss-border': '#dee2e6',
    '--ss-border-lt': '#eeeff0',

    // Shadows (3)
    '--ss-shadow-sm': '0 1px 2px rgba(22,66,147,0.06)',
    '--ss-shadow-md': '0 2px 6px rgba(22,66,147,0.10)',
    '--ss-shadow-lg': '0 8px 24px rgba(22,66,147,0.14)',

    // Radii (3)
    '--ss-radius-sm': RADIUS_SM,
    '--ss-radius-md': RADIUS_MD,
    '--ss-radius-lg': RADIUS_LG,

    // Typography (2)
    '--ss-font-mono': FONT_MONO,
    '--ss-font-ui': FONT_UI,

    // --- Backward-compatible extended tokens ---
    '--ss-accent-hover': '#0f2f6e',
    '--ss-accent-soft': 'rgba(22,66,147,0.08)',
    '--ss-ok-soft': 'rgba(3,156,125,0.10)',
    '--ss-warn-soft': 'rgba(217,119,6,0.10)',
    '--ss-err-soft': 'rgba(229,0,74,0.08)',
    '--ss-toolbar-bg': '#ffffff',
    '--ss-toolbar-bd': '#dee2e6',
    '--ss-panel-hd': '#f8f9fa',
    '--ss-shadow': '0 2px 6px rgba(22,66,147,0.10)',
    '--ss-overlay': 'rgba(0,0,0,0.25)',
    '--ss-code-bg': '#eeeff0',
    '--ss-viz-grid': '#e8ecf4',
    '--ss-viz-bg': '#fafbfc',
    '--ss-t1': '#164293',
    '--ss-t2': '#e5004a',
    '--ss-t3': '#039c7d',
    '--ss-t4': '#fccd22',
    '--ss-t5': '#89037a',
    '--ss-bridge': '#007bc2',
    '--ss-focus-ring': '#164293',
    '--ss-font': FONT_UI,

    // Legacy compat tokens (fix pre-existing test failures)
    '--ss-text-secondary': '#5a646e',
    '--ss-status-connected': '#039c7d',
    '--ss-status-connected-bg': '#e6f7f3',
    '--ss-status-error': '#e5004a',
    '--ss-status-error-bg': '#fde8ef',
    '--ss-warning-bg': '#fef3c7',
    '--ss-warning-border': '#d97706',
    '--ss-warning-text': '#92400e',
  },
};

// ---------------------------------------------------------------------------
// Dark Theme
// ---------------------------------------------------------------------------

export const DARK_THEME: ThemeDefinition = {
  name: 'dark',
  label: 'Dark',
  properties: {
    // Surfaces (5 levels)
    '--ss-bg': '#0f0f14',
    '--ss-surface': '#1a1a24',
    '--ss-surface-alt': '#22222e',
    '--ss-surface-elevated': '#2a2a36',
    '--ss-surface-overlay': '#2e2e3a',

    // Text (4 levels)
    '--ss-text': '#e8e8f0',
    '--ss-text-sec': '#a0a0b4',
    '--ss-text-muted': '#6b6b80',
    '--ss-text-disabled': '#4a4a5c',

    // Accent / semantic (6)
    '--ss-accent': '#60a5fa',
    '--ss-ok': '#4ade80',
    '--ss-warn': '#fbbf24',
    '--ss-err': '#f87171',
    '--ss-info': '#38bdf8',
    '--ss-virtual': '#a78bfa',

    // Borders (2)
    '--ss-border': '#2e2e3e',
    '--ss-border-lt': '#242430',

    // Shadows (3)
    '--ss-shadow-sm': '0 1px 2px rgba(0,0,0,0.20)',
    '--ss-shadow-md': '0 2px 6px rgba(0,0,0,0.30)',
    '--ss-shadow-lg': '0 8px 24px rgba(0,0,0,0.50)',

    // Radii (3)
    '--ss-radius-sm': RADIUS_SM,
    '--ss-radius-md': RADIUS_MD,
    '--ss-radius-lg': RADIUS_LG,

    // Typography (2)
    '--ss-font-mono': FONT_MONO,
    '--ss-font-ui': FONT_UI,

    // --- Backward-compatible extended tokens ---
    '--ss-accent-hover': '#93bbfd',
    '--ss-accent-soft': 'rgba(96,165,250,0.10)',
    '--ss-ok-soft': 'rgba(74,222,128,0.10)',
    '--ss-warn-soft': 'rgba(251,191,36,0.10)',
    '--ss-err-soft': 'rgba(248,113,113,0.10)',
    '--ss-toolbar-bg': '#141420',
    '--ss-toolbar-bd': '#2a2a38',
    '--ss-panel-hd': '#1e1e2a',
    '--ss-shadow': '0 2px 6px rgba(0,0,0,0.30)',
    '--ss-overlay': 'rgba(0,0,0,0.55)',
    '--ss-code-bg': '#22222e',
    '--ss-viz-grid': '#2a2a38',
    '--ss-viz-bg': '#14141e',
    '--ss-t1': '#60a5fa',
    '--ss-t2': '#f87171',
    '--ss-t3': '#4ade80',
    '--ss-t4': '#fbbf24',
    '--ss-t5': '#a78bfa',
    '--ss-bridge': '#22d3ee',
    '--ss-focus-ring': '#60a5fa',
    '--ss-font': FONT_UI,

    // Legacy compat tokens
    '--ss-text-secondary': '#a0a0b4',
    '--ss-status-connected': '#4ade80',
    '--ss-status-connected-bg': '#14532d',
    '--ss-status-error': '#f87171',
    '--ss-status-error-bg': '#450a0a',
    '--ss-warning-bg': '#422006',
    '--ss-warning-border': '#fbbf24',
    '--ss-warning-text': '#fef3c7',
  },
};

// ---------------------------------------------------------------------------
// Dark Blue Theme
// ---------------------------------------------------------------------------

export const DARK_BLUE_THEME: ThemeDefinition = {
  name: 'dark-blue',
  label: 'Dark Blue',
  properties: {
    // Surfaces (5 levels)
    '--ss-bg': '#080c18',
    '--ss-surface': '#0f1629',
    '--ss-surface-alt': '#162040',
    '--ss-surface-elevated': '#1c2850',
    '--ss-surface-overlay': '#223060',

    // Text (4 levels)
    '--ss-text': '#cbd5e1',
    '--ss-text-sec': '#8b9dc3',
    '--ss-text-muted': '#4a5a7a',
    '--ss-text-disabled': '#364560',

    // Accent / semantic (6)
    '--ss-accent': '#818cf8',
    '--ss-ok': '#34d399',
    '--ss-warn': '#fbbf24',
    '--ss-err': '#fb7185',
    '--ss-info': '#38bdf8',
    '--ss-virtual': '#c084fc',

    // Borders (2)
    '--ss-border': '#1e2d4a',
    '--ss-border-lt': '#162040',

    // Shadows (3)
    '--ss-shadow-sm': '0 1px 2px rgba(0,0,0,0.30)',
    '--ss-shadow-md': '0 2px 6px rgba(0,0,0,0.40)',
    '--ss-shadow-lg': '0 8px 24px rgba(0,0,0,0.60)',

    // Radii (3)
    '--ss-radius-sm': RADIUS_SM,
    '--ss-radius-md': RADIUS_MD,
    '--ss-radius-lg': RADIUS_LG,

    // Typography (2)
    '--ss-font-mono': FONT_MONO,
    '--ss-font-ui': FONT_UI,

    // --- Backward-compatible extended tokens ---
    '--ss-accent-hover': '#a5b4fc',
    '--ss-accent-soft': 'rgba(129,140,248,0.10)',
    '--ss-ok-soft': 'rgba(52,211,153,0.10)',
    '--ss-warn-soft': 'rgba(251,191,36,0.10)',
    '--ss-err-soft': 'rgba(251,113,133,0.10)',
    '--ss-toolbar-bg': '#0b1022',
    '--ss-toolbar-bd': '#1a2540',
    '--ss-panel-hd': '#0e1530',
    '--ss-shadow': '0 2px 6px rgba(0,0,0,0.40)',
    '--ss-overlay': 'rgba(0,0,0,0.60)',
    '--ss-code-bg': '#162040',
    '--ss-viz-grid': '#1a2540',
    '--ss-viz-bg': '#0a0f1e',
    '--ss-t1': '#818cf8',
    '--ss-t2': '#fb7185',
    '--ss-t3': '#34d399',
    '--ss-t4': '#fbbf24',
    '--ss-t5': '#c084fc',
    '--ss-bridge': '#22d3ee',
    '--ss-focus-ring': '#818cf8',
    '--ss-font': FONT_UI,

    // Legacy compat tokens
    '--ss-text-secondary': '#8b9dc3',
    '--ss-status-connected': '#34d399',
    '--ss-status-connected-bg': '#064e3b',
    '--ss-status-error': '#fb7185',
    '--ss-status-error-bg': '#4c0519',
    '--ss-warning-bg': '#422006',
    '--ss-warning-border': '#fbbf24',
    '--ss-warning-text': '#fef3c7',
  },
};

// ---------------------------------------------------------------------------
// Theme Map
// ---------------------------------------------------------------------------

export const THEMES: Record<ThemeChoice, ThemeDefinition> = {
  light: LIGHT_THEME,
  dark: DARK_THEME,
  'dark-blue': DARK_BLUE_THEME,
};

// ---------------------------------------------------------------------------
// Colorblind-Safe Palette (Req 21.7)
// ---------------------------------------------------------------------------

export const COLORBLIND_SAFE_PALETTE: readonly string[] = [
  '#0072B2',
  '#E69F00',
  '#009E73',
  '#CC79A7',
  '#56B4E9',
  '#D55E00',
  '#F0E442',
  '#000000',
] as const;
