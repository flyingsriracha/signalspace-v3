/**
 * Config module barrel export — Component 9
 */

export { serializeProjectConfig, deserializeProjectConfig, CURRENT_VERSION } from './project';

export type {
  ProjectConfiguration,
  HardwareConfig,
  DatabaseConfig,
  MessageWindowConfig,
  WorkspaceLayout,
  DesktopPreset,
  ThemeChoice,
  SignalWatchConfig,
  XCPSessionConfig,
} from './types';

export {
  DEFAULT_MESSAGE_WINDOW_CONFIG,
  DEFAULT_SIGNAL_WATCH_CONFIG,
  DEFAULT_WORKSPACE_LAYOUT,
} from './types';
