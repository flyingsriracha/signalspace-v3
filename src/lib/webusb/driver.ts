/**
 * WebUSB Driver — Component 1
 *
 * High-level driver managing device enumeration, connection lifecycle,
 * and adapter state. Designed to run inside a Web Worker (Req 1.9).
 *
 * Lifecycle per adapter:
 *   requestDevice() → connect() → [transmit/receive] → disconnect()
 *
 * Delegates low-level USB protocol to GsUsbProtocol (gs-usb.ts).
 */

import { GsUsbProtocol, GS_USB_DEVICE_FILTERS } from '@/lib/webusb/gs-usb';
import {
  ES58X_DEVICE_FILTERS,
  identifyES58XVariant,
  isES58XDevice,
  parseES58XVersion,
} from '@/lib/webusb/es58x-protocol';
import type {
  AdapterInfo,
  AdapterStatus,
  USBDriverConfig,
  USBDriverEvents,
  ES58XDeviceInfo,
} from '@/lib/webusb/types';
import type { CANFrame, CANFDFrame, Frame, BusError, TxResult } from '@/types/frames';

// ---------------------------------------------------------------------------
// Internal adapter state
// ---------------------------------------------------------------------------

interface ConnectedAdapter {
  info: AdapterInfo;
  device: USBDevice;
  protocol: GsUsbProtocol;
  config?: USBDriverConfig;
  /** Flag to signal the receive loop to stop. */
  receiving: boolean;
}

// ---------------------------------------------------------------------------
// Cyclic transmission state
// ---------------------------------------------------------------------------

interface CyclicEntry {
  adapterId: string;
  intervalId: ReturnType<typeof setInterval>;
}

/** Counter for generating unique cyclic transmission IDs. */
let cyclicIdCounter = 0;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Combined USB device filters for both gs_usb and ES58X devices (Req 1.13, 25.5).
 */
const ALL_DEVICE_FILTERS: USBDeviceFilter[] = [
  ...GS_USB_DEVICE_FILTERS,
  ...ES58X_DEVICE_FILTERS,
];

/**
 * Generate a deterministic adapter ID from USB device properties.
 * Format: `{vendorId}-{productId}-{serialNumber || 'no-serial'}`
 */
function generateAdapterId(device: USBDevice): string {
  const vendor = device.vendorId.toString(16).padStart(4, '0');
  const product = device.productId.toString(16).padStart(4, '0');
  const serial = device.serialNumber ?? 'no-serial';
  return `${vendor}-${product}-${serial}`;
}

/**
 * Format an ES58XSwVersion as a "major.minor.revision" string.
 */
function formatVersion(v: { major: number; minor: number; revision: number }): string {
  return `${v.major}.${v.minor}.${v.revision}`;
}

/**
 * Build ES58X device info from a USB device (Req 25.5, 25.9).
 * Returns undefined if the device is not an ES58X device.
 */
function buildES58XDeviceInfo(device: USBDevice): ES58XDeviceInfo | undefined {
  if (!isES58XDevice(device.vendorId, device.productId)) {
    return undefined;
  }

  const variant = identifyES58XVariant(device.productId);
  if (!variant) return undefined;

  const productString = device.productName ?? '';
  const fw = parseES58XVersion(productString, 'FW');
  const bl = parseES58XVersion(productString, 'BL');

  return {
    variantName: variant.name,
    channelCount: variant.numChannels,
    supportsFD: variant.supportsFD,
    firmwareVersion: fw ? formatVersion(fw) : null,
    bootloaderVersion: bl ? formatVersion(bl) : null,
  };
}

/**
 * Detect the protocol type for a USB device (Req 1.13).
 * Returns 'es58x' for ETAS devices, 'gs_usb' for candleLight/CANable, or 'candlelight' as fallback.
 */
