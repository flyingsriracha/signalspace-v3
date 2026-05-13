/**
 * Auth Types — Component 14 (Authentication)
 *
 * TypeScript types for Azure AD / Entra ID authentication.
 * Defines the auth abstraction layer that can be backed by MSAL.js
 * in production or a development stub for local development.
 *
 * Requirements: 14.1, 14.2, 14.3, 14.4
 */

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Configuration for the auth client. */
export interface AuthConfig {
  /** Azure AD application (client) ID */
  clientId: string;
  /** Azure AD tenant ID */
  tenantId: string;
  /** OAuth2 redirect URI after login */
  redirectUri: string;
  /** OAuth2 scopes to request */
  scopes: string[];
  /** Session token validity in hours (default: 8) */
  tokenDurationHours: number;
}

/** Default auth configuration values. */
export const DEFAULT_AUTH_CONFIG: Partial<AuthConfig> = {
  scopes: ['openid', 'profile', 'email'],
  tokenDurationHours: 8,
};

// ---------------------------------------------------------------------------
// User & Session
// ---------------------------------------------------------------------------

/** Authenticated user information. */
export interface AuthUser {
  /** Unique user identifier (Azure AD object ID) */
  id: string;
  /** User email address */
  email: string;
  /** User display name */
  displayName: string;
  /** Azure AD tenant ID — used for data isolation (Req 14.3) */
  tenantId: string;
}

/** Result of a successful authentication. */
export interface AuthResult {
  user: AuthUser;
  accessToken: string;
  expiresAt: Date;
}

// ---------------------------------------------------------------------------
// Store State
// ---------------------------------------------------------------------------

/** Auth state shape for the Zustand store. */
export interface AuthState {
  isAuthenticated: boolean;
  user: AuthUser | null;
  isLoading: boolean;
  error: string | null;
}

// ---------------------------------------------------------------------------
// Auth Provider Interface
// ---------------------------------------------------------------------------

/**
 * Abstract auth provider interface.
 *
 * Production: backed by MSAL.js (@azure/msal-browser)
 * Development: backed by DevAuthProvider stub
 */
export interface AuthProvider {
  login(): Promise<AuthResult>;
  logout(): Promise<void>;
  getToken(): Promise<string>;
  isAuthenticated(): boolean;
  getUser(): AuthUser | null;
  handleRedirectCallback(): Promise<AuthResult | null>;
  onTokenExpired(callback: () => void): void;
}
