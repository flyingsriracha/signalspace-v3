/**
 * Azure SignalR Client — Real-time event transport
 *
 * Type-safe wrapper for Azure SignalR Service. Follows the
 * @microsoft/signalr HubConnection pattern but implemented as a
 * thin interface/stub — the actual @microsoft/signalr package is
 * added when deploying to Azure (Stable phase).
 *
 * Requirements: 15.2 (Azure deployment), 9.x (real-time sync)
 */

// ---------------------------------------------------------------------------
// SignalR Event Types
// ---------------------------------------------------------------------------

/** Discriminated union of real-time events pushed via SignalR. */
export type SignalREvent =
  | RecordingUploadedEvent
  | RecordingDeletedEvent
  | StorageQuotaChangedEvent
  | SessionSyncEvent;

interface RecordingUploadedEvent {
  type: 'recording:uploaded';
  recordingId: string;
  filename: string;
  size: number;
  timestamp: string;
}

interface RecordingDeletedEvent {
  type: 'recording:deleted';
  recordingId: string;
  timestamp: string;
}

interface StorageQuotaChangedEvent {
  type: 'storage:quotaChanged';
  usedBytes: number;
  limitBytes: number;
}

interface SessionSyncEvent {
  type: 'session:sync';
  sessionId: string;
  action: 'started' | 'stopped' | 'updated';
}

/** Map of event type strings to their payload types. */
export interface SignalREventMap {
  'recording:uploaded': RecordingUploadedEvent;
  'recording:deleted': RecordingDeletedEvent;
  'storage:quotaChanged': StorageQuotaChangedEvent;
  'session:sync': SessionSyncEvent;
}

// ---------------------------------------------------------------------------
// Connection State
// ---------------------------------------------------------------------------

export type SignalRConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting';

// ---------------------------------------------------------------------------
// Subscription Handle
// ---------------------------------------------------------------------------

export interface SignalRSubscription {
  /** Remove this subscription. */
  unsubscribe(): void;
}

// ---------------------------------------------------------------------------
// HubConnection-like interface (mirrors @microsoft/signalr API surface)
// ---------------------------------------------------------------------------

/**
 * Minimal interface matching @microsoft/signalr HubConnection.
 * Allows the client to work without a direct dependency.
 */
export interface HubConnectionLike {
  start(): Promise<void>;
  stop(): Promise<void>;
  on(methodName: string, callback: (...args: unknown[]) => void): void;
  off(methodName: string, callback: (...args: unknown[]) => void): void;
  invoke(methodName: string, ...args: unknown[]): Promise<void>;
  onclose(callback: () => void): void;
  onreconnecting(callback: () => void): void;
  onreconnected(callback: () => void): void;
}

// ---------------------------------------------------------------------------
// SignalR Client
// ---------------------------------------------------------------------------

type EventCallback<T extends SignalREvent> = (event: T) => void;


/**
 * Azure SignalR client for real-time event delivery.
 *
 * This is a type-safe interface layer. The actual transport uses
 * `@microsoft/signalr` HubConnectionBuilder when the package is
 * available, or falls back to a no-op stub for local/PoC mode.
 */
export class SignalRClient {
  private readonly endpoint: string;
  private readonly getToken: () => Promise<string>;
  private state: SignalRConnectionState = 'disconnected';
  private listeners = new Map<string, Set<EventCallback<SignalREvent>>>();
  private connection: HubConnectionLike | null = null;

  constructor(endpoint: string, getToken: () => Promise<string>) {
    this.endpoint = endpoint;
    this.getToken = getToken;
  }

  /** Current connection state. */
  getState(): SignalRConnectionState {
    return this.state;
  }

