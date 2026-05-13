/**
 * Bridge Relay — CAN frame relay between Local Hardware Bridge and processing pipeline
 *
 * Converts incoming BridgeFrameMessage frames to TimestampedFrame with
 * monotonic sequenceNumbers, and serializes outbound frames for bridge
 * transmission. Bridge frames become indistinguishable from WebUSB frames
 * once they enter the processing pipeline.
 *
 * Requirements: 26.3
 */

import type { BridgeClient } from '@/lib/bridge/client';
import type { CANFrame, CANFDFrame, EthernetFrame, TimestampedFrame } from '@/types/frames';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Callback invoked when a bridge frame has been converted to TimestampedFrame. */
export type BridgeFrameCallback = (frame: TimestampedFrame) => void;

/** Wire format for transmit messages sent to the bridge. */
export interface BridgeTransmitMessage {
  type: 'transmit';
  channelId: string;
  frame: CANFrame | CANFDFrame | EthernetFrame;
}

// ---------------------------------------------------------------------------
// BridgeRelay
// ---------------------------------------------------------------------------

export class BridgeRelay {
  private client: BridgeClient;
  private sequenceNumber = 0;
  private frameCallback: BridgeFrameCallback | null = null;

  constructor(client: BridgeClient) {
    this.client = client;
    this.client.on('onFrame', this.handleBridgeFrame);
  }

  /**
   * Register a callback to receive converted TimestampedFrames.
   * These frames are ready for the standard processing pipeline
   * (Store → Filter → Decoder → Viz → MDF4).
   */
  onFrame(callback: BridgeFrameCallback): void {
    this.frameCallback = callback;
  }

  /**
   * Remove the frame callback.
   */
  offFrame(): void {
    this.frameCallback = null;
  }

  /**
   * Transmit a CAN/CAN FD/Ethernet frame to the bridge for bus transmission.
   * The frame is serialized as a BridgeTransmitMessage and sent via WebSocket.
   */
  sendFrame(channelId: string, frame: CANFrame | CANFDFrame | EthernetFrame): void {
    const msg: BridgeTransmitMessage = {
      type: 'transmit',
      channelId,
      frame,
    };
    this.client.send(JSON.stringify(msg));
  }

  /**
   * Detach from the BridgeClient. Stops receiving frames.
   */
  dispose(): void {
    this.client.off('onFrame');
    this.frameCallback = null;
  }

  /**
   * Convert a bridge frame to a TimestampedFrame with a monotonic sequenceNumber.
   * Exported for testing.
   */
  convertFrame(frame: CANFrame | CANFDFrame | EthernetFrame): TimestampedFrame {
    const seq = this.sequenceNumber++;
    return { ...frame, sequenceNumber: seq } as TimestampedFrame;
  }

  // -----------------------------------------------------------------------
  // Private
  // -----------------------------------------------------------------------

  private handleBridgeFrame = (
    _channelId: string,
    frame: CANFrame | CANFDFrame | EthernetFrame,
  ): void => {
    const timestamped = this.convertFrame(frame);
    this.frameCallback?.(timestamped);
  };
}
