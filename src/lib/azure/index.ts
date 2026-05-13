/**
 * Azure Backend Module — Component 9
 *
 * Barrel export for Azure Functions API client, SignalR client, and types.
 */

export { AzureStorageClient, computeSHA256 } from './api';
export {
  SignalRClient,
  type SignalREvent,
  type SignalREventMap,
  type SignalRConnectionState,
  type SignalRSubscription,
  type HubConnectionLike,
} from './signalr-client';
export {
  AzureApiError,
  loadAzureConfig,
  isAzureConfigured,
  type AzureConfig,
  type SASTokenResponse,
  type RecordingMetadata,
  type StorageQuota,
  type UploadProgress,
} from './types';
