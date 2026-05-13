/**
 * WebUSB Driver Types — Component 1
 *
 * Type definitions for the WebUSB driver layer: adapter configuration,
 * event callbacks, connection status, and device information.
 *
 * All WebUSB I/O runs inside a Web Worker (Req 1.9).
 */

import type { TimestampedFrame, BusError } from '@/types/frames';

// ---------------------------------------------------------------------------
// Adapter Status & Info
// ---------------------------------------------------------------------------

/** Connection lifecycle states for a hardware adapter. */
export type AdapterStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'auto_detected';

/** Describes a detected or connected USB hardware adapter. */
export interface AdapterInfo {
  adapterId: string;
  vendorId: number;
  productId: number;
  productName: string;
  status: AdapterStatus;
  /** Protocol identifier: 'gs_usb', 'es58x', or legacy 'candlelight'. */
  protocol: string;
  /** Req 1.10: tracks whether the user previously granted USB permission. */
  previouslyAuthorized: boolean;
  /** Req 25.5, 25.9: ES58X-specific device info (only present for ES58X devices). */
  es58xInfo?: ES58XDeviceInfo;
}

/** ES58X device information extracted from hardware (Req 25.9). */
export interface ES58XDeviceInfo {
  /** Hardware variant name, e.g. "ETAS ES582.1". */
  variantName: string;
  /** Number of CAN channels on this device. */
  channelCount: number;
  /** Whether the device supports CAN FD. */
  supportsFD: boolean;
  /** Firmware version parsed from USB product string. */
  firmwareVersion: string | null;
  /** Bootloader version parsed from USB product string. */
  bootloaderVersion: string | null;
}

// ---------------------------------------------------------------------------
// Driver Configuration
// ---------------------------------------------------------------------------

/** Per-adapter configuration for protocol and baud rates. */
export interface USBDriverConfig {
  adapterId: string;
  protocol: 'slcan' | 'candlelight' | 'generic';
  canBaudRate?: number;
  canFdArbitrationRate?: number;
  canFdDataRate?: number;
  linBaudRate?: number;
}

// ---------------------------------------------------------------------------
// Driver Event Callbacks
// ---------------------------------------------------------------------------

/** Callback hooks the driver invokes for asynchronous events. */
export interface USBDriverEvents {
  onFrame: (frame: TimestampedFrame) => void;
  onError: (error: BusError) => void;
  onDisconnect: (adapterId: string) => void;
  onStatusChange: (status: AdapterStatus) => void;
  /** Req 1.10: fired when a previously authorized adapter is plugged in. */
  onAutoDetect: (device: AdapterInfo) => void;
}
