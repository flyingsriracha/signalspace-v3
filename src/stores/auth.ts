/**
 * Auth Zustand Store
 *
 * Manages authentication state: current user, loading, errors.
 * Wired to the useAuth hook and auth-dependent UI components.
 *
 * Requirements: 14.1, 14.2, 14.3, 14.4
 */

import { create } from 'zustand';
import type { AuthUser } from '@/lib/auth/types';

interface AuthStoreState {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  /** True when running without Azure authentication (Req 14.5) */
  isOfflineMode: boolean;

  setUser: (user: AuthUser | null) => void;
  setAuthenticated: (authenticated: boolean) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  /** Enable or disable offline mode (Req 14.5) */
  setOfflineMode: (offline: boolean) => void;
  clearAuth: () => void;
}

export const useAuthStore = create<AuthStoreState>((set) => ({
  user: null,
  isAuthenticated: false,
  isLoading: false,
  error: null,
  isOfflineMode: true, // App starts in offline mode by default (Req 14.5)

  setUser: (user) => set({ user }),

  setAuthenticated: (authenticated) => set({ isAuthenticated: authenticated }),

  setLoading: (loading) => set({ isLoading: loading }),

  setError: (error) => set({ error }),

  setOfflineMode: (offline) => set({ isOfflineMode: offline }),

  clearAuth: () =>
    set({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      error: null,
      isOfflineMode: true, // Fall back to offline mode on auth clear
    }),
}));
