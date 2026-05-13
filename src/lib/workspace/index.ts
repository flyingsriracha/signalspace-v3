/**
 * Workspace module barrel export.
 */

export {
  BUILT_IN_PRESETS,
  BUILT_IN_PRESET_NAMES,
  createPreset,
  applyPreset,
} from './presets';

export {
  WorkspaceManager,
  PANEL_REGISTRY,
  _resetPanelCounter,
  type PanelType,
  type PanelRegistration,
  type ActivePanelInfo,
} from './manager';

export {
  LAYOUT_STORAGE_KEY,
  serializeLayout,
  deserializeLayout,
  persistLayout,
  restoreLayout,
  clearPersistedLayout,
} from './layout-persistence';

export {
  fuzzyScore,
  fuzzyFilter,
  type FuzzyResult,
} from './fuzzy-search';

export {
  buildCommandActions,
  parseActionId,
  type CommandAction,
} from './command-actions';
