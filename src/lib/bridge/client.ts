/**
 * Bridge Client — WebSocket connection to Local Hardware Bridge
 *
 * Manages discovery, connection lifecycle, capability parsing,
 * heartbeat health monitoring, and reconnection to the Local
 * Hardware Bridge at wss://localhost:8443.
 *
 * Gracefully falls back to WebUSB-only mode when the bridge is unavailable.
 *
 * Requirements: 1.11, 1.12, 26.1, 26.5, 26.6
 */

import type {
  BridgeStatus,
  BridgeCapabilities,
  BridgeMessage,
  BridgeEventCallbacks,
} from '@/lib/bridge/types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Default bridge WebSocket URL (Req 26.1). */
const DEFAULT_BRIDGE_URL = 'wss://localhost:8443';

/** Initial reconnect delay in milliseconds. */
export const INITIAL_RECONNECT_DELAY_MS = 1000;

/** Maximum reconnect delay in milliseconds (capped exponential backoff). */
export const MAX_RECONNECT_DELAY_MS = 30_000;

/** Backoff multiplier for exponential reconnect. */
export const BACKOFF_MULTIPLIER = 2;

/** Interval between outgoing heartbeat pings (ms). */
export const HEARTBEAT_INTERVAL_MS = 5_000;

/** Maximum time to wait for a heartbeat response before declaring stale (ms). */
export const HEARTBEAT_TIMEOUT_MS = 15_000;

// ---------------------------------------------------------------------------
// BridgeClient
// ---------------------------------------------------------------------------

export class BridgeClient {
  private ws: WebSocket | null = null;
  private status: BridgeStatus = 'disconnected';
  private capabilities: BridgeCapabilities | null = null;
  private callbacks: Partial<BridgeEventCallbacks> = {};

  /** Whether auto-reconnect is active. */
  private autoReconnect = false;

  /** Current reconnect delay (exponential backoff). */
  private reconnectDelay = INITIAL_RECONNECT_DELAY_MS;

  /** Timer ID for pending reconnect attempt. */
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  /** The URL this client connects to. */
  private url: string = DEFAULT_BRIDGE_URL;

  /** Timer ID for periodic heartbeat ping. */
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  /** Timer ID for heartbeat timeout (stale detection). */
  private heartbeatTimeoutTimer: ReturnType<typeof setTimeout> | null = null;

  /** Timestamp of last heartbeat received from the bridge. */
  private lastHeartbeatReceived: number = 0;

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  /**
   * Connect to the Local Hardware Bridge (Req 1.12, 26.1).
   *
   * If the bridge is unavailable, status transitions to 'disconnected'
   * and the app continues in WebUSB-only mode (Req 26.6).
   *
   * @param url WebSocket URL. Defaults to wss://localhost:8443.
   */
  connect(url?: string): void {
    if (this.status === 'connected' || this.status === 'connecting') {
      return;
    }

    this.url = url ?? DEFAULT_BRIDGE_URL;
    this.autoReconnect = true;
    this.setStatus('connecting');

    this.openWebSocket();
  }

  /**
   * Disconnect from the bridge and stop auto-reconnect.
   */
  disconnect(): void {
    this.autoReconnect = false;
    this.clearReconnectTimer();
    this.stopHeartbeat();

    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onclose = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }

