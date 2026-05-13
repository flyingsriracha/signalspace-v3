/**
 * Bridge Module — barrel export
 */

export {
  BridgeClient,
  INITIAL_RECONNECT_DELAY_MS,
  MAX_RECONNECT_DELAY_MS,
  BACKOFF_MULTIPLIER,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
} from '@/lib/bridge/client';
export { BridgeRelay } from '@/lib/bridge/relay';
export type { BridgeFrameCallback, BridgeTransmitMessage } from '@/lib/bridge/relay';
export type {
  BridgeStatus,
  BridgeCapabilities,
  BridgeChannel,
  BridgeNetworkInterface,
  BridgeMessage,
  BridgeCapabilitiesMessage,
  BridgeFrameMessage,
  BridgeErrorMessage,
  BridgeHeartbeatMessage,
  BridgeEventCallbacks,
} from '@/lib/bridge/types';
