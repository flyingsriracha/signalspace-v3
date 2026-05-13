/**
 * Parser Worker Tests — Task 44.6
 *
 * Tests for:
 * - Discriminated union type correctness (command and event types)
 * - calculateProgress() helper logic
 * - Direct parsing logic invoked by the worker handlers
 *
 * Since Web Workers can't be instantiated directly in vitest/jsdom,
 * we test the shared types, progress helper, and parsing functions
 * that the worker delegates to.
 *
 * Requirements: 28.7
 */

import { describe, it, expect } from 'vitest';
import {
  calculateProgress,
  type ParserWorkerCommand,
  type ParserWorkerEvent,
  type ParseBLFCommand,
  type ParseASCCommand,
  type ParserProgressEvent,
  type ParserCompleteEvent,
  type ParserErrorEvent,
} from './parser-worker-types';
import { parseBLF, serializeBLF } from '@/lib/parsers/blf';
import { parseASC } from '@/lib/parsers/asc';
import { convertBLFToFrames, convertASCToFrames } from '@/lib/parsers/import-pipeline';

// ---------------------------------------------------------------------------
// Type discrimination tests
// ---------------------------------------------------------------------------

describe('ParserWorkerCommand discriminated union', () => {
  it('discriminates parse-blf command', () => {
    const cmd: ParserWorkerCommand = {
      type: 'parse-blf',
      buffer: new ArrayBuffer(8),
    };
    expect(cmd.type).toBe('parse-blf');
    if (cmd.type === 'parse-blf') {
      expect(cmd.buffer).toBeInstanceOf(ArrayBuffer);
    }
  });

  it('discriminates parse-asc command', () => {
    const cmd: ParserWorkerCommand = {
      type: 'parse-asc',
      text: 'date Mon Jan 01 00:00:00 2024\nbase hex timestamps absolute',
    };
    expect(cmd.type).toBe('parse-asc');
    if (cmd.type === 'parse-asc') {
      expect(typeof cmd.text).toBe('string');
    }
  });

  it('parse-blf has buffer property, not text', () => {
    const cmd: ParseBLFCommand = {
      type: 'parse-blf',
      buffer: new ArrayBuffer(16),
    };
    expect('buffer' in cmd).toBe(true);
    expect('text' in cmd).toBe(false);
  });

  it('parse-asc has text property, not buffer', () => {
    const cmd: ParseASCCommand = {
      type: 'parse-asc',
      text: 'test',
    };
    expect('text' in cmd).toBe(true);
    expect('buffer' in cmd).toBe(false);
  });
});

