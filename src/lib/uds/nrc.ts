/**
 * UDS Negative Response Code (NRC) Mapping — ISO 14229 / ISO 14229:2020
 *
 * Comprehensive NRC code table ported from python-udsoncan ResponseCode.py,
 * cross-referenced with legacy BUSMASTER UDS_NegRespMng.cpp.
 *
 * Validates: Requirements 16.6
 */

export interface NRCInfo {
  readonly name: string;
  readonly description: string;
}

/**
 * Complete NRC code mapping: numeric code → { name, description }.
 * Covers 60+ codes from ISO 14229:2006 and ISO 14229:2020.
 */
export const NRC_MAP: ReadonlyMap<number, NRCInfo> = new Map<number, NRCInfo>([
  // --- General NRC codes (0x10–0x14) ---
  [0x10, {
    name: 'generalReject',
    description: 'The service request is rejected but the server does not specify the reason',
  }],
  [0x11, {
    name: 'serviceNotSupported',
    description: 'The requested service is not supported by the server',
  }],
  [0x12, {
    name: 'subFunctionNotSupported',
    description: 'The requested sub-function is not supported by the server',
  }],
  [0x13, {
    name: 'incorrectMessageLengthOrInvalidFormat',
    description: 'The request message length does not match the expected length or the format is invalid',
  }],
  [0x14, {
    name: 'responseTooLong',
    description: 'The response to be generated exceeds the maximum number of bytes available',
  }],

  // --- Busy / Conditions (0x21–0x26) ---
  [0x21, {
    name: 'busyRepeatRequest',
    description: 'The server is temporarily too busy to perform the requested operation; the client should repeat the request',
  }],
  [0x22, {
    name: 'conditionsNotCorrect',
    description: 'The requested action cannot be performed because the required conditions are not met',
  }],
  [0x24, {
    name: 'requestSequenceError',
    description: 'The requested action cannot be performed because the expected request sequence is not followed',
  }],
  [0x25, {
    name: 'noResponseFromSubnetComponent',
    description: 'The server received the request but a sub-component did not respond in time',
  }],
  [0x26, {
    name: 'failurePreventsExecution',
    description: 'The requested action could not be performed due to a detected failure condition',
  }],

  // --- Request out of range (0x31) ---
  [0x31, {
    name: 'requestOutOfRange',
    description: 'The request message contains a parameter which attempts to substitute a value beyond its range',
  }],

  // --- Security (0x33–0x3A) ---
  [0x33, {
    name: 'securityAccessDenied',
    description: 'The requested service requires security access which has not been granted',
  }],
  [0x34, {
    name: 'authenticationRequired',
    description: 'The requested service requires authentication which has not been provided (ISO 14229:2020)',
  }],
  [0x35, {
    name: 'invalidKey',
    description: 'The security key sent by the client does not match the expected value',
  }],
  [0x36, {
    name: 'exceededNumberOfAttempts',
    description: 'The maximum number of security access attempts has been exceeded',
  }],
  [0x37, {
    name: 'requiredTimeDelayNotExpired',
    description: 'The required time delay after a failed security access attempt has not yet expired',
  }],
  [0x38, {
    name: 'secureDataTransmissionRequired',
    description: 'The requested service requires secure data transmission which is not active (ISO 14229:2020)',
  }],
  [0x39, {
    name: 'secureDataTransmissionNotAllowed',
    description: 'Secure data transmission is not allowed for the requested service (ISO 14229:2020)',
  }],
  [0x3a, {
    name: 'secureDataVerificationFailed',
    description: 'The server could not verify the integrity of the secure data transmission (ISO 14229:2020)',
  }],

  // --- ISO 15764 Secure Data Transmission (0x3B–0x40) ---
  [0x3b, {
    name: 'terminationWithSignatureRequested',
    description: 'Termination with signature was requested by the server (ISO 15764)',
  }],
  [0x3c, {
    name: 'accessDenied',
    description: 'Access to the requested resource was denied (ISO 15764)',
  }],
  [0x3d, {
    name: 'versionNotSupported',
    description: 'The requested secure data transmission version is not supported (ISO 15764)',
  }],
  [0x3e, {
    name: 'securedLinkNotSupported',
    description: 'The requested secured link type is not supported (ISO 15764)',
  }],
  [0x3f, {
    name: 'certificateNotAvailable',
    description: 'The required certificate is not available on the server (ISO 15764)',
  }],
  [0x40, {
    name: 'auditTrailInformationNotAvailable',
    description: 'The requested audit trail information is not available (ISO 15764)',
  }],

  // --- Certificate verification (0x50–0x5D, ISO 14229:2020) ---
  [0x50, {
    name: 'certificateVerificationFailed_InvalidTimePeriod',
    description: 'The certificate verification failed because the time period of the certificate is invalid',
  }],
  [0x51, {
    name: 'certificateVerificationFailed_InvalidSignature',
    description: 'The certificate verification failed because the signature of the certificate is invalid',
  }],
  [0x52, {
    name: 'certificateVerificationFailed_InvalidChainOfTrust',
    description: 'The certificate verification failed because the chain of trust of the certificate is invalid',
  }],
  [0x53, {
    name: 'certificateVerificationFailed_InvalidType',
    description: 'The certificate verification failed because the type of the certificate is invalid',
  }],
  [0x54, {
    name: 'certificateVerificationFailed_InvalidFormat',
    description: 'The certificate verification failed because the format of the certificate is invalid',
  }],
  [0x55, {
    name: 'certificateVerificationFailed_InvalidContent',
    description: 'The certificate verification failed because the content of the certificate is invalid',
  }],
  [0x56, {
    name: 'certificateVerificationFailed_InvalidScope',
    description: 'The certificate verification failed because the scope of the certificate is invalid',
  }],
  [0x57, {
    name: 'certificateVerificationFailed_InvalidCertificate',
    description: 'The certificate verification failed due to an unspecified certificate error',
  }],
  [0x58, {
    name: 'ownershipVerificationFailed',
    description: 'The ownership verification of the certificate or key failed',
  }],
  [0x59, {
    name: 'challengeCalculationFailed',
    description: 'The challenge calculation for authentication failed',
  }],
  [0x5a, {
    name: 'settingAccessRightsFailed',
    description: 'Setting the access rights for the requested operation failed',
  }],
  [0x5b, {
    name: 'sessionKeyCreationDerivationFailed',
    description: 'The session key creation or derivation failed',
  }],
  [0x5c, {
    name: 'configurationDataUsageFailed',
    description: 'The usage of configuration data failed',
  }],
  [0x5d, {
    name: 'deAuthenticationFailed',
    description: 'The de-authentication process failed',
  }],

  // --- Upload/Download (0x70–0x73) ---
  [0x70, {
    name: 'uploadDownloadNotAccepted',
    description: 'The server rejected the upload or download request',
  }],
  [0x71, {
    name: 'transferDataSuspended',
    description: 'The data transfer operation was suspended by the server',
  }],
  [0x72, {
    name: 'generalProgrammingFailure',
    description: 'A programming operation failed in the server',
  }],
  [0x73, {
    name: 'wrongBlockSequenceCounter',
    description: 'The block sequence counter in the request does not match the expected value',
  }],

  // --- Response pending (0x78) ---
  [0x78, {
    name: 'requestCorrectlyReceivedResponsePending',
    description: 'The request was received correctly but the response is not yet ready; the client should wait and retry',
  }],

  // --- Session (0x7E–0x7F) ---
  [0x7e, {
    name: 'subFunctionNotSupportedInActiveSession',
    description: 'The requested sub-function is not supported in the currently active session',
  }],
  [0x7f, {
    name: 'serviceNotSupportedInActiveSession',
    description: 'The requested service is not supported in the currently active session',
  }],

  // --- Vehicle conditions (0x81–0x94) ---
  [0x81, {
    name: 'rpmTooHigh',
    description: 'The requested action cannot be performed because the engine RPM is too high',
  }],
  [0x82, {
    name: 'rpmTooLow',
    description: 'The requested action cannot be performed because the engine RPM is too low',
  }],
  [0x83, {
    name: 'engineIsRunning',
    description: 'The requested action cannot be performed because the engine is running',
  }],
  [0x84, {
    name: 'engineIsNotRunning',
    description: 'The requested action cannot be performed because the engine is not running',
  }],
  [0x85, {
    name: 'engineRunTimeTooLow',
    description: 'The requested action cannot be performed because the engine run time is too low',
  }],
  [0x86, {
    name: 'temperatureTooHigh',
    description: 'The requested action cannot be performed because the temperature is too high',
  }],
  [0x87, {
    name: 'temperatureTooLow',
    description: 'The requested action cannot be performed because the temperature is too low',
  }],
  [0x88, {
    name: 'vehicleSpeedTooHigh',
    description: 'The requested action cannot be performed because the vehicle speed is too high',
  }],
  [0x89, {
    name: 'vehicleSpeedTooLow',
    description: 'The requested action cannot be performed because the vehicle speed is too low',
  }],
  [0x8a, {
    name: 'throttlePedalTooHigh',
    description: 'The requested action cannot be performed because the throttle pedal position is too high',
  }],
  [0x8b, {
    name: 'throttlePedalTooLow',
    description: 'The requested action cannot be performed because the throttle pedal position is too low',
  }],
  [0x8c, {
    name: 'transmissionRangeNotInNeutral',
    description: 'The requested action cannot be performed because the transmission is not in neutral',
  }],
  [0x8d, {
    name: 'transmissionRangeNotInGear',
    description: 'The requested action cannot be performed because the transmission is not in gear',
  }],
  [0x8f, {
    name: 'brakeSwitchNotClosed',
    description: 'The requested action cannot be performed because the brake switch is not closed (brake not applied)',
  }],
  [0x90, {
    name: 'shifterLeverNotInPark',
    description: 'The requested action cannot be performed because the shifter lever is not in park',
  }],
  [0x91, {
    name: 'torqueConverterClutchLocked',
    description: 'The requested action cannot be performed because the torque converter clutch is locked',
  }],
  [0x92, {
    name: 'voltageTooHigh',
    description: 'The requested action cannot be performed because the battery voltage is too high',
  }],
  [0x93, {
    name: 'voltageTooLow',
    description: 'The requested action cannot be performed because the battery voltage is too low',
  }],
  [0x94, {
    name: 'resourceTemporarilyNotAvailable',
    description: 'The requested resource is temporarily not available (ISO 14229:2020)',
  }],
]);

