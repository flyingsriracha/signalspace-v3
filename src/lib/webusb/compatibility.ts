/**
 * Browser Compatibility Detection — WebUSB Support
 *
 * Checks navigator.usb availability and detects browser from user agent.
 * WebUSB is only supported in Chromium-based browsers (Chrome 61+, Edge 79+, Opera).
 *
 * Requirements: 1.6, 15.3, 15.4
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface BrowserCompatibility {
  /** Whether WebUSB API is available in this browser. */
  supported: boolean;
  /** Detected browser name. */
  browser: string;
  /** Human-readable reason when not supported. */
  reason?: string;
}

// ---------------------------------------------------------------------------
// Browser Detection
// ---------------------------------------------------------------------------

/**
 * Detect the browser name from a user agent string.
 *
 * Order matters: Edge and Opera include "Chrome" in their UA,
 * so they must be checked first.
 */
export function detectBrowser(userAgent: string): string {
  if (/Edg\//i.test(userAgent)) return 'Edge';
  if (/OPR\//i.test(userAgent) || /Opera/i.test(userAgent)) return 'Opera';
  if (/Firefox\//i.test(userAgent)) return 'Firefox';
  if (/Safari\//i.test(userAgent) && !/Chrome\//i.test(userAgent)) return 'Safari';
  if (/Chrome\//i.test(userAgent)) return 'Chrome';
  return 'Unknown';
}

// ---------------------------------------------------------------------------
// Compatibility Check
// ---------------------------------------------------------------------------

/**
 * Check whether the current browser supports the WebUSB API.
 *
 * Returns a `BrowserCompatibility` object with support status,
 * detected browser name, and an optional reason string for
 * unsupported environments.
 */
export function checkWebUSBSupport(): BrowserCompatibility {
  const userAgent =
    typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const browser = detectBrowser(userAgent);

  const hasWebUSB =
    typeof navigator !== 'undefined' &&
    typeof navigator.usb !== 'undefined';

  if (hasWebUSB) {
    return { supported: true, browser };
  }

  const unsupportedBrowsers: Record<string, string> = {
    Firefox:
      'Firefox does not support the WebUSB API. Please use Chrome 61+, Edge 79+, or Opera.',
    Safari:
      'Safari does not support the WebUSB API. Please use Chrome 61+, Edge 79+, or Opera.',
  };

  const reason =
    unsupportedBrowsers[browser] ??
    'Your browser does not support the WebUSB API. Please use a Chromium-based browser (Chrome 61+, Edge 79+, or Opera).';

  return { supported: false, browser, reason };
}
