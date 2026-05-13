/**
 * WebGLVisualizationEngine — Core rendering engine for real-time signal graphs.
 *
 * Multi-layer canvas architecture following TimeChart patterns:
 *   Grid (Canvas 2D) → Data (WebGL) → Axes (Canvas 2D) → Crosshair (Canvas 2D) → Minimap (Canvas 2D)
 *
 * Uses typed arrays (Float64Array timestamps, Float32Array values) with
 * pre-built vertex buffers (STATIC_DRAW) and viewport culling via binary search.
 *
 * Interactions (task 11.2):
 *   Left-drag → pan, Right-drag → zoom selection (time range),
 *   Scroll → zoom (per-axis or all), Double-click → auto-fit with 10% Y-padding.
 *   Supports up to 4 independent Y-axes (1 primary left, up to 3 secondary right).
 *
 * Requirements: 10.1, 10.3, 10.4, 10.12
 */

import { SignalDataStore } from './signal-data-store';
import {
  VERTEX_SHADER_SOURCE,
  FRAGMENT_SHADER_SOURCE,
  compileShader,
  createProgram,
  parseColor,
} from './shaders';
import type {
  VisualizationConfig,
  SignalTraceConfig,
  ViewportState,
  YAxisState,
  LayerName,
  EventMarker,
} from './types';
import { DEFAULT_VISUALIZATION_CONFIG } from './types';
import { SpringSimulation } from './spring-physics';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Maximum number of independent Y-axes: 1 primary left + 3 secondary right. */
const MAX_Y_AXES = 4;

/** Scroll zoom factor per wheel delta unit. */
const SCROLL_ZOOM_SENSITIVITY = 1.001;

/** Pixel threshold for marker hit detection. */
const MARKER_HIT_THRESHOLD_PX = 5;

/** Height of the minimap strip in pixels. */
const MINIMAP_HEIGHT = 40;

/** Width of the resize handle zones at viewport rectangle edges. */
const MINIMAP_RESIZE_HANDLE_WIDTH = 4;

// ---------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------

interface SignalRenderState {
  config: SignalTraceConfig;
  store: SignalDataStore;
  vertexBuffer: WebGLBuffer | null;
  vertexCount: number;
  dirty: boolean;
  /** GPU buffer capacity in vertices (may be larger than vertexCount). */
  gpuCapacity: number;
  /** Last viewport range used for this signal's GPU buffer. */
  lastXMin: number;
  lastXMax: number;
}

interface ShaderLocations {
  a_position: number;
  u_xMin: WebGLUniformLocation;
  u_xMax: WebGLUniformLocation;
  u_yMin: WebGLUniformLocation;
  u_yMax: WebGLUniformLocation;
  u_color: WebGLUniformLocation;
}

/** Tracks an active drag interaction on the crosshair canvas. */
interface DragState {
  /** 'pan' for left-drag, 'zoom-select' for right-drag. */
  mode: 'pan' | 'zoom-select';
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
}

/** Tracks an active drag interaction on the minimap canvas. */
interface MinimapDragState {
  mode: 'pan' | 'resize-left' | 'resize-right';
  startX: number;
  startViewport: { xMin: number; xMax: number };
}

/** Tracks active two-finger touch gestures (pinch-to-zoom and two-finger pan). */
interface TouchState {
  /** Whether a two-finger gesture is currently active. */
  active: boolean;
  /** Distance between the two touch points at gesture start / last move. */
  lastDistance: number;
  /** Midpoint X of the two touch points at last move. */
  lastMidX: number;
  /** Midpoint Y of the two touch points at last move. */
  lastMidY: number;
}

// ---------------------------------------------------------------------------
// Layer ordering (z-index from bottom to top)
// ---------------------------------------------------------------------------

const LAYER_ORDER: readonly LayerName[] = [
  'grid',
  'data',
  'axes',
  'crosshair',
  'minimap',
] as const;

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

export class WebGLVisualizationEngine {
  // Configuration
  private _config: VisualizationConfig = { ...DEFAULT_VISUALIZATION_CONFIG };
  private _paused = false;
  private _disposed = false;

  // Container & layers
  private _container: HTMLElement;
  private _layers: Map<LayerName, HTMLCanvasElement> = new Map();
  private _canvas2dContexts: Map<LayerName, CanvasRenderingContext2D> = new Map();

  // WebGL state (data layer)
  private _gl: WebGLRenderingContext | null = null;
  private _program: WebGLProgram | null = null;
  private _shaderLocations: ShaderLocations | null = null;

  // Signal data
  private _signals: Map<string, SignalRenderState> = new Map();

  // Viewport
  private _viewport: ViewportState = {
    xMin: 0,
    xMax: 10,
    yAxes: new Map(),
  };

  // Render loop
  private _rafId: number | null = null;
  private _lastFrameTime = 0;

  // Spring animation state (task 11.3)
  private _panSpringX: SpringSimulation | null = null;
  private _panSpringY: SpringSimulation | null = null;
  private _zoomSpring: SpringSimulation | null = null;
  private _zoomCenterX = 0;
  private _lastSpringTime = 0;

  // Interaction state (task 11.2)
  private _drag: DragState | null = null;
  private _boundHandlers: {
    onMouseDown: (e: MouseEvent) => void;
    onMouseMove: (e: MouseEvent) => void;
    onMouseUp: (e: MouseEvent) => void;
    onMouseLeave: (e: MouseEvent) => void;
    onWheel: (e: WheelEvent) => void;
    onDblClick: (e: MouseEvent) => void;
    onContextMenu: (e: MouseEvent) => void;
    onTouchStart: (e: TouchEvent) => void;
    onTouchMove: (e: TouchEvent) => void;
    onTouchEnd: (e: TouchEvent) => void;
    onTouchCancel: (e: TouchEvent) => void;
  } | null = null;

  // Touch gesture state (task 11.5)
  private _touchState: TouchState = {
    active: false,
    lastDistance: 0,
    lastMidX: 0,
    lastMidY: 0,
  };

  // Crosshair state (task 11.6)
  private _crosshairMouseX = -1;
  private _crosshairMouseY = -1;
  private _crosshairVisible = false;

  // Delta cursor state (task 11.8)
  private _cursorB: { time: number; pixelX: number } | null = null;

  // Event marker state (task 11.10)
  private _markers: EventMarker[] = [];
  private _markerCounter = 0;
  private _markerDrag: { markerId: string; startX: number } | null = null;

  // Minimap state (task 11.11)
  private _minimapDrag: MinimapDragState | null = null;
  private _minimapBoundHandlers: {
    onMouseDown: (e: MouseEvent) => void;
    onMouseMove: (e: MouseEvent) => void;
    onMouseUp: (e: MouseEvent) => void;
  } | null = null;

  // Viewport history state (task 11.12, Req 10.14)
  private _viewportHistory: Array<{ xMin: number; xMax: number; yAxes: Map<string, YAxisState> }> = [];
  private _viewportHistoryIndex = -1;
  private _viewportHistoryMax = 50;

  // Signal visibility (task 11.12, Req 10.16)
  private _hiddenSignals: Set<string> = new Set();

  // Keyboard handler (task 11.12, Req 10.16)
  private _boundKeyHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(container: HTMLCanvasElement) {
    // Use the provided canvas's parent as the container, or wrap it
    this._container = container.parentElement ?? container;
    this._setupLayers(container);
    this._initWebGL();
    this._attachInteractionHandlers();
    this._attachMinimapHandlers();
    this._startRenderLoop();
  }

  /** Read-only access to current viewport state. */
  get viewport(): ViewportState {
    return this._viewport;
  }

  /** Whether the engine is currently paused. */
  get paused(): boolean {
    return this._paused;
  }

  /** Whether the engine has been disposed. */
  get disposed(): boolean {
    return this._disposed;
  }

