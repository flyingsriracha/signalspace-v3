/**
 * Auth Client — Component 14 (Authentication)
 *
 * Wraps an AuthProvider implementation to manage login flow,
 * session tokens, and token expiry. Ships with a DevAuthProvider
 * for local development; swap with MsalAuthProvider for production.
 *
 * Requirements: 14.1, 14.2, 14.3, 14.4
 */

import type {
  AuthConfig,
  AuthResult,
  AuthUser,
  AuthProvider,
} from './types';
import { DEFAULT_AUTH_CONFIG } from './types';

// ---------------------------------------------------------------------------
// Development Auth Provider (stub)
// ---------------------------------------------------------------------------

/**
 * Stub provider for development and testing.
 * Simulates Azure AD login with a deterministic dev user.
 * Replace with MsalAuthProvider in production builds.
 */
export class DevAuthProvider implements AuthProvider {
  private user: AuthUser | null = null;
  private token: string | null = null;
  private expiresAt: Date | null = null;
  private tokenExpiredCallbacks: Array<() => void> = [];
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly config: AuthConfig;

  constructor(config: AuthConfig) {
    this.config = config;
  }

  async login(): Promise<AuthResult> {
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + this.config.tokenDurationHours * 60 * 60 * 1000,
    );

    this.user = {
      id: 'dev-user-001',
      email: 'dev@signalspace.local',
      displayName: 'Dev User',
      tenantId: this.config.tenantId,
    };

    this.token = `dev-token-${Date.now()}`;
    this.expiresAt = expiresAt;

    this.scheduleExpiry();

    return { user: this.user, accessToken: this.token, expiresAt };
  }

  async logout(): Promise<void> {
    this.user = null;
    this.token = null;
    this.expiresAt = null;
    this.clearExpiryTimer();
  }

  async getToken(): Promise<string> {
    if (!this.token || !this.expiresAt) {
      throw new Error('Not authenticated');
    }
    if (new Date() >= this.expiresAt) {
      this.fireTokenExpired();
      throw new Error('Token expired');
    }
    return this.token;
  }

  isAuthenticated(): boolean {
    if (!this.token || !this.expiresAt) return false;
    return new Date() < this.expiresAt;
  }

  getUser(): AuthUser | null {
    return this.isAuthenticated() ? this.user : null;
  }

  async handleRedirectCallback(): Promise<AuthResult | null> {
    // Dev provider doesn't use redirects
    return null;
  }

  onTokenExpired(callback: () => void): void {
    this.tokenExpiredCallbacks.push(callback);
  }

  private scheduleExpiry(): void {
    this.clearExpiryTimer();
    if (!this.expiresAt) return;

    const msUntilExpiry = this.expiresAt.getTime() - Date.now();
    if (msUntilExpiry <= 0) {
      this.fireTokenExpired();
      return;
    }

    this.expiryTimer = setTimeout(() => {
      this.fireTokenExpired();
    }, msUntilExpiry);
  }

  private clearExpiryTimer(): void {
    if (this.expiryTimer !== null) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
  }

  private fireTokenExpired(): void {
    for (const cb of this.tokenExpiredCallbacks) {
      cb();
    }
  }
}

// ---------------------------------------------------------------------------
// Auth Client
// ---------------------------------------------------------------------------

/**
 * High-level auth client that delegates to an AuthProvider.
 * Manages configuration merging and provides a clean public API.
 */
export class AuthClient {
  private readonly provider: AuthProvider;
  private readonly config: AuthConfig;

  constructor(config: Partial<AuthConfig> & Pick<AuthConfig, 'clientId' | 'tenantId' | 'redirectUri'>) {
    this.config = {
      ...DEFAULT_AUTH_CONFIG,
      ...config,
      scopes: config.scopes ?? DEFAULT_AUTH_CONFIG.scopes ?? [],
      tokenDurationHours: config.tokenDurationHours ?? DEFAULT_AUTH_CONFIG.tokenDurationHours ?? 8,
    } as AuthConfig;

    // Default to dev provider; production would inject MsalAuthProvider
    this.provider = new DevAuthProvider(this.config);
  }

  /** Create an AuthClient with a custom provider (e.g. MsalAuthProvider). */
  static withProvider(
    config: Partial<AuthConfig> & Pick<AuthConfig, 'clientId' | 'tenantId' | 'redirectUri'>,
    provider: AuthProvider,
  ): AuthClient {
    const client = new AuthClient(config);
    // Override the provider via Object.defineProperty to keep it readonly externally
    Object.defineProperty(client, 'provider', { value: provider });
    return client;
  }

  /** Initiate login flow. Returns auth result on success. */
  async login(): Promise<AuthResult> {
    return this.provider.login();
  }

  /** Clear session and log out. */
  async logout(): Promise<void> {
    return this.provider.logout();
  }

  /** Get current access token. Throws if not authenticated or expired. */
  async getToken(): Promise<string> {
    return this.provider.getToken();
  }

  /** Check if user has a valid (non-expired) session. */
  isAuthenticated(): boolean {
    return this.provider.isAuthenticated();
  }

  /** Get current user info, or null if not authenticated. */
  getUser(): AuthUser | null {
    return this.provider.getUser();
  }

  /** Handle OAuth redirect callback (for redirect-based login flows). */
  async handleRedirectCallback(): Promise<AuthResult | null> {
    return this.provider.handleRedirectCallback();
  }

  /** Register a callback that fires when the token expires. */
  onTokenExpired(callback: () => void): void {
    this.provider.onTokenExpired(callback);
  }

  /** Get the resolved auth configuration. */
  getConfig(): Readonly<AuthConfig> {
    return this.config;
  }
}

// ---------------------------------------------------------------------------
// Authenticated Fetch Utility
// ---------------------------------------------------------------------------

/**
 * Creates a fetch wrapper that automatically adds the Authorization header
 * and handles 401 responses by triggering re-login.
 *
 * Requirement 14.4: 401 handling redirects to login.
 */
export function createAuthenticatedFetch(
  authClient: AuthClient,
  onUnauthorized: () => void,
): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let token: string;
    try {
      token = await authClient.getToken();
    } catch {
      onUnauthorized();
      throw new Error('Authentication required');
    }

    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);

    const response = await fetch(input, { ...init, headers });

    if (response.status === 401) {
      onUnauthorized();
    }

    return response;
  };
}
