/**
 * Workspace Manager — Dockview panel lifecycle management
 *
 * Provides a typed panel registry and helpers for adding, removing,
 * and querying panels in the dockview layout.
 *
 * Requirements: 21.2
 */

import type { DockviewApi } from 'dockview-core';

// ---------------------------------------------------------------------------
// Panel Type
// ---------------------------------------------------------------------------

/**
 * Discriminated union of all panel types available in SignalSpace.
 * Each value maps to a registered React component in the dockview framework.
 */
export type PanelType =
  | 'message-window'
  | 'visualization'
  | 'signal-watch'
  | 'bus-statistics'
  | 'hardware'
  | 'filter'
  | 'recordings'
  | 'replay'
  | 'project'
  | 'database'
  | 'legend'
  | 'hardware-onboarding'
  | 'browser-compatibility'
  | 'virtual-bus-config'
  | 'dtc-panel'
  | 'xcp-session'
  | 'flash-workflow'
  | 'recordings-cloud'
  | 'script-editor'
  | 'state-tracker'
  | 'signal-discovery'
  | 'ai-copilot';

// ---------------------------------------------------------------------------
// Panel Registration
// ---------------------------------------------------------------------------

export interface PanelRegistration {
  /** Unique panel type identifier, used as the dockview `component` key. */
  readonly id: PanelType;
  /** Human-readable title shown in the tab and Panel Catalog. */
  readonly title: string;
  /** Short description for the Panel Catalog. */
  readonly description: string;
  /** Icon identifier (lucide icon name) for the Panel Catalog. */
  readonly icon: string;
  /** The dockview component string used to resolve the React renderer. */
  readonly component: string;
}

// ---------------------------------------------------------------------------
// Panel Registry
// ---------------------------------------------------------------------------

export const PANEL_REGISTRY: readonly PanelRegistration[] = [
  {
    id: 'message-window',
    title: 'Message Window',
    description: 'Live and recorded bus frame display with filtering and signal overlay',
    icon: 'list',
    component: 'message-window',
  },
  {
    id: 'visualization',
    title: 'Visualization',
    description: 'Real-time WebGL signal graphs with cursors and markers',
    icon: 'line-chart',
    component: 'visualization',
  },
  {
    id: 'signal-watch',
    title: 'Signal Watch',
    description: 'Tabular display of selected signals with min/max tracking',
    icon: 'eye',
    component: 'signal-watch',
  },
  {
    id: 'bus-statistics',
    title: 'Bus Statistics',
    description: 'Bus load, frame rate, error count, and timing analysis per channel',
    icon: 'bar-chart-3',
    component: 'bus-statistics',
  },
  {
    id: 'hardware',
    title: 'Hardware',
    description: 'Connected adapter status, configuration, and channel management',
    icon: 'usb',
    component: 'hardware',
  },
  {
    id: 'filter',
    title: 'Filter',
    description: 'Define pass/stop filter rules for frame ID, channel, and direction',
    icon: 'filter',
    component: 'filter',
  },
  {
    id: 'recordings',
    title: 'Recordings',
    description: 'Start, stop, and manage MDF4 measurement recordings',
    icon: 'circle-dot',
    component: 'recordings',
  },
  {
    id: 'replay',
    title: 'Replay',
    description: 'Offline playback of recorded measurement files',
    icon: 'play',
    component: 'replay',
  },
  {
    id: 'project',
    title: 'Project',
    description: 'Save and load project configuration files',
    icon: 'folder',
    component: 'project',
  },
  {
    id: 'database',
    title: 'Database',
    description: 'Load and manage CAN/LIN database files for signal decoding',
    icon: 'database',
    component: 'database',
  },
  {
    id: 'legend',
    title: 'Legend',
    description: 'Signal color legend and trace visibility controls',
    icon: 'palette',
    component: 'legend',
  },
  {
    id: 'hardware-onboarding',
    title: 'Hardware Onboarding',
    description: 'Step-by-step guide for connecting USB-to-bus adapters',
    icon: 'help-circle',
    component: 'hardware-onboarding',
  },
  {
    id: 'browser-compatibility',
    title: 'Browser Compatibility',
    description: 'Check WebUSB and browser feature support',
    icon: 'globe',
    component: 'browser-compatibility',
  },
  {
    id: 'virtual-bus-config',
    title: 'Virtual Bus Config',
    description: 'Configure virtual CAN bus messages, signals, cycle times, and noise injection',
    icon: 'play',
    component: 'virtual-bus-config',
  },
  {
    id: 'dtc-panel',
    title: 'DTC Panel',
    description: 'Fault memory panel listing DTCs with status bytes, snapshot data, and extended data',
    icon: 'alert-triangle',
    component: 'dtc-panel',
  },
  {
    id: 'xcp-session',
    title: 'XCP Session',
    description: 'XCP measurement and calibration session with A2L browser, DAQ configuration, and parameter read/write',
    icon: 'cpu',
    component: 'xcp-session',
  },
  {
    id: 'flash-workflow',
    title: 'ECU Flash',
    description: 'Guided ECU flash workflow with firmware file loading, memory map, and progress tracking',
    icon: 'zap',
    component: 'flash-workflow',
  },
  {
    id: 'recordings-cloud',
    title: 'Cloud Recordings',
    description: 'Browse, upload, download, and delete Azure-stored MDF4 recordings',
    icon: 'cloud',
    component: 'recordings-cloud',
  },
  {
    id: 'script-editor',
    title: 'Script Editor',
    description: 'Write and execute automation scripts with console output and example library',
    icon: 'code',
    component: 'script-editor',
  },
  {
    id: 'state-tracker',
    title: 'State Tracker',
    description: 'Timeline view of discrete signal state transitions as colored horizontal bars',
    icon: 'git-branch',
    component: 'state-tracker',
  },
  {
    id: 'signal-discovery',
    title: 'Signal Discovery',
    description: 'Reverse-engineer unknown CAN messages with byte heatmap, bit drill-down, and automatic signal boundary detection',
    icon: 'search',
    component: 'signal-discovery',
  },
  {
    id: 'ai-copilot',
    title: 'AI Copilot',
    description: 'AI-powered telemetry assistant for script generation and anomaly detection',
    icon: 'bot',
    component: 'ai-copilot',
  },
] as const;

