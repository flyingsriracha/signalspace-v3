/**
 * Project Store Tests
 *
 * Tests for loadProject, saveProject, getMissingHardware,
 * markDirty, and clearProject.
 *
 * Requirements: 13.2, 13.3, 13.7
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useProjectStore } from '@/stores/project';
import { useHardwareStore } from '@/stores/hardware';
import { serializeProjectConfig } from '@/lib/config/project';
import type { ProjectConfiguration } from '@/lib/config/types';
import type { AdapterInfo } from '@/lib/webusb/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeValidConfig(overrides: Partial<ProjectConfiguration> = {}): ProjectConfiguration {
  return {
    version: '1.0.0',
    name: 'Test Project',
    hardware: [],
    databases: [],
    filters: [],
    messageWindow: {
      displayMode: 'append',
      timestampMode: 'absolute',
      numericMode: 'hexadecimal',
      maxEntries: 10_000,
      refreshThrottle: 1,
    },
    visualization: {
      signals: [],
      timeWindow: 10,
      refreshRate: 30,
      easingConfig: { type: 'spring', stiffness: 170, damping: 26, mass: 1 },
      touchEnabled: false,
    },
    workspace: { dockviewLayout: {} },
    desktopPresets: [],
    theme: 'light',
    signalWatch: { signals: [], groups: {}, refreshRate: 10 },
    ...overrides,
  };
}

function makeAdapter(overrides: Partial<AdapterInfo> = {}): AdapterInfo {
  return {
    adapterId: 'adapter-1',
    vendorId: 0x1d50,
    productId: 0x606f,
    productName: 'CANable 2.0',
    status: 'connected',
    protocol: 'candlelight',
    previouslyAuthorized: false,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useProjectStore', () => {
  beforeEach(() => {
    useProjectStore.getState().clearProject();
    useHardwareStore.getState().clearAdapters();
  });

  it('starts with null project and no missing hardware', () => {
    const state = useProjectStore.getState();
    expect(state.currentProject).toBeNull();
    expect(state.isDirty).toBe(false);
    expect(state.missingHardware).toEqual([]);
  });

  describe('loadProject', () => {
    it('loads a valid project configuration from JSON', () => {
      const config = makeValidConfig({ name: 'My CAN Project' });
      const json = serializeProjectConfig(config);

      useProjectStore.getState().loadProject(json);

      const state = useProjectStore.getState();
      expect(state.currentProject).not.toBeNull();
      expect(state.currentProject!.name).toBe('My CAN Project');
      expect(state.isDirty).toBe(false);
    });

    it('throws on invalid JSON', () => {
      expect(() => {
        useProjectStore.getState().loadProject('not valid json');
      }).toThrow();
    });

    it('throws on missing required fields', () => {
      expect(() => {
        useProjectStore.getState().loadProject('{"version":"1.0.0"}');
      }).toThrow();
    });

    it('restores theme from loaded project', () => {
      const config = makeValidConfig({ theme: 'dark-blue' });
      const json = serializeProjectConfig(config);

      useProjectStore.getState().loadProject(json);

      expect(useProjectStore.getState().currentProject!.theme).toBe('dark-blue');
    });

    it('restores visualization config from loaded project', () => {
      const config = makeValidConfig({
        visualization: {
          signals: [{ signalName: 'RPM', color: '#ff0000', yAxisId: 'y1' }],
          timeWindow: 20,
          refreshRate: 60,
          easingConfig: { type: 'spring', stiffness: 200, damping: 30, mass: 2 },
          touchEnabled: true,
        },
      });
      const json = serializeProjectConfig(config);

      useProjectStore.getState().loadProject(json);

      const viz = useProjectStore.getState().currentProject!.visualization;
      expect(viz.signals).toHaveLength(1);
      expect(viz.signals[0].signalName).toBe('RPM');
      expect(viz.timeWindow).toBe(20);
      expect(viz.touchEnabled).toBe(true);
    });

    it('restores workspace layout from loaded project', () => {
      const config = makeValidConfig({
        workspace: {
          dockviewLayout: { panels: ['msg', 'viz'] },
          activePreset: 'Measurement',
        },
      });
      const json = serializeProjectConfig(config);

      useProjectStore.getState().loadProject(json);

      const ws = useProjectStore.getState().currentProject!.workspace;
      expect(ws.activePreset).toBe('Measurement');
    });
  });

  describe('saveProject', () => {
    it('does nothing when no project is loaded', () => {
      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      useProjectStore.getState().saveProject();
      expect(clickSpy).not.toHaveBeenCalled();
      clickSpy.mockRestore();
    });

    it('triggers a file download and resets isDirty', () => {
      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      const revokeURLSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

      const config = makeValidConfig({ name: 'My Project' });
      const json = serializeProjectConfig(config);
      useProjectStore.getState().loadProject(json);

      // Mark dirty so we can verify it resets
      useProjectStore.getState().markDirty();
      expect(useProjectStore.getState().isDirty).toBe(true);

      useProjectStore.getState().saveProject();

      expect(clickSpy).toHaveBeenCalledOnce();
      expect(useProjectStore.getState().isDirty).toBe(false);

      clickSpy.mockRestore();
      revokeURLSpy.mockRestore();
    });
  });

  describe('getMissingHardware (Req 13.7)', () => {
    it('returns empty when project has no hardware', () => {
      const result = useProjectStore.getState().getMissingHardware([]);
      expect(result).toEqual([]);
    });

    it('returns all hardware when none is connected', () => {
      const hardware = [
        { adapterId: 'adapter-1', protocol: 'candlelight' },
        { adapterId: 'adapter-2', protocol: 'slcan' },
      ];
      const result = useProjectStore.getState().getMissingHardware(hardware);
      expect(result).toHaveLength(2);
      expect(result[0].adapterId).toBe('adapter-1');
      expect(result[1].adapterId).toBe('adapter-2');
    });

    it('returns only missing hardware when some adapters are connected', () => {
      useHardwareStore.getState().addAdapter(makeAdapter({ adapterId: 'adapter-1' }));

      const hardware = [
        { adapterId: 'adapter-1', protocol: 'candlelight' },
        { adapterId: 'adapter-2', protocol: 'slcan' },
      ];
      const result = useProjectStore.getState().getMissingHardware(hardware);
      expect(result).toHaveLength(1);
      expect(result[0].adapterId).toBe('adapter-2');
    });

    it('returns empty when all hardware is connected', () => {
      useHardwareStore.getState().addAdapter(makeAdapter({ adapterId: 'adapter-1' }));
      useHardwareStore.getState().addAdapter(makeAdapter({ adapterId: 'adapter-2' }));

      const hardware = [
        { adapterId: 'adapter-1', protocol: 'candlelight' },
        { adapterId: 'adapter-2', protocol: 'slcan' },
      ];
      const result = useProjectStore.getState().getMissingHardware(hardware);
      expect(result).toEqual([]);
    });

    it('populates missingHardware on loadProject when hardware is not connected', () => {
      const config = makeValidConfig({
        hardware: [
          { adapterId: 'hw-abc', protocol: 'candlelight' },
        ],
      });
      const json = serializeProjectConfig(config);

      useProjectStore.getState().loadProject(json);

      const { missingHardware } = useProjectStore.getState();
      expect(missingHardware).toHaveLength(1);
      expect(missingHardware[0].adapterId).toBe('hw-abc');
    });

    it('populates empty missingHardware when hardware is connected', () => {
      useHardwareStore.getState().addAdapter(makeAdapter({ adapterId: 'hw-abc' }));

      const config = makeValidConfig({
        hardware: [
          { adapterId: 'hw-abc', protocol: 'candlelight' },
        ],
      });
      const json = serializeProjectConfig(config);

      useProjectStore.getState().loadProject(json);

      expect(useProjectStore.getState().missingHardware).toEqual([]);
    });
  });

  describe('markDirty', () => {
    it('sets isDirty to true', () => {
      useProjectStore.getState().markDirty();
      expect(useProjectStore.getState().isDirty).toBe(true);
    });
  });

  describe('clearProject', () => {
    it('resets all project state', () => {
      const config = makeValidConfig({
        hardware: [{ adapterId: 'x', protocol: 'candlelight' }],
      });
      useProjectStore.getState().loadProject(serializeProjectConfig(config));
      useProjectStore.getState().markDirty();

      useProjectStore.getState().clearProject();

      const state = useProjectStore.getState();
      expect(state.currentProject).toBeNull();
      expect(state.isDirty).toBe(false);
      expect(state.missingHardware).toEqual([]);
    });
  });
});
