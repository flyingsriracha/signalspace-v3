/**
 * UDS (ISO 14229) Diagnostic Services Module
 *
 * Encodes UDS requests, sends via transport (ISO-TP for CAN, DoIP for Ethernet),
 * decodes responses, and handles NRC 0x78 (ResponsePending) with auto retry.
 *
 * Tracks current session type (default, programming, extended).
 *
 * Validates: Requirements 16.1, 16.2, 16.5
 */

import type {
  UDSRequest,
  UDSResponse,
  UDSPositiveResponse,
  UDSNegativeResponse,
  UDSTransport,
  UDSSession,
  UDSSessionTypeValue,
} from './types';
import {
  UDSServiceId,
  UDSSessionType,
  POSITIVE_RESPONSE_OFFSET,
  NEGATIVE_RESPONSE_SID,
  NegativeResponseCode,
} from './types';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const DEFAULT_TIMEOUT_MS = 5000;
const RESPONSE_PENDING_MAX_RETRIES = 50;

// ---------------------------------------------------------------------------
// Encoding: UDSRequest → Uint8Array
// ---------------------------------------------------------------------------

export function encodeRequest(request: UDSRequest): Uint8Array {
  switch (request.service) {
    case 'DiagnosticSessionControl':
      return new Uint8Array([UDSServiceId.DiagnosticSessionControl, request.sessionType]);

    case 'ECUReset':
      return new Uint8Array([UDSServiceId.ECUReset, request.resetType]);

    case 'SecurityAccess': {
      if (request.data && request.data.length > 0) {
        const buf = new Uint8Array(2 + request.data.length);
        buf[0] = UDSServiceId.SecurityAccess;
        buf[1] = request.subFunction;
        buf.set(request.data, 2);
        return buf;
      }
      return new Uint8Array([UDSServiceId.SecurityAccess, request.subFunction]);
    }

    case 'TesterPresent':
      return new Uint8Array([UDSServiceId.TesterPresent, request.subFunction]);

    case 'ReadDataByIdentifier': {
      const buf = new Uint8Array(3);
      const view = new DataView(buf.buffer);
      buf[0] = UDSServiceId.ReadDataByIdentifier;
      view.setUint16(1, request.did, false); // big-endian
      return buf;
    }

    case 'WriteDataByIdentifier': {
      const buf = new Uint8Array(3 + request.data.length);
      const view = new DataView(buf.buffer);
      buf[0] = UDSServiceId.WriteDataByIdentifier;
      view.setUint16(1, request.did, false);
      buf.set(request.data, 3);
      return buf;
    }

    case 'ReadDTCInformation': {
      const extra = request.data ?? new Uint8Array(0);
      const buf = new Uint8Array(2 + extra.length);
      buf[0] = UDSServiceId.ReadDTCInformation;
      buf[1] = request.subFunction;
      if (extra.length > 0) buf.set(extra, 2);
      return buf;
    }

    case 'ClearDTC': {
      const buf = new Uint8Array(4);
      buf[0] = UDSServiceId.ClearDiagnosticInformation;
      buf[1] = (request.groupOfDTC >> 16) & 0xff;
      buf[2] = (request.groupOfDTC >> 8) & 0xff;
      buf[3] = request.groupOfDTC & 0xff;
      return buf;
    }

    case 'RoutineControl': {
      const extra = request.routineOptionRecord ?? new Uint8Array(0);
      const buf = new Uint8Array(4 + extra.length);
      buf[0] = UDSServiceId.RoutineControl;
      buf[1] = request.subFunction;
      buf[2] = (request.routineIdentifier >> 8) & 0xff;
      buf[3] = request.routineIdentifier & 0xff;
      if (extra.length > 0) buf.set(extra, 4);
      return buf;
    }

    case 'CommunicationControl': {
      const buf = new Uint8Array(3);
      buf[0] = UDSServiceId.CommunicationControl;
      buf[1] = request.subFunction;
      buf[2] = request.communicationType;
      return buf;
    }

    case 'ControlDTCSetting': {
      const extra = request.dtcSettingControlOptionRecord ?? new Uint8Array(0);
      const buf = new Uint8Array(2 + extra.length);
      buf[0] = UDSServiceId.ControlDTCSetting;
      buf[1] = request.subFunction;
      if (extra.length > 0) buf.set(extra, 2);
      return buf;
    }

    case 'ReadMemoryByAddress': {
      const addrLen = request.addressAndLengthFormatIdentifier & 0x0f;
      const sizeLen = (request.addressAndLengthFormatIdentifier >> 4) & 0x0f;
      const buf = new Uint8Array(2 + addrLen + sizeLen);
      buf[0] = UDSServiceId.ReadMemoryByAddress;
      buf[1] = request.addressAndLengthFormatIdentifier;
      writeVariableBytes(buf, 2, request.memoryAddress, addrLen);
      writeVariableBytes(buf, 2 + addrLen, request.memorySize, sizeLen);
      return buf;
    }

    case 'WriteMemoryByAddress': {
      const addrLen = request.addressAndLengthFormatIdentifier & 0x0f;
      const sizeLen = (request.addressAndLengthFormatIdentifier >> 4) & 0x0f;
      const buf = new Uint8Array(2 + addrLen + sizeLen + request.dataRecord.length);
      buf[0] = UDSServiceId.WriteMemoryByAddress;
      buf[1] = request.addressAndLengthFormatIdentifier;
      writeVariableBytes(buf, 2, request.memoryAddress, addrLen);
      writeVariableBytes(buf, 2 + addrLen, request.memorySize, sizeLen);
      buf.set(request.dataRecord, 2 + addrLen + sizeLen);
      return buf;
    }

    case 'InputOutputControlByIdentifier': {
      const extra = request.controlOptionRecord ?? new Uint8Array(0);
      const buf = new Uint8Array(4 + extra.length);
      const view = new DataView(buf.buffer);
      buf[0] = UDSServiceId.InputOutputControlByIdentifier;
      view.setUint16(1, request.did, false);
      buf[3] = request.controlParameter;
      if (extra.length > 0) buf.set(extra, 4);
      return buf;
    }

    case 'RequestDownload': {
      const addrLen = request.addressAndLengthFormatIdentifier & 0x0f;
      const sizeLen = (request.addressAndLengthFormatIdentifier >> 4) & 0x0f;
      const buf = new Uint8Array(3 + addrLen + sizeLen);
      buf[0] = UDSServiceId.RequestDownload;
      buf[1] = request.dataFormatIdentifier;
      buf[2] = request.addressAndLengthFormatIdentifier;
      writeVariableBytes(buf, 3, request.memoryAddress, addrLen);
      writeVariableBytes(buf, 3 + addrLen, request.memorySize, sizeLen);
      return buf;
    }

    case 'TransferData': {
      const buf = new Uint8Array(2 + request.transferRequestParameterRecord.length);
      buf[0] = UDSServiceId.TransferData;
      buf[1] = request.blockSequenceCounter;
      buf.set(request.transferRequestParameterRecord, 2);
      return buf;
    }

    case 'RequestTransferExit': {
      const extra = request.transferRequestParameterRecord ?? new Uint8Array(0);
      const buf = new Uint8Array(1 + extra.length);
      buf[0] = UDSServiceId.RequestTransferExit;
      if (extra.length > 0) buf.set(extra, 1);
      return buf;
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Write a variable-length big-endian integer into a buffer. */
function writeVariableBytes(buf: Uint8Array, offset: number, value: number, byteCount: number): void {
  for (let i = byteCount - 1; i >= 0; i--) {
    buf[offset + i] = value & 0xff;
    value = value >>> 8;
  }
}

// ---------------------------------------------------------------------------
// Decoding: Uint8Array → UDSResponse
// ---------------------------------------------------------------------------

export function decodeResponse(data: Uint8Array): UDSResponse {
  if (data.length < 1) {
    throw new Error('Empty UDS response');
  }

  if (data[0] === NEGATIVE_RESPONSE_SID) {
    if (data.length < 3) {
      throw new Error('Malformed negative response: expected at least 3 bytes');
    }
    return {
      type: 'negative',
      rejectedServiceId: data[1],
      nrc: data[2],
    } satisfies UDSNegativeResponse;
  }

  return {
    type: 'positive',
    serviceId: data[0],
    data: data.slice(1),
  } satisfies UDSPositiveResponse;
}

/**
 * Check if a negative response is NRC 0x78 (RequestCorrectlyReceivedResponsePending)
 */
export function isResponsePending(response: UDSResponse): boolean {
  return (
    response.type === 'negative' &&
    response.nrc === NegativeResponseCode.RequestCorrectlyReceivedResponsePending
  );
}


// ---------------------------------------------------------------------------
// UDSModule — High-level diagnostic client
// ---------------------------------------------------------------------------

export class UDSModule {
  private readonly transport: UDSTransport;
  private readonly timeoutMs: number;
  private session: UDSSession;
  private testerPresentTimer: ReturnType<typeof setInterval> | null = null;

  constructor(transport: UDSTransport, timeoutMs: number = DEFAULT_TIMEOUT_MS) {
    this.transport = transport;
    this.timeoutMs = timeoutMs;
    this.session = {
      currentSessionType: UDSSessionType.Default,
      securityLevel: 0,
    };
  }

  /** Current session state (read-only snapshot) */
  getSession(): UDSSession {
    return { ...this.session };
  }

  // -----------------------------------------------------------------------
  // Core send/receive with NRC 0x78 auto-retry
  // -----------------------------------------------------------------------

  private async sendRequest(request: UDSRequest): Promise<UDSResponse> {
    const encoded = encodeRequest(request);
    await this.transport.send(encoded);

    let retries = 0;
    while (retries < RESPONSE_PENDING_MAX_RETRIES) {
      const rawResponse = await this.transport.receive(this.timeoutMs);
      const response = decodeResponse(rawResponse);

      if (!isResponsePending(response)) {
        return response;
      }

      // NRC 0x78: ECU needs more time — wait and listen again
      retries++;
    }

    throw new Error(
      `UDS response pending exceeded max retries (${RESPONSE_PENDING_MAX_RETRIES})`
    );
  }

  // -----------------------------------------------------------------------
  // 0x10 DiagnosticSessionControl
  // -----------------------------------------------------------------------

  async diagnosticSessionControl(sessionType: number): Promise<UDSResponse> {
    const response = await this.sendRequest({
      service: 'DiagnosticSessionControl',
      sessionType,
    });

    if (response.type === 'positive') {
      this.session = {
        ...this.session,
        currentSessionType: sessionType as UDSSessionTypeValue,
      };
    }

    return response;
  }

  // -----------------------------------------------------------------------
  // 0x11 ECUReset
  // -----------------------------------------------------------------------

  async ecuReset(resetType: number): Promise<UDSResponse> {
    const response = await this.sendRequest({
      service: 'ECUReset',
      resetType,
    });

    if (response.type === 'positive') {
      // After reset, session reverts to default
      this.session = {
        currentSessionType: UDSSessionType.Default,
        securityLevel: 0,
      };
    }

    return response;
  }

  // -----------------------------------------------------------------------
  // 0x27 SecurityAccess
  // -----------------------------------------------------------------------

  async securityAccess(subFunction: number, data?: Uint8Array): Promise<UDSResponse> {
    const response = await this.sendRequest({
      service: 'SecurityAccess',
      subFunction,
      data,
    });

    // Even sub-function = sendKey; positive response means security unlocked
    if (response.type === 'positive' && subFunction % 2 === 0) {
      this.session = {
        ...this.session,
        securityLevel: subFunction - 1, // security level = the requestSeed sub-function
      };
    }

    return response;
  }

  // -----------------------------------------------------------------------
  // 0x3E TesterPresent
  // -----------------------------------------------------------------------

  async testerPresent(suppressPositiveResponse: boolean = false): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'TesterPresent',
      subFunction: suppressPositiveResponse ? 0x80 : 0x00,
    });
  }

  /** Start periodic TesterPresent at the given interval */
  startTesterPresent(intervalMs: number): void {
    this.stopTesterPresent();
    this.testerPresentTimer = setInterval(() => {
      // Fire-and-forget with suppress positive response
      void this.sendRequest({
        service: 'TesterPresent',
        subFunction: 0x80,
      }).catch(() => {
        // Silently ignore errors in periodic tester present
      });
    }, intervalMs);
  }

  /** Stop periodic TesterPresent */
  stopTesterPresent(): void {
    if (this.testerPresentTimer !== null) {
      clearInterval(this.testerPresentTimer);
      this.testerPresentTimer = null;
    }
  }

  // -----------------------------------------------------------------------
  // 0x22 ReadDataByIdentifier
  // -----------------------------------------------------------------------

  async readDataByIdentifier(did: number): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'ReadDataByIdentifier',
      did,
    });
  }

  // -----------------------------------------------------------------------
  // 0x2E WriteDataByIdentifier
  // -----------------------------------------------------------------------

  async writeDataByIdentifier(did: number, data: Uint8Array): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'WriteDataByIdentifier',
      did,
      data,
    });
  }

  // -----------------------------------------------------------------------
  // 0x19 ReadDTCInformation
  // -----------------------------------------------------------------------

  async readDTCInformation(subFunction: number, data?: Uint8Array): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'ReadDTCInformation',
      subFunction,
      data,
    });
  }

  // -----------------------------------------------------------------------
  // 0x14 ClearDiagnosticInformation
  // -----------------------------------------------------------------------

  async clearDTC(groupOfDTC: number = 0xffffff): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'ClearDTC',
      groupOfDTC,
    });
  }

  // -----------------------------------------------------------------------
  // 0x31 RoutineControl
  // -----------------------------------------------------------------------

  async routineControl(
    subFunction: 0x01 | 0x02 | 0x03,
    routineIdentifier: number,
    routineOptionRecord?: Uint8Array,
  ): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'RoutineControl',
      subFunction,
      routineIdentifier,
      routineOptionRecord,
    });
  }

  // -----------------------------------------------------------------------
  // 0x28 CommunicationControl
  // -----------------------------------------------------------------------

  async communicationControl(
    subFunction: 0x00 | 0x01 | 0x02 | 0x03,
    communicationType: number,
  ): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'CommunicationControl',
      subFunction,
      communicationType,
    });
  }

  // -----------------------------------------------------------------------
  // 0x85 ControlDTCSetting
  // -----------------------------------------------------------------------

  async controlDTCSetting(
    subFunction: 0x01 | 0x02,
    dtcSettingControlOptionRecord?: Uint8Array,
  ): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'ControlDTCSetting',
      subFunction,
      dtcSettingControlOptionRecord,
    });
  }

  // -----------------------------------------------------------------------
  // 0x23 ReadMemoryByAddress
  // -----------------------------------------------------------------------

  async readMemoryByAddress(
    addressAndLengthFormatIdentifier: number,
    memoryAddress: number,
    memorySize: number,
  ): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'ReadMemoryByAddress',
      addressAndLengthFormatIdentifier,
      memoryAddress,
      memorySize,
    });
  }

  // -----------------------------------------------------------------------
  // 0x3D WriteMemoryByAddress
  // -----------------------------------------------------------------------

  async writeMemoryByAddress(
    addressAndLengthFormatIdentifier: number,
    memoryAddress: number,
    memorySize: number,
    dataRecord: Uint8Array,
  ): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'WriteMemoryByAddress',
      addressAndLengthFormatIdentifier,
      memoryAddress,
      memorySize,
      dataRecord,
    });
  }

  // -----------------------------------------------------------------------
  // 0x2F InputOutputControlByIdentifier
  // -----------------------------------------------------------------------

  async inputOutputControl(
    did: number,
    controlParameter: 0x00 | 0x01 | 0x02 | 0x03,
    controlOptionRecord?: Uint8Array,
  ): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'InputOutputControlByIdentifier',
      did,
      controlParameter,
      controlOptionRecord,
    });
  }

  // -----------------------------------------------------------------------
  // 0x34 RequestDownload
  // -----------------------------------------------------------------------

  async requestDownload(
    dataFormatIdentifier: number,
    addressAndLengthFormatIdentifier: number,
    memoryAddress: number,
    memorySize: number,
  ): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'RequestDownload',
      dataFormatIdentifier,
      addressAndLengthFormatIdentifier,
      memoryAddress,
      memorySize,
    });
  }

  // -----------------------------------------------------------------------
  // 0x36 TransferData
  // -----------------------------------------------------------------------

  async transferData(
    blockSequenceCounter: number,
    transferRequestParameterRecord: Uint8Array,
  ): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'TransferData',
      blockSequenceCounter,
      transferRequestParameterRecord,
    });
  }

  // -----------------------------------------------------------------------
  // 0x37 RequestTransferExit
  // -----------------------------------------------------------------------

  async requestTransferExit(
    transferRequestParameterRecord?: Uint8Array,
  ): Promise<UDSResponse> {
    return this.sendRequest({
      service: 'RequestTransferExit',
      transferRequestParameterRecord,
    });
  }

  // -----------------------------------------------------------------------
  // Cleanup
  // -----------------------------------------------------------------------

  dispose(): void {
    this.stopTesterPresent();
  }
}
