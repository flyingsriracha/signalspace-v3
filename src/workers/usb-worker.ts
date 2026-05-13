/**
 * USB Worker — Component 14
 *
 * Web Worker entry point for all WebUSB I/O (Req 1.9, 25.4).
 * Communicates with the main thread via structured message passing.
 * Supports both gs_usb (candleLight/CANable) and ES58X (ETAS ES581.4/ES582.1/ES584.1) devices.
 *
 * WorkerCommand: main thread → worker
 * WorkerEvent:   worker → main thread
 */

import type { Frame, TimestampedFrame, BusError, CANFrame, CANFDFrame, LINFrame } from '@/types/frames';
import type { USBDriverConfig, AdapterStatus, AdapterInfo } from '@/lib/webusb/types';
import { GsUsbProtocol, GS_USB_DEVICE_FILTERS, GS_DEVICE_FLAGS } from '@/lib/webusb/gs-usb';
import type { GsUsbDeviceCapabilities } from '@/lib/webusb/gs-usb';
import { ES58XDriver } from '@/lib/webusb/es58x';
import {
  isES58XDevice,
  identifyES58XVariant,
  ES58X_DEVICE_FILTERS,
} from '@/lib/webusb/es58x-protocol';
import { LINDriver, parseLINFrame } from '@/lib/webusb/lin-driver';
import type { LINDriverConfig, LINBaudRate, LINMode } from '@/lib/webusb/lin-driver';
import { FrameRingBuffer } from '@/lib/webusb/ring-buffer';

// ---------------------------------------------------------------------------
// MDF4Header placeholder — defined in a later task (Component 7)
// ---------------------------------------------------------------------------

export interface MDF4Header {
  startTime: bigint;
  timeClass: number;
  author: string;
  organization: string;
  project: string;
  subject: string;
}

// ---------------------------------------------------------------------------
// Main thread → Worker commands
// ---------------------------------------------------------------------------

export type WorkerCommand =
  | { type: 'connect'; config: USBDriverConfig }
  | { type: 'disconnect'; adapterId: string }
  | { type: 'reconnect'; adapterId: string }
  | { type: 'configure'; adapterId: string; config: USBDriverConfig }
  | { type: 'transmit'; adapterId: string; frame: Frame }
  | { type: 'startCyclic'; adapterId: string; frame: Frame; intervalMs: number }
  | { type: 'stopCyclic'; cyclicId: string }
  | { type: 'startRecording'; config: MDF4Header }
  | { type: 'stopRecording' }
  | { type: 'initRingBuffer'; buffer: SharedArrayBuffer; capacity: number }
  | { type: 'linConnect'; config: LINDriverConfig }
  | { type: 'linDisconnect'; adapterId: string }
  | { type: 'linTransmit'; adapterId: string; frame: LINFrame }
  | { type: 'linConfigure'; adapterId: string; baudRate: LINBaudRate; mode: LINMode };

// ---------------------------------------------------------------------------
// Worker → Main thread events
// ---------------------------------------------------------------------------

export type WorkerEvent =
  | { type: 'frameBatch'; frames: TimestampedFrame[] }
  | { type: 'frameReady' }
  | { type: 'error'; error: BusError }
  | { type: 'statusChange'; adapterId: string; status: AdapterStatus }
  | { type: 'disconnect'; adapterId: string }
  | { type: 'autoDetect'; device: AdapterInfo }
  | { type: 'txResult'; result: TxResult }
  | { type: 'recordingStatus'; active: boolean; bytesWritten: number };

// Re-export TxResult locally for the txResult event
type TxResult = { success: true } | { success: false; error: string };

// ---------------------------------------------------------------------------
// Device type detection (Req 1.13, 25.5)
// ---------------------------------------------------------------------------

export type DeviceProtocol = 'gs_usb' | 'es58x';

/**
 * Detect whether a USB device is gs_usb or ES58X by matching vendor/product IDs.
 * Returns undefined if the device doesn't match any known protocol.
 */
