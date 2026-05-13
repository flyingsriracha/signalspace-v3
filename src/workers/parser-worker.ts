/**
 * Parser Worker — Task 44.6
 *
 * Web Worker for parsing large BLF and ASC log files (>10 MB) off the
 * main thread. Posts progress updates (percent complete, estimated time
 * remaining) so the UI can display an import progress indicator.
 *
 * ParserWorkerCommand: main thread → worker
 * ParserWorkerEvent:   worker → main thread
 *
 * Requirements: 28.7
 */

import type { TimestampedFrame } from '@/types/frames';
import type {
  ParserWorkerCommand,
  ParserWorkerEvent,
} from './parser-worker-types';
import { calculateProgress } from './parser-worker-types';
import { parseBLFAsync } from '@/lib/parsers/blf';
import { parseASC } from '@/lib/parsers/asc';
import { convertBLFToFrames, convertASCToFrames } from '@/lib/parsers/import-pipeline';

// ---------------------------------------------------------------------------
// Helper: post a typed event back to the main thread
// ---------------------------------------------------------------------------

function postEvent(event: ParserWorkerEvent): void {
  self.postMessage(event);
}

// ---------------------------------------------------------------------------
// BLF parsing with progress
// ---------------------------------------------------------------------------

async function handleParseBLF(buffer: ArrayBuffer): Promise<void> {
  const totalBytes = buffer.byteLength;
  const startTime = performance.now();

  // Post initial progress
  postEvent({ type: 'progress', percent: 0, estimatedTimeRemaining: 0 });

  // Phase 1: Parse BLF binary (~70% of work)
  const blfFile = await parseBLFAsync(buffer);

  const parseEndTime = performance.now();
  const parseProgress = calculateProgress(
    Math.round(totalBytes * 0.7),
    totalBytes,
    parseEndTime - startTime,
  );
  postEvent({ type: 'progress', ...parseProgress });

  // Phase 2: Convert to internal frames (~30% of work)
  const frames: TimestampedFrame[] = convertBLFToFrames(blfFile);

  const endTime = performance.now();
  const finalProgress = calculateProgress(totalBytes, totalBytes, endTime - startTime);
  postEvent({ type: 'progress', ...finalProgress });

  postEvent({ type: 'complete', frames });
}

// ---------------------------------------------------------------------------
// ASC parsing with progress
// ---------------------------------------------------------------------------

function handleParseASC(text: string): void {
  const totalBytes = new Blob([text]).size;
  const startTime = performance.now();

  // Post initial progress
  postEvent({ type: 'progress', percent: 0, estimatedTimeRemaining: 0 });

  // Phase 1: Parse ASC text (~70% of work)
  const ascFile = parseASC(text);

  const parseEndTime = performance.now();
  const parseProgress = calculateProgress(
    Math.round(totalBytes * 0.7),
    totalBytes,
    parseEndTime - startTime,
  );
  postEvent({ type: 'progress', ...parseProgress });

  // Phase 2: Convert to internal frames (~30% of work)
  const frames: TimestampedFrame[] = convertASCToFrames(ascFile);

  const endTime = performance.now();
  const finalProgress = calculateProgress(totalBytes, totalBytes, endTime - startTime);
  postEvent({ type: 'progress', ...finalProgress });

  postEvent({ type: 'complete', frames });
}

// ---------------------------------------------------------------------------
// Worker message handler
// ---------------------------------------------------------------------------

self.onmessage = async (event: MessageEvent<ParserWorkerCommand>) => {
  const command = event.data;

  try {
    switch (command.type) {
      case 'parse-blf':
        await handleParseBLF(command.buffer);
        break;
      case 'parse-asc':
        handleParseASC(command.text);
        break;
      default:
        postEvent({
          type: 'error',
          message: `Unknown command type: ${(command as ParserWorkerCommand).type}`,
        });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    postEvent({ type: 'error', message });
  }
};
