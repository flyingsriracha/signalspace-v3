'use client';

/**
 * AppSidebar — Always-dark sidebar with workspace navigation.
 *
 * Sections: Header, Spaces (presets), Open Panels (dockview), Bottom Controls.
 * Supports resize via drag handle and ⌘B / Ctrl+B keyboard shortcut.
 *
 * Requirements: 2.1–2.9, 3.1–3.7 (GUI Redesign v2)
 */

import { useCallback, useEffect, useState } from 'react';
import type { DockviewApi } from 'dockview-react';

import { useSidebarStore, MIN_WIDTH, MAX_WIDTH } from '@/stores/sidebar';
import { usePresetStore } from '@/stores/presets';
import { useHardwareStore } from '@/stores/hardware';

// ---------------------------------------------------------------------------
// Props (Task 4.7)
// ---------------------------------------------------------------------------

interface AppSidebarProps {
  dockviewApi: DockviewApi | null;
  onOpenCatalog: () => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const PRESET_ICONS: Record<string, string> = {
  Measurement: '📊',
  Analysis: '🔍',
  Diagnostics: '🔧',
};

function presetIcon(name: string): string {
  return PRESET_ICONS[name] ?? '📁';
}

/** Map panel component IDs to meaningful icons (matches mockup Style G) */
const PANEL_ICONS: Record<string, string> = {
  'message-window': '📨',
  'visualization': '📈',
  'signal-watch': '👁',
  'bus-statistics': '📊',
  'hardware': '🔌',
  'filter': '🔍',
  'recordings': '⏺',
  'replay': '▶',
  'project': '📁',
  'database': '🗄',
  'legend': '🏷',
  'hardware-onboarding': '🔌',
  'virtual-bus-config': '🚌',
  'dtc-panel': '⚠',
  'xcp-session': '🔗',
  'flash-workflow': '⚡',
  'recordings-cloud': '☁',
  'script-editor': '📝',
  'state-tracker': '📋',
  'signal-discovery': '🔎',
  'ai-copilot': '🤖',
};

function panelIcon(id: string): string {
  // Extract the component type from the panel ID (e.g., "message-window-1" → "message-window")
  for (const [key, icon] of Object.entries(PANEL_ICONS)) {
    if (id.startsWith(key)) return icon;
  }
  return '📄';
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function AppSidebar({ dockviewApi, onOpenCatalog }: AppSidebarProps) {
  // --- Sidebar store ---
  const width = useSidebarStore((s) => s.width);
  const collapsed = useSidebarStore((s) => s.collapsed);
  const toggle = useSidebarStore((s) => s.toggle);

  // --- Preset store ---
  const presets = usePresetStore((s) => s.presets);
  const activePreset = usePresetStore((s) => s.activePreset);
  const switchPreset = usePresetStore((s) => s.switchPreset);

  // --- Hardware store ---
  const adapterCount = useHardwareStore((s) => s.adapters.length);

  // --- Dockview panel list (Task 5.1) ---
  const [panels, setPanels] = useState<Array<{ id: string; title: string }>>([]);
  const [activePanelId, setActivePanelId] = useState<string | null>(null);

  // --- Dockview subscriptions (Task 5.2–5.5, 5.8) ---
  useEffect(() => {
    if (!dockviewApi) return;

    // 5.5 — Initialize from existing panels
    setPanels(
      dockviewApi.panels.map((p) => ({ id: p.id, title: p.title ?? p.id })),
    );

    // 5.2 — Subscribe to panel additions
    const addDisposable = dockviewApi.onDidAddPanel((panel) => {
      setPanels((prev) => {
        if (prev.some((p) => p.id === panel.id)) return prev;
        return [...prev, { id: panel.id, title: panel.title ?? panel.id }];
      });
    });

    // 5.3 — Subscribe to panel removals
    const removeDisposable = dockviewApi.onDidRemovePanel((panel) => {
      setPanels((prev) => prev.filter((p) => p.id !== panel.id));
    });

    // 5.4 — Subscribe to active panel changes
    const activeDisposable = dockviewApi.onDidActivePanelChange((panel) => {
      setActivePanelId(panel?.id ?? null);
    });

    // 5.8 — Cleanup
    return () => {
      addDisposable.dispose();
      removeDisposable.dispose();
      activeDisposable.dispose();
    };
  }, [dockviewApi]);

  // --- Panel click handler (Task 5.7) ---
  const handlePanelClick = useCallback(
    (id: string) => {
      dockviewApi?.getPanel(id)?.focus();
    },
    [dockviewApi],
  );

  // --- Resize handle (Task 6.2–6.4) ---
  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = useSidebarStore.getState().width;

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMouseMove = (ev: MouseEvent) => {
      const newWidth = Math.min(
        MAX_WIDTH,
        Math.max(MIN_WIDTH, startWidth + (ev.clientX - startX)),
      );
      useSidebarStore.getState().setWidth(newWidth);
    };

    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }, []);