function detectProtocol(device: USBDevice): string {
  if (isES58XDevice(device.vendorId, device.productId)) {
    return 'es58x';
  }
  const isGsUsb = GS_USB_DEVICE_FILTERS.some(
    (f) => f.vendorId === device.vendorId && f.productId === device.productId,
  );
  if (isGsUsb) {
    return 'gs_usb';
  }
  return 'candlelight';
}

/**
 * Build an AdapterInfo from a USBDevice and status.
 * Auto-detects protocol type and extracts ES58X device info (Req 1.13, 25.5, 25.9).
 */
function buildAdapterInfo(
  device: USBDevice,
  status: AdapterStatus,
  previouslyAuthorized = false,
): AdapterInfo {
  return {
    adapterId: generateAdapterId(device),
    vendorId: device.vendorId,
    productId: device.productId,
    productName: device.productName ?? 'Unknown USB Device',
    status,
    protocol: detectProtocol(device),
    previouslyAuthorized,
    es58xInfo: buildES58XDeviceInfo(device),
  };
}


// ---------------------------------------------------------------------------
// WebUSBDriver
// ---------------------------------------------------------------------------

export class WebUSBDriver {
  /** Connected adapters keyed by adapterId. */
  private adapters = new Map<string, ConnectedAdapter>();

  /** Active cyclic transmissions keyed by cyclicId. */
  private cyclicTransmissions = new Map<string, CyclicEntry>();

  /** Optional event callbacks for async notifications. */
  private events?: Partial<USBDriverEvents>;

  /** Whether auto-reconnect is enabled (Req 1.10). */
  private autoReconnectEnabled = false;

  /** Bound handler references for cleanup. */
  private disconnectHandler: ((event: USBConnectionEvent) => void) | null = null;
  private connectHandler: ((event: USBConnectionEvent) => void) | null = null;

  constructor(events?: Partial<USBDriverEvents>) {
    this.events = events;
    this.setupDisconnectListener();
  }

  // -----------------------------------------------------------------------
  // Device Enumeration (Req 1.1)
  // -----------------------------------------------------------------------

  /**
   * Trigger the browser's USB device chooser dialog.
   * Requires a user gesture in the calling context.
   *
   * @param filters Optional USB device filters. Defaults to combined gs_usb + ES58X filters (Req 1.13, 25.5).
   * @returns AdapterInfo for the selected device.
   * @throws If the user cancels the dialog or no device is selected.
   */
  async requestDevice(filters?: USBDeviceFilter[]): Promise<AdapterInfo> {
    const deviceFilters = filters ?? ALL_DEVICE_FILTERS;
    const device = await navigator.usb.requestDevice({ filters: deviceFilters });
    return buildAdapterInfo(device, 'disconnected', false);
  }

  // -----------------------------------------------------------------------
  // Connection Lifecycle (Req 1.2, 1.4)
  // -----------------------------------------------------------------------

  /**
   * Open a USB device, select configuration, and claim the interface.
   * Delegates the low-level USB handshake to GsUsbProtocol.
   *
   * @param config Driver configuration including adapterId and protocol settings.
   * @throws If the device is not found or connection fails.
   */
  async connect(config: USBDriverConfig): Promise<void> {
    const adapterId = config.adapterId;

    // Prevent duplicate connections
    if (this.adapters.has(adapterId)) {
      throw new Error(`Adapter ${adapterId} is already connected`);
    }

    this.notifyStatusChange(adapterId, 'connecting');

    // Find the device among authorized devices
    const device = await this.findDeviceById(adapterId);
    if (!device) {
      this.notifyStatusChange(adapterId, 'error');
      throw new Error(
        `Device not found for adapterId: ${adapterId}. ` +
        'Call requestDevice() first to authorize the device.',
      );
    }

    const protocol = new GsUsbProtocol();

    try {
      // GsUsbProtocol.open() handles: open → selectConfiguration(1) → claimInterface(0)
      await protocol.open(device);

      const info = buildAdapterInfo(device, 'connected', true);

      this.adapters.set(adapterId, {
        info,
        device,
        protocol,
        config,
        receiving: false,
      });

      this.notifyStatusChange(adapterId, 'connected');
    } catch (err) {
      this.notifyStatusChange(adapterId, 'error');
      throw err;
    }
  }

