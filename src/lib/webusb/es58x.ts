/**
 * ES58X Protocol Driver — WebUSB Driver for ETAS ES581.4 / ES582.1 / ES584.1
 *
 * High-level driver class that uses the protocol codec from es58x-protocol.ts
 * to communicate with ES58X hardware over WebUSB bulk endpoints.
 *
 * Follows the same driver pattern as GsUsbProtocol (gs-usb.ts).
 * Designed to run inside a Web Worker (Req 1.9).
 *
 * Req 25.1: ES58X protocol implementation supporting ES581.4, ES582.1, ES584.1
 * Req 25.2: USB bulk endpoint protocol with message framing and command/response
 * Req 25.3: ES582.1 CAN FD with 2 channels, configurable bitrates, TX delay compensation
 * Req 25.8: ES58X error code decoding with descriptive messages
 */

import type { CANFrame, CANFDFrame, BusError } from '@/types/frames';
import {
  type ES58XVariant,
  ES58X_FD_FAMILY,
  ES58X_FD_CMD_TYPE,
  ES58X_FD_CAN_CMD_ID,
  ES581_4_CMD_TYPE,
  ES581_4_CMD_ID,
  ES58X_FD_CTRLMODE,
  ES58X_PHYSICAL_LAYER_HIGH_SPEED,
  ES58X_SAMPLES_PER_BIT_ONE,
  ES58X_SYNC_EDGE_SINGLE,
  ES58X_ECHO_OFF,
  encodeES58XFDUrbCmd,
  encodeES581_4UrbCmd,
  decodeES58XFDUrbHeader,
  decodeES581_4UrbHeader,
  validateUrbCrc,
  parseES58XFDRxCanMsg,
  parseES581_4RxCanMsg,
  serializeES58XFDTxCanMsg,
  serializeES581_4TxCanMsg,
  es58xErrToBusErrorType,
  es58xErrDescription,
  ES58X_RET_U32,
  ES58X_RET_U32_DESCRIPTIONS,
  ES58X_RET_U8_DESCRIPTIONS,
  type ES58XFrameResult,
  ES581_4_RX_TYPE,
  ES58X_FD_URB_CMD_HEADER_LEN,
  ES581_4_URB_CMD_HEADER_LEN,
  ES58X_CRC_LEN,
  ES58X_HEARTBEAT,
  parseES58XVersion,
  type ES58XSwVersion,
  type ES58XFDBitTiming,
  ES58X_FD_INTERFACE_PROTOCOL,
} from './es58x-protocol';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ES58X_ENDPOINT_IN = 1;
const ES58X_ENDPOINT_OUT = 2;
const ES58X_MAX_BULK_SIZE = 512;

// ---------------------------------------------------------------------------
// Channel Configuration
// ---------------------------------------------------------------------------

export interface ES58XChannelConfig {
  nominalBitrate: number;
  nominalTseg1: number;
  nominalTseg2: number;
  nominalSjw: number;
  nominalBrp: number;
  canfdEnabled?: boolean;
  dataBitrate?: number;
  dataTseg1?: number;
  dataTseg2?: number;
  dataSjw?: number;
  dataBrp?: number;
  tdcEnabled?: boolean;
  tdco?: number;
  tdcf?: number;
  listenOnly?: boolean;
}

// ---------------------------------------------------------------------------
// Pre-computed Bitrate Timing Tables
// ---------------------------------------------------------------------------

export const ES58X_FD_BITRATE_TABLE: Record<number, ES58XFDBitTiming> = {
  125_000:   { bitrate: 125_000,   tseg1: 59, tseg2: 20, brp: 8,  sjw: 20 },
  250_000:   { bitrate: 250_000,   tseg1: 59, tseg2: 20, brp: 4,  sjw: 20 },
  500_000:   { bitrate: 500_000,   tseg1: 59, tseg2: 20, brp: 2,  sjw: 20 },
  1_000_000: { bitrate: 1_000_000, tseg1: 59, tseg2: 20, brp: 1,  sjw: 20 },
};

