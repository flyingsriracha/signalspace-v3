/**
 * Bridge Types — Local Hardware Bridge Communication
 *
 * Type definitions for the WebSocket-based Local Hardware Bridge that
 * provides access to CAN hardware via vendor-specific native SDKs
 * (BOA, SocketCAN, PEAK, Vector, Kvaser) and Ethernet packet capture.
 *
 * Requirements: 1.11, 1.12, 26.1, 26.5, 26.6
 */

import type { CANFrame, CANFDFrame, EthernetFrame } from '@/types/frames';

// ---------------------------------------------------------------------------
// Bridge Connection Status
// ---------------------------------------------------------------------------

/** Connection lifecycle states for the bridge WebSocket. */
export type BridgeStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

// ---------------------------------------------------------------------------
// Bridge Capability Advertisement (Req 26.5)
// ---------------------------------------------------------------------------

/** A single CAN channel exposed by the bridge hardware. */
export interface BridgeChannel {
  /** Unique channel identifier from the bridge. */
  channelId: string;
  /** Hardware type, e.g. 'etas_boa', 'socketcan', 'peak', 'vector', 'kvaser'. */
  hardwareType: string;
  /** Zero-based channel index on the hardware device. */
  channelIndex: number;
  /** Human-readable device name, e.g. "ETAS ES582.1 CH1". */
  deviceName: string;
  /** Whether this channel supports CAN FD. */
  supportsFD: boolean;
  /** Supported baud rates in bit/s, e.g. [125000, 250000, 500000, 1000000]. */
  supportedBaudRates: number[];
}

/** A network interface available for Ethernet packet capture. */
export interface BridgeNetworkInterface {
  /** Interface name as reported by the OS, e.g. "eth0", "Ethernet 2". */
  name: string;
  /** Interface type — currently only 'ethernet' is supported. */
  type: 'ethernet';
  /** Human-readable description, e.g. "Intel I219-V". */
  description: string;
}

/** Capabilities advertised by the bridge on connection (Req 26.5). */
export interface BridgeCapabilities {
  /** Bridge version string, e.g. "1.0.0". */
  version: string;
  /** Platform the bridge is running on. */
  platform: 'windows' | 'linux' | 'macos';
  /** Available CAN channels from all connected hardware. */
  canChannels: BridgeChannel[];
  /** Available network interfaces for Ethernet capture. */
  networkInterfaces: BridgeNetworkInterface[];
}

// ---------------------------------------------------------------------------
// Bridge WebSocket Messages (discriminated union)
// ---------------------------------------------------------------------------

/** Capability advertisement sent by bridge after connection. */
export interface BridgeCapabilitiesMessage {
  type: 'capabilities';
  capabilities: BridgeCapabilities;
}

/** CAN/CAN FD frame received from bridge hardware. */
export interface BridgeFrameMessage {
  type: 'frame';
  channelId: string;
  frame: CANFrame | CANFDFrame | EthernetFrame;
}

/** Error reported by the bridge. */
export interface BridgeErrorMessage {
  type: 'error';
  code: string;
  message: string;
}

/** Heartbeat/ping from the bridge to keep connection alive. */
export interface BridgeHeartbeatMessage {
  type: 'heartbeat';
  timestamp: number;
}

/** Discriminated union of all messages the bridge can send. */
export type BridgeMessage =
  | BridgeCapabilitiesMessage
  | BridgeFrameMessage
  | BridgeErrorMessage
  | BridgeHeartbeatMessage;

// ---------------------------------------------------------------------------
// Bridge Event Callbacks
// ---------------------------------------------------------------------------

/** Callback hooks for bridge connection events. */
export interface BridgeEventCallbacks {
  onConnect: () => void;
  onDisconnect: () => void;
  onCapabilities: (capabilities: BridgeCapabilities) => void;
  onFrame: (channelId: string, frame: CANFrame | CANFDFrame | EthernetFrame) => void;
  onError: (code: string, message: string) => void;
  onStatusChange: (status: BridgeStatus) => void;
}
