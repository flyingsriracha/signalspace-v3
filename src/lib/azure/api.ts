/**
 * Azure Functions API Client — Component 9
 *
 * Frontend client for Azure Functions endpoints handling:
 * - SAS token generation for direct Blob Storage upload (Req 9.1)
 * - Block upload with SHA-256 checksum verification (Req 9.7)
 * - Block assembly into complete MDF4 files (Req 9.2)
 * - REST API for listing, downloading, deleting recordings (Req 9.3)
 * - Per-user storage quotas with descriptive errors (Req 9.6)
 * - Retry logic: 3 attempts with exponential backoff (Req 9.5)
 */

import {
  AzureApiError,
  type SASTokenResponse,
  type RecordingMetadata,
  type StorageQuota,
} from './types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;

// ---------------------------------------------------------------------------
// SHA-256 helper (Web Crypto API)
// ---------------------------------------------------------------------------

/**
 * Compute SHA-256 hex digest of a Uint8Array using the Web Crypto API.
 * Requirement 9.7: checksum computation for uploaded blocks.
 */
export async function computeSHA256(data: Uint8Array): Promise<string> {
  const buf = new ArrayBuffer(data.byteLength);
  new Uint8Array(buf).set(data);
  const hashBuffer = await crypto.subtle.digest('SHA-256', buf);
  const hashArray = new Uint8Array(hashBuffer);
  return Array.from(hashArray)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}


// ---------------------------------------------------------------------------
// Retry helper
// ---------------------------------------------------------------------------

async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = MAX_RETRIES,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      // Don't retry on client errors (4xx) except 429 (rate limit)
      if (
        err instanceof AzureApiError &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 429
      ) {
        throw err;
      }
      if (attempt < maxRetries - 1) {
        const delay = BASE_DELAY_MS * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
  throw lastError;
}

// ---------------------------------------------------------------------------
// Response parsing helper
// ---------------------------------------------------------------------------

async function parseErrorResponse(response: Response): Promise<AzureApiError> {
  let code = 'UNKNOWN_ERROR';
  let message = `Request failed with status ${response.status}`;

  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null) {
      const obj = body as Record<string, unknown>;
      if (typeof obj['code'] === 'string') code = obj['code'];
      if (typeof obj['message'] === 'string') message = obj['message'];
    }
  } catch {
    // Body not JSON — use defaults
  }

  return new AzureApiError(response.status, code, message);
}


// ---------------------------------------------------------------------------
// Azure Storage Client
// ---------------------------------------------------------------------------

export class AzureStorageClient {
  private readonly baseUrl: string;
  private readonly getToken: () => Promise<string>;

  constructor(baseUrl: string, getToken: () => Promise<string>) {
    // Strip trailing slash for consistent URL construction
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.getToken = getToken;
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  private async authHeaders(): Promise<Record<string, string>> {
    const token = await this.getToken();
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  private async request<T>(
    path: string,
    options: RequestInit = {},
  ): Promise<T> {
    const headers = await this.authHeaders();
    const url = `${this.baseUrl}${path}`;

    const response = await fetch(url, {
      ...options,
      headers: {
        ...headers,
        ...(options.headers as Record<string, string> | undefined),
      },
    });

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    // 204 No Content — return undefined as T
    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  }

  // -----------------------------------------------------------------------
  // SAS Token (Req 9.1)
  // -----------------------------------------------------------------------

  /**
   * Generate a SAS token for direct Blob Storage upload.
   * The returned URL includes the SAS query parameters.
   */
  async generateSASToken(containerName: string): Promise<SASTokenResponse> {
    return this.request<SASTokenResponse>('/api/sas-token', {
      method: 'POST',
      body: JSON.stringify({ containerName }),
    });
  }

  // -----------------------------------------------------------------------
  // Block Upload (Req 9.7)
  // -----------------------------------------------------------------------

  /**
   * Upload a single block directly to Blob Storage using the SAS URL.
   * Includes SHA-256 checksum header for server-side verification.
   * Retries up to 3 times with exponential backoff on failure.
   */
  async uploadBlock(
    sasUrl: string,
    blockId: string,
    data: Uint8Array<ArrayBuffer>,
    checksum: string,
  ): Promise<void> {
    await withRetry(async () => {
      const url = `${sasUrl}&comp=block&blockid=${encodeURIComponent(blockId)}`;
      const response = await fetch(url, {
        method: 'PUT',
        headers: {
          'x-ms-blob-type': 'BlockBlob',
          'x-ms-content-sha256': checksum,
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(data.byteLength),
        },
        body: new Blob([data]),
      });

      if (!response.ok) {
        throw await parseErrorResponse(response);
      }
    });
  }

  // -----------------------------------------------------------------------
  // Block Assembly (Req 9.2)
  // -----------------------------------------------------------------------

  /**
   * Commit uploaded blocks into a complete MDF4 file.
   * Called when a recording session completes.
   */
  async commitBlocks(
    recordingId: string,
    blockIds: string[],
  ): Promise<void> {
    await this.request<void>('/api/recordings/commit', {
      method: 'POST',
      body: JSON.stringify({ recordingId, blockIds }),
    });
  }

  // -----------------------------------------------------------------------
  // Recordings CRUD (Req 9.3)
  // -----------------------------------------------------------------------

  /** List all stored recordings for the authenticated user. */
  async listRecordings(): Promise<RecordingMetadata[]> {
    return this.request<RecordingMetadata[]>('/api/recordings');
  }

  /** Download a recording as a Blob. */
  async downloadRecording(recordingId: string): Promise<Blob> {
    const headers = await this.authHeaders();
    const url = `${this.baseUrl}/api/recordings/${encodeURIComponent(recordingId)}/download`;

    const response = await fetch(url, { headers });

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    return response.blob();
  }

  /** Delete a stored recording. */
  async deleteRecording(recordingId: string): Promise<void> {
    await this.request<void>(
      `/api/recordings/${encodeURIComponent(recordingId)}`,
      { method: 'DELETE' },
    );
  }

  // -----------------------------------------------------------------------
  // Storage Quota (Req 9.6)
  // -----------------------------------------------------------------------

  /** Get the authenticated user's storage usage and limit. */
  async getStorageQuota(): Promise<StorageQuota> {
    return this.request<StorageQuota>('/api/storage/quota');
  }
}