  /** Read-only access to the fixed delta cursor B position, or null if not set. */
  get cursorB(): { time: number; pixelX: number } | null {
    return this._cursorB;
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * Remove the fixed delta cursor B.
   */
  clearCursorB(): void {
    this._cursorB = null;
  }

  /** Read-only access to persistent event markers. */
  get markers(): readonly EventMarker[] {
    return this._markers;
  }

  /**
   * Add a new event marker at the given time.
   * Returns the created marker with auto-generated ID and label.
   */
  addMarker(time: number, label?: string): EventMarker {
    this._markerCounter++;
    const marker: EventMarker = {
      id: `marker-${this._markerCounter}`,
      time,
      label: label ?? `M${this._markerCounter}`,
    };
    this._markers.push(marker);
    return marker;
  }

  /**
   * Remove a marker by ID.
   */
  removeMarker(id: string): void {
    this._markers = this._markers.filter((m) => m.id !== id);
  }

  /**
   * Update a marker's label.
   */
  updateMarkerLabel(id: string, label: string): void {
    const marker = this._markers.find((m) => m.id === id);
    if (marker) marker.label = label;
  }

  /**
   * Update a marker's time position.
   */
  updateMarkerTime(id: string, time: number): void {
    const marker = this._markers.find((m) => m.id === id);
    if (marker) marker.time = time;
  }

  /**
   * Configure the engine with signal traces, time window, refresh rate, etc.
   */
  configure(config: VisualizationConfig): void {
    this._config = { ...config };
    this._viewport.xMax = this._viewport.xMin + config.timeWindow;

    // Set up signal render states
    this._signals.clear();
    this._viewport.yAxes.clear();
    for (const signal of config.signals) {
      const yAxisId = signal.yAxisId;
      if (!this._viewport.yAxes.has(yAxisId)) {
        // Enforce max 4 independent Y-axes (Req 10.3)
        if (this._viewport.yAxes.size >= MAX_Y_AXES) {
          continue; // Skip signals that would exceed the axis limit
        }
        this._viewport.yAxes.set(yAxisId, {
          min: signal.yMin ?? 0,
          max: signal.yMax ?? 100,
        });
      }
      this._signals.set(signal.signalName, {
        config: signal,
        store: new SignalDataStore(),
        vertexBuffer: null,
        vertexCount: 0,
        dirty: true,
        gpuCapacity: 0,
        lastXMin: 0,
        lastXMax: 0,
      });
    }
  }

  /**
   * Append a single data point for a signal.
   */
  appendData(signalName: string, timestamp: number, value: number): void {
    const state = this._signals.get(signalName);
    if (!state) return;
    state.store.append(timestamp, value);
    state.dirty = true;
  }

  /**
   * Bulk append data points from typed arrays.
   */
  appendBatch(signalName: string, timestamps: Float64Array, values: Float32Array): void {
    const state = this._signals.get(signalName);
    if (!state) return;
    state.store.appendBatch(timestamps, values);
    state.dirty = true;
  }

  /**
   * Pause/unpause the live view. While paused, data continues to buffer
   * but the display freezes.
   */
  setPaused(paused: boolean): void {
    this._paused = paused;
  }

  /**
   * Resume from pause and optionally auto-fit to show all buffered data
   * that arrived while paused (Req 10.2).
   */
  resume(autoFit = true): void {
    if (!this._paused) return;
    this._paused = false;
    if (autoFit) {
      this.autoFit();
    }
  }

  /**
   * Return info for all configured signals: name, color, yAxisId, timeAxisId,
   * current (latest) value, and whether the signal is hidden.
   * Used by the LegendPanel for display (Req 10.15).
   */
  getSignalInfo(): Array<{
    name: string;
    color: string;
    yAxisId: string;
    timeAxisId: string;
    currentValue: number | null;
    hidden: boolean;
  }> {
    const result: Array<{
      name: string;
      color: string;
      yAxisId: string;
      timeAxisId: string;
      currentValue: number | null;
      hidden: boolean;
    }> = [];
    for (const [name, state] of this._signals) {
      const len = state.store.length;
      const currentValue = len > 0 ? state.store.values[len - 1] : null;
      result.push({
        name,
        color: state.config.color,
        yAxisId: state.config.yAxisId,
        timeAxisId: state.config.timeAxisId ?? 'default',
        currentValue,
        hidden: this._hiddenSignals.has(name),
      });
    }
    return result;
  }

  /**
   * Get the set of unique time axis IDs across all configured signals (Req 10.13).
   */
  getTimeAxisIds(): string[] {
    const ids = new Set<string>();
    for (const [, state] of this._signals) {
      ids.add(state.config.timeAxisId ?? 'default');
    }
    return Array.from(ids);
  }

  /**
   * Get the set of unique Y-axis IDs currently configured.
   */
  getYAxisIds(): string[] {
    return Array.from(this._viewport.yAxes.keys());
  }

  /**
   * Pan the viewport by pixel deltas (converted to data coordinates).
   * If yAxisId is provided, only that axis is panned vertically;
   * otherwise all Y-axes are panned.
   */
  pan(deltaX: number, deltaY: number, yAxisId?: string): void {
    const xRange = this._viewport.xMax - this._viewport.xMin;
    const canvas = this._layers.get('data');
    if (!canvas) return;

    const xScale = xRange / canvas.width;
    this._viewport.xMin -= deltaX * xScale;
    this._viewport.xMax -= deltaX * xScale;

    // Pan Y axes proportionally
    if (yAxisId) {
      const axis = this._viewport.yAxes.get(yAxisId);
      if (axis) {
        const yRange = axis.max - axis.min;
        const yScale = yRange / canvas.height;
        axis.min += deltaY * yScale;
        axis.max += deltaY * yScale;
      }
    } else {
      for (const [, axis] of this._viewport.yAxes) {
        const yRange = axis.max - axis.min;
        const yScale = yRange / canvas.height;
        axis.min += deltaY * yScale;
        axis.max += deltaY * yScale;
      }
    }
  }

  /**
   * Zoom the viewport by a factor around a center X pixel position.
   * If yAxisId is provided, only that axis is zoomed vertically;
   * otherwise all Y-axes are zoomed around centerY.
   */
  zoom(factor: number, centerX: number, centerY?: number, yAxisId?: string): void {
    const canvas = this._layers.get('data');
    if (!canvas) return;

    // X-axis zoom
    const xRange = this._viewport.xMax - this._viewport.xMin;
    const centerTime = this._viewport.xMin + (centerX / canvas.width) * xRange;
    const newXRange = xRange / factor;
    this._viewport.xMin = centerTime - (centerX / canvas.width) * newXRange;
    this._viewport.xMax = this._viewport.xMin + newXRange;

    // Y-axis zoom (if centerY provided)
    if (centerY !== undefined) {
      const zoomAxis = (axis: YAxisState): void => {
        const yRange = axis.max - axis.min;
        // Canvas Y is inverted: top=0, bottom=height
        const centerValue = axis.max - (centerY / canvas.height) * yRange;
        const newYRange = yRange / factor;
        axis.max = centerValue + (centerY / canvas.height) * newYRange;
        axis.min = axis.max - newYRange;
      };

      if (yAxisId) {
        const axis = this._viewport.yAxes.get(yAxisId);
        if (axis) zoomAxis(axis);
      } else {
        for (const [, axis] of this._viewport.yAxes) {
          zoomAxis(axis);
        }
      }
    }
  }

  /**
   * Zoom the X-axis to show exactly the given time range.
   * Y-axes are auto-fitted to the data within that range with 10% padding.
   */
  zoomToTimeRange(startTime: number, endTime: number): void {
    if (startTime >= endTime) return;
    this._viewport.xMin = startTime;
    this._viewport.xMax = endTime;

    // Auto-fit Y-axes to data within the new time range
    this._autoFitYAxes(startTime, endTime);
    this._pushViewportSnapshot();
  }

  /**
   * Auto-fit viewport to show all data across all signals with 10% Y-padding.
   * Scans all signal data stores to find global time range and per-axis value bounds.
   */
  autoFit(): void {
    let globalXMin = Infinity;
    let globalXMax = -Infinity;

    // First pass: find global time range
    for (const [, state] of this._signals) {
      if (state.store.length === 0) continue;
      const ts = state.store.timestamps;
      const first = ts[0];
      const last = ts[ts.length - 1];
      if (first < globalXMin) globalXMin = first;
      if (last > globalXMax) globalXMax = last;
    }

    // No data — keep current viewport
    if (!isFinite(globalXMin) || !isFinite(globalXMax)) return;

    // Handle single-point case: show a 1-second window around it
    if (globalXMin === globalXMax) {
      globalXMin -= 0.5;
      globalXMax += 0.5;
    }

    this._viewport.xMin = globalXMin;
    this._viewport.xMax = globalXMax;

    this._autoFitYAxes(globalXMin, globalXMax);
    this._pushViewportSnapshot();
  }

  /**
   * Returns the number of independent Y-axes currently configured.
   */
  getYAxisCount(): number {
    return this._viewport.yAxes.size;
  }

  // -------------------------------------------------------------------------
  // Viewport History (task 11.12, Req 10.14)
  // -------------------------------------------------------------------------

  /**
   * Deep-clone and push the current viewport state onto the history stack.
   * Truncates any forward history (standard undo behavior) and caps at 50 entries.
   */
  private _pushViewportSnapshot(): void {
    const snapshot = {
      xMin: this._viewport.xMin,
      xMax: this._viewport.xMax,
      yAxes: new Map<string, YAxisState>(),
    };
    for (const [id, axis] of this._viewport.yAxes) {
      snapshot.yAxes.set(id, { min: axis.min, max: axis.max });
    }

    // Truncate forward history if we're not at the end
    if (this._viewportHistoryIndex < this._viewportHistory.length - 1) {
      this._viewportHistory = this._viewportHistory.slice(0, this._viewportHistoryIndex + 1);
    }

    this._viewportHistory.push(snapshot);

    // Cap at max entries
    if (this._viewportHistory.length > this._viewportHistoryMax) {
      this._viewportHistory = this._viewportHistory.slice(
        this._viewportHistory.length - this._viewportHistoryMax,
      );
    }

    this._viewportHistoryIndex = this._viewportHistory.length - 1;
  }

  /**
   * Restore a viewport snapshot from history at the given index.
   */
  private _restoreViewportSnapshot(index: number): void {
    const snapshot = this._viewportHistory[index];
    if (!snapshot) return;
    this._viewport.xMin = snapshot.xMin;
    this._viewport.xMax = snapshot.xMax;
    for (const [id, axis] of snapshot.yAxes) {
      const current = this._viewport.yAxes.get(id);
      if (current) {
        current.min = axis.min;
        current.max = axis.max;
      }
    }
  }

  /**
   * Undo the last viewport change. Restores the previous viewport snapshot.
   */
  undoViewport(): void {
    if (this._viewportHistoryIndex > 0) {
      this._viewportHistoryIndex--;
      this._restoreViewportSnapshot(this._viewportHistoryIndex);
    }
  }

  /**
   * Redo a previously undone viewport change.
   */
  redoViewport(): void {
    if (this._viewportHistoryIndex < this._viewportHistory.length - 1) {
      this._viewportHistoryIndex++;
      this._restoreViewportSnapshot(this._viewportHistoryIndex);
    }
  }

  /** Read-only access to viewport history length (for testing). */
  get viewportHistoryLength(): number {
    return this._viewportHistory.length;
  }

  /** Read-only access to viewport history index (for testing). */
  get viewportHistoryIndex(): number {
    return this._viewportHistoryIndex;
  }

  // -------------------------------------------------------------------------
  // Signal Visibility (task 11.12, Req 10.16)
  // -------------------------------------------------------------------------

  /**
   * Toggle visibility of the signal at the given index (0-based order in _signals).
   * Hidden signals are skipped during rendering.
   */
  toggleSignalVisibility(index: number): void {
    const keys = Array.from(this._signals.keys());
    if (index < 0 || index >= keys.length) return;
    const name = keys[index];
    if (this._hiddenSignals.has(name)) {
      this._hiddenSignals.delete(name);
    } else {
      this._hiddenSignals.add(name);
    }
  }

  /**
   * Show all signals (clear hidden set).
   */
  showAllSignals(): void {
    this._hiddenSignals.clear();
  }

  /** Read-only access to hidden signals set (for testing). */
  get hiddenSignals(): ReadonlySet<string> {
    return this._hiddenSignals;
  }

  // -------------------------------------------------------------------------
  // Viewport Hash (task 11.12, Property 28)
  // -------------------------------------------------------------------------

  /**
   * Produce a deterministic string hash of the current viewport state.
   * Used for caching grid/axis layers and for Property 28 testing.
   */
  hashViewport(): string {
    const parts: string[] = [
      this._viewport.xMin.toString(),
      this._viewport.xMax.toString(),
    ];
    // Sort axis IDs for determinism
    const sortedIds = Array.from(this._viewport.yAxes.keys()).sort();
    for (const id of sortedIds) {
      const axis = this._viewport.yAxes.get(id)!;
      parts.push(`${id}:${axis.min}:${axis.max}`);
    }
    return parts.join('|');
  }

  /**
   * Start a spring-animated pan by the given pixel deltas.
   * The spring smoothly interpolates the viewport offset over subsequent frames.
   */
  animatePan(deltaX: number, deltaY: number): void {
    const canvas = this._layers.get('data');
    if (!canvas) return;

    const { stiffness, damping, mass } = this._config.easingConfig;
    const xRange = this._viewport.xMax - this._viewport.xMin;
    const xScale = xRange / canvas.width;

    // Convert pixel delta to data-coordinate delta
    const dataX = -deltaX * xScale;

    if (!this._panSpringX) {
      this._panSpringX = new SpringSimulation(0, stiffness, damping, mass);
    }
    // Accumulate: shift target by the new delta
    this._panSpringX.setTarget(this._panSpringX.getValue() + dataX);

    // Y pan (use first axis scale as representative)
    const firstAxis = this._viewport.yAxes.values().next().value as YAxisState | undefined;
    if (firstAxis) {
      const yRange = firstAxis.max - firstAxis.min;
      const yScale = yRange / canvas.height;
      const dataY = deltaY * yScale;

      if (!this._panSpringY) {
        this._panSpringY = new SpringSimulation(0, stiffness, damping, mass);
      }
      this._panSpringY.setTarget(this._panSpringY.getValue() + dataY);
    }

    this._lastSpringTime = performance.now();
  }

  /**
   * Start a spring-animated zoom by the given factor around centerX (pixels).
   * The spring smoothly interpolates the zoom level over subsequent frames.
   */
  animateZoom(factor: number, centerX: number): void {
    const { stiffness, damping, mass } = this._config.easingConfig;

    if (!this._zoomSpring) {
      this._zoomSpring = new SpringSimulation(1, stiffness, damping, mass);
    }

    // Accumulate: multiply current target by the new factor
    const currentTarget = this._zoomSpring.getValue();
    this._zoomSpring.setTarget(currentTarget * factor);
    this._zoomCenterX = centerX;
    this._lastSpringTime = performance.now();
  }

  /**
   * Handle a pinch-to-zoom gesture (Req 10.6).
   * @param scale - Zoom scale factor (>1 = zoom in, <1 = zoom out)
   * @param centerX - Pinch midpoint X in canvas pixels
   * @param centerY - Pinch midpoint Y in canvas pixels
   */
  handlePinchZoom(scale: number, centerX: number, centerY: number): void {
    this.zoom(scale, centerX, centerY);
  }

  /**
   * Handle a two-finger pan gesture (Req 10.6).
   * @param deltaX - Horizontal pan delta in canvas pixels
   * @param deltaY - Vertical pan delta in canvas pixels
   */
  handleTwoFingerPan(deltaX: number, deltaY: number): void {
    this.pan(deltaX, deltaY);
  }

  /**
   * Render all layers. Called automatically by the rAF loop,
   * but can also be called manually.
   */
  render(): void {
    if (this._disposed) return;
    this._renderGrid();
    this._renderData();
    this._renderAxes();
    this._renderCrosshair();
    this._renderMarkers();
    this._renderMinimap();
  }

  /**
   * Clean up all WebGL resources, remove overlay canvases, stop render loop.
   */
  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;

    // Detach mouse/wheel listeners
    this._detachInteractionHandlers();
    this._detachKeyboardHandler();
    this._detachMinimapHandlers();

    // Stop render loop
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }

