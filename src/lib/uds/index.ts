/**
 * UDS (ISO 14229) Diagnostic Services
 *
 * Barrel export for types, encoding/decoding, and the UDSModule client.
 */

export type {
  UDSServiceIdValue,
  UDSSessionTypeValue,
  ECUResetTypeValue,
  NegativeResponseCodeValue,
  UDSRequest,
  UDSDiagnosticSessionControlRequest,
  UDSECUResetRequest,
  UDSSecurityAccessRequest,
  UDSTesterPresentRequest,
  UDSReadDataByIdentifierRequest,
  UDSWriteDataByIdentifierRequest,
  UDSReadDTCInformationRequest,
  UDSClearDTCRequest,
  UDSResponse,
  UDSPositiveResponse,
  UDSNegativeResponse,
  UDSSession,
  UDSTransport,
} from './types';

export {
  UDSServiceId,
  UDSSessionType,
  ECUResetType,
  NegativeResponseCode,
  POSITIVE_RESPONSE_OFFSET,
  NEGATIVE_RESPONSE_SID,
} from './types';

export {
  encodeRequest,
  decodeResponse,
  isResponsePending,
  UDSModule,
} from './module';

export type { NRCInfo } from './nrc';
export {
  NRC_MAP,
  getNRCInfo,
  formatNegativeResponse,
  isResponsePendingNRC,
} from './nrc';

export type {
  DTCEntry,
  DTCListConfig,
  DTCStatusFlag,
  DTCStatusMaskValue,
} from './dtc-types';

export {
  DTCStatusMask,
  decodeDTCStatusByte,
  formatDTCCode,
} from './dtc-types';

// ODX/PDX diagnostic description file support
export type {
  ODXDatabase,
  ODXDataIdentifier,
  ODXDiagnosticTroubleCode,
  ODXRoutine,
  ODXDiagService,
  ODXStructure,
  ODXParameter,
  ODXParseError,
  ODXParseResult,
} from '../parsers/odx-types';

export {
  parseODXFile,
  serializeODXFile,
  isPDXFile,
  extractODXFromPDX,
} from '../parsers/odx';
