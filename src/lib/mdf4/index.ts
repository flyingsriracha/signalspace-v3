/**
 * MDF4 Module — ASAM MDF version 4.x reader/writer
 *
 * Barrel export for all MDF4 types, constants, and utilities.
 */
export {
  BLOCK_ID,
  BLOCK_SIZE,
  LINK_COUNT,
  CN_DATA_TYPE,
  CN_TYPE,
  CN_SYNC_TYPE,
  CN_FLAGS,
  CC_TYPE,
  BUS_TYPE,
  HD_TIME_FLAGS,
  CG_FLAGS,
  DZ_ZIP_TYPE,
  MDF4_VERSION,
  MDF4_VERSION_NUMBER,
  MDF4Error,
  createDefaultIdentification,
  createDefaultHeader,
  align8,
  align8n,
  applyConversion,
} from './types';

export type {
  BlockId,
  ChannelDataType,
  ChannelType,
  SyncType,
  ConversionType,
  BusType,
  DzZipType,
  MDF4BlockHeader,
  MDF4Identification,
  MDF4Header,
  MDF4FileHistory,
  MDF4DataGroup,
  MDF4ChannelGroup,
  MDF4Channel,
  MDF4SourceInfo,
  MDF4DataList,
  MDF4HeaderList,
  MDF4Metadata,
  MDF4Conversion,
  MDF4File,
} from './types';

export { MDF4Writer } from './writer';
export type { ChannelDefinition } from './writer';

export { MDF4Reader, parseMDF4, serializeMDF4 } from './reader';

export { saveToFile, generateFilename, hasFileSystemAccess } from './save';
