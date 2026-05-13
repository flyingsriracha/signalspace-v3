/**
 * Auth Store Tests
 *
 * Tests for the auth Zustand store.
 * Validates: Requirements 14.1, 14.2, 14.4
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useAuthStore } from './auth';

describe('useAuthStore', () => {
  beforeEach(() => {
    useAuthStore.getState().clearAuth();
  });

  it('starts with default unauthenticated state', () => {
    const state = useAuthStore.getState();
    expect(state.user).toBeNull();
    expect(state.isAuthenticated).toBe(false);
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
    expect(state.isOfflineMode).toBe(true);
  });

  it('setUser updates user', () => {
    const user = {
      id: 'u1',
      email: 'test@example.com',
      displayName: 'Test User',
      tenantId: 'tid',
    };
    useAuthStore.getState().setUser(user);
    expect(useAuthStore.getState().user).toEqual(user);
  });

  it('setAuthenticated updates isAuthenticated', () => {
    useAuthStore.getState().setAuthenticated(true);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('setLoading updates isLoading', () => {
    useAuthStore.getState().setLoading(true);
    expect(useAuthStore.getState().isLoading).toBe(true);
  });

  it('setError updates error', () => {
    useAuthStore.getState().setError('Something went wrong');
    expect(useAuthStore.getState().error).toBe('Something went wrong');
  });

  it('clearAuth resets all state', () => {
    const user = {
      id: 'u1',
      email: 'test@example.com',
      displayName: 'Test User',
      tenantId: 'tid',
    };
    const s = useAuthStore.getState();
    s.setUser(user);
    s.setAuthenticated(true);
    s.setLoading(true);
    s.setError('err');

    useAuthStore.getState().clearAuth();

    const state = useAuthStore.getState();
    expect(state.user).toBeNull();
    expect(state.isAuthenticated).toBe(false);
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
    expect(state.isOfflineMode).toBe(true);
  });

  it('setOfflineMode toggles offline mode flag', () => {
    useAuthStore.getState().setOfflineMode(false);
    expect(useAuthStore.getState().isOfflineMode).toBe(false);

    useAuthStore.getState().setOfflineMode(true);
    expect(useAuthStore.getState().isOfflineMode).toBe(true);
  });

  it('clearAuth resets offline mode to true', () => {
    useAuthStore.getState().setOfflineMode(false);
    useAuthStore.getState().clearAuth();
    expect(useAuthStore.getState().isOfflineMode).toBe(true);
  });
});
