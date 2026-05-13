/**
 * UDS (ISO 14229) Diagnostic Services — Type Definitions
 *
 * Discriminated union types for UDS request/response encoding/decoding.
 * Uses the ISO-TP transport layer for CAN communication.
 *
 * Validates: Requirements 16.1, 16.2, 16.5
 */

// ---------------------------------------------------------------------------
// UDS Service IDs (ISO 14229)
// ---------------------------------------------------------------------------

export const UDSServiceId = {
  DiagnosticSessionControl: 0x10,
  ECUReset: 0x11,
  ClearDiagnosticInformation: 0x14,
  ReadDTCInformation: 0x19,
  ReadDataByIdentifier: 0x22,
  ReadMemoryByAddress: 0x23,
  SecurityAccess: 0x27,
  CommunicationControl: 0x28,
  WriteDataByIdentifier: 0x2e,
  InputOutputControlByIdentifier: 0x2f,
  RoutineControl: 0x31,
  RequestDownload: 0x34,
  TransferData: 0x36,
  RequestTransferExit: 0x37,
  WriteMemoryByAddress: 0x3d,
  TesterPresent: 0x3e,
  ControlDTCSetting: 0x85,
} as const;

export type UDSServiceIdValue = (typeof UDSServiceId)[keyof typeof UDSServiceId];

/** Positive response SID = request SID + 0x40 */
export const POSITIVE_RESPONSE_OFFSET = 0x40;

/** Negative response service ID */
export const NEGATIVE_RESPONSE_SID = 0x7f;

// ---------------------------------------------------------------------------
// Session Types
// ---------------------------------------------------------------------------

export const UDSSessionType = {
  Default: 0x01,
  Programming: 0x02,
  Extended: 0x03,
} as const;

export type UDSSessionTypeValue = (typeof UDSSessionType)[keyof typeof UDSSessionType];

// ---------------------------------------------------------------------------
// ECU Reset Types
// ---------------------------------------------------------------------------

export const ECUResetType = {
  HardReset: 0x01,
  KeyOffOnReset: 0x02,
  SoftReset: 0x03,
} as const;

export type ECUResetTypeValue = (typeof ECUResetType)[keyof typeof ECUResetType];


// ---------------------------------------------------------------------------
// Negative Response Codes (NRC) — ISO 14229
// ---------------------------------------------------------------------------

export const NegativeResponseCode = {
  GeneralReject: 0x10,
  ServiceNotSupported: 0x11,
  SubFunctionNotSupported: 0x12,
  IncorrectMessageLengthOrInvalidFormat: 0x13,
  ResponseTooLong: 0x14,
  BusyRepeatRequest: 0x21,
  ConditionsNotCorrect: 0x22,
  RequestSequenceError: 0x24,
  NoResponseFromSubnetComponent: 0x25,
  FailurePreventsExecutionOfRequestedAction: 0x26,
  RequestOutOfRange: 0x31,
  SecurityAccessDenied: 0x33,
  AuthenticationRequired: 0x34,
  InvalidKey: 0x35,
  ExceededNumberOfAttempts: 0x36,
  RequiredTimeDelayNotExpired: 0x37,
  SecureDataTransmissionRequired: 0x38,
  SecureDataTransmissionNotAllowed: 0x39,
  SecureDataVerificationFailed: 0x3a,
  UploadDownloadNotAccepted: 0x70,
  TransferDataSuspended: 0x71,
  GeneralProgrammingFailure: 0x72,
  WrongBlockSequenceCounter: 0x73,
  RequestCorrectlyReceivedResponsePending: 0x78,
  SubFunctionNotSupportedInActiveSession: 0x7e,
  ServiceNotSupportedInActiveSession: 0x7f,
} as const;

export type NegativeResponseCodeValue =
  (typeof NegativeResponseCode)[keyof typeof NegativeResponseCode];

// ---------------------------------------------------------------------------
// UDS Request Types (discriminated union on `service`)
// ---------------------------------------------------------------------------

export type UDSRequest =
  | UDSDiagnosticSessionControlRequest
  | UDSECUResetRequest
  | UDSSecurityAccessRequest
  | UDSTesterPresentRequest
  | UDSReadDataByIdentifierRequest
  | UDSWriteDataByIdentifierRequest
  | UDSReadDTCInformationRequest
  | UDSClearDTCRequest
  | UDSRoutineControlRequest
  | UDSCommunicationControlRequest
  | UDSControlDTCSettingRequest
  | UDSReadMemoryByAddressRequest
  | UDSWriteMemoryByAddressRequest
  | UDSInputOutputControlRequest
  | UDSRequestDownloadRequest
  | UDSTransferDataRequest
  | UDSRequestTransferExitRequest;

