/**
 * Flash Module — Barrel Export
 */

export type {
  MemoryBlock,
  FirmwareFile,
  FlashState,
  FlashProgress,
  FlashConfig,
} from './types';

export {
  parseIntelHex,
  serializeIntelHex,
  parseSRecord,
  serializeSRecord,
  parseBinaryFile,
} from './parsers';

export {
  FlashModule,
  encodeRoutineControl,
  encodeRequestDownload,
  encodeTransferData,
  encodeRequestTransferExit,
  encodeVariableBytes,
} from './module';
