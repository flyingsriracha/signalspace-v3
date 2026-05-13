/**
 * useImportLog — Hook for importing BLF/ASC log files
 *
 * Handles file reading, parser delegation (direct for <10 MB,
 * Web Worker for ≥10 MB), progress tracking, and wiring imported
 * frames into the Zustand hardware store so they flow through
 * Message Window, Signal Watch, Visualization, and Filter engines
 * — identical to MDF4 replay behavior.
 *
 * Requirements: 28.3, 28.7
 */

import { useState, useCallback, useRef } from 'react';
import { useHardwareStore } from '@/stores/hardware';
import { parseBLF } from '@/lib/parsers/blf';
import { parseASC } from '@/lib/parsers/asc';
import { convertBLFToFrames, convertASCToFrames } from '@/lib/parsers/import-pipeline';
import type { TimestampedFrame } from '@/types/frames';
import type { ParserWorkerEvent } from '@/workers/parser-worker-types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Files ≥10 MB are parsed in a Web Worker to avoid blocking the UI. */
const LARGE_FILE_THRESHOLD = 10 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ImportStatus = 'idle' | 'reading' | 'parsing' | 'complete' | 'error';

export interface ImportProgress {
  percent: number;
  estimatedTimeRemaining: number;
}

export interface ImportState {
  status: ImportStatus;
  progress: ImportProgress | null;
  filename: string | null;
  frameCount: number;
  error: string | null;
}

export interface UseImportLogReturn extends ImportState {
  importFile: (file: File) => Promise<void>;
  reset: () => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getFileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot).toLowerCase() : '';
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useImportLog(): UseImportLogReturn {
  const [status, setStatus] = useState<ImportStatus>('idle');
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [filename, setFilename] = useState<string | null>(null);
  const [frameCount, setFrameCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);

  const addFrame = useHardwareStore((s) => s.addFrame);

  const feedFrames = useCallback(
    (frames: TimestampedFrame[]) => {
      for (const frame of frames) {
        addFrame(frame);
      }
      setFrameCount(frames.length);
    },
    [addFrame],
  );

  const reset = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setStatus('idle');
    setProgress(null);
    setFilename(null);
    setFrameCount(0);
    setError(null);
  }, []);

  const parseSmallBLF = useCallback(
    (buffer: ArrayBuffer) => {
      const blfFile = parseBLF(buffer);
      const frames = convertBLFToFrames(blfFile);
      feedFrames(frames);
      setStatus('complete');
    },
    [feedFrames],
  );

  const parseSmallASC = useCallback(
    (text: string) => {
      const ascFile = parseASC(text);
      const frames = convertASCToFrames(ascFile);
      feedFrames(frames);
      setStatus('complete');
    },
    [feedFrames],
  );

  const parseLargeFile = useCallback(
    (file: File, ext: string): Promise<void> => {
      return new Promise((resolve, reject) => {
        const worker = new Worker(
          new URL('../workers/parser-worker.ts', import.meta.url),
          { type: 'module' },
        );
        workerRef.current = worker;

        worker.onmessage = (event: MessageEvent<ParserWorkerEvent>) => {
          const msg = event.data;
          switch (msg.type) {
            case 'progress':
              setProgress({
                percent: msg.percent,
                estimatedTimeRemaining: msg.estimatedTimeRemaining,
              });
              break;
            case 'complete':
              feedFrames(msg.frames);
              setStatus('complete');
              setProgress(null);
              worker.terminate();
              workerRef.current = null;
              resolve();
              break;
            case 'error':
              setError(msg.message);
              setStatus('error');
              setProgress(null);
              worker.terminate();
              workerRef.current = null;
              reject(new Error(msg.message));
              break;
          }
        };

        worker.onerror = (ev) => {
          const message = ev.message || 'Worker error';
          setError(message);
          setStatus('error');
          setProgress(null);
          worker.terminate();
          workerRef.current = null;
          reject(new Error(message));
        };

        // Read file and send to worker
        const reader = new FileReader();
        reader.onload = () => {
          setStatus('parsing');
          if (ext === '.blf') {
            const buffer = reader.result as ArrayBuffer;
            worker.postMessage({ type: 'parse-blf', buffer }, [buffer]);
          } else {
            const text = reader.result as string;
            worker.postMessage({ type: 'parse-asc', text });
          }
        };
        reader.onerror = () => {
          const message = 'Failed to read file';
          setError(message);
          setStatus('error');
          reject(new Error(message));
        };

        if (ext === '.blf') {
          reader.readAsArrayBuffer(file);
        } else {
          reader.readAsText(file);
        }
      });
    },
    [feedFrames],
  );

  const importFile = useCallback(
    async (file: File) => {
      reset();
      setFilename(file.name);
      setStatus('reading');

      const ext = getFileExtension(file.name);
      if (ext !== '.blf' && ext !== '.asc') {
        setError('Unsupported file format. Please select a .blf or .asc file.');
        setStatus('error');
        return;
      }

      try {
        if (file.size >= LARGE_FILE_THRESHOLD) {
          await parseLargeFile(file, ext);
        } else {
          setStatus('parsing');
          if (ext === '.blf') {
            const buffer = await file.arrayBuffer();
            parseSmallBLF(buffer);
          } else {
            const text = await file.text();
            parseSmallASC(text);
          }
        }
      } catch (err) {
        // Error already set in parseLargeFile or above
        if (error === null) {
          const message = err instanceof Error ? err.message : 'Import failed';
          setError(message);
          setStatus('error');
        }
      }
    },
    [reset, parseLargeFile, parseSmallBLF, parseSmallASC, error],
  );

  return {
    status,
    progress,
    filename,
    frameCount,
    error,
    importFile,
    reset,
  };
}
