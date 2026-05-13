'use client';

/**
 * Browser Compatibility Banner
 *
 * Displays a warning when the current browser does not support WebUSB.
 * Dismissible within a session but re-appears on page reload if still unsupported.
 *
 * Requirements: 1.6, 15.3, 15.4
 */

import { useState, useEffect } from 'react';
import { checkWebUSBSupport, type BrowserCompatibility } from '@/lib/webusb/compatibility';

export function BrowserCompatibilityBanner() {
  const [compatibility, setCompatibility] = useState<BrowserCompatibility | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setCompatibility(checkWebUSBSupport());
  }, []);

  if (!compatibility || compatibility.supported || dismissed) {
    return null;
  }

  return (
    <div
      role="alert"
      className="flex items-start gap-3 border-l-4 px-4 py-3 text-sm"
      style={{
        backgroundColor: 'var(--ss-surface, #fffbeb)',
        borderColor: 'var(--ss-accent, #f59e0b)',
        color: 'var(--ss-text, #92400e)',
      }}
    >
      <span className="shrink-0 text-lg" aria-hidden="true">⚠️</span>

      <div className="flex-1">
        <p className="font-semibold">Browser Not Supported</p>
        <p className="mt-1">{compatibility.reason}</p>
        <p className="mt-2 text-xs opacity-75">
          Supported browsers: Chrome 61+, Edge 79+, Opera.
          WebUSB is not available in Firefox or Safari.
        </p>
      </div>

      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="shrink-0 rounded p-1 opacity-60 hover:opacity-100 focus:outline-none focus:ring-2"
        style={{ color: 'var(--ss-text, #92400e)' }}
        aria-label="Dismiss compatibility notice"
      >
        ✕
      </button>
    </div>
  );
}