export const ES58X_FD_DATA_BITRATE_TABLE: Record<number, ES58XFDBitTiming> = {
  500_000:   { bitrate: 500_000,   tseg1: 29, tseg2: 10, brp: 4,  sjw: 10 },
  1_000_000: { bitrate: 1_000_000, tseg1: 29, tseg2: 10, brp: 2,  sjw: 10 },
  2_000_000: { bitrate: 2_000_000, tseg1: 29, tseg2: 10, brp: 1,  sjw: 10 },
  4_000_000: { bitrate: 4_000_000, tseg1: 14, tseg2: 5,  brp: 1,  sjw: 5  },
  5_000_000: { bitrate: 5_000_000, tseg1: 11, tseg2: 4,  brp: 1,  sjw: 4  },
  8_000_000: { bitrate: 8_000_000, tseg1: 7,  tseg2: 2,  brp: 1,  sjw: 2  },
};

export const ES581_4_BITRATE_TABLE: Record<number, { samplePoint: number; bitTime: number }> = {
  10_000:    { samplePoint: 875, bitTime: 16 },
  20_000:    { samplePoint: 875, bitTime: 16 },
  50_000:    { samplePoint: 875, bitTime: 16 },
  100_000:   { samplePoint: 875, bitTime: 16 },
  125_000:   { samplePoint: 875, bitTime: 16 },
  250_000:   { samplePoint: 875, bitTime: 16 },
  500_000:   { samplePoint: 875, bitTime: 16 },
  800_000:   { samplePoint: 800, bitTime: 10 },
  1_000_000: { samplePoint: 750, bitTime: 8  },
};

// ---------------------------------------------------------------------------
// ES58X Driver Class
// ---------------------------------------------------------------------------

export class ES58XDriver {
  private device: USBDevice | null = null;
  private variant: ES58XVariant;
  private openChannels = new Set<number>();
  private txPacketIdx = 0;

  constructor(variant: ES58XVariant) {
    this.variant = variant;
  }

  get isFDFamily(): boolean {
    return (this.variant.driverInfo & ES58X_FD_FAMILY) !== 0;
  }

  get numChannels(): number {
    return this.variant.numChannels;
  }

  get variantInfo(): ES58XVariant {
    return this.variant;
  }

  get hasOpenChannels(): boolean {
    return this.openChannels.size > 0;
  }

  // -----------------------------------------------------------------------
  // Device Lifecycle
  // -----------------------------------------------------------------------

  async open(device: USBDevice): Promise<void> {
    this.device = device;
    await this.device.open();
    await this.device.selectConfiguration(1);
    if (this.isFDFamily) {
      await this.device.claimInterface(this.findCANInterface());
    } else {
      await this.device.claimInterface(0);
    }
  }

  async close(): Promise<void> {
    if (!this.device) return;
    for (const ch of [...this.openChannels]) {
      try { await this.closeChannel(ch); } catch { /* best effort */ }
    }
    try {
      const ifaceNum = this.isFDFamily ? this.findCANInterface() : 0;
      await this.device.releaseInterface(ifaceNum);
    } catch { /* may already be released */ }
    try { await this.device.close(); } catch { /* may already be closed */ }
    this.device = null;
    this.openChannels.clear();
    this.txPacketIdx = 0;
  }

  // -----------------------------------------------------------------------
  // Channel Open / Close
  // -----------------------------------------------------------------------

  async openChannel(channelIdx: number, config: ES58XChannelConfig): Promise<void> {
    this.assertDevice();
    this.validateChannelIdx(channelIdx);
    if (this.openChannels.has(channelIdx)) {
      throw new Error(`Channel ${channelIdx} is already open`);
    }
    if (this.isFDFamily) {
      await this.openChannelFD(channelIdx, config);
    } else {
      await this.openChannel581_4(channelIdx, config);
    }
    this.openChannels.add(channelIdx);
  }

