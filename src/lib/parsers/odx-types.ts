/**
 * ODX/PDX Diagnostic Description File Types (ISO 22901-1)
 *
 * Types for ODX XML-based diagnostic description files used to provide
 * symbolic names for DIDs, DTCs, and routines in UDS diagnostics.
 *
 * PDX files are ZIP containers wrapping one or more ODX XML files.
 *
 * Validates: Requirements 16.7
 */

// ---------------------------------------------------------------------------
// ODX Database — top-level parsed result
// ---------------------------------------------------------------------------

export interface ODXDatabase {
  /** DID number → data identifier info */
  readonly dids: Map<number, ODXDataIdentifier>;
  /** DTC code → trouble code info */
  readonly dtcs: Map<number, ODXDiagnosticTroubleCode>;
  /** Routine ID → routine info */
  readonly routines: Map<number, ODXRoutine>;
  /** All diagnostic services found */
  readonly services: ODXDiagService[];
}

// ---------------------------------------------------------------------------
// Data Identifier (DID)
// ---------------------------------------------------------------------------

export interface ODXDataIdentifier {
  readonly id: number;
  readonly name: string;
  readonly description: string;
  readonly structure?: ODXStructure;
}

// ---------------------------------------------------------------------------
// Diagnostic Trouble Code (DTC)
// ---------------------------------------------------------------------------

export interface ODXDiagnosticTroubleCode {
  readonly code: number;
  readonly name: string;
  readonly description: string;
  readonly faultMemory?: string;
}

// ---------------------------------------------------------------------------
// Routine
// ---------------------------------------------------------------------------

export interface ODXRoutine {
  readonly id: number;
  readonly name: string;
  readonly description: string;
}

// ---------------------------------------------------------------------------
// Diagnostic Service
// ---------------------------------------------------------------------------

export interface ODXDiagService {
  readonly name: string;
  readonly serviceId: number;
  readonly subFunction?: number;
  readonly description: string;
}

// ---------------------------------------------------------------------------
// Structure (simplified representation of ODX STRUCTURE elements)
// ---------------------------------------------------------------------------

export interface ODXStructure {
  readonly name: string;
  readonly parameters: ODXParameter[];
}

export interface ODXParameter {
  readonly name: string;
  readonly bytePosition: number;
  readonly bitLength: number;
  readonly description: string;
}

// ---------------------------------------------------------------------------
// Parse Error
// ---------------------------------------------------------------------------

export interface ODXParseError {
  readonly message: string;
  readonly line?: number;
  readonly element?: string;
}

// ---------------------------------------------------------------------------
// Parse Result
// ---------------------------------------------------------------------------

export interface ODXParseResult {
  readonly database: ODXDatabase;
  readonly errors: ODXParseError[];
}
