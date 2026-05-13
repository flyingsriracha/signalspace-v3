/**
 * Azure Backend Types — Component 9
 *
 * TypeScript types for Azure Functions API requests/responses
 * and Azure deployment configuration.
 * Requirements: 9.1, 9.2, 9.3, 9.6, 9.7, 15.2, 15.5
 */

// ---------------------------------------------------------------------------
// Azure Deployment Configuration (Req 15.2)
// ---------------------------------------------------------------------------

/** Azure deployment configuration for the Stable phase. */
export interface AzureConfig {
  /** Azure App Service URL (e.g. https://signalspace-app.azurewebsites.net) */
  appServiceUrl: string;
  /** Azure SignalR Service endpoint for real-time events */
  signalREndpoint: string;
  /** Azure Blob Storage URL for MDF4 recording persistence */
  blobStorageUrl: string;
  /** Azure Entra ID (formerly Azure AD) tenant ID for authentication */
  entraIdTenantId: string;
  /** Azure Entra ID client/application ID for MSAL.js */
  entraIdClientId: string;
}

/**
 * Load Azure configuration from environment variables.
 * Returns empty strings for any value not set, allowing the app
 * to operate in offline/local mode when Azure is not configured.
 */
export function loadAzureConfig(): AzureConfig {
  return {
    appServiceUrl: process.env['NEXT_PUBLIC_AZURE_APP_SERVICE_URL'] ?? '',
    signalREndpoint: process.env['NEXT_PUBLIC_AZURE_SIGNALR_ENDPOINT'] ?? '',
    blobStorageUrl: process.env['NEXT_PUBLIC_AZURE_BLOB_STORAGE_URL'] ?? '',
    entraIdTenantId: process.env['NEXT_PUBLIC_AZURE_ENTRA_TENANT_ID'] ?? '',
    entraIdClientId: process.env['NEXT_PUBLIC_AZURE_ENTRA_CLIENT_ID'] ?? '',
  };
}

/** Check whether Azure backend is configured (all required fields present). */
export function isAzureConfigured(config: AzureConfig): boolean {
  return (
    config.appServiceUrl !== '' &&
    config.signalREndpoint !== '' &&
    config.blobStorageUrl !== '' &&
    config.entraIdTenantId !== '' &&
    config.entraIdClientId !== ''
  );
}

// ---------------------------------------------------------------------------
// API Response Types
// ---------------------------------------------------------------------------

/** SAS token for direct Blob Storage upload (Req 9.1) */
export interface SASTokenResponse {
  sasUrl: string;
  expiresAt: string; // ISO 8601 timestamp
}

/** Metadata for a stored recording (Req 9.3, 9.4) */
export interface RecordingMetadata {
  id: string;
  filename: string;
  date: string; // ISO 8601 timestamp
  duration: number; // seconds
  size: number; // bytes
  busTypes: string[]; // e.g. ['can', 'canfd', 'lin']
  checksum: string; // SHA-256 hex
}

/** Per-user storage quota info (Req 9.6) */
export interface StorageQuota {
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
}

/** Upload progress tracking (Req 9.5) */
export interface UploadProgress {
  blockIndex: number;
  totalBlocks: number;
  bytesUploaded: number;
  totalBytes: number;
}

// ---------------------------------------------------------------------------
// Error Types
// ---------------------------------------------------------------------------

/** Structured API error with HTTP status and descriptive message */
export class AzureApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AzureApiError';
    this.status = status;
    this.code = code;
  }
}
