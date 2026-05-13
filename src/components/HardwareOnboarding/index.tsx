'use client';

/**
 * Hardware Onboarding Guide
 *
 * Step-by-step guide for getting started with CAN hardware via WebUSB.
 * Covers recommended adapters, OS-specific driver setup, and connection flow.
 * Includes ES58X-specific platform guidance (Req 25.6, 25.7).
 *
 * Requirements: 1.8, 15.3, 15.4, 25.6, 25.7
 */

import { useState, useEffect } from 'react';
import { detectPlatform, type OSPlatform } from '@/lib/webusb/platform';

type Platform = 'windows' | 'macos' | 'linux';

const PLATFORMS: { id: Platform; label: string }[] = [
  { id: 'windows', label: 'Windows' },
  { id: 'macos', label: 'macOS' },
  { id: 'linux', label: 'Linux' },
];

/** Map detected OS to a tab platform, defaulting to 'windows' for unknown. */
function osToPlatformTab(os: OSPlatform): Platform {
  if (os === 'macos' || os === 'linux') return os;
  return 'windows';
}

export function HardwareOnboardingGuide() {
  const [activePlatform, setActivePlatform] = useState<Platform>('windows');

  useEffect(() => {
    const detected = detectPlatform();
    setActivePlatform(osToPlatformTab(detected));
  }, []);

  return (
    <div
      className="mx-auto max-w-2xl rounded-lg border p-6 text-sm"
      style={{
        backgroundColor: 'var(--ss-surface, #ffffff)',
        borderColor: 'var(--ss-border, #e5e7eb)',
        color: 'var(--ss-text, #1f2937)',
      }}
    >
      <h2 className="mb-4 text-lg font-semibold">Getting Started with CAN Hardware</h2>

      {/* Step 1: Recommended adapters */}
      <section className="mb-6">
        <h3 className="mb-2 font-semibold">Step 1: Get a Compatible Adapter</h3>
        <p className="mb-2">
          SignalSpace communicates with CAN buses via the WebUSB API. We recommend
          gs_usb/candleLight firmware adapters for the best experience:
        </p>
        <ul className="ml-4 list-disc space-y-1">
          <li>
            <strong>CANable</strong> (canable.io) — open-source USB-to-CAN adapter with
            candleLight firmware
          </li>
          <li>
            <strong>Innomaker USB2CAN</strong> — affordable gs_usb-compatible adapter
          </li>
          <li>
            Other candleLight-compatible adapters (CANtact, etc.)
          </li>
        </ul>

        {/* ES58X supported hardware */}
        <div className="mt-4">
          <p className="mb-2 font-medium">ETAS ES58X Adapters (also supported):</p>
          <ul className="ml-4 list-disc space-y-1">
            <li>
              <strong>ES581.4</strong> — 2-channel classic CAN
            </li>
            <li>
              <strong>ES582.1</strong> — 2-channel CAN FD
            </li>
            <li>
              <strong>ES584.1</strong> — 1-channel CAN FD
            </li>
          </ul>
        </div>

        <p className="mt-2 text-xs opacity-75">
          Commercial adapters (PEAK, Vector, Kvaser) use proprietary drivers and require
          a driver swap on Windows for WebUSB access.
        </p>
      </section>

      {/* Step 2: OS-specific setup */}
      <section className="mb-6">
        <h3 className="mb-2 font-semibold">Step 2: Set Up Your System</h3>

        {/* Platform tabs */}
        <div className="mb-3 flex gap-1" role="tablist" aria-label="Operating system">
          {PLATFORMS.map(({ id, label }) => (
            <button
              key={id}
              role="tab"
              aria-selected={activePlatform === id}
              onClick={() => setActivePlatform(id)}
              className="rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
              style={{
                backgroundColor:
                  activePlatform === id
                    ? 'var(--ss-accent, #3b82f6)'
                    : 'transparent',
                color:
                  activePlatform === id
                    ? '#ffffff'
                    : 'var(--ss-text, #1f2937)',
                borderWidth: '1px',
                borderColor: 'var(--ss-border, #e5e7eb)',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Platform content */}
        <div
          role="tabpanel"
          className="rounded-md border p-4"
          style={{ borderColor: 'var(--ss-border, #e5e7eb)' }}
        >
          {activePlatform === 'windows' && <WindowsGuide />}
          {activePlatform === 'macos' && <MacOSGuide />}
          {activePlatform === 'linux' && <LinuxGuide />}
        </div>
      </section>

      {/* Step 3: Connect */}
      <section>
        <h3 className="mb-2 font-semibold">Step 3: Connect in SignalSpace</h3>
        <ol className="ml-4 list-decimal space-y-1">
          <li>Plug your adapter into a USB port</li>
          <li>Click &quot;Connect Hardware&quot; in the toolbar</li>
          <li>Select your adapter from the browser&apos;s device chooser</li>
          <li>Configure baud rate and start measuring</li>
        </ol>
      </section>
    </div>
  );
}


// ---------------------------------------------------------------------------
// Platform-specific sub-components
// ---------------------------------------------------------------------------

function WindowsGuide() {
  return (
    <div className="space-y-4">
      {/* gs_usb / candleLight section */}
      <div className="space-y-2">
        <p className="font-medium">gs_usb / candleLight Adapters</p>
        <p>
          Windows assigns a default driver to USB devices that blocks WebUSB access.
          You need to replace it with the WinUSB driver using Zadig:
        </p>
        <ol className="ml-4 list-decimal space-y-1">
          <li>Download Zadig from zadig.akeo.ie</li>
          <li>Plug in your CAN adapter</li>
          <li>In Zadig, select Options → List All Devices</li>
          <li>Select your adapter from the dropdown</li>
          <li>Set the target driver to &quot;WinUSB&quot;</li>
          <li>Click &quot;Replace Driver&quot; (or &quot;Install Driver&quot;)</li>
        </ol>
        <p className="mt-2 text-xs opacity-75">
          This only needs to be done once per adapter. The change persists across reboots.
          gs_usb adapters (CANable) may already use WinUSB by default.
        </p>
      </div>

      {/* ES58X section */}
      <div
        className="space-y-2 rounded-md border p-3"
        style={{ borderColor: 'var(--ss-border, #e5e7eb)' }}
        data-testid="es58x-windows-guide"
      >
        <p className="font-medium">ETAS ES58X Adapters (ES581.4, ES582.1, ES584.1)</p>
        <p>
          Use Zadig to replace the ETAS BOA/proprietary driver with WinUSB:
        </p>
        <ol className="ml-4 list-decimal space-y-1">
          <li>Connect your ES58X adapter</li>
          <li>Open Zadig (download from zadig.akeo.ie)</li>
          <li>Select Options → List All Devices</li>
          <li>Select the ETAS device from the dropdown</li>
          <li>Replace the driver with WinUSB</li>
        </ol>
        <p className="mt-2 text-xs opacity-75">
          After switching to WinUSB, the ETAS BOA software will no longer be able to
          access the device. To revert, use Device Manager to reinstall the original
          ETAS driver.
        </p>
      </div>
    </div>
  );
}

function MacOSGuide() {
  return (
    <div className="space-y-4">
      {/* gs_usb / candleLight section */}
      <div className="space-y-2">
        <p className="font-medium">gs_usb / candleLight Adapters</p>
        <p>
          macOS does not load a kernel driver for gs_usb/candleLight adapters, so
          WebUSB can claim the device directly. Just plug in your adapter and connect
          from Chrome or Edge.
        </p>
        <p className="text-xs opacity-75">
          If you have third-party CAN software installed that loads a kernel extension,
          you may need to unload it first.
        </p>
      </div>

      {/* ES58X section */}
      <div
        className="space-y-2 rounded-md border p-3"
        style={{ borderColor: 'var(--ss-border, #e5e7eb)' }}
        data-testid="es58x-macos-guide"
      >
        <p className="font-medium">ETAS ES58X Adapters (ES581.4, ES582.1, ES584.1)</p>
        <p>
          No additional software needed. macOS does not load a kernel driver for ETAS
          ES58X devices, so WebUSB can claim the device directly. Just plug in your
          adapter and connect from Chrome or Edge.
        </p>
      </div>
    </div>
  );
}

function LinuxGuide() {
  return (
    <div className="space-y-4">
      {/* gs_usb / candleLight section */}
      <div className="space-y-2">
        <p className="font-medium">gs_usb / candleLight Adapters</p>
        <p>
          Linux requires udev rules to grant your user permission to access USB devices.
          Create a rules file:
        </p>
        <pre
          className="mt-2 overflow-x-auto rounded p-3 text-xs"
          style={{ backgroundColor: 'var(--ss-bg, #f3f4f6)' }}
        >
{`# /etc/udev/rules.d/99-candlelight.rules
# gs_usb / candleLight adapters
SUBSYSTEM=="usb", ATTR{idVendor}=="1d50", ATTR{idProduct}=="606f", MODE="0666"
# Innomaker USB2CAN
SUBSYSTEM=="usb", ATTR{idVendor}=="1d50", ATTR{idProduct}=="606f", MODE="0666"`}
        </pre>
        <p className="mt-2">Then reload udev rules:</p>
        <pre
          className="overflow-x-auto rounded p-3 text-xs"
          style={{ backgroundColor: 'var(--ss-bg, #f3f4f6)' }}
        >
          sudo udevadm control --reload-rules &amp;&amp; sudo udevadm trigger
        </pre>
        <p className="mt-2 text-xs opacity-75">
          You may also need to unbind the gs_usb kernel module if it claims the device
          before Chrome can access it.
        </p>
      </div>

      {/* ES58X section */}
      <div
        className="space-y-2 rounded-md border p-3"
        style={{ borderColor: 'var(--ss-border, #e5e7eb)' }}
        data-testid="es58x-linux-guide"
      >
        <p className="font-medium">ETAS ES58X Adapters (ES581.4, ES582.1, ES584.1)</p>
        <p>
          Unload the kernel ES58X module if loaded, then WebUSB can claim the device:
        </p>
        <pre
          className="mt-2 overflow-x-auto rounded p-3 text-xs"
          style={{ backgroundColor: 'var(--ss-bg, #f3f4f6)' }}
        >
          sudo modprobe -r etas_es58x
        </pre>
        <p className="mt-2 text-xs opacity-75">
          Linux kernel v5.13+ includes the native etas_es58x driver which will claim
          the device by default. Unloading it allows WebUSB to take over.
        </p>
      </div>
    </div>
  );
}
