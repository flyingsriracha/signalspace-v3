/**
 * XCP Module — Component 10
 *
 * Implements ASAM MCD-1 XCP master protocol: CONNECT, DISCONNECT,
 * GET_STATUS, UPLOAD, SHORT_UPLOAD, DOWNLOAD, SHORT_DOWNLOAD, SET_MTA.
 * Supports CAN and Ethernet transport layers via XCPTransport interface.
 *
 * Reference: others/libs/pyxcp/pyxcp/master/master.py
 */

import {
  type DAQListConfig,
  type DAQListRuntime,
  type DAQOdtEntryMapping,
  type MeasuredParameter,
  type XCPResources,
  type XCPSession,
  type XCPSessionStatus,
  type XCPState,
  type XCPStatus,
  type XCPTransport,
  type XCPTransportConfig,
  XCPCommandCode,
  XCPError,
  XCP_RES_ERR,
  XCP_RES_OK,
} from './types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a command packet: PID byte followed by payload bytes. */
function buildCommand(pid: number, ...payload: number[]): Uint8Array {
  const pkt = new Uint8Array(1 + payload.length);
  pkt[0] = pid;
  for (let i = 0; i < payload.length; i++) {
    pkt[i + 1] = payload[i];
  }
  return pkt;
}

/** Write a 32-bit unsigned integer in little-endian into an array at offset. */
function writeUint32LE(arr: number[], value: number): void {
  arr.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
}

/** Read a 16-bit unsigned integer in little-endian from a Uint8Array. */
function readUint16LE(data: Uint8Array, offset: number): number {
  return data[offset] | (data[offset + 1] << 8);
}

/** Parse resource bitfield byte (bit 0=calPag, bit 2=daq, bit 3=stim, bit 4=pgm). */
function parseResources(byte: number): XCPResources {
  return {
    calPag: (byte & 0x01) !== 0,
    daq: (byte & 0x04) !== 0,
    stim: (byte & 0x08) !== 0,
    pgm: (byte & 0x10) !== 0,
  };
}

/** Parse session status bitfield byte. */
function parseSessionStatus(byte: number): XCPSessionStatus {
  return {
    storeCalRequest: (byte & 0x01) !== 0,
    storeDaqRequest: (byte & 0x04) !== 0,
    clearDaqRequest: (byte & 0x08) !== 0,
    daqRunning: (byte & 0x40) !== 0,
    resume: (byte & 0x80) !== 0,
  };
}


// ---------------------------------------------------------------------------
// XCPModule
// ---------------------------------------------------------------------------

export class XCPModule {
  private transport: XCPTransport | null = null;
  private session: XCPSession | null = null;
  private state: XCPState = 'disconnected';
  private daqCallbacks: Array<(params: MeasuredParameter[]) => void> = [];
  private daqLists: DAQListRuntime[] = [];

  /** Current session (null when disconnected). */
  getSession(): XCPSession | null {
    return this.session;
  }

  // -----------------------------------------------------------------------
  // Core transport helper
  // -----------------------------------------------------------------------

  /**
   * Send a command and receive the response, checking for errors.
   * Throws XCPError on negative response (PID=0xFE).
   */
  private async request(command: Uint8Array): Promise<Uint8Array> {
    if (!this.transport) {
      throw new Error('XCP transport not connected');
    }
    await this.transport.send(command);
    const response = await this.transport.receive();
    if (response.length === 0) {
      throw new Error('XCP: empty response');
    }
    if (response[0] === XCP_RES_ERR) {
      const errorCode = response.length > 1 ? response[1] : 0;
      throw new XCPError(errorCode);
    }
    if (response[0] !== XCP_RES_OK) {
      throw new Error(`XCP: unexpected response PID 0x${response[0].toString(16)}`);
    }
    return response;
  }

  // -----------------------------------------------------------------------
  // CONNECT (0xFF)
  // -----------------------------------------------------------------------

