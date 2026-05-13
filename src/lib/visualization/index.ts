/**
 * Visualization Engine — public API barrel export.
 */

export { WebGLVisualizationEngine } from './engine';
export { SignalDataStore } from './signal-data-store';
export type { NearestSampleResult } from './signal-data-store';
export { SpringSimulation } from './spring-physics';
export {
  VERTEX_SHADER_SOURCE,
  FRAGMENT_SHADER_SOURCE,
  compileShader,
  createProgram,
  parseColor,
} from './shaders';
export type {
  VisualizationConfig,
  SignalTraceConfig,
  EasingConfig,
  ViewportState,
  YAxisState,
  LayerName,
  EventMarker,
} from './types';
export {
  DEFAULT_VISUALIZATION_CONFIG,
  DEFAULT_EASING_CONFIG,
} from './types';
