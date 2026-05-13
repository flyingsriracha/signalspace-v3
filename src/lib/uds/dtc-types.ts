/**
 * DTC (Diagnostic Trouble Code) Types — ISO 14229
 *
 * Types for DTC entries, status mask bit flags, and DTC list configuration.
 *
 * Validates: Requirements 16.3, 16.4, 16.5
 */

// ---------------------------------------------------------------------------
// DTC Status Mask — ISO 14229 status byte bit flags
// ---------------------------------------------------------------------------

export const DTCStatusMask = {
  testFailed: 0x01,
  testFailedThisOperationCycle: 0x02,
  pendingDTC: 0x04,
  confirmedDTC: 0x08,
  testNotCompletedSinceLastClear: 0x10,
  testFailedSinceLastClear: 0x20,
  testNotCompletedThisOperationCycle: 0x40,
  warningIndicatorRequested: 0x80,
} as const;

export type DTCStatusMaskValue = (typeof DTCStatusMask)[keyof typeof DTCStatusMask];

// ---------------------------------------------------------------------------
// DTC Entry
// ---------------------------------------------------------------------------

export interface DTCEntry {
  readonly dtcCode: number;
  readonly statusByte: number;
  readonly statusMask: DTCStatusMaskValue;
  readonly snapshotData?: Uint8Array;
  readonly extendedData?: Uint8Array;
}

// ---------------------------------------------------------------------------
// DTC List Configuration
// ---------------------------------------------------------------------------

export interface DTCListConfig {
  readonly autoRefreshIntervalMs: number;
  readonly statusMaskFilter: number;
  readonly testerPresentIntervalMs: number;
}

// ---------------------------------------------------------------------------
// DTC Status Flag Info (for UI display)
// ---------------------------------------------------------------------------

export interface DTCStatusFlag {
  readonly name: string;
  readonly shortName: string;
  readonly mask: number;
  readonly active: boolean;
}

/**
 * Decode a status byte into individual flag objects for display.
 */
export function decodeDTCStatusByte(statusByte: number): DTCStatusFlag[] {
  return [
    {
      name: 'Test Failed',
      shortName: 'TF',
      mask: DTCStatusMask.testFailed,
      active: (statusByte & DTCStatusMask.testFailed) !== 0,
    },
    {
      name: 'Test Failed This Cycle',
      shortName: 'TFTOC',
      mask: DTCStatusMask.testFailedThisOperationCycle,
      active: (statusByte & DTCStatusMask.testFailedThisOperationCycle) !== 0,
    },
    {
      name: 'Pending DTC',
      shortName: 'PD',
      mask: DTCStatusMask.pendingDTC,
      active: (statusByte & DTCStatusMask.pendingDTC) !== 0,
    },
    {
      name: 'Confirmed DTC',
      shortName: 'CD',
      mask: DTCStatusMask.confirmedDTC,
      active: (statusByte & DTCStatusMask.confirmedDTC) !== 0,
    },
    {
      name: 'Not Completed Since Clear',
      shortName: 'TNCSLC',
      mask: DTCStatusMask.testNotCompletedSinceLastClear,
      active: (statusByte & DTCStatusMask.testNotCompletedSinceLastClear) !== 0,
    },
    {
      name: 'Failed Since Clear',
      shortName: 'TFSLC',
      mask: DTCStatusMask.testFailedSinceLastClear,
      active: (statusByte & DTCStatusMask.testFailedSinceLastClear) !== 0,
    },
    {
      name: 'Not Completed This Cycle',
      shortName: 'TNCTOC',
      mask: DTCStatusMask.testNotCompletedThisOperationCycle,
      active: (statusByte & DTCStatusMask.testNotCompletedThisOperationCycle) !== 0,
    },
    {
      name: 'Warning Indicator',
      shortName: 'WIR',
      mask: DTCStatusMask.warningIndicatorRequested,
      active: (statusByte & DTCStatusMask.warningIndicatorRequested) !== 0,
    },
  ];
}

/**
 * Format a DTC code as a hex string (e.g., 0x00A1B2 → "00A1B2").
 */
export function formatDTCCode(dtcCode: number): string {
  return dtcCode.toString(16).toUpperCase().padStart(6, '0');
}