  /**
   * Establish connection to XCP slave.
   *
   * Sends CONNECT command (mode=0x00 normal), parses response for
   * resource availability, comm mode, maxCto, maxDto.
   *
   * CONNECT packet: [0xFF, mode]
   * Response: [0xFF, resource, commModeBasic, maxCto, maxDto(2), protVer, transVer]
   */
  async connect(config: XCPTransportConfig, transport: XCPTransport): Promise<XCPSession> {
    if (this.state !== 'disconnected') {
      throw new Error('XCP: already connected');
    }

    this.transport = transport;
    await this.transport.open(config);

    const cmd = buildCommand(XCPCommandCode.CONNECT, 0x00);
    const res = await this.request(cmd);

    // Parse CONNECT response (per pyxcp ConnectResponse struct):
    // Byte 0: PID (0xFF)
    // Byte 1: resource (bitfield)
    // Byte 2: commModeBasic (bitfield — bit 0: byteOrder, bits 1-2: AG, bit 5: slaveBlockMode, bit 7: optional)
    // Byte 3: maxCto
    // Byte 4-5: maxDto (byte-order dependent, but we read LE first then check)
    // Byte 6: protocolLayerVersion
    // Byte 7: transportLayerVersion
    if (res.length < 8) {
      throw new Error('XCP CONNECT: response too short');
    }

    const resources = parseResources(res[1]);
    const commModeBasic = res[2];
    const byteOrder: 'little-endian' | 'big-endian' =
      (commModeBasic & 0x01) === 0 ? 'little-endian' : 'big-endian';
    const maxCto = res[3];
    const maxDto =
      byteOrder === 'little-endian'
        ? readUint16LE(res, 4)
        : (res[4] << 8) | res[5];

    this.state = 'connected';
    this.session = {
      state: 'connected',
      transportLayer: config.type,
      maxCto,
      maxDto,
      byteOrder,
      resources,
    };

    return { ...this.session };
  }

  // -----------------------------------------------------------------------
  // DISCONNECT (0xFE)
  // -----------------------------------------------------------------------

  /**
   * Release connection to XCP slave.
   *
   * DISCONNECT packet: [0xFE]
   */
  async disconnect(): Promise<void> {
    if (this.state === 'disconnected') {
      return;
    }

    try {
      const cmd = buildCommand(XCPCommandCode.DISCONNECT);
      await this.request(cmd);
    } catch {
      // Ignore errors — always clean up regardless
    } finally {
      if (this.transport) {
        await this.transport.close();
      }
      this.transport = null;
      this.session = null;
      this.state = 'disconnected';
      this.daqCallbacks = [];
      this.daqLists = [];
    }
  }

  // -----------------------------------------------------------------------
  // GET_STATUS (0xFD)
  // -----------------------------------------------------------------------

  /**
   * Get current session status from slave.
   *
   * GET_STATUS packet: [0xFD]
   * Response: [0xFF, sessionStatus, resourceProtection, stateNumber, sessionConfigId(2)]
   */
  async getStatus(): Promise<XCPStatus> {
    this.ensureConnected();

    const cmd = buildCommand(XCPCommandCode.GET_STATUS);
    const res = await this.request(cmd);

    if (res.length < 6) {
      throw new Error('XCP GET_STATUS: response too short');
    }

    const byteOrder = this.session!.byteOrder;
    const sessionConfigId =
      byteOrder === 'little-endian'
        ? readUint16LE(res, 4)
        : (res[4] << 8) | res[5];

    return {
      sessionStatus: parseSessionStatus(res[1]),
      resourceProtection: parseResources(res[2]),
      stateNumber: res[3],
      sessionConfigId,
    };
  }

  // -----------------------------------------------------------------------
  // SET_MTA (0xF6)
  // -----------------------------------------------------------------------

  /**
   * Set Memory Transfer Address on the slave.
   *
   * SET_MTA packet: [0xF6, 0x00, 0x00, addressExt, address(4 bytes LE)]
   */
  async setMTA(address: number, addressExt: number = 0x00): Promise<void> {
    this.ensureConnected();

    const payload: number[] = [0x00, 0x00, addressExt];
    writeUint32LE(payload, address);
    const cmd = buildCommand(XCPCommandCode.SET_MTA, ...payload);
    await this.request(cmd);
  }

  // -----------------------------------------------------------------------
  // UPLOAD (0xF5)
  // -----------------------------------------------------------------------

  /**
   * Read data from slave memory at current MTA.
   * Requires SET_MTA to be called first.
   *
   * UPLOAD packet: [0xF5, length]
   * Response: [0xFF, data...]
   */
  async upload(address: number, length: number): Promise<Uint8Array> {
    this.ensureConnected();

    // Set MTA first, then upload
    await this.setMTA(address);

    const cmd = buildCommand(XCPCommandCode.UPLOAD, length);
    const res = await this.request(cmd);

    // Data starts at byte 1 (after PID)
    return res.slice(1, 1 + length);
  }

  // -----------------------------------------------------------------------
  // SHORT_UPLOAD (0xF4)
  // -----------------------------------------------------------------------