    this.capabilities = null;
    this.setStatus('disconnected');
  }

  /**
   * Return the parsed capabilities from the bridge (Req 26.5).
   * Returns null if not connected or capabilities not yet received.
   */
  getCapabilities(): BridgeCapabilities | null {
    return this.capabilities;
  }

  /**
   * Return the current connection status.
   */
  getStatus(): BridgeStatus {
    return this.status;
  }

  /**
   * Return the timestamp of the last heartbeat received.
   */
  getLastHeartbeatReceived(): number {
    return this.lastHeartbeatReceived;
  }

  /**
   * Register event callbacks.
   */
  on<K extends keyof BridgeEventCallbacks>(
    event: K,
    callback: BridgeEventCallbacks[K],
  ): void {
    this.callbacks[event] = callback;
  }

  /**
   * Remove an event callback.
   */
  off<K extends keyof BridgeEventCallbacks>(event: K): void {
    delete this.callbacks[event];
  }

  /**
   * Send a raw string message through the WebSocket connection.
   * Used by BridgeRelay to transmit CAN frames to the bridge (Req 26.3).
   *
   * No-op if the connection is not open.
   */
  send(data: string): void {
    if (this.ws && this.status === 'connected') {
      this.ws.send(data);
    }
  }

  // -----------------------------------------------------------------------
  // Private: WebSocket lifecycle
  // -----------------------------------------------------------------------

  private openWebSocket(): void {
    try {
      this.ws = new WebSocket(this.url);
    } catch {
      this.handleConnectionFailure();
      return;
    }

    this.ws.onopen = () => {
      this.reconnectDelay = INITIAL_RECONNECT_DELAY_MS;
      this.setStatus('connected');
      this.startHeartbeat();
      this.callbacks.onConnect?.();
    };

    this.ws.onclose = () => {
      this.ws = null;
      this.stopHeartbeat();
      const wasConnected = this.status === 'connected';
      this.setStatus('disconnected');

      if (wasConnected) {
        this.callbacks.onDisconnect?.();
      }

      this.scheduleReconnect();
    };

    this.ws.onerror = () => {
      if (this.status === 'connecting') {
        this.setStatus('disconnected');
      }
    };

    this.ws.onmessage = (event: MessageEvent) => {
      this.handleMessage(event);
    };
  }

  private handleConnectionFailure(): void {
    this.ws = null;
    this.setStatus('disconnected');
    this.scheduleReconnect();
  }

  // -----------------------------------------------------------------------
  // Private: Message parsing (Req 26.5)
  // -----------------------------------------------------------------------

  private handleMessage(event: MessageEvent): void {
    let msg: BridgeMessage;
    try {
      msg = JSON.parse(String(event.data)) as BridgeMessage;
    } catch {
      return;
    }

    if (!msg || typeof msg.type !== 'string') {
      return;
    }

    switch (msg.type) {
      case 'capabilities':
        this.capabilities = msg.capabilities;
        this.callbacks.onCapabilities?.(msg.capabilities);
        break;

      case 'frame':
        this.callbacks.onFrame?.(msg.channelId, msg.frame);
        break;

      case 'error':
        this.callbacks.onError?.(msg.code, msg.message);
        break;

      case 'heartbeat':
        this.lastHeartbeatReceived = Date.now();
        this.resetHeartbeatTimeout();
        break;
    }
  }

  // -----------------------------------------------------------------------
  // Private: Heartbeat health monitoring (Req 26.6)
  // -----------------------------------------------------------------------

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.lastHeartbeatReceived = Date.now();

    // Send periodic heartbeat pings
    this.heartbeatTimer = setInterval(() => {
      this.sendHeartbeatPing();
    }, HEARTBEAT_INTERVAL_MS);

    // Start stale connection timeout
    this.resetHeartbeatTimeout();
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.heartbeatTimeoutTimer !== null) {
      clearTimeout(this.heartbeatTimeoutTimer);
      this.heartbeatTimeoutTimer = null;
    }
  }

  private sendHeartbeatPing(): void {
    if (this.ws && this.status === 'connected') {
      this.ws.send(JSON.stringify({ type: 'heartbeat', timestamp: Date.now() }));
    }
  }

  private resetHeartbeatTimeout(): void {
    if (this.heartbeatTimeoutTimer !== null) {
      clearTimeout(this.heartbeatTimeoutTimer);
    }
    this.heartbeatTimeoutTimer = setTimeout(() => {
      this.handleStaleConnection();
    }, HEARTBEAT_TIMEOUT_MS);
  }

  private handleStaleConnection(): void {
    // Connection is stale — force close and trigger reconnect
    this.stopHeartbeat();

    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onclose = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }

    this.setStatus('disconnected');
    this.callbacks.onDisconnect?.();
    this.scheduleReconnect();
  }

  // -----------------------------------------------------------------------
  // Private: Auto-reconnect with exponential backoff (Req 26.6)
  // -----------------------------------------------------------------------

  private scheduleReconnect(): void {
    if (!this.autoReconnect) return;

    this.clearReconnectTimer();

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;

      if (!this.autoReconnect) return;
      if (this.status === 'connected' || this.status === 'connecting') return;

      this.setStatus('connecting');
      this.openWebSocket();

      this.reconnectDelay = Math.min(
        this.reconnectDelay * BACKOFF_MULTIPLIER,
        MAX_RECONNECT_DELAY_MS,
      );
    }, this.reconnectDelay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  // -----------------------------------------------------------------------
  // Private: Status management
  // -----------------------------------------------------------------------

  private setStatus(newStatus: BridgeStatus): void {
    if (this.status === newStatus) return;
    this.status = newStatus;
    this.callbacks.onStatusChange?.(newStatus);
  }
}
