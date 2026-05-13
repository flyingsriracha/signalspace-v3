/**
 * Visualization Engine Types — Component 8
 *
 * Type definitions for the WebGL visualization engine including
 * configuration, viewport state, and signal data management.
 */

// ---------------------------------------------------------------------------
// Configuration Types
// ---------------------------------------------------------------------------

export interface EasingConfig {
  type: 'spring';
  stiffness: number;    // default 170
  damping: number;      // default 26
  mass: number;         // default 1
}

export interface SignalTraceConfig {
  signalName: string;
  color: string;
  yAxisId: string;
  yMin?: number;
  yMax?: number;
  /** Optional time axis identifier for multi-sample-rate support (Req 10.13). */
  timeAxisId?: string;
}

export interface VisualizationConfig {
  signals: SignalTraceConfig[];
  timeWindow: number;        // visible time range in seconds
  refreshRate: number;       // target fps (default 30)
  easingConfig: EasingConfig;
  touchEnabled: boolean;
}

// ---------------------------------------------------------------------------
// Viewport State
// ---------------------------------------------------------------------------

export interface YAxisState {
  min: number;
  max: number;
}

export interface ViewportState {
  xMin: number;
  xMax: number;
  yAxes: Map<string, YAxisState>;
}

// ---------------------------------------------------------------------------
// Render Layer Identifiers
// ---------------------------------------------------------------------------

export type LayerName = 'grid' | 'data' | 'axes' | 'crosshair' | 'minimap';

// ---------------------------------------------------------------------------
// Event Markers
// ---------------------------------------------------------------------------

export interface EventMarker {
  id: string;
  time: number;
  label: string;
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export const DEFAULT_EASING_CONFIG: EasingConfig = {
  type: 'spring',
  stiffness: 170,
  damping: 26,
  mass: 1,
};

export const DEFAULT_VISUALIZATION_CONFIG: VisualizationConfig = {
  signals: [],
  timeWindow: 10,
  refreshRate: 30,
  easingConfig: DEFAULT_EASING_CONFIG,
  touchEnabled: false,
};
