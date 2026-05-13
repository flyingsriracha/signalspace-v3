/**
 * Cloud Recordings Store Tests
 *
 * Tests for the Zustand store managing Azure-stored recordings state.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useRecordingsStore } from '@/stores/recordings';
import type { RecordingMetadata, StorageQuota, UploadProgress } from '@/lib/azure/types';

const SAMPLE_RECORDING: RecordingMetadata = {
  id: 'rec-1',
  filename: 'test_recording.mf4',
  date: '2025-01-15T10:30:00Z',
  duration: 120,
  size: 1024 * 1024 * 5,
  busTypes: ['can', 'canfd'],
  checksum: 'abc123',
};

const SAMPLE_QUOTA: StorageQuota = {
  usedBytes: 1024 * 1024 * 50,
  limitBytes: 1024 * 1024 * 1024,
  remainingBytes: 1024 * 1024 * (1024 - 50),
};

describe('useRecordingsStore', () => {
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

  it('starts with default state', () => {
    const state = useRecordingsStore.getState();
    expect(state.recordings).toEqual([]);
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
    expect(state.uploadProgress).toBeNull();
    expect(state.isUploading).toBe(false);
    expect(state.quota).toBeNull();
  });

  it('setRecordings updates recordings list', () => {
    useRecordingsStore.getState().setRecordings([SAMPLE_RECORDING]);
    expect(useRecordingsStore.getState().recordings).toEqual([SAMPLE_RECORDING]);
  });

  it('setLoading updates isLoading', () => {
    useRecordingsStore.getState().setLoading(true);
    expect(useRecordingsStore.getState().isLoading).toBe(true);
  });

  it('setError and clearError manage error state', () => {
    useRecordingsStore.getState().setError('Something went wrong');
    expect(useRecordingsStore.getState().error).toBe('Something went wrong');

    useRecordingsStore.getState().clearError();
    expect(useRecordingsStore.getState().error).toBeNull();
  });

  it('setUploadProgress updates progress', () => {
    const progress: UploadProgress = {
      blockIndex: 1,
      totalBlocks: 4,
      bytesUploaded: 4 * 1024 * 1024,
      totalBytes: 16 * 1024 * 1024,
    };
    useRecordingsStore.getState().setUploadProgress(progress);
    expect(useRecordingsStore.getState().uploadProgress).toEqual(progress);
  });

  it('setIsUploading updates uploading state', () => {
    useRecordingsStore.getState().setIsUploading(true);
    expect(useRecordingsStore.getState().isUploading).toBe(true);
  });

  it('setQuota updates quota', () => {
    useRecordingsStore.getState().setQuota(SAMPLE_QUOTA);
    expect(useRecordingsStore.getState().quota).toEqual(SAMPLE_QUOTA);
  });
});