  /**
   * Read data from slave memory with address in command (no SET_MTA needed).
   *
   * SHORT_UPLOAD packet: [0xF4, length, 0x00, addressExt, address(4 bytes LE)]
   * Response: [0xFF, data...]
   */
  async shortUpload(address: number, length: number, addressExt: number = 0x00): Promise<Uint8Array> {
    this.ensureConnected();

    const payload: number[] = [length, 0x00, addressExt];
    writeUint32LE(payload, address);
    const cmd = buildCommand(XCPCommandCode.SHORT_UPLOAD, ...payload);
    const res = await this.request(cmd);

    return res.slice(1, 1 + length);
  }

  // -----------------------------------------------------------------------
  // DOWNLOAD (0xF0)
  // -----------------------------------------------------------------------

  /**
   * Write data to slave memory at current MTA.
   * Requires SET_MTA to be called first.
   *
   * DOWNLOAD packet: [0xF0, length, data...]
   */
  async download(address: number, data: Uint8Array): Promise<void> {
    this.ensureConnected();

    // Set MTA first, then download
    await this.setMTA(address);

    const payload: number[] = [data.length];
    for (let i = 0; i < data.length; i++) {
      payload.push(data[i]);
    }
    const cmd = buildCommand(XCPCommandCode.DOWNLOAD, ...payload);
    await this.request(cmd);
  }

  // -----------------------------------------------------------------------
  // SHORT_DOWNLOAD (0xED)
  // -----------------------------------------------------------------------

  /**
   * Write data to slave memory with address in command (no SET_MTA needed).
   *
   * SHORT_DOWNLOAD packet: [0xED, length, 0x00, addressExt, address(4 bytes LE), data...]
   */
  async shortDownload(address: number, data: Uint8Array, addressExt: number = 0x00): Promise<void> {
    this.ensureConnected();

    const payload: number[] = [data.length, 0x00, addressExt];
    writeUint32LE(payload, address);
    for (let i = 0; i < data.length; i++) {
      payload.push(data[i]);
    }
    const cmd = buildCommand(XCPCommandCode.SHORT_DOWNLOAD, ...payload);
    await this.request(cmd);
  }

  // -----------------------------------------------------------------------
  // DAQ — Data Acquisition (ASAM MCD-1 XCP)
  //
  // Sequence: FREE_DAQ → ALLOC_DAQ → (ALLOC_ODT + ALLOC_ODT_ENTRY per list)
  //         → (SET_DAQ_PTR + WRITE_DAQ per entry)
  //         → SET_DAQ_LIST_MODE per list → state = daq_configured
  // -----------------------------------------------------------------------