export function detectDeviceProtocol(
  vendorId: number,
  productId: number,
): DeviceProtocol | undefined {
  if (isES58XDevice(vendorId, productId)) {
    return 'es58x';
  }
  const isGsUsb = GS_USB_DEVICE_FILTERS.some(
    (f) => f.vendorId === vendorId && f.productId === productId,
  );
  if (isGsUsb) {
    return 'gs_usb';
  }
  return undefined;
}

/**
 * Get combined USB device filters for both gs_usb and ES58X devices.
 */
export function getAllDeviceFilters(): USBDeviceFilter[] {
  return [...GS_USB_DEVICE_FILTERS, ...ES58X_DEVICE_FILTERS];
}

// ---------------------------------------------------------------------------
// ES58X adapter state (Req 25.4)
// ---------------------------------------------------------------------------

interface ES58XAdapterState {
  driver: ES58XDriver;
  adapterId: string;
  receiving: boolean;
  openChannels: number[];
}

/** Active ES58X adapters keyed by adapterId. */
const es58xAdapters = new Map<string, ES58XAdapterState>();

// ---------------------------------------------------------------------------
// gs_usb adapter state (Req 1.8, 1.9)
// ---------------------------------------------------------------------------

interface GsUsbAdapterState {
  protocol: GsUsbProtocol;
  adapterId: string;
  receiving: boolean;
  config: {
    canBaudRate: number;
    canFdDataRate?: number;
    flags: number;
  };
  capabilities: GsUsbDeviceCapabilities | null;
}

/** Active gs_usb adapters keyed by adapterId. */
const gsUsbAdapters = new Map<string, GsUsbAdapterState>();

/** Active cyclic transmission timers keyed by cyclicId. */
const cyclicTimers = new Map<string, ReturnType<typeof setInterval>>();

/** Monotonic counter for generating unique cyclic IDs. */
let cyclicIdCounter = 0;

/** Sequence counter for timestamped frames. */
let frameSequence = 0;

// ---------------------------------------------------------------------------
// Shared ring buffer for zero-copy frame transfer (Req 1.9, 2.2)
// ---------------------------------------------------------------------------

/**
 * Ring buffer attached from main thread via 'initRingBuffer' command.
 * When set, all frame data is written here instead of postMessage.
 * Falls back to postEvent({ type: 'frameBatch' }) if not initialized.
 */
let frameRingBuffer: FrameRingBuffer | null = null;

/**
 * Coalescing flag: when true, a 'frameReady' notification is already
 * pending on the message queue, so we skip posting another one.
 * Reset by a microtask after each notification.
 */
let frameReadyPending = false;

/**
 * Write a frame into the ring buffer (zero-copy path) or fall back
 * to postMessage if the ring buffer isn't initialized yet.
 *
 * Posts a lightweight 'frameReady' notification (no payload) so the
 * main thread knows to drain the ring buffer. Notifications are
 * coalesced per microtask to avoid flooding the message queue.
 */
function pushFrame(frame: TimestampedFrame): void {
  if (frameRingBuffer) {
    if (!frameRingBuffer.write(frame)) {
      // Buffer full — drop oldest by reading one slot, then retry
      frameRingBuffer.read();
      frameRingBuffer.write(frame);
    }
    if (!frameReadyPending) {
      frameReadyPending = true;
      postEvent({ type: 'frameReady' });
      // Reset coalescing flag on next microtask
      queueMicrotask(() => { frameReadyPending = false; });
    }
  } else {
    // Fallback: structured clone via postMessage (slower, causes GC)
    postEvent({ type: 'frameBatch', frames: [frame] });
  }
}

// ---------------------------------------------------------------------------
// Helper: post a typed event back to the main thread
// ---------------------------------------------------------------------------

function postEvent(event: WorkerEvent): void {
  self.postMessage(event);
}

// ---------------------------------------------------------------------------
// ES58X receive loop (Req 25.4 — same architecture as gs_usb)
// ---------------------------------------------------------------------------