  /**
   * Connect to the Azure SignalR hub.
   * Dynamically imports @microsoft/signalr if available.
   */
  async connect(): Promise<void> {
    if (this.state === 'connected' || this.state === 'connecting') {
      return;
    }

    this.state = 'connecting';

    try {
      const signalrModule = await tryImportSignalR();

      if (signalrModule) {
        const token = await this.getToken();
        this.connection = await signalrModule.buildConnection(
          this.endpoint,
          token,
        );
        this.bindConnectionEvents(this.connection);
        await this.connection.start();
      }

      this.state = 'connected';
    } catch {
      this.state = 'disconnected';
      throw new Error(`SignalR connection failed: ${this.endpoint}`);
    }
  }

  /** Disconnect from the SignalR hub. */
  async disconnect(): Promise<void> {
    if (this.state === 'disconnected') {
      return;
    }

    try {
      if (this.connection) {
        await this.connection.stop();
        this.connection = null;
      }
    } finally {
      this.state = 'disconnected';
      this.listeners.clear();
    }
  }

  /**
   * Subscribe to a specific event type.
   * Returns a handle to unsubscribe.
   */
  subscribe<K extends keyof SignalREventMap>(
    eventType: K,
    callback: EventCallback<SignalREventMap[K]>,
  ): SignalRSubscription {
    const key = eventType as string;
    if (!this.listeners.has(key)) {
      this.listeners.set(key, new Set());
    }

    const typedCallback = callback as EventCallback<SignalREvent>;
    this.listeners.get(key)!.add(typedCallback);

    // Register on the actual connection if available
    if (this.connection) {
      this.connection.on(key, typedCallback as (...args: unknown[]) => void);
    }

    return {
      unsubscribe: () => {
        this.listeners.get(key)?.delete(typedCallback);
        if (this.connection) {
          this.connection.off(key, typedCallback as (...args: unknown[]) => void);
        }
      },
    };
  }

  /**
   * Publish an event to the SignalR hub (server invocation).
   * Used for client-to-server messages like session sync.
   */
  async publish<K extends keyof SignalREventMap>(
    eventType: K,
    event: SignalREventMap[K],
  ): Promise<void> {
    if (this.state !== 'connected' || !this.connection) {
      throw new Error('SignalR not connected');
    }

    await this.connection.invoke(eventType as string, event);
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  private bindConnectionEvents(conn: HubConnectionLike): void {
    conn.onclose(() => {
      this.state = 'disconnected';
    });

    conn.onreconnecting(() => {
      this.state = 'reconnecting';
    });

    conn.onreconnected(() => {
      this.state = 'connected';
      // Re-register all listeners on the new connection
      for (const [key, callbacks] of this.listeners) {
        for (const cb of callbacks) {
          conn.on(key, cb as (...args: unknown[]) => void);
        }
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Dynamic import helper
// ---------------------------------------------------------------------------

/** Dynamic import result shape. */
interface SignalRModule {
  buildConnection(
    url: string,
    accessToken: string,
  ): Promise<HubConnectionLike>;
}

/**
 * Attempt to dynamically import @microsoft/signalr.
 * Returns null if the package is not installed (PoC/local mode).
 *
 * Uses a variable-based import path to prevent Vite/webpack from
 * attempting static resolution of the optional dependency.
 */
async function tryImportSignalR(): Promise<SignalRModule | null> {
  try {
    // Variable-based path prevents bundler static analysis
    const packageName = '@microsoft/signalr';
    const mod = (await import(/* @vite-ignore */ packageName)) as {
      HubConnectionBuilder: new () => {
        withUrl: (
          url: string,
          options: { accessTokenFactory: () => string },
        ) => {
          withAutomaticReconnect: () => {
            build: () => HubConnectionLike;
          };
        };
      };
    };

    return {
      async buildConnection(
        url: string,
        accessToken: string,
      ): Promise<HubConnectionLike> {
        return new mod.HubConnectionBuilder()
          .withUrl(url, { accessTokenFactory: () => accessToken })
          .withAutomaticReconnect()
          .build();
      },
    };
  } catch {
    // Package not installed — running in PoC/local mode
    return null;
  }
}
