/**
 * useRecordings Hook Tests
 *
 * Tests for the cloud recordings hook that wraps AzureStorageClient.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useRecordings } from '@/hooks/useRecordings';
import { useRecordingsStore } from '@/stores/recordings';
import type { AzureStorageClient } from '@/lib/azure/api';
import type { RecordingMetadata } from '@/lib/azure/types';

const SAMPLE_RECORDINGS: RecordingMetadata[] = [
  {
    id: 'rec-1',
    filename: 'session_001.mf4',
    date: '2025-01-15T10:30:00Z',
    duration: 60,
    size: 1024 * 512,
    busTypes: ['can'],
    checksum: 'aaa',
  },
];

function createMockClient(): AzureStorageClient {
  return {
    listRecordings: vi.fn().mockResolvedValue(SAMPLE_RECORDINGS),
    downloadRecording: vi.fn().mockResolvedValue(new Blob(['data'])),
    deleteRecording: vi.fn().mockResolvedValue(undefined),
    getStorageQuota: vi.fn().mockResolvedValue({
      usedBytes: 100, limitBytes: 1000, remainingBytes: 900,
    }),
    generateSASToken: vi.fn().mockResolvedValue({
      sasUrl: 'https://test.blob/sas', expiresAt: '',
    }),
    uploadBlock: vi.fn().mockResolvedValue(undefined),
    commitBlocks: vi.fn().mockResolvedValue(undefined),
  } as unknown as AzureStorageClient;
}

describe('useRecordings', () => {
  beforeEach(() => {
    useRecordingsStore.setState({
      recordings: [],
      isLoading: false,
      error: null,
      uploadProgress: null,
      isUploading: false,
      quota: null,
    });
  });

  it('fetchRecordings populates store', async () => {
    const client = createMockClient();
    const { result } = renderHook(() => useRecordings({ client }));

    await act(async () => {
      await result.current.fetchRecordings();
    });

    expect(client.listRecordings).toHaveBeenCalled();
    expect(result.current.recordings).toEqual(SAMPLE_RECORDINGS);
    expect(result.current.isLoading).toBe(false);
  });

  it('fetchRecordings sets error on failure', async () => {
    const client = createMockClient();
    (client.listRecordings as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('Network error'),
    );

    const { result } = renderHook(() => useRecordings({ client }));

    await act(async () => {
      await result.current.fetchRecordings();
    });

    expect(result.current.error).toBe('Network error');
    expect(result.current.isLoading).toBe(false);
  });

  it('fetchQuota populates quota', async () => {
    const client = createMockClient();
    const { result } = renderHook(() => useRecordings({ client }));

    await act(async () => {
      await result.current.fetchQuota();
    });

    expect(client.getStorageQuota).toHaveBeenCalled();
    expect(result.current.quota).toEqual({
      usedBytes: 100, limitBytes: 1000, remainingBytes: 900,
    });
  });

  it('deleteRecording calls client and refreshes list', async () => {
    const client = createMockClient();
    const { result } = renderHook(() => useRecordings({ client }));

    await act(async () => {
      await result.current.deleteRecording('rec-1');
    });

    expect(client.deleteRecording).toHaveBeenCalledWith('rec-1');
    expect(client.listRecordings).toHaveBeenCalled();
  });

  it('uploadRecording splits data into blocks and commits', async () => {
    const client = createMockClient();
    const { result } = renderHook(() => useRecordings({ client }));

    const data = new Uint8Array(100);

    await act(async () => {
      await result.current.uploadRecording(data, 'test.mf4');
    });

    expect(client.generateSASToken).toHaveBeenCalledWith('test.mf4');
    expect(client.uploadBlock).toHaveBeenCalledTimes(1);
    expect(client.commitBlocks).toHaveBeenCalled();
    expect(result.current.isUploading).toBe(false);
  });

  it('clearError resets error state', async () => {
    const client = createMockClient();
    (client.listRecordings as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('fail'),
    );

    const { result } = renderHook(() => useRecordings({ client }));

    await act(async () => {
      await result.current.fetchRecordings();
    });
    expect(result.current.error).toBe('fail');

    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBeNull();
  });
});
