/**
 * Cloud Recordings Zustand Store
 *
 * Manages state for Azure-stored recordings: listing, upload progress,
 * error handling, and storage quota.
 *
 * Requirements: 9.4, 9.5, 9.7
 */

import { create } from 'zustand';
import type { RecordingMetadata, StorageQuota, UploadProgress } from '@/lib/azure/types';

interface RecordingsState {
  recordings: RecordingMetadata[];
  isLoading: boolean;
  error: string | null;
  uploadProgress: UploadProgress | null;
  isUploading: boolean;
  quota: StorageQuota | null;

  setRecordings: (recordings: RecordingMetadata[]) => void;
  setLoading: (isLoading: boolean) => void;
  setError: (error: string | null) => void;
  setUploadProgress: (progress: UploadProgress | null) => void;
  setIsUploading: (isUploading: boolean) => void;
  setQuota: (quota: StorageQuota | null) => void;
  clearError: () => void;
}

export const useRecordingsStore = create<RecordingsState>((set) => ({
  recordings: [],
  isLoading: false,
  error: null,
  uploadProgress: null,
  isUploading: false,
  quota: null,

  setRecordings: (recordings) => set({ recordings }),
  setLoading: (isLoading) => set({ isLoading }),
  setError: (error) => set({ error }),
  setUploadProgress: (uploadProgress) => set({ uploadProgress }),
  setIsUploading: (isUploading) => set({ isUploading }),
  setQuota: (quota) => set({ quota }),
  clearError: () => set({ error: null }),
}));