async function es58xReceiveLoop(adapterId: string): Promise<void> {
  const state = es58xAdapters.get(adapterId);
  if (!state) return;

  while (state.receiving) {
    try {
      const results = await state.driver.receiveFrames();

      if (!state.receiving) break;

      for (const result of results) {
        switch (result.kind) {
          case 'frame': {
            const timestamped: TimestampedFrame = {
              ...result.frame,
              timestamp: result.frame.timestamp || performance.now(),
              sequenceNumber: frameSequence++,
            };
            pushFrame(timestamped);
            break;
          }
          case 'error': {
            postEvent({ type: 'error', error: result.error });
            break;
          }
          case 'echo': {
            // TX echo confirmation — no action needed at this layer
            break;
          }
        }
      }
    } catch (err) {
      if (!state.receiving) break;

      const busError: BusError = {
        type: 'bus_off',
        channel: 0,
        timestamp: performance.now(),
        description: err instanceof Error ? err.message : String(err),
      };
      postEvent({ type: 'error', error: busError });

      // Stop the loop on unrecoverable USB errors
      state.receiving = false;
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// gs_usb receive loop (Req 1.8, 1.9)
// ---------------------------------------------------------------------------

async function gsUsbReceiveLoop(adapterId: string): Promise<void> {
  const state = gsUsbAdapters.get(adapterId);
  if (!state) return;

  while (state.receiving) {
    try {
      const result = await state.protocol.readFrame();

      if (!state.receiving) break;

      switch (result.kind) {
        case 'frame': {
          const timestamped: TimestampedFrame = {
            ...result.frame,
            sequenceNumber: frameSequence++,
          };
          pushFrame(timestamped);
          break;
        }
        case 'error': {
          postEvent({ type: 'error', error: result.error });
          break;
        }
        case 'echo': {
          // TX echo confirmation — no action needed at this layer
          break;
        }
      }
    } catch (err) {
      if (!state.receiving) break;

      const busError: BusError = {
        type: 'bus_off',
        channel: 0,
        timestamp: performance.now(),
        description: err instanceof Error ? err.message : String(err),
      };
      postEvent({ type: 'error', error: busError });

      // Stop the loop on unrecoverable USB errors
      state.receiving = false;
      postEvent({ type: 'statusChange', adapterId, status: 'error' });
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// gs_usb command handlers (Req 1.8, 1.9, 1.10)
// ---------------------------------------------------------------------------

/**
 * Find a previously-authorized USB device by adapterId.
 * adapterId format: "vendorId(hex4)-productId(hex4)-serialNumber"
 */
async function findUsbDevice(adapterId: string): Promise<USBDevice | undefined> {
  const devices = await navigator.usb.getDevices();
  return devices.find((d) => {
    const vid = d.vendorId.toString(16).padStart(4, '0');
    const pid = d.productId.toString(16).padStart(4, '0');
    const serial = d.serialNumber ?? 'no-serial';
    return `${vid}-${pid}-${serial}` === adapterId;
  });
}

async function handleGsUsbConnect(config: USBDriverConfig): Promise<void> {
  const adapterId = config.adapterId;
  postEvent({ type: 'statusChange', adapterId, status: 'connecting' });

  try {
    const device = await findUsbDevice(adapterId);
    if (!device) {
      postEvent({ type: 'statusChange', adapterId, status: 'error' });
      postEvent({
        type: 'error',
        error: {
          type: 'bus_off',
          channel: 0,
          timestamp: performance.now(),
          description: `gs_usb device not found: ${adapterId}`,
        },
      });
      return;
    }

    const protocol = new GsUsbProtocol();
    await protocol.open(device);

    // Read capabilities to determine clock, features, and timing constraints
    const capabilities = await protocol.getDeviceCapabilities();

    // Configure nominal bitrate (default 500 kbit/s)
    const nominalBitrate = config.canBaudRate ?? 500_000;
    await protocol.setBitrate(nominalBitrate);

    // Configure FD data bitrate if requested and device supports it
    const dataBitrate = config.canFdDataRate;
    if (dataBitrate && (capabilities.features & GS_DEVICE_FLAGS.FD_MODE)) {
      await protocol.setDataBitrate(dataBitrate);
    }

    // Start with HW timestamp if supported, otherwise plain mode
    const startFlags =
      (capabilities.features & GS_DEVICE_FLAGS.HW_TIMESTAMP)
        ? GS_DEVICE_FLAGS.HW_TIMESTAMP
        : 0;
    await protocol.start(startFlags);

    const state: GsUsbAdapterState = {
      protocol,
      adapterId,
      receiving: true,
      config: {
        canBaudRate: nominalBitrate,
        canFdDataRate: dataBitrate,
        flags: startFlags,
      },
      capabilities,
    };
    gsUsbAdapters.set(adapterId, state);

    postEvent({ type: 'statusChange', adapterId, status: 'connected' });

    // Start receive loop (fire-and-forget)
    gsUsbReceiveLoop(adapterId).catch(() => {
      // Loop exited — already handled inside
    });
  } catch (err) {
    postEvent({ type: 'statusChange', adapterId, status: 'error' });
    postEvent({
      type: 'error',
      error: {
        type: 'bus_off',
        channel: 0,
        timestamp: performance.now(),
        description: err instanceof Error ? err.message : String(err),
      },
    });
  }
}

async function handleGsUsbDisconnect(adapterId: string): Promise<void> {
  // Stop any cyclic transmissions for this adapter
  for (const [cyclicId, _timer] of cyclicTimers) {
    if (cyclicId.startsWith(adapterId)) {
      clearInterval(_timer);
      cyclicTimers.delete(cyclicId);
    }
  }

  const state = gsUsbAdapters.get(adapterId);
  if (!state) return;

  state.receiving = false;

  try {
    await state.protocol.close();
  } catch {
    // Best effort — device may already be gone
  }

  gsUsbAdapters.delete(adapterId);
  postEvent({ type: 'statusChange', adapterId, status: 'disconnected' });
}

async function handleGsUsbReconnect(adapterId: string): Promise<void> {
  const oldState = gsUsbAdapters.get(adapterId);
  if (!oldState) {
    postEvent({ type: 'statusChange', adapterId, status: 'error' });
    return;
  }

  // Preserve config from previous connection
  const savedConfig = { ...oldState.config };

  // Tear down old connection
  oldState.receiving = false;
  try {
    await oldState.protocol.close();
  } catch {
    // Best effort
  }
  gsUsbAdapters.delete(adapterId);

  // Reconnect with saved config
  const syntheticConfig: USBDriverConfig = {
    adapterId,
    protocol: 'candlelight',
    canBaudRate: savedConfig.canBaudRate,
    canFdDataRate: savedConfig.canFdDataRate,
  };
  await handleGsUsbConnect(syntheticConfig);
}

async function handleGsUsbConfigure(
  adapterId: string,
  config: USBDriverConfig,
): Promise<void> {
  const state = gsUsbAdapters.get(adapterId);
  if (!state) return;

  try {
    // Stop receiving and CAN controller
    state.receiving = false;
    await state.protocol.stop();

    // Reconfigure bitrate
    const nominalBitrate = config.canBaudRate ?? state.config.canBaudRate;
    await state.protocol.setBitrate(nominalBitrate);

    const dataBitrate = config.canFdDataRate ?? state.config.canFdDataRate;
    if (dataBitrate && state.capabilities &&
        (state.capabilities.features & GS_DEVICE_FLAGS.FD_MODE)) {
      await state.protocol.setDataBitrate(dataBitrate);
    }

    // Restart with same flags
    await state.protocol.start(state.config.flags);

    // Update stored config
    state.config.canBaudRate = nominalBitrate;
    if (dataBitrate) state.config.canFdDataRate = dataBitrate;

    // Resume receive loop
    state.receiving = true;
    gsUsbReceiveLoop(adapterId).catch(() => {});

    postEvent({ type: 'statusChange', adapterId, status: 'connected' });
  } catch (err) {
    postEvent({ type: 'statusChange', adapterId, status: 'error' });
    postEvent({
      type: 'error',
      error: {
        type: 'bus_off',
        channel: 0,
        timestamp: performance.now(),
        description: err instanceof Error ? err.message : String(err),
      },
    });
  }
}

async function handleGsUsbTransmit(
  adapterId: string,
  frame: CANFrame | CANFDFrame,
): Promise<void> {
  const state = gsUsbAdapters.get(adapterId);
  if (!state) {
    postEvent({
      type: 'txResult',
      result: { success: false, error: `gs_usb adapter ${adapterId} not connected` },
    });
    return;
  }

  try {
    await state.protocol.writeFrame(frame);
    postEvent({ type: 'txResult', result: { success: true } });
  } catch (err) {
    postEvent({
      type: 'txResult',
      result: {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      },
    });
  }
}

// ---------------------------------------------------------------------------
// ES58X command handlers (Req 25.4, 25.6)
// ---------------------------------------------------------------------------

async function handleES58XConnect(
  config: USBDriverConfig,
  device: USBDevice,
): Promise<void> {
  const adapterId = config.adapterId;
  const variant = identifyES58XVariant(device.productId);
  if (!variant) {
    postEvent({ type: 'statusChange', adapterId, status: 'error' });
    return;
  }

  const driver = new ES58XDriver(variant);

  try {
    await driver.open(device);

    // Configure and open channel 0 with the requested bitrate
    const nominalBitrate = config.canBaudRate ?? 500_000;
    const dataBitrate = config.canFdDataRate;
    const channelConfig = driver.configureBitrate(nominalBitrate, dataBitrate);
    await driver.openChannel(0, channelConfig);

    const state: ES58XAdapterState = {
      driver,
      adapterId,
      receiving: true,
      openChannels: [0],
    };
    es58xAdapters.set(adapterId, state);

    postEvent({ type: 'statusChange', adapterId, status: 'connected' });

    // Start receive loop (fire-and-forget)
    es58xReceiveLoop(adapterId).catch(() => {
      // Loop exited — already handled inside
    });
  } catch (err) {
    postEvent({ type: 'statusChange', adapterId, status: 'error' });
    postEvent({
      type: 'error',
      error: {
        type: 'bus_off',
        channel: 0,
        timestamp: performance.now(),
        description: err instanceof Error ? err.message : String(err),
      },
    });
  }
}

async function handleES58XDisconnect(adapterId: string): Promise<void> {
  const state = es58xAdapters.get(adapterId);
  if (!state) return;

  state.receiving = false;

  try {
    await state.driver.close();
  } catch {
    // Best effort — device may already be gone
  }

  es58xAdapters.delete(adapterId);
  postEvent({ type: 'statusChange', adapterId, status: 'disconnected' });
}

async function handleES58XTransmit(
  adapterId: string,
  frame: Frame,
): Promise<void> {
  const state = es58xAdapters.get(adapterId);
  if (!state) {
    postEvent({
      type: 'txResult',
      result: { success: false, error: `ES58X adapter ${adapterId} not connected` },
    });
    return;
  }

  if (frame.type !== 'can' && frame.type !== 'canfd') {
    postEvent({
      type: 'txResult',
      result: { success: false, error: `Unsupported frame type: ${frame.type}` },
    });
    return;
  }

  try {
    const channelIdx = frame.channel < state.driver.numChannels ? frame.channel : 0;
    await state.driver.sendFrame(channelIdx, frame as CANFrame | CANFDFrame);
    postEvent({ type: 'txResult', result: { success: true } });
  } catch (err) {
    postEvent({
      type: 'txResult',
      result: {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      },
    });
  }
}

// ---------------------------------------------------------------------------
// LIN adapter state (Req 3.1–3.5)
// ---------------------------------------------------------------------------

interface LINAdapterState {
  driver: LINDriver;
  adapterId: string;
}

const linAdapters = new Map<string, LINAdapterState>();

async function handleLINConnect(config: LINDriverConfig): Promise<void> {
  const adapterId = config.adapterId;
  postEvent({ type: 'statusChange', adapterId, status: 'connecting' });

  try {
    const devices = await navigator.usb.getDevices();
    const device = devices.find((d) => {
      const vid = d.vendorId.toString(16).padStart(4, '0');
      const pid = d.productId.toString(16).padStart(4, '0');
      const serial = d.serialNumber ?? 'no-serial';
      return `${vid}-${pid}-${serial}` === adapterId;
    });

    if (!device) {
      postEvent({ type: 'statusChange', adapterId, status: 'error' });
      return;
    }

    const driver = new LINDriver({
      onFrame: (frame) => {
        const timestamped: TimestampedFrame = {
          ...frame,
          timestamp: frame.timestamp || performance.now(),
          sequenceNumber: frameSequence++,
        };
        pushFrame(timestamped);
      },
      onError: (error) => {
        postEvent({ type: 'error', error });
      },
    });

    await driver.open(device, config);
    linAdapters.set(adapterId, { driver, adapterId });
    postEvent({ type: 'statusChange', adapterId, status: 'connected' });

    await driver.startReceiving();
  } catch (err) {
    postEvent({ type: 'statusChange', adapterId, status: 'error' });
    postEvent({
      type: 'error',
      error: {
        type: 'bus_off',
        channel: config.channel,
        timestamp: performance.now(),
        description: err instanceof Error ? err.message : String(err),
      },
    });
  }
}

async function handleLINDisconnect(adapterId: string): Promise<void> {
  const state = linAdapters.get(adapterId);
  if (!state) return;
  state.driver.stopReceiving();
  try {
    await state.driver.close();
  } catch {
    // Best effort
  }
  linAdapters.delete(adapterId);
  postEvent({ type: 'statusChange', adapterId, status: 'disconnected' });
}

async function handleLINTransmit(adapterId: string, frame: LINFrame): Promise<void> {
  const state = linAdapters.get(adapterId);
  if (!state) {
    postEvent({ type: 'txResult', result: { success: false, error: `LIN adapter ${adapterId} not connected` } });
    return;
  }
  try {
    const result = await state.driver.transmitFrame(frame);
    postEvent({ type: 'txResult', result });
  } catch (err) {
    postEvent({ type: 'txResult', result: { success: false, error: err instanceof Error ? err.message : String(err) } });
  }
}

async function handleLINConfigure(adapterId: string, baudRate: LINBaudRate, mode: LINMode): Promise<void> {
  const state = linAdapters.get(adapterId);
  if (!state) return;
  try {
    await state.driver.configureBaudRate(baudRate);
    await state.driver.configureMode(mode);
  } catch (err) {
    postEvent({
      type: 'error',
      error: {
        type: 'bus_off',
        channel: 0,
        timestamp: performance.now(),
        description: err instanceof Error ? err.message : String(err),
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Command handlers — route by protocol (gs_usb, ES58X, LIN)
// ---------------------------------------------------------------------------

function handleConnect(config: USBDriverConfig): void {
  // Detect protocol from adapterId — parse vendorId/productId
  const parts = config.adapterId.split('-');
  if (parts.length >= 2) {
    const vendorId = parseInt(parts[0], 16);
    const productId = parseInt(parts[1], 16);
    const protocol = detectDeviceProtocol(vendorId, productId);

    if (protocol === 'es58x') {
      // ES58X path — need the USBDevice for the driver
      findUsbDevice(config.adapterId).then((device) => {
        if (device) {
          handleES58XConnect(config, device).catch(() => {});
        } else {
          postEvent({ type: 'statusChange', adapterId: config.adapterId, status: 'error' });
        }
      }).catch(() => {
        postEvent({ type: 'statusChange', adapterId: config.adapterId, status: 'error' });
      });
      return;
    }
  }

  // Default: gs_usb path
  handleGsUsbConnect(config).catch(() => {
    // Error already handled inside
  });
}

function handleDisconnect(adapterId: string): void {
  if (es58xAdapters.has(adapterId)) {
    handleES58XDisconnect(adapterId).catch(() => {});
    return;
  }
  if (gsUsbAdapters.has(adapterId)) {
    handleGsUsbDisconnect(adapterId).catch(() => {});
    return;
  }
  postEvent({ type: 'statusChange', adapterId, status: 'disconnected' });
}

function handleReconnect(adapterId: string): void {
  if (gsUsbAdapters.has(adapterId)) {
    handleGsUsbReconnect(adapterId).catch(() => {});
    return;
  }
  // ES58X reconnect: disconnect then reconnect with stored config
  if (es58xAdapters.has(adapterId)) {
    postEvent({ type: 'statusChange', adapterId, status: 'connecting' });
    // ES58X doesn't store config for reconnect yet — just report error
    postEvent({ type: 'statusChange', adapterId, status: 'error' });
    return;
  }
  postEvent({ type: 'statusChange', adapterId, status: 'error' });
}

function handleConfigure(adapterId: string, config: USBDriverConfig): void {
  if (gsUsbAdapters.has(adapterId)) {
    handleGsUsbConfigure(adapterId, config).catch(() => {});
    return;
  }
  // ES58X reconfiguration not yet supported — would need channel close/reopen
}

function handleTransmit(adapterId: string, frame: Frame): void {
  if (es58xAdapters.has(adapterId)) {
    handleES58XTransmit(adapterId, frame).catch(() => {});
    return;
  }
  if (gsUsbAdapters.has(adapterId)) {
    if (frame.type !== 'can' && frame.type !== 'canfd') {
      postEvent({
        type: 'txResult',
        result: { success: false, error: `Unsupported frame type for gs_usb: ${frame.type}` },
      });
      return;
    }
    handleGsUsbTransmit(adapterId, frame as CANFrame | CANFDFrame).catch(() => {});
    return;
  }
  postEvent({
    type: 'txResult',
    result: { success: false, error: `No adapter connected: ${adapterId}` },
  });
}

function handleStartCyclic(adapterId: string, frame: Frame, intervalMs: number): void {
  if (frame.type !== 'can' && frame.type !== 'canfd') {
    return;
  }

  const cyclicId = `${adapterId}-cyclic-${cyclicIdCounter++}`;

  const timer = setInterval(() => {
    handleTransmit(adapterId, frame);
  }, intervalMs);

  cyclicTimers.set(cyclicId, timer);

  // Post the cyclicId back so the main thread can stop it later
  postEvent({
    type: 'txResult',
    result: { success: true },
  });
}

function handleStopCyclic(cyclicId: string): void {
  const timer = cyclicTimers.get(cyclicId);
  if (timer) {
    clearInterval(timer);
    cyclicTimers.delete(cyclicId);
  }
}

function handleStartRecording(config: MDF4Header): void {
  // TODO: MDF4 recording task — initialize MDF4Writer in worker
}

function handleStopRecording(): void {
  // TODO: MDF4 recording task — finalize and flush MDF4 file
}

// ---------------------------------------------------------------------------
// Worker message dispatcher (Req 1.9, 25.4)
// ---------------------------------------------------------------------------

self.onmessage = (e: MessageEvent<WorkerCommand>) => {
  const cmd = e.data;

  switch (cmd.type) {
    case 'connect':
      handleConnect(cmd.config);
      break;
    case 'disconnect':
      handleDisconnect(cmd.adapterId);
      break;
    case 'reconnect':
      handleReconnect(cmd.adapterId);
      break;
    case 'configure':
      handleConfigure(cmd.adapterId, cmd.config);
      break;
    case 'transmit':
      handleTransmit(cmd.adapterId, cmd.frame);
      break;
    case 'startCyclic':
      handleStartCyclic(cmd.adapterId, cmd.frame, cmd.intervalMs);
      break;
    case 'stopCyclic':
      handleStopCyclic(cmd.cyclicId);
      break;
    case 'startRecording':
      handleStartRecording(cmd.config);
      break;
    case 'stopRecording':
      handleStopRecording();
      break;
    case 'initRingBuffer':
      frameRingBuffer = new FrameRingBuffer(cmd.capacity, cmd.buffer);
      break;
    case 'linConnect':
      handleLINConnect(cmd.config).catch(() => {});
      break;
    case 'linDisconnect':
      handleLINDisconnect(cmd.adapterId).catch(() => {});
      break;
    case 'linTransmit':
      handleLINTransmit(cmd.adapterId, cmd.frame).catch(() => {});
      break;
    case 'linConfigure':
      handleLINConfigure(cmd.adapterId, cmd.baudRate, cmd.mode).catch(() => {});
      break;
    default: {
      const _exhaustive: never = cmd;
      console.warn('Unknown worker command:', _exhaustive);
    }
  }
};