  async closeChannel(channelIdx: number): Promise<void> {
    this.assertDevice();
    this.validateChannelIdx(channelIdx);
    if (!this.openChannels.has(channelIdx)) {
      throw new Error(`Channel ${channelIdx} is not open`);
    }
    if (this.isFDFamily) {
      await this.closeChannelFD(channelIdx);
    } else {
      await this.closeChannel581_4(channelIdx);
    }
    this.openChannels.delete(channelIdx);
  }

  // -----------------------------------------------------------------------
  // Bitrate Configuration
  // -----------------------------------------------------------------------

  configureBitrate(
    nominalBitrate: number,
    dataBitrate?: number,
  ): ES58XChannelConfig {
    if (this.isFDFamily) {
      const nominal = ES58X_FD_BITRATE_TABLE[nominalBitrate];
      if (!nominal) {
        throw new Error(
          `Unsupported nominal bitrate: ${nominalBitrate}. ` +
          `Supported: ${Object.keys(ES58X_FD_BITRATE_TABLE).join(', ')}`,
        );
      }
      const config: ES58XChannelConfig = {
        nominalBitrate: nominal.bitrate,
        nominalTseg1: nominal.tseg1,
        nominalTseg2: nominal.tseg2,
        nominalSjw: nominal.sjw,
        nominalBrp: nominal.brp,
      };
      if (dataBitrate !== undefined && this.variant.supportsFD) {
        const data = ES58X_FD_DATA_BITRATE_TABLE[dataBitrate];
        if (!data) {
          throw new Error(
            `Unsupported data bitrate: ${dataBitrate}. Supported: ` +
            Object.keys(ES58X_FD_DATA_BITRATE_TABLE).join(', '),
          );
        }
        config.canfdEnabled = true;
        config.dataBitrate = data.bitrate;
        config.dataTseg1 = data.tseg1;
        config.dataTseg2 = data.tseg2;
        config.dataSjw = data.sjw;
        config.dataBrp = data.brp;
        config.tdcEnabled = true;
        config.tdco = data.tseg1 + 1;
        config.tdcf = 0;
      }
      return config;
    }
    const entry = ES581_4_BITRATE_TABLE[nominalBitrate];
    if (!entry) {
      throw new Error(
        `Unsupported bitrate: ${nominalBitrate}. Supported: ` +
        Object.keys(ES581_4_BITRATE_TABLE).join(', '),
      );
    }
    return {
      nominalBitrate,
      nominalTseg1: 0, nominalTseg2: 0, nominalSjw: 1, nominalBrp: 0,
    };
  }

  // -----------------------------------------------------------------------
  // Frame Send / Receive
  // -----------------------------------------------------------------------

  async sendFrame(channelIdx: number, frame: CANFrame | CANFDFrame): Promise<void> {
    this.assertDevice();
    this.validateChannelIdx(channelIdx);
    if (!this.openChannels.has(channelIdx)) {
      throw new Error(`Channel ${channelIdx} is not open`);
    }
    const packetIdx = this.txPacketIdx++ & 0xff;
    if (this.isFDFamily) {
      const isFD = frame.type === 'canfd';
      const cmdType = isFD ? ES58X_FD_CMD_TYPE.CANFD : ES58X_FD_CMD_TYPE.CAN;
      const payload = serializeES58XFDTxCanMsg(frame, packetIdx);
      const hwIdx = channelIdx + this.variant.channelIdxOffset;
      const cmd = encodeES58XFDUrbCmd(
        cmdType, ES58X_FD_CAN_CMD_ID.TX_MSG, hwIdx, payload,
      );
      await this.bulkOut(cmd);
    } else {
      if (frame.type === 'canfd') {
        throw new Error('ES581.4 does not support CAN FD frames');
      }
      const hwCh = channelIdx + this.variant.channelIdxOffset;
      const payload = serializeES581_4TxCanMsg(frame, packetIdx, hwCh);
      const cmd = encodeES581_4UrbCmd(
        ES581_4_CMD_TYPE.CAN, ES581_4_CMD_ID.TX_MSG, payload,
      );
      await this.bulkOut(cmd);
    }
  }