describe('ParserWorkerEvent discriminated union', () => {
  it('discriminates progress event', () => {
    const evt: ParserWorkerEvent = {
      type: 'progress',
      percent: 42,
      estimatedTimeRemaining: 3.5,
    };
    expect(evt.type).toBe('progress');
    if (evt.type === 'progress') {
      expect(evt.percent).toBe(42);
      expect(evt.estimatedTimeRemaining).toBe(3.5);
    }
  });

  it('discriminates complete event', () => {
    const evt: ParserWorkerEvent = {
      type: 'complete',
      frames: [],
    };
    expect(evt.type).toBe('complete');
    if (evt.type === 'complete') {
      expect(Array.isArray(evt.frames)).toBe(true);
    }
  });

  it('discriminates error event', () => {
    const evt: ParserWorkerEvent = {
      type: 'error',
      message: 'Parse failed',
    };
    expect(evt.type).toBe('error');
    if (evt.type === 'error') {
      expect(evt.message).toBe('Parse failed');
    }
  });

  it('progress event has numeric percent and estimatedTimeRemaining', () => {
    const evt: ParserProgressEvent = {
      type: 'progress',
      percent: 0,
      estimatedTimeRemaining: 0,
    };
    expect(typeof evt.percent).toBe('number');
    expect(typeof evt.estimatedTimeRemaining).toBe('number');
  });

  it('complete event has frames array', () => {
    const evt: ParserCompleteEvent = {
      type: 'complete',
      frames: [],
    };
    expect(Array.isArray(evt.frames)).toBe(true);
  });

  it('error event has message string', () => {
    const evt: ParserErrorEvent = {
      type: 'error',
      message: 'something went wrong',
    };
    expect(typeof evt.message).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// calculateProgress tests
// ---------------------------------------------------------------------------

describe('calculateProgress', () => {
  it('returns 100% when totalBytes is 0', () => {
    const result = calculateProgress(0, 0, 1000);
    expect(result.percent).toBe(100);
    expect(result.estimatedTimeRemaining).toBe(0);
  });

  it('returns 0% at start', () => {
    const result = calculateProgress(0, 1000, 0);
    expect(result.percent).toBe(0);
    expect(result.estimatedTimeRemaining).toBe(0);
  });

  it('returns 50% when half processed', () => {
    const result = calculateProgress(500, 1000, 2000);
    expect(result.percent).toBe(50);
    // 2000ms for 50% → 4000ms total → 2000ms remaining → 2s
    expect(result.estimatedTimeRemaining).toBeCloseTo(2, 1);
  });

  it('returns 100% when fully processed', () => {
    const result = calculateProgress(1000, 1000, 5000);
    expect(result.percent).toBe(100);
    expect(result.estimatedTimeRemaining).toBe(0);
  });

  it('clamps percent to 100 when bytesProcessed exceeds totalBytes', () => {
    const result = calculateProgress(2000, 1000, 3000);
    expect(result.percent).toBe(100);
  });

  it('estimates time remaining proportionally', () => {
    // 25% done in 1 second → 3 seconds remaining
    const result = calculateProgress(250, 1000, 1000);
    expect(result.percent).toBe(25);
    expect(result.estimatedTimeRemaining).toBeCloseTo(3, 1);
  });

  it('returns non-negative estimatedTimeRemaining', () => {
    const result = calculateProgress(999, 1000, 10000);
    expect(result.estimatedTimeRemaining).toBeGreaterThanOrEqual(0);
  });

  it('handles negative totalBytes as 100%', () => {
    const result = calculateProgress(0, -1, 1000);
    expect(result.percent).toBe(100);
    expect(result.estimatedTimeRemaining).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Parsing logic tests (functions the worker delegates to)
// ---------------------------------------------------------------------------

describe('Worker parsing logic: BLF → frames', () => {
  it('parses a minimal BLF file and converts to frames', () => {
    // Create a minimal BLF with one CAN message via serializeBLF
    const minimalBLF = serializeBLF({
      header: {
        signature: 'BLF0',
        headerSize: 144,
        apiVersion: '1.0.0',
        platform: 0,
        creationFlags: 0,
        measurementStartTime: new Date(2024, 0, 1),
        lastObjectTimestamp: new Date(2024, 0, 1),
        objectCount: 1,
      },
      objects: [
        {
          type: 'CAN_MESSAGE',
          timestamp: 1000000, // 1ms in nanoseconds
          channel: 1,
          dlc: 8,
          flags: 0,
          id: 0x123,
          data: new Uint8Array([0xDE, 0xAD, 0xBE, 0xEF, 0x01, 0x02, 0x03, 0x04]),
        },
      ],
    });

    const blfFile = parseBLF(minimalBLF);
    const frames = convertBLFToFrames(blfFile);

    expect(frames).toHaveLength(1);
    expect(frames[0].type).toBe('can');
    expect(frames[0].id).toBe(0x123);
    expect(frames[0].channel).toBe(1);
    expect(frames[0].sequenceNumber).toBe(0);
  });
});

describe('Worker parsing logic: ASC → frames', () => {
  it('parses a minimal ASC file and converts to frames', () => {
    const ascText = [
      'date Mon Jan 01 00:00:00 2024',
      'base hex timestamps absolute',
      '   0.001000 1  123             Rx   d 8 DE AD BE EF 01 02 03 04',
    ].join('\n');

    const ascFile = parseASC(ascText);
    const frames = convertASCToFrames(ascFile);

    expect(frames).toHaveLength(1);
    expect(frames[0].type).toBe('can');
    expect(frames[0].id).toBe(0x123);
    expect(frames[0].channel).toBe(1);
    expect(frames[0].direction).toBe('rx');
    expect(frames[0].sequenceNumber).toBe(0);
  });

  it('handles CAN FD entries', () => {
    const ascText = [
      'base hex timestamps absolute',
      '   0.002000 CANFD   1  456             Rx   1 0 0 d 12 01 02 03 04 05 06 07 08 09 0A 0B 0C',
    ].join('\n');

    const ascFile = parseASC(ascText);
    const frames = convertASCToFrames(ascFile);

    expect(frames).toHaveLength(1);
    expect(frames[0].type).toBe('canfd');
    if (frames[0].type === 'canfd') {
      expect(frames[0].brs).toBe(true);
    }
  });
});
