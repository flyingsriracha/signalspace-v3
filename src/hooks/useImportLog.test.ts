/**
 * useImportLog Hook Tests
 *
 * Validates: file extension validation, small-file direct parsing,
 * frame wiring to hardware store, status transitions, and error handling.
 *
 * Requirements: 28.3, 28.7
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useImportLog } from './useImportLog';
import { useHardwareStore } from '@/stores/hardware';

// ---------------------------------------------------------------------------
// Mock parsers and import pipeline
// ---------------------------------------------------------------------------

vi.mock('@/lib/parsers/blf', () => ({
  parseBLF: vi.fn().mockReturnValue({
    header: {
      signature: 'BLF0',
      statisticsSize: 0,
      apiVersion: '1.0.0',
      platform: 0,
      creationFlags: 0,
      measurementStartTime: new Date(),
      lastObjectTimestamp: 0,
      objectCount: 1,
    },
    objects: [],
  }),
}));

vi.mock('@/lib/parsers/asc', () => ({
  parseASC: vi.fn().mockReturnValue({
    header: { baseTimestamp: 'absolute', base: 'hex' },
    entries: [],
  }),
}));

vi.mock('@/lib/parsers/import-pipeline', () => ({
  convertBLFToFrames: vi.fn().mockReturnValue([
    {
      type: 'can',
      timestamp: 0.001,
      channel: 1,
      direction: 'rx',
      id: 0x100,
      extended: false,
      data: new Uint8Array([0x01, 0x02]),
      dlc: 2,
      sequenceNumber: 0,
    },
  ]),
  convertASCToFrames: vi.fn().mockReturnValue([
    {
      type: 'can',
      timestamp: 0.002,
      channel: 1,
      direction: 'rx',
      id: 0x200,
      extended: false,
      data: new Uint8Array([0x03, 0x04]),
      dlc: 2,
      sequenceNumber: 0,
    },
  ]),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createMockFile(name: string, size: number = 100): File {
  const content = new Uint8Array(size);
  return new File([content], name, { type: 'application/octet-stream' });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useImportLog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useHardwareStore.setState({ frames: [] });
  });

  it('starts in idle state', () => {
    const { result } = renderHook(() => useImportLog());

    expect(result.current.status).toBe('idle');
    expect(result.current.progress).toBeNull();
    expect(result.current.filename).toBeNull();
    expect(result.current.frameCount).toBe(0);
    expect(result.current.error).toBeNull();
  });

  it('rejects unsupported file extensions', async () => {
    const { result } = renderHook(() => useImportLog());
    const file = createMockFile('data.csv');

    await act(async () => {
      await result.current.importFile(file);
    });

    expect(result.current.status).toBe('error');
    expect(result.current.error).toContain('Unsupported file format');
  });

  it('imports a small BLF file and feeds frames to hardware store', async () => {
    const { result } = renderHook(() => useImportLog());
    const file = createMockFile('trace.blf', 500);

    await act(async () => {
      await result.current.importFile(file);
    });

    expect(result.current.status).toBe('complete');
    expect(result.current.frameCount).toBe(1);
    expect(result.current.filename).toBe('trace.blf');
    expect(result.current.error).toBeNull();

    // Verify frames were added to hardware store
    const frames = useHardwareStore.getState().frames;
    expect(frames.length).toBeGreaterThanOrEqual(1);
  });

  it('imports a small ASC file and feeds frames to hardware store', async () => {
    const { result } = renderHook(() => useImportLog());
    const file = createMockFile('trace.asc', 200);

    await act(async () => {
      await result.current.importFile(file);
    });

    expect(result.current.status).toBe('complete');
    expect(result.current.frameCount).toBe(1);
    expect(result.current.filename).toBe('trace.asc');
    expect(result.current.error).toBeNull();
  });

  it('resets state correctly', async () => {
    const { result } = renderHook(() => useImportLog());
    const file = createMockFile('trace.blf', 500);

    await act(async () => {
      await result.current.importFile(file);
    });

    expect(result.current.status).toBe('complete');

    act(() => {
      result.current.reset();
    });

    expect(result.current.status).toBe('idle');
    expect(result.current.filename).toBeNull();
    expect(result.current.frameCount).toBe(0);
    expect(result.current.error).toBeNull();
  });

  it('handles parser errors gracefully', async () => {
    const { parseBLF } = await import('@/lib/parsers/blf');
    (parseBLF as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('Invalid BLF header');
    });

    const { result } = renderHook(() => useImportLog());
    const file = createMockFile('bad.blf', 500);

    await act(async () => {
      await result.current.importFile(file);
    });

    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe('Invalid BLF header');
  });
});
