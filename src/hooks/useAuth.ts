/**
 * useAuth Hook
 *
 * Wraps the auth Zustand store and AuthClient to provide
 * login(), logout(), getToken() operations. Handles 401
 * responses by redirecting to login. Auto-checks auth state
 * on mount.
 *
 * Requirements: 14.1, 14.2, 14.4
 */

import { useCallback, useEffect, useRef } from 'react';
import { useAuthStore } from '@/stores/auth';
import type { AuthClient } from '@/lib/auth/client';
import type { AuthUser } from '@/lib/auth/types';

export interface UseAuthOptions {
  client: AuthClient;
  /** Called when auth is lost (token expired or 401). Typically navigates to login page. */
  onUnauthorized?: () => void;
}

export interface UseAuthReturn {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  /** True when running without Azure authentication (Req 14.5) */
  isOfflineMode: boolean;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  getToken: () => Promise<string>;
  clearError: () => void;
}

export function useAuth(options: UseAuthOptions): UseAuthReturn {
  const { client, onUnauthorized } = options;
  const store = useAuthStore();
  const initializedRef = useRef(false);

  // Auto-check auth state on mount
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    // Check if already authenticated (e.g. page refresh with valid session)
    const user = client.getUser();
    if (user && client.isAuthenticated()) {
      const s = useAuthStore.getState();
      s.setUser(user);
      s.setAuthenticated(true);
    }

    // Handle redirect callback (for redirect-based login flows)
    client.handleRedirectCallback().then((result) => {
      if (result) {
        const s = useAuthStore.getState();
        s.setUser(result.user);
        s.setAuthenticated(true);
      }
    }).catch(() => {
      // Redirect callback failed — not critical
    });

    // Register token expiry handler (Req 14.4)
    client.onTokenExpired(() => {
      const s = useAuthStore.getState();
      s.clearAuth();
      onUnauthorized?.();
    });
  }, [client, onUnauthorized]);

  const login = useCallback(async () => {
    const s = useAuthStore.getState();
    s.setLoading(true);
    s.setError(null);
    try {
      const result = await client.login();
      const st = useAuthStore.getState();
      st.setUser(result.user);
      st.setAuthenticated(true);
      st.setOfflineMode(false); // Req 14.5: disable offline mode on successful login
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Login failed';
      useAuthStore.getState().setError(message);
      // Gracefully remain in offline mode on login failure (Req 14.5)
    } finally {
      useAuthStore.getState().setLoading(false);
    }
  }, [client]);

  const logout = useCallback(async () => {
    try {
      await client.logout();
    } catch {
      // Logout errors are non-critical
    } finally {
      useAuthStore.getState().clearAuth();
    }
  }, [client]);

  const getToken = useCallback(async () => {
    try {
      return await client.getToken();
    } catch (err: unknown) {
      useAuthStore.getState().clearAuth();
      onUnauthorized?.();
      throw err;
    }
  }, [client, onUnauthorized]);

  const clearError = useCallback(() => {
    useAuthStore.getState().setError(null);
  }, []);

  return {
    user: store.user,
    isAuthenticated: store.isAuthenticated,
    isLoading: store.isLoading,
    error: store.error,
    isOfflineMode: store.isOfflineMode,
    login,
    logout,
    getToken,
    clearError,
  };
}
