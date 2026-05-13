import { describe, it, expect } from 'vitest';
import {
  dlcToLength,
  lengthToDlc,
  validateCANId,
} from './frames';
import type {
  CANFrame,
  CANFDFrame,
  LINFrame,
  EthernetFrame,
  Frame,
  TimestampedFrame,
  BusError,
  TxResult,
} from './frames';

// ---------------------------------------------------------------------------
// dlcToLength — ISO 11898-1:2015
// ---------------------------------------------------------------------------

describe('dlcToLength', () => {
  it('maps DLC 0–8 to identity', () => {
    for (let dlc = 0; dlc <= 8; dlc++) {
      expect(dlcToLength(dlc)).toBe(dlc);
    }
  });

  it('maps DLC 9–15 per ISO spec', () => {
    const expected: Record<number, number> = {
      9: 12, 10: 16, 11: 20, 12: 24, 13: 32, 14: 48, 15: 64,
    };
    for (const [dlc, len] of Object.entries(expected)) {
      expect(dlcToLength(Number(dlc))).toBe(len);
    }
  });

  it('throws RangeError for DLC < 0', () => {
    expect(() => dlcToLength(-1)).toThrow(RangeError);
  });

  it('throws RangeError for DLC > 15', () => {
    expect(() => dlcToLength(16)).toThrow(RangeError);
  });

  it('throws RangeError for non-integer DLC', () => {
    expect(() => dlcToLength(2.5)).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------
// lengthToDlc — reverse mapping
// ---------------------------------------------------------------------------

describe('lengthToDlc', () => {
  it('maps lengths 0–8 to identity DLC', () => {
    for (let len = 0; len <= 8; len++) {
      expect(lengthToDlc(len)).toBe(len);
    }
  });

  it('maps lengths above 8 to the smallest accommodating DLC', () => {
    expect(lengthToDlc(9)).toBe(9);   // 9→12 bytes = DLC 9
    expect(lengthToDlc(12)).toBe(9);
    expect(lengthToDlc(13)).toBe(10);  // 13→16 bytes = DLC 10
    expect(lengthToDlc(16)).toBe(10);
    expect(lengthToDlc(20)).toBe(11);  // DLC 11 = 20 bytes
    expect(lengthToDlc(24)).toBe(12);  // DLC 12 = 24 bytes
    expect(lengthToDlc(32)).toBe(13);  // DLC 13 = 32 bytes
    expect(lengthToDlc(48)).toBe(14);  // DLC 14 = 48 bytes
    expect(lengthToDlc(64)).toBe(15);  // DLC 15 = 64 bytes
  });

  it('throws RangeError for negative length', () => {
    expect(() => lengthToDlc(-1)).toThrow(RangeError);
  });

  it('throws RangeError for length > 64', () => {
    expect(() => lengthToDlc(65)).toThrow(RangeError);
  });

  it('throws RangeError for non-integer length', () => {
    expect(() => lengthToDlc(3.7)).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------
// validateCANId
// ---------------------------------------------------------------------------

describe('validateCANId', () => {
  it('accepts standard IDs 0x000–0x7FF', () => {
    expect(validateCANId(0x000, false)).toBe(true);
    expect(validateCANId(0x7FF, false)).toBe(true);
    expect(validateCANId(0x123, false)).toBe(true);
  });

  it('rejects standard IDs above 0x7FF', () => {
    expect(validateCANId(0x800, false)).toBe(false);
    expect(validateCANId(0x1FFFFFFF, false)).toBe(false);
  });

  it('accepts extended IDs 0x00000000–0x1FFFFFFF', () => {
    expect(validateCANId(0x000, true)).toBe(true);
    expect(validateCANId(0x1FFFFFFF, true)).toBe(true);
    expect(validateCANId(0x7FF, true)).toBe(true);
    expect(validateCANId(0x800, true)).toBe(true);
  });

  it('rejects extended IDs above 0x1FFFFFFF', () => {
    expect(validateCANId(0x20000000, true)).toBe(false);
  });

  it('rejects negative IDs', () => {
    expect(validateCANId(-1, false)).toBe(false);
    expect(validateCANId(-1, true)).toBe(false);
  });

  it('rejects non-integer IDs', () => {
    expect(validateCANId(1.5, false)).toBe(false);
    expect(validateCANId(NaN, true)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Type structure smoke tests (compile-time + runtime shape checks)
// ---------------------------------------------------------------------------

describe('Frame discriminated union', () => {
  const base = { timestamp: 1000, channel: 0, direction: 'rx' as const };

  it('CANFrame has type "can"', () => {
    const f: CANFrame = { ...base, type: 'can', id: 0x123, extended: false, data: new Uint8Array(8), dlc: 8 };
    expect(f.type).toBe('can');
  });

  it('CANFDFrame has type "canfd" with brs and esi', () => {
    const f: CANFDFrame = { ...base, type: 'canfd', id: 0x456, extended: true, data: new Uint8Array(64), dlc: 15, brs: true, esi: false };
    expect(f.type).toBe('canfd');
    expect(f.brs).toBe(true);
  });

  it('LINFrame has type "lin" with checksumType', () => {
    const f: LINFrame = { ...base, type: 'lin', id: 0x3C, data: new Uint8Array(4), checksum: 0xAB, checksumType: 'enhanced' };
    expect(f.type).toBe('lin');
    expect(f.checksumType).toBe('enhanced');
  });

  it('EthernetFrame has type "ethernet" with etherType', () => {
    const f: EthernetFrame = { ...base, type: 'ethernet', data: new Uint8Array(100), etherType: 0x0800 };
    expect(f.type).toBe('ethernet');
  });

  it('Frame union narrows correctly via switch', () => {
    const frame: Frame = { ...base, type: 'can', id: 0x7FF, extended: false, data: new Uint8Array(0), dlc: 0 };
    switch (frame.type) {
      case 'can':    expect(frame.extended).toBe(false); break;
      case 'canfd':  expect(frame.brs).toBeDefined(); break;
      case 'lin':    expect(frame.checksumType).toBeDefined(); break;
      case 'ethernet': expect(frame.etherType).toBeDefined(); break;
    }
  });

  it('TimestampedFrame adds sequenceNumber', () => {
    const tf: TimestampedFrame = { ...base, type: 'can', id: 1, extended: false, data: new Uint8Array(1), dlc: 1, sequenceNumber: 42 };
    expect(tf.sequenceNumber).toBe(42);
  });
});

describe('BusError and TxResult types', () => {
  it('BusError has required fields', () => {
    const err: BusError = { type: 'bus_off', channel: 0, timestamp: 500, description: 'Bus off detected' };
    expect(err.type).toBe('bus_off');
  });

  it('TxResult success variant', () => {
    const ok: TxResult = { success: true };
    expect(ok.success).toBe(true);
  });

  it('TxResult failure variant', () => {
    const fail: TxResult = { success: false, error: 'Timeout' };
    expect(fail.success).toBe(false);
    if (!fail.success) expect(fail.error).toBe('Timeout');
  });
});