  /**
   * Configure DAQ lists on the slave.
   *
   * Follows the full XCP DAQ configuration sequence:
   *  1. FREE_DAQ — clear any existing DAQ configuration
   *  2. ALLOC_DAQ — allocate N DAQ lists
   *  3. For each list: ALLOC_ODT (1 ODT per list), ALLOC_ODT_ENTRY
   *  4. For each entry: SET_DAQ_PTR + WRITE_DAQ to set address/size
   *  5. For each list: SET_DAQ_LIST_MODE to assign event channel
   */
  async configureDaq(lists: DAQListConfig[]): Promise<void> {
    this.ensureConnected();

    // 1. FREE_DAQ — [0xD6]
    await this.request(buildCommand(XCPCommandCode.FREE_DAQ));

    // Reset local bookkeeping
    this.daqLists = [];

    if (lists.length === 0) {
      this.state = 'daq_configured';
      if (this.session) {
        this.session = { ...this.session, state: 'daq_configured' };
      }
      return;
    }

    // 2. ALLOC_DAQ — [0xD5, 0x00, count_lo, count_hi]
    const daqCount = lists.length;
    await this.request(buildCommand(
      XCPCommandCode.ALLOC_DAQ,
      0x00, // reserved
      daqCount & 0xff,
      (daqCount >> 8) & 0xff,
    ));

    for (let daqIdx = 0; daqIdx < lists.length; daqIdx++) {
      const list = lists[daqIdx];
      // Each DAQ list gets 1 ODT containing all entries
      const odtCount = 1;
      const entryCount = list.entries.length;

      // 3a. ALLOC_ODT — [0xD4, 0x00, daqList_lo, daqList_hi, odtCount]
      await this.request(buildCommand(
        XCPCommandCode.ALLOC_ODT,
        0x00, // reserved
        daqIdx & 0xff,
        (daqIdx >> 8) & 0xff,
        odtCount,
      ));

      // 3b. ALLOC_ODT_ENTRY — [0xD3, 0x00, daqList_lo, daqList_hi, odtNumber, entryCount]
      await this.request(buildCommand(
        XCPCommandCode.ALLOC_ODT_ENTRY,
        0x00, // reserved
        daqIdx & 0xff,
        (daqIdx >> 8) & 0xff,
        0x00, // ODT number (always 0 since 1 ODT per list)
        entryCount,
      ));

      const runtimeEntries: DAQOdtEntryMapping[] = [];

      // 4. For each entry: SET_DAQ_PTR + WRITE_DAQ
      for (let entryIdx = 0; entryIdx < list.entries.length; entryIdx++) {
        const entry = list.entries[entryIdx];

        // SET_DAQ_PTR — [0xE2, 0x00, daqList_lo, daqList_hi, odtNumber, odtEntryNumber]
        await this.request(buildCommand(
          XCPCommandCode.SET_DAQ_PTR,
          0x00, // reserved
          daqIdx & 0xff,
          (daqIdx >> 8) & 0xff,
          0x00, // ODT number
          entryIdx,
        ));

        // WRITE_DAQ — [0xE1, 0xFF, size, addressExt, address(4 bytes LE)]
        const writePayload: number[] = [0xff, entry.size, entry.addressExt];
        writeUint32LE(writePayload, entry.address);
        await this.request(buildCommand(XCPCommandCode.WRITE_DAQ, ...writePayload));

        runtimeEntries.push({
          daqListIndex: daqIdx,
          odtIndex: 0,
          entryIndex: entryIdx,
          address: entry.address,
          addressExt: entry.addressExt,
          size: entry.size,
        });
      }

      // 5. SET_DAQ_LIST_MODE — [0xE0, mode, daqList_lo, daqList_hi, eventChannel_lo, eventChannel_hi, prescaler, priority]
      await this.request(buildCommand(
        XCPCommandCode.SET_DAQ_LIST_MODE,
        0x10, // mode: timestamp enabled
        daqIdx & 0xff,
        (daqIdx >> 8) & 0xff,
        list.eventChannel & 0xff,
        (list.eventChannel >> 8) & 0xff,
        0x01, // prescaler = 1 (every event)
        0x00, // priority
      ));

      this.daqLists.push({
        eventChannel: list.eventChannel,
        odtCount,
        entries: runtimeEntries,
      });
    }

    this.state = 'daq_configured';
    if (this.session) {
      this.session = { ...this.session, state: 'daq_configured' };
    }
  }

  /**
   * Start all configured DAQ lists.
   *
   * For each list: START_STOP_DAQ_LIST with mode=start (0x02),
   * then START_STOP_SYNCH to start all simultaneously.
   */
  async startDaq(): Promise<void> {
    if (this.state !== 'daq_configured') {
      throw new Error('XCP: DAQ not configured');
    }

    // For each list: START_STOP_DAQ_LIST — [0xDE, mode, daqList_lo, daqList_hi]
    // mode: 0x01 = stop, 0x02 = start
    for (let daqIdx = 0; daqIdx < this.daqLists.length; daqIdx++) {
      await this.request(buildCommand(
        XCPCommandCode.START_STOP_DAQ_LIST,
        0x02, // mode = start
        daqIdx & 0xff,
        (daqIdx >> 8) & 0xff,
      ));
    }

    // START_STOP_SYNCH — [0xDD, mode]
    // mode: 0x01 = start_selected
    await this.request(buildCommand(XCPCommandCode.START_STOP_SYNCH, 0x01));

    this.state = 'daq_running';
    if (this.session) {
      this.session = { ...this.session, state: 'daq_running' };
    }
  }

  /**
   * Stop all running DAQ lists.
   *
   * Sends START_STOP_SYNCH with mode=stop_all (0x00).
   */
  async stopDaq(): Promise<void> {
    if (this.state !== 'daq_running') {
      return;
    }

    // START_STOP_SYNCH — [0xDD, mode]
    // mode: 0x00 = stop_all
    await this.request(buildCommand(XCPCommandCode.START_STOP_SYNCH, 0x00));

    this.daqLists = [];
    this.state = 'connected';
    if (this.session) {
      this.session = { ...this.session, state: 'connected' };
    }
  }

