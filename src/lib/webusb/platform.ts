/**
 * Platform Detection Utility
 *
 * Detects the user's operating system from navigator.userAgentData (modern)
 * or navigator.platform (legacy fallback). Used to show platform-specific
 * hardware setup instructions.
 *
 * Requirements: 25.6, 25.7
 */

export type OSPlatform = 'windows' | 'macos' | 'linux' | 'unknown';

/**
 * Detect the user's operating system.
 *
 * Prefers the modern `navigator.userAgentData.platform` API (available in
 * Chromium 93+) and falls back to the legacy `navigator.platform` string.
 */
export function detectPlatform(): OSPlatform {
  if (typeof navigator === 'undefined') return 'unknown';

  // Modern API — navigator.userAgentData (Chromium 93+)
  const uaData = (navigator as NavigatorWithUAData).userAgentData;
  if (uaData?.platform) {
    return normalizePlatform(uaData.platform);
  }

  // Legacy fallback
  if (navigator.platform) {
    return normalizePlatform(navigator.platform);
  }

  // Last resort: user agent string
  return normalizePlatformFromUA(navigator.userAgent);
}

/**
 * Normalize a platform string (from userAgentData.platform or navigator.platform)
 * into an OSPlatform value.
 */
export function normalizePlatform(platform: string): OSPlatform {
  const p = platform.toLowerCase();
  if (p.includes('win')) return 'windows';
  if (p.includes('mac')) return 'macos';
  if (p.includes('linux') || p.includes('cros') || p.includes('android')) return 'linux';
  return 'unknown';
}

/**
 * Fallback: extract platform from a user agent string.
 */
export function normalizePlatformFromUA(userAgent: string): OSPlatform {
  const ua = userAgent.toLowerCase();
  if (ua.includes('windows')) return 'windows';
  if (ua.includes('macintosh') || ua.includes('mac os')) return 'macos';
  if (ua.includes('linux') || ua.includes('cros') || ua.includes('android')) return 'linux';
  return 'unknown';
}

// ---------------------------------------------------------------------------
// Type augmentation for navigator.userAgentData (not yet in all TS libs)
// ---------------------------------------------------------------------------

interface NavigatorUAData {
  platform: string;
}

interface NavigatorWithUAData extends Navigator {
  userAgentData?: NavigatorUAData;
}