  /**
   * Release the USB interface and close the device connection (Req 1.4).
   *
   * @param adapterId The adapter to disconnect.
   * @throws If the adapter is not connected.
   */
  async disconnect(adapterId: string): Promise<void> {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) {
      throw new Error(`Adapter ${adapterId} is not connected`);
    }

    // Stop receiving if active
    adapter.receiving = false;

    // Stop any cyclic transmissions for this adapter
    for (const [cyclicId, entry] of this.cyclicTransmissions) {
      if (entry.adapterId === adapterId) {
        clearInterval(entry.intervalId);
        this.cyclicTransmissions.delete(cyclicId);
      }
    }

    try {
      // GsUsbProtocol.close() handles: stop (if running) → releaseInterface → close
      await adapter.protocol.close();
    } finally {
      this.adapters.delete(adapterId);
      this.notifyStatusChange(adapterId, 'disconnected');
      this.events?.onDisconnect?.(adapterId);
    }
  }

  // -----------------------------------------------------------------------
  // Connected Devices Query
  // -----------------------------------------------------------------------

  /**
   * Return info for all currently connected adapters.
   */
  async getConnectedDevices(): Promise<AdapterInfo[]> {
    return Array.from(this.adapters.values()).map((a) => ({ ...a.info }));
  }

  // -----------------------------------------------------------------------
  // Stubs for later tasks
  // -----------------------------------------------------------------------

  /**
   * Reconnect a previously authorized adapter without the native permission dialog (Req 1.10).
   *
   * Unlike `connect()`, this does not require a fresh `requestDevice()` call.
   * The device must have been previously authorized by the user (i.e., it appears
   * in `navigator.usb.getDevices()`).
   *
   * @param adapterId The adapter to reconnect.
   * @throws If the device is not found among previously authorized devices.
   */
  async reconnect(adapterId: string): Promise<void> {
    // Prevent duplicate connections
    if (this.adapters.has(adapterId)) {
      throw new Error(`Adapter ${adapterId} is already connected`);
    }

    this.notifyStatusChange(adapterId, 'connecting');

    // Look up the device from previously authorized devices — no permission dialog needed
    const device = await this.findDeviceById(adapterId);
    if (!device) {
      this.notifyStatusChange(adapterId, 'error');
      throw new Error(
        `Previously authorized device not found for adapterId: ${adapterId}. ` +
        'The device may not be plugged in or permission may have been revoked.',
      );
    }

    const protocol = new GsUsbProtocol();

    try {
      await protocol.open(device);

      const info = buildAdapterInfo(device, 'connected', true);

      this.adapters.set(adapterId, {
        info,
        device,
        protocol,
        receiving: false,
      });

      this.notifyStatusChange(adapterId, 'connected');
    } catch (err) {
      this.notifyStatusChange(adapterId, 'error');
      throw err;
    }
  }

  /**
   * Apply channel configuration (baud rate, protocol) to a connected adapter (Req 1.7).
   *
   * Each adapter is an independent channel with its own baud rate and protocol config.
   * If the adapter's CAN controller is already started, it will be stopped, reconfigured,
   * and restarted automatically.
   *
   * @param adapterId The adapter to configure.
   * @param config Driver configuration with baud rate and protocol settings.
   * @throws If the adapter is not connected.
   */
  async configureChannel(adapterId: string, config: USBDriverConfig): Promise<void> {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) {
      throw new Error(`Adapter ${adapterId} is not connected`);
    }

    const wasStarted = adapter.protocol.isStarted;

    // Stop the controller if it's running before reconfiguring
    if (wasStarted) {
      await adapter.protocol.stop();
    }

    try {
      // Apply baud rate configuration via the adapter's GsUsbProtocol instance
      if (config.canBaudRate !== undefined) {
        await adapter.protocol.setBitrate(config.canBaudRate);
      }

      if (config.canFdDataRate !== undefined) {
        await adapter.protocol.setDataBitrate(config.canFdDataRate);
      }

      // Store the config on the adapter so each maintains independent configuration
      adapter.config = { ...config };

      // Restart the controller if it was running before reconfiguration
      if (wasStarted) {
        await adapter.protocol.start();
      }
    } catch (err) {
      // If reconfiguration fails and the controller was running, leave it stopped
      // to avoid running with inconsistent state
      throw err;
    }
  }

  /**
   * Return the current USBDriverConfig for a given adapter, or undefined if not connected.
   *
   * @param adapterId The adapter to query.
   * @returns A copy of the adapter's config, or undefined.
   */
  getChannelConfig(adapterId: string): USBDriverConfig | undefined {
    const adapter = this.adapters.get(adapterId);
    if (!adapter?.config) {
      return undefined;
    }
    return { ...adapter.config };
  }

  // -----------------------------------------------------------------------
  // Frame Transmission (Req 2.5, 2.6)
  // -----------------------------------------------------------------------

  /**
   * Transmit a CAN/CAN FD frame on the specified adapter.
   *
   * @param adapterId The adapter to transmit on.
   * @param frame The CAN or CAN FD frame to send.
   * @returns TxResult indicating success or failure.
   * @throws If the adapter is not connected.
   */
  async transmitFrame(adapterId: string, frame: Frame): Promise<TxResult> {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) {
      throw new Error(`Adapter ${adapterId} is not connected`);
    }

    if (frame.type !== 'can' && frame.type !== 'canfd') {
      return { success: false, error: `Unsupported frame type for CAN transmission: ${frame.type}` };
    }

    try {
      await adapter.protocol.writeFrame(frame as CANFrame | CANFDFrame);
      return { success: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: message };
    }
  }

  /**
   * Start periodic frame transmission at the given interval (Req 2.6).
   *
   * @param adapterId The adapter to transmit on.
   * @param frame The CAN or CAN FD frame to send periodically.
   * @param intervalMs Interval in milliseconds (1–10000).
   * @returns A unique cyclic transmission ID for stopping later.
   * @throws If the adapter is not connected or interval is out of range.
   */
  startCyclicTransmission(
    adapterId: string,
    frame: Frame,
    intervalMs: number,
  ): string {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) {
      throw new Error(`Adapter ${adapterId} is not connected`);
    }

    if (intervalMs < 1 || intervalMs > 10000) {
      throw new RangeError(
        `Cyclic interval must be between 1 and 10000 ms, got ${intervalMs}`,
      );
    }

    const cyclicId = `cyclic-${++cyclicIdCounter}`;

    const intervalId = setInterval(() => {
      this.transmitFrame(adapterId, frame).catch(() => {
        // Transmission errors during cyclic send are non-fatal;
        // the cycle continues.
      });
    }, intervalMs);

    this.cyclicTransmissions.set(cyclicId, { adapterId, intervalId });
    return cyclicId;
  }

  /**
   * Stop a cyclic transmission by its ID (Req 2.6).
   *
   * @param cyclicId The ID returned by startCyclicTransmission.
   * @throws If the cyclicId is not found.
   */
  stopCyclicTransmission(cyclicId: string): void {
    const entry = this.cyclicTransmissions.get(cyclicId);
    if (!entry) {
      throw new Error(`Cyclic transmission ${cyclicId} not found`);
    }

    clearInterval(entry.intervalId);
    this.cyclicTransmissions.delete(cyclicId);
  }

  // -----------------------------------------------------------------------
  // Frame Reception (Req 2.1, 2.2)
  // -----------------------------------------------------------------------

  /**
   * Start a continuous receive loop for the given adapter.
   *
   * Reads frames from the USB bulk IN endpoint via GsUsbProtocol.readFrame(),
   * timestamps them with performance.now(), and dispatches via onFrame/onError
   * event callbacks.
   *
   * @param adapterId The adapter to receive from.
   * @throws If the adapter is not connected.
   */
  async startReceiving(adapterId: string): Promise<void> {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) {
      throw new Error(`Adapter ${adapterId} is not connected`);
    }

    if (adapter.receiving) {
      return; // Already receiving
    }

    adapter.receiving = true;

    // Fire-and-forget the receive loop — it runs until stopped or error
    this.receiveLoop(adapterId).catch(() => {
      // Loop exited due to error — already handled inside receiveLoop
    });
  }

  /**
   * Stop the receive loop for the given adapter.
   *
   * @param adapterId The adapter to stop receiving from.
   * @throws If the adapter is not connected.
   */
  stopReceiving(adapterId: string): void {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) {
      throw new Error(`Adapter ${adapterId} is not connected`);
    }

    adapter.receiving = false;
  }

  /** Enable auto-reconnect for previously authorized adapters (Req 1.10). */
  enableAutoReconnect(): void {
    if (this.autoReconnectEnabled) return;
    this.autoReconnectEnabled = true;
    this.setupConnectListener();
  }

  /** Disable auto-reconnect. */
  disableAutoReconnect(): void {
    this.autoReconnectEnabled = false;
    this.teardownConnectListener();
  }

  // -----------------------------------------------------------------------
  // Internal: adapter lookup
  // -----------------------------------------------------------------------

  /**
   * Look up a connected adapter by ID. Returns undefined if not found.
   * Exposed for use by other driver methods (e.g., transmitFrame in Task 3.6).
   */
  getAdapter(adapterId: string): ConnectedAdapter | undefined {
    return this.adapters.get(adapterId);
  }

  // -----------------------------------------------------------------------
  // Cleanup
  // -----------------------------------------------------------------------

  /**
   * Disconnect all adapters, stop all cyclic transmissions, and remove event listeners.
   * Call when the worker is being terminated.
   */
  async dispose(): Promise<void> {
    // Stop all cyclic transmissions
    for (const [cyclicId] of this.cyclicTransmissions) {
      this.stopCyclicTransmission(cyclicId);
    }

    // Stop all receive loops
    for (const adapter of this.adapters.values()) {
      adapter.receiving = false;
    }

    const disconnectPromises = Array.from(this.adapters.keys()).map((id) =>
      this.disconnect(id).catch(() => {
        // Swallow errors during cleanup — device may already be gone
      }),
    );
    await Promise.all(disconnectPromises);

    this.teardownDisconnectListener();
    this.teardownConnectListener();
  }

  // -----------------------------------------------------------------------
  // Private: receive loop (Req 2.1, 2.2)
  // -----------------------------------------------------------------------

  /**
   * Continuous receive loop for a single adapter.
   * Reads frames via GsUsbProtocol.readFrame() and dispatches events.
   */
  private async receiveLoop(adapterId: string): Promise<void> {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) return;

    while (adapter.receiving) {
      try {
        const result = await adapter.protocol.readFrame();

        // Check flag again after await — may have been stopped
        if (!adapter.receiving) break;

        switch (result.kind) {
          case 'frame': {
            const timestamped = {
              ...result.frame,
              timestamp: performance.now(),
              sequenceNumber: 0, // Sequence numbering managed by ring buffer layer
            };
            this.events?.onFrame?.(timestamped);
            break;
          }
          case 'error': {
            this.events?.onError?.(result.error);
            break;
          }
          case 'echo': {
            // TX echo confirmation — no action needed at this layer
            break;
          }
        }
      } catch (err) {
        // USB transfer error — likely device disconnected or interface released
        if (!adapter.receiving) break;

        const busError: BusError = {
          type: 'bus_off',
          channel: 0,
          timestamp: performance.now(),
          description: err instanceof Error ? err.message : String(err),
        };
        this.events?.onError?.(busError);

        // Stop the loop on unrecoverable USB errors
        adapter.receiving = false;
        break;
      }
    }
  }

  // -----------------------------------------------------------------------
  // Private: device discovery
  // -----------------------------------------------------------------------

  /**
   * Find a previously authorized USB device matching the given adapterId.
   * Uses `navigator.usb.getDevices()` which returns devices the user has
   * already granted permission to.
   */
  private async findDeviceById(adapterId: string): Promise<USBDevice | undefined> {
    const devices = await navigator.usb.getDevices();
    return devices.find((d) => generateAdapterId(d) === adapterId);
  }

  // -----------------------------------------------------------------------
  // Private: disconnect detection (Req 1.5)
  // -----------------------------------------------------------------------

  /**
   * Listen for physical USB disconnection events.
   * When a connected adapter is unplugged, clean up state and notify.
   */
  private setupDisconnectListener(): void {
    this.disconnectHandler = (event: USBConnectionEvent) => {
      this.handlePhysicalDisconnect(event.device);
    };
    navigator.usb.addEventListener('disconnect', this.disconnectHandler);
  }

  private teardownDisconnectListener(): void {
    if (this.disconnectHandler) {
      navigator.usb.removeEventListener('disconnect', this.disconnectHandler);
      this.disconnectHandler = null;
    }
  }

  /**
   * Handle a physical USB disconnect event (Req 1.5).
   * Finds the matching adapter, cleans up state, and notifies listeners.
   */
  private handlePhysicalDisconnect(device: USBDevice): void {
    const adapterId = generateAdapterId(device);
    const adapter = this.adapters.get(adapterId);

    if (!adapter) return;

    // Device is already gone — just clean up our state.
    // Don't call protocol.close() since the device handle is invalid.
    this.adapters.delete(adapterId);
    this.notifyStatusChange(adapterId, 'disconnected');
    this.events?.onDisconnect?.(adapterId);
  }

  // -----------------------------------------------------------------------
  // Private: auto-reconnect listener (Req 1.10)
  // -----------------------------------------------------------------------

  private setupConnectListener(): void {
    if (this.connectHandler) return;

    this.connectHandler = (event: USBConnectionEvent) => {
      if (!this.autoReconnectEnabled) return;

      // WebUSB `connect` events only fire for previously authorized devices,
      // so previouslyAuthorized is always true here (Req 1.10).
      const adapterId = generateAdapterId(event.device);

      // Don't fire auto-detect for devices that are already connected
      if (this.adapters.has(adapterId)) return;

      const info = buildAdapterInfo(event.device, 'auto_detected', true);
      this.events?.onAutoDetect?.(info);
    };
    navigator.usb.addEventListener('connect', this.connectHandler);
  }

  private teardownConnectListener(): void {
    if (this.connectHandler) {
      navigator.usb.removeEventListener('connect', this.connectHandler);
      this.connectHandler = null;
    }
  }

  // -----------------------------------------------------------------------
  // Private: event notification helpers
  // -----------------------------------------------------------------------

  private notifyStatusChange(adapterId: string, status: AdapterStatus): void {
    this.events?.onStatusChange?.(status);

    // Update stored adapter info if it exists
    const adapter = this.adapters.get(adapterId);
    if (adapter) {
      adapter.info.status = status;
    }
  }
}

// ---------------------------------------------------------------------------
// Exported helpers for testing
// ---------------------------------------------------------------------------

export { generateAdapterId, buildAdapterInfo, buildES58XDeviceInfo, detectProtocol, formatVersion, ALL_DEVICE_FILTERS };
export type { ConnectedAdapter };
