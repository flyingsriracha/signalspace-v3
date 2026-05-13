/**
 * Offline Mode Utilities — Component 14 (Authentication)
 *
 * Provides offline/unauthenticated mode support so all local features
 * (WebUSB, measurement, local recording, visualization) work without
 * Azure authentication. Cloud sync features are disabled in offline mode.
 *
 * Requirements: 14.5
 */

import type { AuthProvider, AuthResult, AuthUser } from './types';

// ---------------------------------------------------------------------------
// Cloud Availability Check
// ---------------------------------------------------------------------------

/**
 * Determines whether Azure cloud features are available.
 * Returns true only when the user is authenticated (has a valid session).
 * All local features work regardless of this value.
 */
export function isCloudAvailable(authState: {
  isAuthenticated: boolean;
  isOfflineMode: boolean;
}): boolean {
  return authState.isAuthenticated && !authState.isOfflineMode;
}

// ---------------------------------------------------------------------------
// Offline Auth Provider
// ---------------------------------------------------------------------------

/**
 * Auth provider for offline/unauthenticated mode.
 * Always returns "not authenticated" — no login flow, no tokens.
 * All local features (WebUSB, measurement, local MDF4 recording,
 * visualization, DBC parsing, signal watch, filtering, replay,
 * project config) work without authentication.
 *
 * Cloud features (Azure recording upload, cloud recording list,
 * AI copilot) are disabled when this provider is active.
 */
export class OfflineAuthProvider implements AuthProvider {
  async login(): Promise<AuthResult> {
    throw new Error(
      'Login is not available in offline mode. Connect to Azure to enable cloud features.',
    );
  }

  async logout(): Promise<void> {
    // No-op: nothing to clean up in offline mode
  }

  async getToken(): Promise<string> {
    throw new Error(
      'Authentication tokens are not available in offline mode.',
    );
  }

  isAuthenticated(): boolean {
    return false;
  }

  getUser(): AuthUser | null {
    return null;
  }

  async handleRedirectCallback(): Promise<AuthResult | null> {
    return null;
  }

  onTokenExpired(_callback: () => void): void {
    // No-op: tokens never exist in offline mode, so they can't expire
  }
}