  // --- Keyboard shortcut ⌘B / Ctrl+B (Task 6.5) ---
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'b') {
        e.preventDefault();
        useSidebarStore.getState().toggle();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  // --- Task 4.2: collapsed → render nothing ---
  if (collapsed) return null;

  // --- Render (Tasks 4.1, 4.3–4.6, 5.6, 6.1) ---
  return (
    <nav
      className="ss-sidebar"
      style={{ width }}
      aria-label="Application sidebar"
      role="navigation"
    >
      {/* ── Header (Task 4.3) ── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 16px 16px',
        }}
      >
        <div
          style={{
            width: 28,
            height: 28,
            borderRadius: 6,
            background: 'var(--ss-sidebar-accent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 700,
            fontSize: 13,
            color: 'var(--ss-sidebar-bg)',
            flexShrink: 0,
          }}
        >
          S
        </div>
        <span
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: 'var(--ss-sidebar-text)',
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            letterSpacing: '-0.02em',
          }}
        >
          SignalSpace
        </span>
        <span className="ss-v3-product-badge" title="GUI Redesign v3">
          v3
        </span>
        <button
          onClick={toggle}
          aria-label="Collapse sidebar (⌘B)"
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--ss-sidebar-muted)',
            cursor: 'pointer',
            fontSize: 16,
            padding: '2px 6px',
            borderRadius: 4,
            lineHeight: 1,
            flexShrink: 0,
          }}
        >
          ‹
        </button>
      </div>

      {/* ── Divider (Task 4.6) ── */}
      <div
        style={{
          height: 1,
          background: 'var(--ss-sidebar-divider)',
          margin: '4px 16px',
        }}
      />

      {/* ── Spaces section (Task 4.4) ── */}
      <div style={{ padding: '8px 0' }}>
        <div className="ss-sidebar-section-label">SPACES</div>
        {presets.map((preset) => (
          <button
            key={preset.name}
            className={`ss-sidebar-item${activePreset === preset.name ? ' ss-sidebar-item--active' : ''}`}
            onClick={() => switchPreset(preset.name)}
          >
            <span>{presetIcon(preset.name)}</span>
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {preset.name}
            </span>
          </button>
        ))}
      </div>

      {/* ── Divider (Task 4.6) ── */}
      <div
        style={{
          height: 1,
          background: 'var(--ss-sidebar-divider)',
          margin: '4px 16px',
        }}
      />

      {/* ── Open Panels section (Task 5.6) ── */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          minHeight: 0,
          padding: '8px 0',
        }}
      >
        <div className="ss-sidebar-section-label">OPEN PANELS</div>
        <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
          {panels.map((panel) => (
            <button
              key={panel.id}
              className={`ss-sidebar-item${activePanelId === panel.id ? ' ss-sidebar-item--active' : ''}`}
              onClick={() => handlePanelClick(panel.id)}
            >
              <span>{panelIcon(panel.id)}</span>
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {panel.title}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* ── Divider (Task 4.6) ── */}
      <div
        style={{
          height: 1,
          background: 'var(--ss-sidebar-divider)',
          margin: '4px 16px',
        }}
      />

      {/* ── Bottom Controls (Task 4.5) ── */}
      <div style={{ padding: '8px 0 12px' }}>
        <button className="ss-sidebar-item" onClick={onOpenCatalog}>
          <span>＋</span>
          <span>Add Panel</span>
        </button>
        <div
          className="ss-sidebar-item"
          style={{ cursor: 'default' }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background:
                adapterCount > 0 ? '#15803d' : 'var(--ss-sidebar-muted)',
              flexShrink: 0,
            }}
          />
          <span>
            {adapterCount > 0
              ? 'Virtual Bus Active'
              : 'No Hardware'}
          </span>
        </div>
      </div>

      {/* ── Resize handle (Task 6.1) ── */}
      <div
        className="ss-sidebar-resize"
        onMouseDown={handleResizeStart}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
      />
    </nav>
  );
}