    // Clean up WebGL resources
    const gl = this._gl;
    if (gl) {
      for (const [, state] of this._signals) {
        if (state.vertexBuffer) {
          gl.deleteBuffer(state.vertexBuffer);
          state.vertexBuffer = null;
        }
      }
      if (this._program) {
        gl.deleteProgram(this._program);
        this._program = null;
      }
      // Lose context to free GPU resources
      const loseCtx = gl.getExtension('WEBGL_lose_context');
      if (loseCtx) {
        loseCtx.loseContext();
      }
    }
    this._gl = null;
    this._shaderLocations = null;

    // Remove overlay canvases (not the original data canvas)
    for (const [name, canvas] of this._layers) {
      if (name !== 'data' && canvas.parentElement) {
        canvas.parentElement.removeChild(canvas);
      }
    }
    this._layers.clear();
    this._canvas2dContexts.clear();
    this._signals.clear();
  }

  // -------------------------------------------------------------------------
  // Layer Setup
  // -------------------------------------------------------------------------

  /**
   * Create the multi-layer canvas stack. The provided canvas becomes the
   * WebGL data layer. Overlay canvases are created for grid, axes,
   * crosshair, and minimap (all Canvas 2D).
   */
  private _setupLayers(dataCanvas: HTMLCanvasElement): void {
    // Ensure container has relative positioning for absolute overlays
    const containerStyle = this._container.style;
    if (!containerStyle.position || containerStyle.position === 'static') {
      containerStyle.position = 'relative';
    }

    for (const layerName of LAYER_ORDER) {
      if (layerName === 'data') {
        // Use the provided canvas for WebGL
        this._applyLayerStyle(dataCanvas, LAYER_ORDER.indexOf('data'));
        this._layers.set('data', dataCanvas);
      } else {
        // Create overlay Canvas 2D layers
        const canvas = document.createElement('canvas');
        canvas.width = dataCanvas.width || 800;
        canvas.height = dataCanvas.height || 400;
        this._applyLayerStyle(canvas, LAYER_ORDER.indexOf(layerName));

        // Overlay layers should not capture pointer events (pass through)
        if (layerName !== 'crosshair' && layerName !== 'minimap') {
          canvas.style.pointerEvents = 'none';
        }

        // Position minimap at the bottom of the container, 40px tall
        if (layerName === 'minimap') {
          canvas.height = MINIMAP_HEIGHT;
          canvas.style.top = 'auto';
          canvas.style.bottom = '0';
          canvas.style.height = `${MINIMAP_HEIGHT}px`;
        }

        this._container.appendChild(canvas);
        this._layers.set(layerName, canvas);

        const ctx = canvas.getContext('2d');
        if (ctx) {
          this._canvas2dContexts.set(layerName, ctx);
        }
      }
    }
  }

  private _applyLayerStyle(canvas: HTMLCanvasElement, zIndex: number): void {
    const style = canvas.style;
    style.position = 'absolute';
    style.left = '0';
    style.top = '0';
    style.width = '100%';
    style.height = '100%';
    style.zIndex = String(zIndex);
  }

  // -------------------------------------------------------------------------
  // WebGL Initialization
  // -------------------------------------------------------------------------

  private _initWebGL(): void {
    const canvas = this._layers.get('data');
    if (!canvas) return;

    const gl = canvas.getContext('webgl', {
      antialias: true,
      alpha: true,
      premultipliedAlpha: false,
    });
    if (!gl) {
      throw new Error('WebGL not supported. A Chromium-based browser is required.');
    }
    this._gl = gl;

    // Compile shaders and create program
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
    this._program = createProgram(gl, vs, fs);

    // Clean up individual shaders (attached to program, no longer needed)
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    // Cache uniform/attribute locations
    const program = this._program;
    const getUniform = (name: string): WebGLUniformLocation => {
      const loc = gl.getUniformLocation(program, name);
      if (!loc) throw new Error(`Uniform '${name}' not found`);
      return loc;
    };

    this._shaderLocations = {
      a_position: gl.getAttribLocation(program, 'a_position'),
      u_xMin: getUniform('u_xMin'),
      u_xMax: getUniform('u_xMax'),
      u_yMin: getUniform('u_yMin'),
      u_yMax: getUniform('u_yMax'),
      u_color: getUniform('u_color'),
    };

    // Enable blending for transparent overlays
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  // -------------------------------------------------------------------------
  // Render Loop
  // -------------------------------------------------------------------------

  private _startRenderLoop(): void {
    const loop = (now: number): void => {
      if (this._disposed) return;
      this._rafId = requestAnimationFrame(loop);

      // Tick spring animations every frame (independent of render throttle)
      this._tickSpringAnimations(now);

      // Throttle to configured refresh rate
      const frameInterval = 1000 / this._config.refreshRate;
      const elapsed = now - this._lastFrameTime;
      if (elapsed < frameInterval) return;
      this._lastFrameTime = now - (elapsed % frameInterval);

      if (!this._paused) {
        this.render();
      }
    };

    this._rafId = requestAnimationFrame(loop);
  }

  /**
   * Advance active spring animations and apply their deltas to the viewport.
   * Called every rAF frame for smooth 60fps animation regardless of render throttle.
   */
  private _tickSpringAnimations(now: number): void {
    const dt = this._lastSpringTime > 0
      ? Math.min((now - this._lastSpringTime) / 1000, 0.05) // cap at 50ms to avoid instability
      : 0;
    this._lastSpringTime = now;

    let anyActive = false;

    // Pan spring X
    if (this._panSpringX && !this._panSpringX.isSettled()) {
      const prevVal = this._panSpringX.getValue();
      this._panSpringX.step(dt);
      const delta = this._panSpringX.getValue() - prevVal;
      this._viewport.xMin += delta;
      this._viewport.xMax += delta;
      anyActive = true;

      if (this._panSpringX.isSettled()) {
        this._panSpringX = null;
      }
    }

    // Pan spring Y
    if (this._panSpringY && !this._panSpringY.isSettled()) {
      const prevVal = this._panSpringY.getValue();
      this._panSpringY.step(dt);
      const delta = this._panSpringY.getValue() - prevVal;
      for (const [, axis] of this._viewport.yAxes) {
        axis.min += delta;
        axis.max += delta;
      }
      anyActive = true;

      if (this._panSpringY.isSettled()) {
        this._panSpringY = null;
      }
    }

    // Zoom spring
    if (this._zoomSpring && !this._zoomSpring.isSettled()) {
      const prevVal = this._zoomSpring.getValue();
      this._zoomSpring.step(dt);
      const newVal = this._zoomSpring.getValue();

      // Compute incremental zoom factor from previous to current spring value
      if (prevVal !== 0) {
        const incrementalFactor = newVal / prevVal;
        this.zoom(incrementalFactor, this._zoomCenterX);
      }
      anyActive = true;

      if (this._zoomSpring.isSettled()) {
        this._zoomSpring = null;
      }
    }

    // Force a render if springs are active (even when paused, animations should show)
    if (anyActive) {
      this.render();
    }
  }

  // -------------------------------------------------------------------------
  // Grid Layer (Canvas 2D)
  // -------------------------------------------------------------------------

  private _renderGrid(): void {
    const ctx = this._canvas2dContexts.get('grid');
    const canvas = this._layers.get('grid');
    if (!ctx || !canvas) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(128, 128, 128, 0.15)';
    ctx.lineWidth = 1;

    // Vertical grid lines (time axis)
    const xRange = this._viewport.xMax - this._viewport.xMin;
    const xStep = this._niceStep(xRange, w / 80);
    const xStart = Math.ceil(this._viewport.xMin / xStep) * xStep;

    ctx.beginPath();
    for (let x = xStart; x <= this._viewport.xMax; x += xStep) {
      const px = ((x - this._viewport.xMin) / xRange) * w;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
    }
    ctx.stroke();

    // Horizontal grid lines (use first Y axis)
    const firstAxis = this._viewport.yAxes.values().next().value as YAxisState | undefined;
    if (firstAxis) {
      const yRange = firstAxis.max - firstAxis.min;
      const yStep = this._niceStep(yRange, h / 60);
      const yStart = Math.ceil(firstAxis.min / yStep) * yStep;

      ctx.beginPath();
      for (let y = yStart; y <= firstAxis.max; y += yStep) {
        const py = h - ((y - firstAxis.min) / yRange) * h;
        ctx.moveTo(0, py);
        ctx.lineTo(w, py);
      }
      ctx.stroke();
    }
  }

  // -------------------------------------------------------------------------
  // Data Layer (WebGL)
  // -------------------------------------------------------------------------

  private _renderData(): void {
    const gl = this._gl;
    const program = this._program;
    const locs = this._shaderLocations;
    if (!gl || !program || !locs) return;

    const canvas = this._layers.get('data');
    if (!canvas) return;

    // Sync canvas resolution to display size
    if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
      canvas.width = canvas.clientWidth;
      canvas.height = canvas.clientHeight;
    }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);

    // Set X axis viewport uniforms (shared across all signals)
    gl.uniform1f(locs.u_xMin, this._viewport.xMin);
    gl.uniform1f(locs.u_xMax, this._viewport.xMax);

    for (const [signalName, state] of this._signals) {
      if (state.store.length === 0) continue;

      // Skip hidden signals (task 11.12, Req 10.16)
      if (this._hiddenSignals.has(signalName)) continue;

      const yAxis = this._viewport.yAxes.get(state.config.yAxisId);
      if (!yAxis) continue;

      gl.uniform1f(locs.u_yMin, yAxis.min);
      gl.uniform1f(locs.u_yMax, yAxis.max);

      const [r, g, b, a] = parseColor(state.config.color);
      gl.uniform4f(locs.u_color, r, g, b, a);

      // Rebuild vertex buffer if data changed (STATIC_DRAW)
      if (state.dirty) {
        this._rebuildVertexBuffer(state);
        state.dirty = false;
      }

      if (state.vertexBuffer && state.vertexCount > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, state.vertexBuffer);
        gl.enableVertexAttribArray(locs.a_position);
        gl.vertexAttribPointer(locs.a_position, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.LINE_STRIP, 0, state.vertexCount);
      }
    }
  }

  /**
   * Rebuild vertex buffer from data store using viewport culling
   * via binary search, then upload with STATIC_DRAW.
   */
  private _rebuildVertexBuffer(state: SignalRenderState): void {
    const gl = this._gl;
    if (!gl) return;

    const xMin = this._viewport.xMin;
    const xMax = this._viewport.xMax;
    const pushed = state.store.pushedSinceSync;
    const viewportChanged = xMin !== state.lastXMin || xMax !== state.lastXMax;

    // --- Incremental path ---
    // If the buffer already exists, viewport hasn't changed, and we only
    // appended new data, upload just the new points via bufferSubData.
    if (
      state.vertexBuffer &&
      state.vertexCount > 0 &&
      !viewportChanged &&
      pushed > 0
    ) {
      // New points are at the tail of the store
      const storeLen = state.store.length;
      const newStart = storeLen - pushed;
      const ts = state.store.timestamps;
      const vals = state.store.values;

      // Only upload points that fall within the current viewport
      let uploadStart = newStart;
      while (uploadStart < storeLen && ts[uploadStart] < xMin) uploadStart++;
      let uploadEnd = storeLen;
      while (uploadEnd > uploadStart && ts[uploadEnd - 1] > xMax) uploadEnd--;

      const uploadCount = uploadEnd - uploadStart;

      if (uploadCount > 0) {
        const totalNeeded = state.vertexCount + uploadCount;

        // Check if GPU buffer has room; if not, reallocate with headroom
        if (totalNeeded > state.gpuCapacity) {
          const newCapacity = Math.max(totalNeeded * 2, state.gpuCapacity * 2);
          const newData = new Float32Array(newCapacity * 2);

          // Copy existing GPU data by re-reading from store (old range)
          const oldLen = state.vertexCount;
          const oldStart = storeLen - pushed - oldLen;
          for (let i = 0; i < oldLen; i++) {
            const idx = Math.max(0, oldStart + i);
            newData[i * 2] = ts[idx];
            newData[i * 2 + 1] = vals[idx];
          }
          // Append new data
          for (let i = 0; i < uploadCount; i++) {
            const idx = uploadStart + i;
            newData[(oldLen + i) * 2] = ts[idx];
            newData[(oldLen + i) * 2 + 1] = vals[idx];
          }

          gl.bindBuffer(gl.ARRAY_BUFFER, state.vertexBuffer);
          gl.bufferData(gl.ARRAY_BUFFER, newData.subarray(0, totalNeeded * 2), gl.DYNAMIC_DRAW);
          state.gpuCapacity = newCapacity;
          state.vertexCount = totalNeeded;
        } else {
          // Incremental upload — bufferSubData for just the new points
          const newVertexData = new Float32Array(uploadCount * 2);
          for (let i = 0; i < uploadCount; i++) {
            const idx = uploadStart + i;
            newVertexData[i * 2] = ts[idx];
            newVertexData[i * 2 + 1] = vals[idx];
          }

          gl.bindBuffer(gl.ARRAY_BUFFER, state.vertexBuffer);
          gl.bufferSubData(
            gl.ARRAY_BUFFER,
            state.vertexCount * 2 * Float32Array.BYTES_PER_ELEMENT,
            newVertexData,
          );
          state.vertexCount += uploadCount;
        }
      }

      state.store.markSynced();
      return;
    }

    // --- Full rebuild path ---
    // Viewport changed, no existing buffer, or store was cleared.
    const { timestamps, values } = state.store.getRange(xMin, xMax);
    const count = timestamps.length;

    if (count === 0) {
      state.vertexCount = 0;
      state.store.markSynced();
      state.lastXMin = xMin;
      state.lastXMax = xMax;
      return;
    }

    // Interleave into Float32Array: [x0, y0, x1, y1, ...]
    // Allocate with 2x headroom for future incremental appends
    const capacity = count * 2;
    const vertexData = new Float32Array(capacity * 2);
    for (let i = 0; i < count; i++) {
      vertexData[i * 2] = timestamps[i];
      vertexData[i * 2 + 1] = values[i];
    }

    if (!state.vertexBuffer) {
      state.vertexBuffer = gl.createBuffer();
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, state.vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertexData, gl.DYNAMIC_DRAW);
    state.vertexCount = count;
    state.gpuCapacity = capacity;
    state.lastXMin = xMin;
    state.lastXMax = xMax;
    state.store.markSynced();
  }

  // -------------------------------------------------------------------------
  // Axes Layer (Canvas 2D)
  // -------------------------------------------------------------------------

  private _renderAxes(): void {
    const ctx = this._canvas2dContexts.get('axes');
    const canvas = this._layers.get('axes');
    if (!ctx || !canvas) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(200, 200, 200, 0.9)';
    ctx.font = '11px monospace';
    ctx.textBaseline = 'top';

    // X axis labels (time)
    const xRange = this._viewport.xMax - this._viewport.xMin;
    const xStep = this._niceStep(xRange, w / 80);
    const xStart = Math.ceil(this._viewport.xMin / xStep) * xStep;

    for (let x = xStart; x <= this._viewport.xMax; x += xStep) {
      const px = ((x - this._viewport.xMin) / xRange) * w;
      const label = x.toFixed(this._decimalPlaces(xStep));
      ctx.fillText(label, px + 2, h - 14);
    }

    // Y axis labels (first axis, left side)
    const firstAxis = this._viewport.yAxes.values().next().value as YAxisState | undefined;
    if (firstAxis) {
      ctx.textBaseline = 'middle';
      const yRange = firstAxis.max - firstAxis.min;
      const yStep = this._niceStep(yRange, h / 60);
      const yStart = Math.ceil(firstAxis.min / yStep) * yStep;

      for (let y = yStart; y <= firstAxis.max; y += yStep) {
        const py = h - ((y - firstAxis.min) / yRange) * h;
        const label = y.toFixed(this._decimalPlaces(yStep));
        ctx.fillText(label, 4, py);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Interaction Handlers (task 11.2)
  // -------------------------------------------------------------------------

  /**
   * Attach mouse event listeners to the crosshair canvas (top interactive layer).
   * Left-drag → pan, Right-drag → zoom selection, Scroll → zoom, DblClick → auto-fit.
   */
  private _attachInteractionHandlers(): void {
    const crosshair = this._layers.get('crosshair');
    if (!crosshair) return;

    const onMouseDown = (e: MouseEvent): void => {
      if (this._disposed) return;
      const rect = crosshair.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      // Ctrl+click → marker interactions (task 11.10)
      if (e.ctrlKey && e.button === 0) {
        const canvas = this._layers.get('data');
        if (canvas) {
          const xRange = this._viewport.xMax - this._viewport.xMin;
          // Check if clicking near an existing marker → start drag
          const hitMarker = this._findMarkerAtPixel(x, canvas.width);
          if (hitMarker) {
            this._markerDrag = { markerId: hitMarker.id, startX: x };
          } else {
            // Place new marker
            const time = this._viewport.xMin + (x / canvas.width) * xRange;
            this.addMarker(time);
          }
        }
        return;
      }

      // Shift+click → place delta cursor B (task 11.8)
      if (e.shiftKey && e.button === 0) {
        const canvas = this._layers.get('data');
        if (canvas) {
          const xRange = this._viewport.xMax - this._viewport.xMin;
          const time = this._viewport.xMin + (x / canvas.width) * xRange;
          this._cursorB = { time, pixelX: x };
        }
        return;
      }

      if (e.button === 0) {
        // Left-drag → pan
        this._drag = { mode: 'pan', startX: x, startY: y, lastX: x, lastY: y };
      } else if (e.button === 2) {
        // Right-drag → zoom selection
        this._drag = { mode: 'zoom-select', startX: x, startY: y, lastX: x, lastY: y };
      }
    };

    const onMouseMove = (e: MouseEvent): void => {
      if (this._disposed) return;
      const rect = crosshair.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      // Ctrl+drag marker repositioning (task 11.10)
      if (this._markerDrag && e.ctrlKey) {
        const canvas = this._layers.get('data');
        if (canvas) {
          const xRange = this._viewport.xMax - this._viewport.xMin;
          const time = this._viewport.xMin + (x / canvas.width) * xRange;
          this.updateMarkerTime(this._markerDrag.markerId, time);
        }
        return;
      }

      if (this._drag) {
        // Hide crosshair during drag
        this._crosshairVisible = false;

        if (this._drag.mode === 'pan') {
          const dx = x - this._drag.lastX;
          const dy = y - this._drag.lastY;
          this.pan(dx, dy);
          this._drag.lastX = x;
          this._drag.lastY = y;
        } else if (this._drag.mode === 'zoom-select') {
          this._drag.lastX = x;
          this._drag.lastY = y;
          this._renderZoomSelection();
        }
      } else {
        // No drag — update crosshair position
        this._crosshairMouseX = x;
        this._crosshairMouseY = y;
        this._crosshairVisible = true;
        this._renderCrosshair();
      }
    };

    const onMouseLeave = (_e: MouseEvent): void => {
      if (this._disposed) return;
      this._crosshairVisible = false;
      this._crosshairMouseX = -1;
      this._crosshairMouseY = -1;
      if (!this._drag) {
        this._clearCrosshairOverlay();
      }
    };

    const onMouseUp = (e: MouseEvent): void => {
      if (this._disposed) return;

      // End marker drag (task 11.10)
      if (this._markerDrag) {
        this._markerDrag = null;
        return;
      }

      if (!this._drag) return;
      const rect = crosshair.getBoundingClientRect();
      const x = e.clientX - rect.left;

      if (this._drag.mode === 'zoom-select') {
        // Clear the selection overlay
        this._clearCrosshairOverlay();

        // Compute time range from pixel selection
        const canvas = this._layers.get('data');
        if (canvas) {
          const xRange = this._viewport.xMax - this._viewport.xMin;
          const minPx = Math.min(this._drag.startX, x);
          const maxPx = Math.max(this._drag.startX, x);

          // Only zoom if selection is at least 4px wide
          if (maxPx - minPx >= 4) {
            const t0 = this._viewport.xMin + (minPx / canvas.width) * xRange;
            const t1 = this._viewport.xMin + (maxPx / canvas.width) * xRange;
            this.zoomToTimeRange(t0, t1);
          }
        }
      } else if (this._drag.mode === 'pan') {
        // Push snapshot after pan completes (not during continuous drag)
        this._pushViewportSnapshot();
      }

      this._drag = null;
    };

    const onWheel = (e: WheelEvent): void => {
      if (this._disposed) return;
      e.preventDefault();

      const rect = crosshair.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      // Zoom factor from scroll delta
      const factor = Math.pow(SCROLL_ZOOM_SENSITIVITY, -e.deltaY);
      this.zoom(factor, x, y);
    };

    const onDblClick = (_e: MouseEvent): void => {
      if (this._disposed) return;
      this.autoFit();
    };

    const onContextMenu = (e: MouseEvent): void => {
      e.preventDefault();
      // Right-click near a marker → delete it (task 11.10)
      if (this._disposed) return;
      const canvas = this._layers.get('data');
      if (!canvas) return;
      const rect = crosshair.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const hitMarker = this._findMarkerAtPixel(x, canvas.width);
      if (hitMarker) {
        this.removeMarker(hitMarker.id);
      }
    };

    // ----- Touch gesture handlers (task 11.5, Req 10.6) -----

    const onTouchStart = (e: TouchEvent): void => {
      if (this._disposed || !this._config.touchEnabled) return;
      if (e.touches.length === 2) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const rect = crosshair.getBoundingClientRect();
        const x0 = t0.clientX - rect.left;
        const y0 = t0.clientY - rect.top;
        const x1 = t1.clientX - rect.left;
        const y1 = t1.clientY - rect.top;

        this._touchState = {
          active: true,
          lastDistance: Math.hypot(x1 - x0, y1 - y0),
          lastMidX: (x0 + x1) / 2,
          lastMidY: (y0 + y1) / 2,
        };
      }
    };

    const onTouchMove = (e: TouchEvent): void => {
      if (this._disposed || !this._config.touchEnabled || !this._touchState.active) return;
      if (e.touches.length !== 2) return;
      e.preventDefault();

      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const rect = crosshair.getBoundingClientRect();
      const x0 = t0.clientX - rect.left;
      const y0 = t0.clientY - rect.top;
      const x1 = t1.clientX - rect.left;
      const y1 = t1.clientY - rect.top;

      const distance = Math.hypot(x1 - x0, y1 - y0);
      const midX = (x0 + x1) / 2;
      const midY = (y0 + y1) / 2;

      // Pinch-to-zoom: distance change → zoom factor around midpoint
      if (this._touchState.lastDistance > 0) {
        const scale = distance / this._touchState.lastDistance;
        this.handlePinchZoom(scale, midX, midY);
      }

      // Two-finger pan: midpoint movement → pan delta
      const deltaX = midX - this._touchState.lastMidX;
      const deltaY = midY - this._touchState.lastMidY;
      this.handleTwoFingerPan(deltaX, deltaY);

      this._touchState.lastDistance = distance;
      this._touchState.lastMidX = midX;
      this._touchState.lastMidY = midY;
    };

    const onTouchEnd = (_e: TouchEvent): void => {
      this._touchState.active = false;
    };

    const onTouchCancel = (_e: TouchEvent): void => {
      this._touchState.active = false;
    };

    crosshair.addEventListener('mousedown', onMouseDown);
    crosshair.addEventListener('mousemove', onMouseMove);
    crosshair.addEventListener('mouseup', onMouseUp);
    crosshair.addEventListener('mouseleave', onMouseLeave);
    crosshair.addEventListener('wheel', onWheel, { passive: false });
    crosshair.addEventListener('dblclick', onDblClick);
    crosshair.addEventListener('contextmenu', onContextMenu);

    // Touch gesture listeners (task 11.5)
    crosshair.addEventListener('touchstart', onTouchStart, { passive: false });
    crosshair.addEventListener('touchmove', onTouchMove, { passive: false });
    crosshair.addEventListener('touchend', onTouchEnd);
    crosshair.addEventListener('touchcancel', onTouchCancel);

    // Also listen for mouseup on window to handle drag release outside canvas
    window.addEventListener('mouseup', onMouseUp);

    this._boundHandlers = {
      onMouseDown,
      onMouseMove,
      onMouseUp,
      onMouseLeave,
      onWheel,
      onDblClick,
      onContextMenu,
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    };

    // Make crosshair canvas focusable for keyboard shortcuts (task 11.12, Req 10.16)
    crosshair.setAttribute('tabindex', '0');
    crosshair.style.outline = 'none';

    this._attachKeyboardHandler();
  }

  // -------------------------------------------------------------------------
  // Keyboard Shortcuts (task 11.12, Req 10.16)
  // -------------------------------------------------------------------------

  /**
   * Attach keyboard event listener to the crosshair canvas.
   * Shortcuts: Ctrl+Z (undo), Ctrl+Shift+Z (redo), Home (auto-fit),
   * arrows (pan), +/- (zoom), 1-9 (toggle channels), 0 (show all),
   * M (marker), B (cursor B), C (clear cursor B), Escape (deselect).
   */
  private _attachKeyboardHandler(): void {
    const crosshair = this._layers.get('crosshair');
    if (!crosshair) return;

    const onKeyDown = (e: KeyboardEvent): void => {
      if (this._disposed) return;

      const canvas = this._layers.get('data');
      const w = canvas?.width ?? 800;
      const h = canvas?.height ?? 400;

      // Ctrl+Shift+Z → redo (check before Ctrl+Z)
      if (e.ctrlKey && e.shiftKey && e.key === 'Z') {
        e.preventDefault();
        this.redoViewport();
        return;
      }

      // Ctrl+Z → undo
      if (e.ctrlKey && !e.shiftKey && e.key === 'z') {
        e.preventDefault();
        this.undoViewport();
        return;
      }

      // Don't process other shortcuts if ctrl/alt/meta is held
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      switch (e.key) {
        case 'Home':
          e.preventDefault();
          this.autoFit();
          break;

        case 'ArrowLeft':
          e.preventDefault();
          this.pan(w * 0.1, 0);
          this._pushViewportSnapshot();
          break;

        case 'ArrowRight':
          e.preventDefault();
          this.pan(-w * 0.1, 0);
          this._pushViewportSnapshot();
          break;

        case 'ArrowUp':
          e.preventDefault();
          this.pan(0, -h * 0.1);
          this._pushViewportSnapshot();
          break;

        case 'ArrowDown':
          e.preventDefault();
          this.pan(0, h * 0.1);
          this._pushViewportSnapshot();
          break;

        case '+':
        case '=':
          e.preventDefault();
          this.zoom(1.2, w / 2, h / 2);
          this._pushViewportSnapshot();
          break;

        case '-':
          e.preventDefault();
          this.zoom(1 / 1.2, w / 2, h / 2);
          this._pushViewportSnapshot();
          break;

        case '1': case '2': case '3': case '4': case '5':
        case '6': case '7': case '8': case '9': {
          const idx = parseInt(e.key, 10) - 1;
          this.toggleSignalVisibility(idx);
          break;
        }

        case '0':
          this.showAllSignals();
          break;

        case 'm':
        case 'M': {
          // Add marker at viewport center
          const centerTime = (this._viewport.xMin + this._viewport.xMax) / 2;
          this.addMarker(centerTime);
          break;
        }

        case 'b':
        case 'B': {
          // Place cursor B at viewport center
          const centerTime = (this._viewport.xMin + this._viewport.xMax) / 2;
          this._cursorB = { time: centerTime, pixelX: w / 2 };
          break;
        }

        case 'c':
        case 'C':
          this.clearCursorB();
          break;

        case 'Escape':
          this.clearCursorB();
          this._markerDrag = null;
          break;
      }
    };

    crosshair.addEventListener('keydown', onKeyDown);
    this._boundKeyHandler = onKeyDown;
  }

  /** Remove keyboard event listener. */
  private _detachKeyboardHandler(): void {
    if (!this._boundKeyHandler) return;
    const crosshair = this._layers.get('crosshair');
    if (crosshair) {
      crosshair.removeEventListener('keydown', this._boundKeyHandler);
    }
    this._boundKeyHandler = null;
  }

  /** Remove all interaction event listeners. */
  private _detachInteractionHandlers(): void {
    if (!this._boundHandlers) return;
    const crosshair = this._layers.get('crosshair');
    if (crosshair) {
      crosshair.removeEventListener('mousedown', this._boundHandlers.onMouseDown);
      crosshair.removeEventListener('mousemove', this._boundHandlers.onMouseMove);
      crosshair.removeEventListener('mouseup', this._boundHandlers.onMouseUp);
      crosshair.removeEventListener('mouseleave', this._boundHandlers.onMouseLeave);
      crosshair.removeEventListener('wheel', this._boundHandlers.onWheel);
      crosshair.removeEventListener('dblclick', this._boundHandlers.onDblClick);
      crosshair.removeEventListener('contextmenu', this._boundHandlers.onContextMenu);
      // Touch gesture listeners (task 11.5)
      crosshair.removeEventListener('touchstart', this._boundHandlers.onTouchStart);
      crosshair.removeEventListener('touchmove', this._boundHandlers.onTouchMove);
      crosshair.removeEventListener('touchend', this._boundHandlers.onTouchEnd);
      crosshair.removeEventListener('touchcancel', this._boundHandlers.onTouchCancel);
    }
    window.removeEventListener('mouseup', this._boundHandlers.onMouseUp);
    this._boundHandlers = null;
    this._drag = null;
    this._touchState = { active: false, lastDistance: 0, lastMidX: 0, lastMidY: 0 };
  }

  // -------------------------------------------------------------------------
  // Crosshair Layer (Canvas 2D) — task 11.6
  // -------------------------------------------------------------------------

  /**
   * Render crosshair overlay: vertical + horizontal lines at mouse position,
   * nearest-sample dots per signal, and grouped readouts by Y-axis.
   */
  private _renderCrosshair(): void {
    const ctx = this._canvas2dContexts.get('crosshair');
    const canvas = this._layers.get('crosshair');
    if (!ctx || !canvas) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (!this._crosshairVisible || this._drag) return;

    const mx = this._crosshairMouseX;
    const my = this._crosshairMouseY;
    if (mx < 0 || my < 0 || mx > w || my > h) return;

    // Convert pixel X to time coordinate
    const xRange = this._viewport.xMax - this._viewport.xMin;
    const queryTime = this._viewport.xMin + (mx / w) * xRange;

    // Draw vertical crosshair line
    ctx.strokeStyle = 'rgba(200, 200, 200, 0.5)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(mx, 0);
    ctx.lineTo(mx, h);
    ctx.stroke();

    // Draw horizontal crosshair line
    ctx.beginPath();
    ctx.moveTo(0, my);
    ctx.lineTo(w, my);
    ctx.stroke();
    ctx.setLineDash([]);

    // Find nearest sample per signal and group by Y-axis
    const readoutsByAxis = new Map<string, Array<{ name: string; time: number; value: number; color: string; px: number; py: number }>>();

    for (const [signalName, state] of this._signals) {
      const nearest = state.store.findNearestSample(queryTime);
      if (!nearest) continue;

      const yAxis = this._viewport.yAxes.get(state.config.yAxisId);
      if (!yAxis) continue;

      // Convert data coordinates to pixel coordinates
      const samplePx = ((nearest.timestamp - this._viewport.xMin) / xRange) * w;
      const yRange = yAxis.max - yAxis.min;
      const samplePy = h - ((nearest.value - yAxis.min) / yRange) * h;

      // Draw dot at nearest sample
      ctx.fillStyle = state.config.color;
      ctx.beginPath();
      ctx.arc(samplePx, samplePy, 4, 0, Math.PI * 2);
      ctx.fill();

      // Collect readout for grouping
      const axisId = state.config.yAxisId;
      let group = readoutsByAxis.get(axisId);
      if (!group) {
        group = [];
        readoutsByAxis.set(axisId, group);
      }
      group.push({
        name: signalName,
        time: nearest.timestamp,
        value: nearest.value,
        color: state.config.color,
        px: samplePx,
        py: samplePy,
      });
    }

    // --- Delta cursor B rendering (task 11.8) ---
    // Collect cursor B nearest samples for delta computation
    const cursorBSamples = new Map<string, { time: number; value: number }>();
    if (this._cursorB) {
      // Recompute cursor B pixel position from time (viewport may have changed)
      const bPx = ((this._cursorB.time - this._viewport.xMin) / xRange) * w;

      // Draw cursor B vertical dashed line (orange)
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 165, 0, 0.8)';
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 3]);
      ctx.beginPath();
      ctx.moveTo(bPx, 0);
      ctx.lineTo(bPx, h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Find nearest sample at cursor B time per signal
      for (const [signalName, state] of this._signals) {
        const nearest = state.store.findNearestSample(this._cursorB.time);
        if (nearest) {
          cursorBSamples.set(signalName, { time: nearest.timestamp, value: nearest.value });
        }
      }
    }

    // Render readout text grouped by Y-axis
    ctx.font = '11px monospace';
    ctx.textBaseline = 'top';
    let textY = 8;
    const textX = Math.min(mx + 12, w - 180);

    for (const [axisId, entries] of readoutsByAxis) {
      // Axis group header
      ctx.fillStyle = 'rgba(200, 200, 200, 0.7)';
      ctx.fillText(`[${axisId}]`, textX, textY);
      textY += 14;

      for (const entry of entries) {
        ctx.fillStyle = entry.color;
        const label = `${entry.name}: t=${entry.time.toFixed(4)} v=${entry.value.toFixed(2)}`;
        ctx.fillText(label, textX + 4, textY);
        textY += 14;

        // Delta readout if cursor B is set and has a sample for this signal
        const bSample = cursorBSamples.get(entry.name);
        if (bSample) {
          const deltaT = Math.abs(entry.time - bSample.time);
          const deltaV = Math.abs(entry.value - bSample.value);
          ctx.fillStyle = 'rgba(255, 165, 0, 0.9)';
          ctx.fillText(`  Δt=${deltaT.toFixed(4)} Δv=${deltaV.toFixed(2)}`, textX + 4, textY);
          textY += 14;
        }
      }
      textY += 4;
    }
  }

  /** Draw a translucent selection rectangle on the crosshair canvas during right-drag. */
  private _renderZoomSelection(): void {
    const ctx = this._canvas2dContexts.get('crosshair');
    const canvas = this._layers.get('crosshair');
    if (!ctx || !canvas || !this._drag || this._drag.mode !== 'zoom-select') return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const x0 = Math.min(this._drag.startX, this._drag.lastX);
    const x1 = Math.max(this._drag.startX, this._drag.lastX);
    const w = x1 - x0;

    // Semi-transparent blue selection band (full height)
    ctx.fillStyle = 'rgba(66, 133, 244, 0.15)';
    ctx.fillRect(x0, 0, w, canvas.height);

    // Selection edges
    ctx.strokeStyle = 'rgba(66, 133, 244, 0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.lineTo(x0, canvas.height);
    ctx.moveTo(x1, 0);
    ctx.lineTo(x1, canvas.height);
    ctx.stroke();
  }

  /** Clear the crosshair overlay canvas. */
  private _clearCrosshairOverlay(): void {
    const ctx = this._canvas2dContexts.get('crosshair');
    const canvas = this._layers.get('crosshair');
    if (ctx && canvas) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  // -------------------------------------------------------------------------
  // Event Markers (task 11.10, Req 10.9)
  // -------------------------------------------------------------------------

  /**
   * Find a marker whose pixel X position is within MARKER_HIT_THRESHOLD_PX
   * of the given pixel X coordinate. Returns the marker or null.
   */
  private _findMarkerAtPixel(pixelX: number, canvasWidth: number): EventMarker | null {
    if (canvasWidth <= 0) return null;
    const xRange = this._viewport.xMax - this._viewport.xMin;
    for (const marker of this._markers) {
      const markerPx = ((marker.time - this._viewport.xMin) / xRange) * canvasWidth;
      if (Math.abs(markerPx - pixelX) <= MARKER_HIT_THRESHOLD_PX) {
        return marker;
      }
    }
    return null;
  }

  /**
   * Render persistent event markers as dashed vertical lines with label flags
   * on the crosshair Canvas 2D layer.
   */
  private _renderMarkers(): void {
    if (this._markers.length === 0) return;

    const ctx = this._canvas2dContexts.get('crosshair');
    const canvas = this._layers.get('crosshair');
    if (!ctx || !canvas) return;

    const w = canvas.width;
    const h = canvas.height;
    const xRange = this._viewport.xMax - this._viewport.xMin;
    if (xRange <= 0) return;

    ctx.save();

    for (const marker of this._markers) {
      const px = ((marker.time - this._viewport.xMin) / xRange) * w;

      // Skip markers outside visible viewport
      if (px < -10 || px > w + 10) continue;

      // Dashed vertical line (green)
      ctx.strokeStyle = 'rgba(0, 200, 100, 0.8)';
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Label flag at top
      ctx.font = '10px monospace';
      const textWidth = ctx.measureText(marker.label).width;
      const flagW = textWidth + 8;
      const flagH = 16;
      const flagX = px - flagW / 2;
      const flagY = 2;

      // Flag background
      ctx.fillStyle = 'rgba(0, 200, 100, 0.9)';
      ctx.fillRect(flagX, flagY, flagW, flagH);

      // Flag text
      ctx.fillStyle = '#000';
      ctx.textBaseline = 'middle';
      ctx.fillText(marker.label, flagX + 4, flagY + flagH / 2);
    }

    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Minimap (Canvas 2D) — task 11.11, Req 10.10
  // -------------------------------------------------------------------------

  /**
   * Compute the full data extent (min/max time) across all signals.
   * Returns null if no data is present.
   */
  private _getFullDataExtent(): { min: number; max: number } | null {
    let globalMin = Infinity;
    let globalMax = -Infinity;

    for (const [, state] of this._signals) {
      if (state.store.length === 0) continue;
      const ts = state.store.timestamps;
      const first = ts[0];
      const last = ts[ts.length - 1];
      if (first < globalMin) globalMin = first;
      if (last > globalMax) globalMax = last;
    }

    if (!isFinite(globalMin) || !isFinite(globalMax)) return null;
    if (globalMin === globalMax) {
      globalMin -= 0.5;
      globalMax += 0.5;
    }
    return { min: globalMin, max: globalMax };
  }

  /**
   * Render the minimap overview strip: compressed waveform of the full dataset
   * with a draggable viewport rectangle showing the current visible range.
   */
  private _renderMinimap(): void {
    const ctx = this._canvas2dContexts.get('minimap');
    const minimapCanvas = this._layers.get('minimap');
    if (!ctx || !minimapCanvas) return;

    const w = minimapCanvas.width;
    const h = minimapCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const extent = this._getFullDataExtent();
    if (!extent) return;

    const dataRange = extent.max - extent.min;
    if (dataRange <= 0) return;

    // Background
    ctx.fillStyle = 'rgba(30, 30, 30, 0.8)';
    ctx.fillRect(0, 0, w, h);

    // Draw compressed waveform for each signal (downsample to ~1 point per pixel)
    for (const [, state] of this._signals) {
      if (state.store.length === 0) continue;

      const ts = state.store.timestamps;
      const vals = state.store.values;
      const count = state.store.length;

      // Find value range for this signal across all data
      let vMin = Infinity;
      let vMax = -Infinity;
      for (let i = 0; i < count; i++) {
        const v = vals[i];
        if (v < vMin) vMin = v;
        if (v > vMax) vMax = v;
      }
      if (!isFinite(vMin) || !isFinite(vMax)) continue;
      let vRange = vMax - vMin;
      if (vRange === 0) vRange = 1;

      // Downsample: pick one sample per pixel column
      ctx.strokeStyle = state.config.color;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();

      let started = false;
      const padding = 2; // top/bottom padding in pixels
      const drawH = h - padding * 2;

      for (let px = 0; px < w; px++) {
        // Map pixel to time
        const t = extent.min + (px / w) * dataRange;
        // Find nearest sample via binary search
        const nearest = state.store.findNearestSample(t);
        if (!nearest) continue;

        // Map value to minimap Y (inverted: top=max, bottom=min)
        const normalizedY = (nearest.value - vMin) / vRange;
        const py = h - padding - normalizedY * drawH;

        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
      ctx.globalAlpha = 1.0;
    }

    // Draw viewport rectangle showing current visible range
    const vpLeft = ((this._viewport.xMin - extent.min) / dataRange) * w;
    const vpRight = ((this._viewport.xMax - extent.min) / dataRange) * w;

    // Clamp to canvas bounds
    const clampedLeft = Math.max(0, Math.min(w, vpLeft));
    const clampedRight = Math.max(0, Math.min(w, vpRight));
    const clampedWidth = clampedRight - clampedLeft;

    if (clampedWidth > 0) {
      // Semi-transparent fill
      ctx.fillStyle = 'rgba(66, 133, 244, 0.25)';
      ctx.fillRect(clampedLeft, 0, clampedWidth, h);

      // Solid border
      ctx.strokeStyle = 'rgba(66, 133, 244, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(clampedLeft, 0, clampedWidth, h);

      // Resize handles: 4px wide zones at left and right edges
      ctx.fillStyle = 'rgba(66, 133, 244, 0.6)';
      ctx.fillRect(clampedLeft, 0, MINIMAP_RESIZE_HANDLE_WIDTH, h);
      ctx.fillRect(clampedRight - MINIMAP_RESIZE_HANDLE_WIDTH, 0, MINIMAP_RESIZE_HANDLE_WIDTH, h);
    }
  }

  /**
   * Attach mouse event listeners to the minimap canvas for viewport dragging.
   */
  private _attachMinimapHandlers(): void {
    const minimapCanvas = this._layers.get('minimap');
    if (!minimapCanvas) return;

    const onMouseDown = (e: MouseEvent): void => {
      if (this._disposed || e.button !== 0) return;
      const rect = minimapCanvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const w = minimapCanvas.width;

      const extent = this._getFullDataExtent();
      if (!extent) return;
      const dataRange = extent.max - extent.min;
      if (dataRange <= 0) return;

      const vpLeft = ((this._viewport.xMin - extent.min) / dataRange) * w;
      const vpRight = ((this._viewport.xMax - extent.min) / dataRange) * w;

      const startViewport = { xMin: this._viewport.xMin, xMax: this._viewport.xMax };

      // Check if clicking on left resize handle
      if (Math.abs(x - vpLeft) <= MINIMAP_RESIZE_HANDLE_WIDTH) {
        this._minimapDrag = { mode: 'resize-left', startX: x, startViewport };
        e.preventDefault();
        return;
      }

      // Check if clicking on right resize handle
      if (Math.abs(x - vpRight) <= MINIMAP_RESIZE_HANDLE_WIDTH) {
        this._minimapDrag = { mode: 'resize-right', startX: x, startViewport };
        e.preventDefault();
        return;
      }

      // Check if clicking inside viewport rectangle → pan
      if (x >= vpLeft && x <= vpRight) {
        this._minimapDrag = { mode: 'pan', startX: x, startViewport };
        e.preventDefault();
        return;
      }

      // Click outside viewport → jump viewport center to click position
      const clickTime = extent.min + (x / w) * dataRange;
      const vpRange = this._viewport.xMax - this._viewport.xMin;
      this._viewport.xMin = clickTime - vpRange / 2;
      this._viewport.xMax = clickTime + vpRange / 2;
      // Start panning from the new position
      this._minimapDrag = {
        mode: 'pan',
        startX: x,
        startViewport: { xMin: this._viewport.xMin, xMax: this._viewport.xMax },
      };
      e.preventDefault();
    };

    const onMouseMove = (e: MouseEvent): void => {
      if (this._disposed || !this._minimapDrag) return;
      const rect = minimapCanvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const w = minimapCanvas.width;

      const extent = this._getFullDataExtent();
      if (!extent) return;
      const dataRange = extent.max - extent.min;
      if (dataRange <= 0) return;

      const deltaPixels = x - this._minimapDrag.startX;
      const deltaTime = (deltaPixels / w) * dataRange;
      const sv = this._minimapDrag.startViewport;

      if (this._minimapDrag.mode === 'pan') {
        this._viewport.xMin = sv.xMin + deltaTime;
        this._viewport.xMax = sv.xMax + deltaTime;
      } else if (this._minimapDrag.mode === 'resize-left') {
        const newXMin = sv.xMin + deltaTime;
        // Ensure minimum viewport width (at least 1 pixel worth of data)
        const minWidth = dataRange / w;
        if (newXMin < sv.xMax - minWidth) {
          this._viewport.xMin = newXMin;
        }
      } else if (this._minimapDrag.mode === 'resize-right') {
        const newXMax = sv.xMax + deltaTime;
        const minWidth = dataRange / w;
        if (newXMax > sv.xMin + minWidth) {
          this._viewport.xMax = newXMax;
        }
      }
    };

    const onMouseUp = (_e: MouseEvent): void => {
      this._minimapDrag = null;
    };

    minimapCanvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    this._minimapBoundHandlers = { onMouseDown, onMouseMove, onMouseUp };
  }

  /** Remove minimap interaction event listeners. */
  private _detachMinimapHandlers(): void {
    if (!this._minimapBoundHandlers) return;
    const minimapCanvas = this._layers.get('minimap');
    if (minimapCanvas) {
      minimapCanvas.removeEventListener('mousedown', this._minimapBoundHandlers.onMouseDown);
    }
    window.removeEventListener('mousemove', this._minimapBoundHandlers.onMouseMove);
    window.removeEventListener('mouseup', this._minimapBoundHandlers.onMouseUp);
    this._minimapBoundHandlers = null;
    this._minimapDrag = null;
  }

  // -------------------------------------------------------------------------
  // Auto-Fit Helpers
  // -------------------------------------------------------------------------

  /**
   * Auto-fit all Y-axes to the data within [xMin, xMax] with 10% padding.
   * Each axis is fitted independently based on the signals assigned to it.
   */
  private _autoFitYAxes(xMin: number, xMax: number): void {
    // Collect per-axis min/max from signal data
    const axisBounds = new Map<string, { min: number; max: number }>();

    for (const [, state] of this._signals) {
      if (state.store.length === 0) continue;
      const { values } = state.store.getRange(xMin, xMax);
      if (values.length === 0) continue;

      const axisId = state.config.yAxisId;
      let bounds = axisBounds.get(axisId);
      if (!bounds) {
        bounds = { min: Infinity, max: -Infinity };
        axisBounds.set(axisId, bounds);
      }

      for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (v < bounds.min) bounds.min = v;
        if (v > bounds.max) bounds.max = v;
      }
    }

    // Apply 10% Y-padding to each axis
    for (const [axisId, bounds] of axisBounds) {
      const axis = this._viewport.yAxes.get(axisId);
      if (!axis) continue;

      let range = bounds.max - bounds.min;
      // Handle flat data: use ±1 around the value
      if (range === 0) {
        range = Math.abs(bounds.min) > 0 ? Math.abs(bounds.min) * 0.2 : 2;
      }
      const padding = range * 0.1;
      axis.min = bounds.min - padding;
      axis.max = bounds.max + padding;
    }
  }

  // -------------------------------------------------------------------------
  // Utility
  // -------------------------------------------------------------------------

  /**
   * Compute a "nice" step size for grid lines / axis ticks.
   * Targets approximately `targetCount` divisions across `range`.
   */
  private _niceStep(range: number, targetPixels: number): number {
    if (range <= 0 || targetPixels <= 0) return 1;
    const rough = range / Math.max(1, Math.floor(targetPixels / 80) + 1);
    const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
    const residual = rough / magnitude;

    let nice: number;
    if (residual <= 1.5) nice = 1;
    else if (residual <= 3.5) nice = 2;
    else if (residual <= 7.5) nice = 5;
    else nice = 10;

    return nice * magnitude;
  }

  /** Number of decimal places needed to display a step value. */
  private _decimalPlaces(step: number): number {
    if (step >= 1) return 0;
    return Math.max(0, -Math.floor(Math.log10(step)));
  }
}