export interface UDSDiagnosticSessionControlRequest {
  readonly service: 'DiagnosticSessionControl';
  readonly sessionType: number;
}

export interface UDSECUResetRequest {
  readonly service: 'ECUReset';
  readonly resetType: number;
}

export interface UDSSecurityAccessRequest {
  readonly service: 'SecurityAccess';
  readonly subFunction: number;
  readonly data?: Uint8Array;
}

export interface UDSTesterPresentRequest {
  readonly service: 'TesterPresent';
  readonly subFunction: number;
}

export interface UDSReadDataByIdentifierRequest {
  readonly service: 'ReadDataByIdentifier';
  readonly did: number;
}

export interface UDSWriteDataByIdentifierRequest {
  readonly service: 'WriteDataByIdentifier';
  readonly did: number;
  readonly data: Uint8Array;
}

export interface UDSReadDTCInformationRequest {
  readonly service: 'ReadDTCInformation';
  readonly subFunction: number;
  readonly data?: Uint8Array;
}

export interface UDSClearDTCRequest {
  readonly service: 'ClearDTC';
  readonly groupOfDTC: number;
}

// ---------------------------------------------------------------------------
// New UDS Service Request Types (Task 8)
// ---------------------------------------------------------------------------

export interface UDSRoutineControlRequest {
  readonly service: 'RoutineControl';
  readonly subFunction: 0x01 | 0x02 | 0x03; // startRoutine / stopRoutine / requestRoutineResults
  readonly routineIdentifier: number; // 16-bit
  readonly routineOptionRecord?: Uint8Array;
}

export interface UDSCommunicationControlRequest {
  readonly service: 'CommunicationControl';
  readonly subFunction: 0x00 | 0x01 | 0x02 | 0x03; // enableRxAndTx / enableRxAndDisableTx / disableRxAndEnableTx / disableRxAndTx
  readonly communicationType: number;
}

export interface UDSControlDTCSettingRequest {
  readonly service: 'ControlDTCSetting';
  readonly subFunction: 0x01 | 0x02; // on / off
  readonly dtcSettingControlOptionRecord?: Uint8Array;
}

export interface UDSReadMemoryByAddressRequest {
  readonly service: 'ReadMemoryByAddress';
  readonly addressAndLengthFormatIdentifier: number;
  readonly memoryAddress: number;
  readonly memorySize: number;
}

export interface UDSWriteMemoryByAddressRequest {
  readonly service: 'WriteMemoryByAddress';
  readonly addressAndLengthFormatIdentifier: number;
  readonly memoryAddress: number;
  readonly memorySize: number;
  readonly dataRecord: Uint8Array;
}

export interface UDSInputOutputControlRequest {
  readonly service: 'InputOutputControlByIdentifier';
  readonly did: number;
  readonly controlParameter: 0x00 | 0x01 | 0x02 | 0x03; // returnControlToECU / resetToDefault / freezeCurrentState / shortTermAdjustment
  readonly controlOptionRecord?: Uint8Array;
}

export interface UDSRequestDownloadRequest {
  readonly service: 'RequestDownload';
  readonly dataFormatIdentifier: number;
  readonly addressAndLengthFormatIdentifier: number;
  readonly memoryAddress: number;
  readonly memorySize: number;
}

export interface UDSTransferDataRequest {
  readonly service: 'TransferData';
  readonly blockSequenceCounter: number;
  readonly transferRequestParameterRecord: Uint8Array;
}

export interface UDSRequestTransferExitRequest {
  readonly service: 'RequestTransferExit';
  readonly transferRequestParameterRecord?: Uint8Array;
}

// ---------------------------------------------------------------------------
// UDS Response Types (discriminated union: positive vs negative)
// ---------------------------------------------------------------------------

export type UDSResponse = UDSPositiveResponse | UDSNegativeResponse;

export interface UDSPositiveResponse {
  readonly type: 'positive';
  readonly serviceId: number;
  readonly data: Uint8Array;
}

export interface UDSNegativeResponse {
  readonly type: 'negative';
  readonly rejectedServiceId: number;
  readonly nrc: number;
}

// ---------------------------------------------------------------------------
// Session State
// ---------------------------------------------------------------------------

export interface UDSSession {
  readonly currentSessionType: UDSSessionTypeValue;
  readonly securityLevel: number;
}

// ---------------------------------------------------------------------------
// Transport abstraction
// ---------------------------------------------------------------------------

/** Callback-based transport: send raw bytes, receive raw bytes */
export interface UDSTransport {
  send(data: Uint8Array): Promise<void>;
  receive(timeoutMs: number): Promise<Uint8Array>;
}