  async receiveFrames(): Promise<ES58XFrameResult[]> {
    this.assertDevice();
    const result = await this.device!.transferIn(
      ES58X_ENDPOINT_IN, ES58X_MAX_BULK_SIZE,
    );
    if (result.status !== 'ok' || !result.data) {
      throw new Error(`USB transferIn failed: ${result.status}`);
    }
    const data = new Uint8Array(result.data.buffer);
    if (data.length === 1 && data[0] === ES58X_HEARTBEAT) {
      return [];
    }
    return this.parseUrbResponse(data);
  }

  // -----------------------------------------------------------------------
  // Device Info
  // -----------------------------------------------------------------------

  getFirmwareVersion(): ES58XSwVersion | null {
    if (!this.device?.productName) return null;
    return parseES58XVersion(this.device.productName, 'FW');
  }

  getBootloaderVersion(): ES58XSwVersion | null {
    if (!this.device?.productName) return null;
    return parseES58XVersion(this.device.productName, 'BL');
  }

  // -----------------------------------------------------------------------
  // Private: FD Channel Open/Close (ES582.1 / ES584.1)
  // -----------------------------------------------------------------------

  private async openChannelFD(
    channelIdx: number, config: ES58XChannelConfig,
  ): Promise<void> {
    const hasFD = config.canfdEnabled === true;
    const payloadLen = hasFD ? 38 : 20;
    const payload = new Uint8Array(payloadLen);
    const view = new DataView(payload.buffer);
    // Nominal bittiming: bitrate(4)+tseg1(2)+tseg2(2)+brp(2)+sjw(2)=12
    view.setUint32(0, config.nominalBitrate, true);
    view.setUint16(4, config.nominalTseg1, true);
    view.setUint16(6, config.nominalTseg2, true);
    view.setUint16(8, config.nominalBrp, true);
    view.setUint16(10, config.nominalSjw, true);
    payload[12] = ES58X_SAMPLES_PER_BIT_ONE;
    payload[13] = ES58X_SYNC_EDGE_SINGLE;
    payload[14] = ES58X_PHYSICAL_LAYER_HIGH_SPEED;
    payload[15] = ES58X_ECHO_OFF;
    let ctrlmode = ES58X_FD_CTRLMODE.ACTIVE;
    if (config.listenOnly) ctrlmode |= ES58X_FD_CTRLMODE.PASSIVE;
    if (hasFD) ctrlmode |= ES58X_FD_CTRLMODE.FD;
    view.setUint32(16, ctrlmode, true);
    if (hasFD) {
      payload[20] = 1;
      view.setUint32(21, config.dataBitrate ?? 0, true);
      view.setUint16(25, config.dataTseg1 ?? 0, true);
      view.setUint16(27, config.dataTseg2 ?? 0, true);
      view.setUint16(29, config.dataBrp ?? 0, true);
      view.setUint16(31, config.dataSjw ?? 0, true);
      payload[33] = config.tdcEnabled ? 1 : 0;
      view.setUint16(34, config.tdco ?? 0, true);
      view.setUint16(36, config.tdcf ?? 0, true);
    }
    const hwIdx = channelIdx + this.variant.channelIdxOffset;
    const cmdType = hasFD ? ES58X_FD_CMD_TYPE.CANFD : ES58X_FD_CMD_TYPE.CAN;
    const cmd = encodeES58XFDUrbCmd(
      cmdType, ES58X_FD_CAN_CMD_ID.ENABLE_CHANNEL, hwIdx, payload,
    );
    await this.bulkOut(cmd);
  }

  private async closeChannelFD(channelIdx: number): Promise<void> {
    const hwIdx = channelIdx + this.variant.channelIdxOffset;
    const cmd = encodeES58XFDUrbCmd(
      ES58X_FD_CMD_TYPE.CAN,
      ES58X_FD_CAN_CMD_ID.DISABLE_CHANNEL,
      hwIdx,
      new Uint8Array(0),
    );
    await this.bulkOut(cmd);
  }