// ---------------------------------------------------------------------------
// Active Panel Info
// ---------------------------------------------------------------------------

export interface ActivePanelInfo {
  /** The dockview panel id (unique instance id). */
  readonly panelId: string;
  /** The panel type from the registry. */
  readonly panelType: string;
  /** The panel title. */
  readonly title: string;
}

// ---------------------------------------------------------------------------
// Workspace Manager
// ---------------------------------------------------------------------------

/** Counter for generating unique panel instance ids. */
let panelCounter = 0;

/**
 * Reset the internal panel counter. Exposed for testing only.
 */
export function _resetPanelCounter(): void {
  panelCounter = 0;
}

export class WorkspaceManager {
  /**
   * Return the full catalog of available panel registrations.
   */
  getPanelCatalog(): readonly PanelRegistration[] {
    return PANEL_REGISTRY;
  }

  /**
   * Look up a panel registration by its type id.
   * Returns `undefined` if the type is not registered.
   */
  getPanelRegistration(type: PanelType): PanelRegistration | undefined {
    return PANEL_REGISTRY.find((r) => r.id === type);
  }

  /**
   * Add a new panel of the given type to the dockview layout.
   *
   * @returns The dockview panel id of the newly created panel.
   * @throws If the panel type is not found in the registry.
   */
  addPanel(type: PanelType, api: DockviewApi): string {
    const registration = this.getPanelRegistration(type);
    if (!registration) {
      throw new Error(`Unknown panel type: ${type}`);
    }

    const instanceId = `${type}-${++panelCounter}`;

    api.addPanel({
      id: instanceId,
      component: registration.component,
      title: registration.title,
    });

    return instanceId;
  }

  /**
   * Remove a panel from the dockview layout by its instance id.
   *
   * @returns `true` if the panel was found and removed, `false` otherwise.
   */
  removePanel(panelId: string, api: DockviewApi): boolean {
    const panel = api.getPanel(panelId);
    if (!panel) {
      return false;
    }
    api.removePanel(panel);
    return true;
  }

  /**
   * Return a list of all panels currently active in the dockview layout.
   */
  getActivePanels(api: DockviewApi): ActivePanelInfo[] {
    return api.panels.map((panel) => ({
      panelId: panel.id,
      panelType: panel.view.contentComponent,
      title: panel.title ?? panel.id,
    }));
  }
}