// ---------------------------------------------------------------------------
// Helper functions
// ---------------------------------------------------------------------------

const UNKNOWN_NRC_FALLBACK: NRCInfo = {
  name: 'unknownNRC',
  description: 'Unknown or manufacturer-specific negative response code',
};

/**
 * Look up NRC info by code. Returns a fallback for unknown codes.
 */
export function getNRCInfo(nrc: number): NRCInfo {
  return NRC_MAP.get(nrc) ?? {
    name: nrc >= 0xf0 && nrc <= 0xfe
      ? 'manufacturerSpecificNRC'
      : nrc >= 0x80 && nrc <= 0xff
        ? 'vehicleConditionNRC'
        : UNKNOWN_NRC_FALLBACK.name,
    description: nrc >= 0xf0 && nrc <= 0xfe
      ? `Manufacturer-specific negative response code (0x${nrc.toString(16).padStart(2, '0')})`
      : nrc >= 0x80 && nrc <= 0xff
        ? `Vehicle/system condition NRC (0x${nrc.toString(16).padStart(2, '0')})`
        : `Unknown negative response code (0x${nrc.toString(16).padStart(2, '0')})`,
  };
}

/**
 * Format a negative response into a human-readable string.
 *
 * Example output:
 *   "Service 0x22 rejected: requestOutOfRange (0x31) — The request message contains a parameter which attempts to substitute a value beyond its range"
 */
export function formatNegativeResponse(rejectedServiceId: number, nrc: number): string {
  const info = getNRCInfo(nrc);
  const sidHex = `0x${rejectedServiceId.toString(16).padStart(2, '0')}`;
  const nrcHex = `0x${nrc.toString(16).padStart(2, '0')}`;
  return `Service ${sidHex} rejected: ${info.name} (${nrcHex}) — ${info.description}`;
}

/**
 * Check if the given NRC is 0x78 (requestCorrectlyReceivedResponsePending).
 */
export function isResponsePendingNRC(nrc: number): boolean {
  return nrc === 0x78;
}