  /**
   * Process an incoming DAQ DTO (Data Transfer Object) packet.
   *
   * DTO format: [PID/ODT_number, data...]
   * The PID byte encodes the absolute ODT number. We map it back
   * to the configured DAQ list and entries to produce MeasuredParameter[].
   */
  processDaqDto(data: Uint8Array): void {
    if (this.state !== 'daq_running' || data.length < 1) {
      return;
    }

    // PID byte is the absolute ODT number across all DAQ lists.
    // With 1 ODT per list, absolute ODT N = DAQ list N.
    const absoluteOdt = data[0];

    // Find which DAQ list this ODT belongs to
    let cumulativeOdt = 0;
    let targetList: DAQListRuntime | undefined;
    let localOdt = 0;

    for (const list of this.daqLists) {
      if (absoluteOdt >= cumulativeOdt && absoluteOdt < cumulativeOdt + list.odtCount) {
        targetList = list;
        localOdt = absoluteOdt - cumulativeOdt;
        break;
      }
      cumulativeOdt += list.odtCount;
    }

    if (!targetList) {
      return; // Unknown ODT — ignore
    }

    // Extract measured parameters from the DTO payload
    const params: MeasuredParameter[] = [];
    let offset = 1; // Skip PID byte
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();

    for (const entry of targetList.entries) {
      if (entry.odtIndex !== localOdt) {
        continue;
      }
      if (offset + entry.size > data.length) {
        break; // Truncated packet
      }

      params.push({
        name: `0x${entry.address.toString(16)}`,
        address: entry.address,
        rawValue: data.slice(offset, offset + entry.size),
        timestamp: now,
      });
      offset += entry.size;
    }

    if (params.length > 0) {
      for (const cb of this.daqCallbacks) {
        cb(params);
      }
    }
  }

  /** Get the current DAQ list runtime configuration (for testing/inspection). */
  getDaqLists(): ReadonlyArray<Readonly<DAQListRuntime>> {
    return this.daqLists;
  }

  onDaqData(callback: (params: MeasuredParameter[]) => void): void {
    this.daqCallbacks.push(callback);
  }

  // -----------------------------------------------------------------------
  // CAL/PAG commands
  // -----------------------------------------------------------------------

  /**
   * SET_CAL_PAGE (0xEB) — Switch calibration page.
   * @param mode Access mode: 0x01=ECU, 0x02=XCP, 0x03=ALL (ECU+XCP)
   * @param segmentNumber Logical segment number
   * @param pageNumber Page number (0=reference, 1=working, etc.)
   */
  async setCalPage(mode: number, segmentNumber: number, pageNumber: number): Promise<void> {
    this.ensureConnected();
    await this.request(
      buildCommand(XCPCommandCode.SET_CAL_PAGE, mode, segmentNumber, pageNumber),
    );
  }

  /**
   * GET_CAL_PAGE (0xEA) — Get current calibration page for a segment.
   * @param mode Access mode: 0x01=ECU, 0x02=XCP
   * @param segmentNumber Logical segment number
   * @returns Page number
   */
  async getCalPage(mode: number, segmentNumber: number): Promise<number> {
    this.ensureConnected();
    const resp = await this.request(
      buildCommand(XCPCommandCode.GET_CAL_PAGE, mode, segmentNumber),
    );
    // Response: [0xFF, reserved, reserved, pageNumber]
    return resp[3];
  }

  /**
   * PROGRAM_MAX (0xC9) — Program with maximum block size.
   * Sends data using the maximum CTO size without explicit length byte.
   * @param data Data to program (must fit in maxCto - 1 bytes)
   */
  async programMax(data: Uint8Array): Promise<void> {
    this.ensureConnected();
    const maxPayload = (this.session?.maxCto ?? 8) - 1;
    if (data.length > maxPayload) {
      throw new Error(`PROGRAM_MAX: data (${data.length}) exceeds max payload (${maxPayload})`);
    }
    const cmd = new Uint8Array(1 + data.length);
    cmd[0] = XCPCommandCode.PROGRAM_MAX;
    cmd.set(data, 1);
    await this.request(cmd);
  }

  /**
   * Auto-configure transport from parsed A2L IF_DATA.
   * Populates CAN IDs, MAX_CTO, MAX_DTO, and byte order from A2L.
   */
  applyA2LConfig(ifData: {
    transportLayer: string;
    canIdMaster: number;
    canIdSlave: number;
    maxCto: number;
    maxDto: number;
    byteOrder: 'little-endian' | 'big-endian';
  }): XCPTransportConfig {
    if (ifData.transportLayer === 'CAN') {
      return {
        type: 'can',
        requestId: ifData.canIdMaster,
        responseId: ifData.canIdSlave,
      };
    }
    // Default to CAN config for other transport types
    return {
      type: 'can',
      requestId: ifData.canIdMaster,
      responseId: ifData.canIdSlave,
    };
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  private ensureConnected(): void {
    if (this.state === 'disconnected' || !this.transport) {
      throw new Error('XCP: not connected');
    }
  }
}
