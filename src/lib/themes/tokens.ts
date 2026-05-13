/**
 * Design Tokens — Task 13.1
 *
 * Complete `--ss-*` token set covering surfaces, text, accent/semantic,
 * borders, shadows, radii, and typography. Zero hardcoded color values
 * outside theme definition files.
 *
 * Requirements: 5A.1
 */

/** All CSS custom property names used by the SignalSpace design system. */
export interface DesignTokens {
  // Surface hierarchy (5 levels)
  '--ss-bg': string;
  '--ss-surface': string;
  '--ss-surface-alt': string;
  '--ss-surface-elevated': string;
  '--ss-surface-overlay': string;

  // Text hierarchy (4 levels)
  '--ss-text': string;
  '--ss-text-sec': string;
  '--ss-text-muted': string;
  '--ss-text-disabled': string;

  // Accent / semantic colors (6)
  '--ss-accent': string;
  '--ss-ok': string;
  '--ss-warn': string;
  '--ss-err': string;
  '--ss-info': string;
  '--ss-virtual': string;

  // Borders (2)
  '--ss-border': string;
  '--ss-border-lt': string;

  // Shadows (3)
  '--ss-shadow-sm': string;
  '--ss-shadow-md': string;
  '--ss-shadow-lg': string;

  // Radii (3)
  '--ss-radius-sm': string;  // 4px
  '--ss-radius-md': string;  // 8px
  '--ss-radius-lg': string;  // 12px

  // Typography (2)
  '--ss-font-mono': string;
  '--ss-font-ui': string;
}

/**
 * All token keys — useful for validation and iteration.
 * Kept in sync with the DesignTokens interface.
 */
export const DESIGN_TOKEN_KEYS: readonly (keyof DesignTokens)[] = [
  // Surfaces
  '--ss-bg', '--ss-surface', '--ss-surface-alt', '--ss-surface-elevated', '--ss-surface-overlay',
  // Text
  '--ss-text', '--ss-text-sec', '--ss-text-muted', '--ss-text-disabled',
  // Accent / semantic
  '--ss-accent', '--ss-ok', '--ss-warn', '--ss-err', '--ss-info', '--ss-virtual',
  // Borders
  '--ss-border', '--ss-border-lt',
  // Shadows
  '--ss-shadow-sm', '--ss-shadow-md', '--ss-shadow-lg',
  // Radii
  '--ss-radius-sm', '--ss-radius-md', '--ss-radius-lg',
  // Typography
  '--ss-font-mono', '--ss-font-ui',
] as const;
