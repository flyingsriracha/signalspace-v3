/**
 * useRecordings Hook
 *
 * Wraps the cloud recordings Zustand store and provides operations
 * for fetching, uploading, downloading, and deleting Azure-stored
 * recordings. Upload splits data into 4 MB blocks with SHA-256
 * checksums and progress tracking.
 *
 * Requirements: 9.4, 9.5, 9.7
 */

import { useCallback } from 'react';
import { useRecordingsStore } from '@/stores/recordings';
import { AzureStorageClient, computeSHA256 } from '@/lib/azure';
import type { RecordingMetadata, StorageQuota, UploadProgress } from '@/lib/azure/types';

/** 4 MB block size for chunked upload. */
const BLOCK_SIZE = 4 * 1024 * 1024;

export interface UseRecordingsOptions {
  client: AzureStorageClient;
}

export interface UseRecordingsReturn {
  recordings: RecordingMetadata[];
  isLoading: boolean;
  error: string | null;
  uploadProgress: UploadProgress | null;
  isUploading: boolean;
  quota: StorageQuota | null;
  fetchRecordings: () => Promise<void>;
  uploadRecording: (data: Uint8Array, filename: string) => Promise<void>;
  downloadRecording: (id: string, filename: string) => Promise<void>;
  deleteRecording: (id: string) => Promise<void>;
  fetchQuota: () => Promise<void>;
  clearError: () => void;
}

/**
 * Encode a block index as a zero-padded, base64-encoded block ID
 * compatible with Azure Blob Storage.
 */
function encodeBlockId(index: number): string {
  const padded = String(index).padStart(6, '0');
  return btoa(padded);
}

export function useRecordings(options: UseRecordingsOptions): UseRecordingsReturn {
  const { client } = options;
  const store = useRecordingsStore();

  const fetchRecordings = useCallback(async () => {
    const s = useRecordingsStore.getState();
    s.setLoading(true);
    s.clearError();
    try {
      const list = await client.listRecordings();
      useRecordingsStore.getState().setRecordings(list);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to fetch recordings';
      useRecordingsStore.getState().setError(message);
    } finally {
      useRecordingsStore.getState().setLoading(false);
    }
  }, [client]);

  const uploadRecording = useCallback(async (data: Uint8Array, filename: string) => {
    const s = useRecordingsStore.getState();
    s.setIsUploading(true);
    s.setError(null);
    s.setUploadProgress(null);

    try {
      const { sasUrl } = await client.generateSASToken(filename);

      const totalBlocks = Math.ceil(data.length / BLOCK_SIZE) || 1;
      const blockIds: string[] = [];

      for (let i = 0; i < totalBlocks; i++) {
        const start = i * BLOCK_SIZE;
        const end = Math.min(start + BLOCK_SIZE, data.length);
        const block = data.slice(start, end);
        const blockId = encodeBlockId(i);
        const checksum = await computeSHA256(block);

        const progress: UploadProgress = {
          blockIndex: i,
          totalBlocks,
          bytesUploaded: start,
          totalBytes: data.length,
        };
        useRecordingsStore.getState().setUploadProgress(progress);

        await client.uploadBlock(sasUrl, blockId, block, checksum);
        blockIds.push(blockId);
      }

      // Final progress
      useRecordingsStore.getState().setUploadProgress({
        blockIndex: totalBlocks - 1,
        totalBlocks,
        bytesUploaded: data.length,
        totalBytes: data.length,
      });

      await client.commitBlocks(filename, blockIds);

      // Refresh list after upload
      const list = await client.listRecordings();
      useRecordingsStore.getState().setRecordings(list);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Upload failed after retries';
      useRecordingsStore.getState().setError(message);
    } finally {
      useRecordingsStore.getState().setIsUploading(false);
      useRecordingsStore.getState().setUploadProgress(null);
    }
  }, [client]);

  const downloadRecording = useCallback(async (id: string, filename: string) => {
    useRecordingsStore.getState().clearError();
    try {
      const blob = await client.downloadRecording(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Download failed';
      useRecordingsStore.getState().setError(message);
    }
  }, [client]);

  const deleteRecording = useCallback(async (id: string) => {
    useRecordingsStore.getState().clearError();
    try {
      await client.deleteRecording(id);
      const list = await client.listRecordings();
      useRecordingsStore.getState().setRecordings(list);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Delete failed';
      useRecordingsStore.getState().setError(message);
    }
  }, [client]);

  const fetchQuota = useCallback(async () => {
    useRecordingsStore.getState().clearError();
    try {
      const quota = await client.getStorageQuota();
      useRecordingsStore.getState().setQuota(quota);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to fetch quota';
      useRecordingsStore.getState().setError(message);
    }
  }, [client]);

  return {
    recordings: store.recordings,
    isLoading: store.isLoading,
    error: store.error,
    uploadProgress: store.uploadProgress,
    isUploading: store.isUploading,
    quota: store.quota,
    fetchRecordings,
    uploadRecording,
    downloadRecording,
    deleteRecording,
    fetchQuota,
    clearError: store.clearError,
  };
}
