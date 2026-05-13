/**
 * Auth Module — Component 14 (Authentication)
 *
 * Barrel export for auth client, types, and utilities.
 */

export { AuthClient, DevAuthProvider, createAuthenticatedFetch } from './client';
export { OfflineAuthProvider, isCloudAvailable } from './offline';
export {
  DEFAULT_AUTH_CONFIG,
  type AuthConfig,
  type AuthUser,
  type AuthResult,
  type AuthState,
  type AuthProvider,
} from './types';