  // -----------------------------------------------------------------------
  // Private: ES581.4 Channel Open/Close
  // -----------------------------------------------------------------------

  private async openChannel581_4(
    channelIdx: number, config: ES58XChannelConfig,
  ): Promise<void> {
    // ES581.4 conf: bitrate(4)+samplePoint(4)+samplesPerBit(4)+
    //   bitTime(4)+sjw(4)+syncEdge(4)+physicalLayer(4)+echoMode(4)+
    //   channelNo(1) = 33 bytes
    const payload = new Uint8Array(33);
    const view = new DataView(payload.buffer);
    const entry = ES581_4_BITRATE_TABLE[config.nominalBitrate];
    view.setUint32(0, config.nominalBitrate, true);
    view.setUint32(4, entry?.samplePoint ?? 875, true);
    view.setUint32(8, ES58X_SAMPLES_PER_BIT_ONE, true);
    view.setUint32(12, entry?.bitTime ?? 16, true);
    view.setUint32(16, config.nominalSjw || 1, true);
    view.setUint32(20, ES58X_SYNC_EDGE_SINGLE, true);
    view.setUint32(24, ES58X_PHYSICAL_LAYER_HIGH_SPEED, true);
    view.setUint32(28, ES58X_ECHO_OFF, true);
    payload[32] = channelIdx + this.variant.channelIdxOffset;
    const cmd = encodeES581_4UrbCmd(
      ES581_4_CMD_TYPE.CAN, ES581_4_CMD_ID.ENABLE_CHANNEL, payload,
    );
    await this.bulkOut(cmd);
  }

  private async closeChannel581_4(channelIdx: number): Promise<void> {
    const payload = new Uint8Array(1);
    payload[0] = channelIdx + this.variant.channelIdxOffset;
    const cmd = encodeES581_4UrbCmd(
      ES581_4_CMD_TYPE.CAN, ES581_4_CMD_ID.DISABLE_CHANNEL, payload,
    );
    await this.bulkOut(cmd);
  }

  // -----------------------------------------------------------------------
  // Private: URB Response Parsing
  // -----------------------------------------------------------------------

  private parseUrbResponse(data: Uint8Array): ES58XFrameResult[] {
    const results: ES58XFrameResult[] = [];
    let offset = 0;

    while (offset < data.length) {
      if (this.isFDFamily) {
        const header = decodeES58XFDUrbHeader(data.subarray(offset));
        if (!header) break;
        const totalLen = header.headerLen + header.msgLen + ES58X_CRC_LEN;
        if (offset + totalLen > data.length) break;
        const urbSlice = data.subarray(offset, offset + totalLen);
        if (!validateUrbCrc(urbSlice, totalLen)) {
          offset += totalLen;
          continue;
        }
        const payload = data.subarray(
          offset + header.headerLen,
          offset + header.headerLen + header.msgLen,
        );
        const parsed = this.parseFDPayload(
          header.cmdType, header.cmdId, header.channelIdx, payload,
        );
        results.push(...parsed);
        offset += totalLen;
      } else {
        const header = decodeES581_4UrbHeader(data.subarray(offset));
        if (!header) break;
        const totalLen = header.headerLen + header.msgLen + ES58X_CRC_LEN;
        if (offset + totalLen > data.length) break;
        const urbSlice = data.subarray(offset, offset + totalLen);
        if (!validateUrbCrc(urbSlice, totalLen)) {
          offset += totalLen;
          continue;
        }
        const payload = data.subarray(
          offset + header.headerLen,
          offset + header.headerLen + header.msgLen,
        );
        const parsed = this.parse581_4Payload(
          header.cmdId, payload,
        );
        results.push(...parsed);
        offset += totalLen;
      }
    }
    return results;
  }

  // -----------------------------------------------------------------------
  // Private: FD Payload Dispatch
  // -----------------------------------------------------------------------

