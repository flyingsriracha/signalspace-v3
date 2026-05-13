/**
 * USB Worker Integration Tests — Task 21.3
 *
 * Tests device type detection, command routing, and ES58X worker integration logic.
 * WebUSB hardware APIs are mocked since tests run in jsdom.
 */

import { describe, it, expect } from 'vitest';
import {
  detectDeviceProtocol,
  getAllDeviceFilters,
} from './usb-worker';

// ---------------------------------------------------------------------------
// Device Protocol Detection Tests
// ---------------------------------------------------------------------------

describe('detectDeviceProtocol', () => {
  it('should detect gs_usb devices (candleLight)', () => {
    expect(detectDeviceProtocol(0x1d50, 0x606f)).toBe('gs_usb');
  });

  it('should detect gs_usb devices (candlelite)', () => {
    expect(detectDeviceProtocol(0x1209, 0x606f)).toBe('gs_usb');
  });

  it('should detect gs_usb devices (cesCanExtFd)', () => {
    expect(detectDeviceProtocol(0x1cd2, 0x606f)).toBe('gs_usb');
  });

  it('should detect gs_usb devices (abeCanDebuggerFd)', () => {
    expect(detectDeviceProtocol(0x16d0, 0x10b8)).toBe('gs_usb');
  });

  it('should detect ES581.4 as es58x', () => {
    expect(detectDeviceProtocol(0x108c, 0x0159)).toBe('es58x');
  });

  it('should detect ES582.1 as es58x', () => {
    expect(detectDeviceProtocol(0x108c, 0x0168)).toBe('es58x');
  });

  it('should detect ES584.1 as es58x', () => {
    expect(detectDeviceProtocol(0x108c, 0x0169)).toBe('es58x');
  });

  it('should return undefined for unknown devices', () => {
    expect(detectDeviceProtocol(0x0000, 0x0000)).toBeUndefined();
    expect(detectDeviceProtocol(0x108c, 0x0001)).toBeUndefined();
    expect(detectDeviceProtocol(0x1d50, 0x0001)).toBeUndefined();
  });

  it('should not confuse ES58X vendor with gs_usb products', () => {
    // ES58X vendor ID with non-ES58X product → undefined
    expect(detectDeviceProtocol(0x108c, 0x606f)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Combined Device Filters Tests
// ---------------------------------------------------------------------------

describe('getAllDeviceFilters', () => {
  it('should include both gs_usb and ES58X filters', () => {
    const filters = getAllDeviceFilters();
    // gs_usb (4) + ES58X (3) = 7
    expect(filters.length).toBe(7);
  });

  it('should include gs_usb vendor IDs', () => {
    const filters = getAllDeviceFilters();
    const gsUsbFilters = filters.filter(
      (f) => f.vendorId === 0x1d50 || f.vendorId === 0x1209 ||
             f.vendorId === 0x1cd2 || f.vendorId === 0x16d0,
    );
    expect(gsUsbFilters.length).toBe(4);
  });

  it('should include all three ES58X product IDs', () => {
    const filters = getAllDeviceFilters();
    const productIds = filters
      .filter((f) => f.vendorId === 0x108c)
      .map((f) => f.productId);
    expect(productIds).toContain(0x0159); // ES581.4
    expect(productIds).toContain(0x0168); // ES582.1
    expect(productIds).toContain(0x0169); // ES584.1
  });
});
