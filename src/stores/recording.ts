/**
 * Recording Zustand Store
 *
 * Manages MDF4 recording state: start/stop recording, track duration
 * and frame count, and hold the finalized recording buffer.
 * Independent of the hardware store but uses shared frame types.
 *
 * Requirements: 8.1, 8.3, 8.6
 */

import { create } from 'zustand';
import { MDF4Writer } from '@/lib/mdf4/writer';
import { CN_DATA_TYPE, CN_TYPE, CN_SYNC_TYPE, BUS_TYPE } from '@/lib/mdf4/types';
import type { TimestampedFrame } from '@/types/frames';
import type { ChannelDefinition } from '@/lib/mdf4/writer';

/** Channel definitions for a CAN frame channel group in MDF4. */
const CAN_CHANNELS: ChannelDefinition[] = [
  { name: 'timestamp', dataType: CN_DATA_TYPE.FLOAT_LE, byteOffset: 0, bitOffset: 0, bitCount: 64, unit: 's', channelType: CN_TYPE.MASTER, syncType: CN_SYNC_TYPE.TIME },
  { name: 'id', dataType: CN_DATA_TYPE.UINT_LE, byteOffset: 8, bitOffset: 0, bitCount: 32, unit: '' },
  { name: 'dlc', dataType: CN_DATA_TYPE.UINT_LE, byteOffset: 12, bitOffset: 0, bitCount: 8, unit: '' },
  { name: 'data', dataType: CN_DATA_TYPE.BYTE_ARRAY, byteOffset: 16, bitOffset: 0, bitCount: 64, unit: '' },
];

/** Record size for CAN frames: 8 (timestamp) + 4 (id) + 1 (dlc) + 8 (data) = 21 → aligned to 24. */
const CAN_RECORD_SIZE = 24;

interface RecordingState {
  isRecording: boolean;
  recordingStartTime: number | null;
  recordingDuration: number;
  recordedFrameCount: number;
  recordingBuffer: ArrayBuffer | null;

  startRecording: () => void;
  stopRecording: () => ArrayBuffer | null;
  addRecordingFrame: (frame: TimestampedFrame) => void;
  getRecordingBuffer: () => ArrayBuffer | null;
  updateDuration: () => void;
}


// ---------------------------------------------------------------------------
// Internal writer state (kept outside Zustand to avoid serialization issues)
// ---------------------------------------------------------------------------

let activeWriter: MDF4Writer | null = null;
let activeGroupIndex: number | null = null;

/** Pack a TimestampedFrame into a CAN_RECORD_SIZE byte record for MDF4. */
function packCANRecord(frame: TimestampedFrame): Uint8Array {
  const buf = new ArrayBuffer(CAN_RECORD_SIZE);
  const view = new DataView(buf);

  // timestamp as float64 seconds
  view.setFloat64(0, frame.timestamp / 1_000_000, true);

  // CAN ID
  const id = 'id' in frame ? (frame.id as number) : 0;
  view.setUint32(8, id, true);

  // DLC
  const dlc = 'dlc' in frame ? (frame.dlc as number) : 0;
  view.setUint8(12, dlc);

  // Data bytes (up to 8 for classic CAN)
  const data = 'data' in frame ? (frame.data as Uint8Array) : new Uint8Array(0);
  const dest = new Uint8Array(buf);
  const copyLen = Math.min(data.length, 8);
  for (let i = 0; i < copyLen; i++) {
    dest[16 + i] = data[i];
  }

  return new Uint8Array(buf);
}

export const useRecordingStore = create<RecordingState>((set, get) => ({
  isRecording: false,
  recordingStartTime: null,
  recordingDuration: 0,
  recordedFrameCount: 0,
  recordingBuffer: null,

  startRecording: () => {
    const writer = new MDF4Writer();
    writer.create({
      startTime: BigInt(Date.now()) * 1_000_000n,
      tzOffset: 0,
      dstOffset: 0,
      timeFlags: 0,
      timeQuality: 0,
      flags: 0,
      startAngle: 0,
      startDistance: 0,
      author: '',
      organization: '',
      project: '',
      subject: '',
    });

    const gi = writer.addChannelGroup('CAN', CAN_CHANNELS, BUS_TYPE.CAN);
    activeWriter = writer;
    activeGroupIndex = gi;

    set({
      isRecording: true,
      recordingStartTime: Date.now(),
      recordingDuration: 0,
      recordedFrameCount: 0,
      recordingBuffer: null,
    });
  },

  stopRecording: () => {
    if (!activeWriter) {
      set({ isRecording: false });
      return null;
    }

    const buffer = activeWriter.finalize();
    activeWriter = null;
    activeGroupIndex = null;

    set({
      isRecording: false,
      recordingBuffer: buffer,
    });

    return buffer;
  },

  addRecordingFrame: (frame: TimestampedFrame) => {
    if (!activeWriter || activeGroupIndex === null) return;

    // Only record CAN/CAN FD frames in the CAN channel group for PoC
    if (frame.type !== 'can' && frame.type !== 'canfd') return;

    const record = packCANRecord(frame);
    activeWriter.writeFrame(activeGroupIndex, record);

    set((state) => ({
      recordedFrameCount: state.recordedFrameCount + 1,
    }));
  },

  getRecordingBuffer: () => get().recordingBuffer,

  updateDuration: () => {
    const { isRecording, recordingStartTime } = get();
    if (!isRecording || recordingStartTime === null) return;
    set({ recordingDuration: (Date.now() - recordingStartTime) / 1000 });
  },
}));