  private parseFDPayload(
    cmdType: number, cmdId: number, channelIdx: number,
    payload: Uint8Array,
  ): ES58XFrameResult[] {
    const isFD = cmdType === ES58X_FD_CMD_TYPE.CANFD;

    if (cmdId === ES58X_FD_CAN_CMD_ID.RX_MSG) {
      return [parseES58XFDRxCanMsg(payload, isFD, channelIdx)];
    }

    if (cmdId === ES58X_FD_CAN_CMD_ID.ERROR_OR_EVENT_MSG && payload.length >= 16) {
      const errorCode = payload[13];
      const eventCode = payload[15];
      const errType = es58xErrToBusErrorType(errorCode, eventCode);
      const desc = es58xErrDescription(errorCode, eventCode);
      return [{
        kind: 'error',
        error: {
          type: errType, channel: channelIdx,
          timestamp: performance.now(), description: desc,
        },
      }];
    }

    if (cmdId === ES58X_FD_CAN_CMD_ID.ECHO_MSG && payload.length >= 9) {
      const view = new DataView(
        payload.buffer, payload.byteOffset, payload.byteLength,
      );
      const ts = view.getBigUint64(0, true);
      return [{ kind: 'echo', packetIdx: payload[8], timestamp: ts }];
    }

    return [];
  }

  // -----------------------------------------------------------------------
  // Private: ES581.4 Payload Dispatch
  // -----------------------------------------------------------------------

  private parse581_4Payload(
    cmdId: number, payload: Uint8Array,
  ): ES58XFrameResult[] {
    if (cmdId === ES581_4_CMD_ID.RX_MSG) {
      const results: ES58XFrameResult[] = [];
      let off = 0;
      while (off + 24 <= payload.length) {
        const msg = payload.subarray(off, off + 24);
        const rxType = msg[8];
        if (rxType === ES581_4_RX_TYPE.MESSAGE) {
          results.push(parseES581_4RxCanMsg(msg));
        } else if (rxType === ES581_4_RX_TYPE.ERROR) {
          const errorCode = msg[9];
          const eventCode = msg[10];
          const ch = msg[10] - this.variant.channelIdxOffset;
          const errType = es58xErrToBusErrorType(errorCode, eventCode);
          const desc = es58xErrDescription(errorCode, eventCode);
          results.push({
            kind: 'error',
            error: {
              type: errType,
              channel: ch >= 0 ? ch : 0,
              timestamp: performance.now(),
              description: desc,
            },
          });
        }
        off += 24;
      }
      return results;
    }

    if (cmdId === ES581_4_CMD_ID.ECHO && payload.length >= 5) {
      const view = new DataView(
        payload.buffer, payload.byteOffset, payload.byteLength,
      );
      const pktIdx = view.getUint32(0, true);
      return [{ kind: 'echo', packetIdx: pktIdx, timestamp: 0n }];
    }

    return [];
  }

  // -----------------------------------------------------------------------
  // Private: USB I/O Helpers
  // -----------------------------------------------------------------------

  private async bulkOut(cmd: ArrayBuffer): Promise<void> {
    this.assertDevice();
    const result = await this.device!.transferOut(ES58X_ENDPOINT_OUT, cmd);
    if (result.status !== 'ok') {
      throw new Error(`USB transferOut failed: ${result.status}`);
    }
  }

  // -----------------------------------------------------------------------
  // Private: Validation Helpers
  // -----------------------------------------------------------------------

  private assertDevice(): void {
    if (!this.device) {
      throw new Error('No USB device connected — call open() first');
    }
  }

  private validateChannelIdx(channelIdx: number): void {
    if (channelIdx < 0 || channelIdx >= this.variant.numChannels) {
      throw new RangeError(
        `Channel index ${channelIdx} out of range for ` +
        `${this.variant.name} (0–${this.variant.numChannels - 1})`,
      );
    }
  }

  private findCANInterface(): number {
    if (!this.device?.configuration) return 0;
    for (const iface of this.device.configuration.interfaces) {
      for (const alt of iface.alternates) {
        if (alt.interfaceProtocol === ES58X_FD_INTERFACE_PROTOCOL) {
          return iface.interfaceNumber;
        }
      }
    }
    return 0;
  }
}
