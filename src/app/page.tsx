'use client';

/**
 * SignalSpace v3 — Main Application Page
 *
 * Full GUI Redesign v3 app: dockview workspace, real panels, themes, sidebar,
 * virtual bus demo, toasts. Implementation lives in signalspace-v3/.
 *
 * Requirements: gui-redesign-v3, 21.2, 21.13, 27.1
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DockviewReact,
  type DockviewReadyEvent,
  type IDockviewPanelProps,
  type DockviewApi,
} from 'dockview-react';
import 'dockview-react/dist/styles/dockview.css';

import { cn } from '@/lib/utils';
import { Toolbar } from '@/components/Toolbar';
import { StatusBar } from '@/components/StatusBar';
import { WelcomeOverlay } from '@/components/WelcomeOverlay';
import { CommandBar } from '@/components/CommandBar';
import { PanelCatalog } from '@/components/PanelCatalog';
import { BrowserCompatibilityBanner } from '@/components/BrowserCompatibility';
import { MessageWindow } from '@/components/MessageWindow';
import { Visualization } from '@/components/Visualization';
import { SignalWatch } from '@/components/SignalWatch';
import { MobileLayout, type MobileTab } from '@/components/MobileLayout';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { BusStatisticsPanel } from '@/components/BusStatisticsPanel';
import { HardwarePanel } from '@/components/HardwarePanel';
import { FilterPanel } from '@/components/FilterPanel';
import { RecordingPanel } from '@/components/RecordingPanel';
import { ReplayPanel } from '@/components/ReplayPanel';
import { ProjectPanel } from '@/components/ProjectPanel';
import { DatabasePanel } from '@/components/DatabasePanel';
import { VirtualBusConfigPanel } from '@/components/VirtualBusConfig';
import { HardwareOnboardingGuide } from '@/components/HardwareOnboarding';
import { DTCPanel } from '@/components/DTCPanel';
import { XCPSession } from '@/components/XCPSession/XCPSession';
import { FlashWorkflow } from '@/components/FlashWorkflow';
import { ScriptEditor } from '@/components/ScriptEditor/ScriptEditor';
import { SignalDiscoveryPanel } from '@/components/SignalDiscovery';
import { AICopilotPanel } from '@/components/AICopilot/AICopilotPanel';
import { ToastHost } from '@/components/ToastHost';
import { useThemeStore } from '@/stores/theme';
import { usePresetStore } from '@/stores/presets';
import { useHardwareStore } from '@/stores/hardware';
import { useSidebarStore } from '@/stores/sidebar';
import { useToastStore } from '@/stores/toast';
import { AppSidebar } from '@/components/AppSidebar';
import { applyTheme } from '@/lib/themes/theme-manager';
import { WorkspaceManager, type PanelType } from '@/lib/workspace';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { useVirtualBus } from '@/hooks/useVirtualBus';
import { MessageWindowModel } from '@/lib/protocols/message-window';
import { DevAICopilotClient } from '@/lib/ai/client';

// ---------------------------------------------------------------------------
// Shared MessageWindowModel instance (lives outside React for stability)
// ---------------------------------------------------------------------------

const messageModel = new MessageWindowModel();
const devAiClient = new DevAICopilotClient();

// ---------------------------------------------------------------------------
// Dockview panel wrappers — real components where ready
// ---------------------------------------------------------------------------

function MessageWindowPanel(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <MessageWindow model={messageModel} />
    </ErrorBoundary>
  );
}

function VisualizationPanel(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <Visualization />
    </ErrorBoundary>
  );
}

function SignalWatchPanel(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <SignalWatch />
    </ErrorBoundary>
  );
}

function BusStatisticsPanelWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <BusStatisticsPanel />
    </ErrorBoundary>
  );
}

function HardwarePanelWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <HardwarePanel />
    </ErrorBoundary>
  );
}

function FilterPanelWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <FilterPanel />
    </ErrorBoundary>
  );
}

function RecordingPanelWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <RecordingPanel />
    </ErrorBoundary>
  );
}

function ReplayPanelWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <ReplayPanel />
    </ErrorBoundary>
  );
}

function ProjectPanelWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <ProjectPanel />
    </ErrorBoundary>
  );
}

function DatabasePanelWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <DatabasePanel />
    </ErrorBoundary>
  );
}

function VirtualBusConfigWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <VirtualBusConfigPanel />
    </ErrorBoundary>
  );
}

function HardwareOnboardingWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <HardwareOnboardingGuide />
    </ErrorBoundary>
  );
}

function BrowserCompatibilityPanel(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <div className="ss-panel-body flex h-full flex-col overflow-auto p-4">
        <BrowserCompatibilityBanner />
        <p className="mt-4 text-sm text-[var(--ss-text-muted)]">
          WebUSB and SharedArrayBuffer require a supported browser and secure context (HTTPS or
          localhost).
        </p>
      </div>
    </ErrorBoundary>
  );
}

function DTCPanelWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <DTCPanel />
    </ErrorBoundary>
  );
}

function XCPSessionWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <XCPSession />
    </ErrorBoundary>
  );
}

function FlashWorkflowWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <FlashWorkflow />
    </ErrorBoundary>
  );
}

function ScriptEditorWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <ScriptEditor />
    </ErrorBoundary>
  );
}

function SignalDiscoveryWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <SignalDiscoveryPanel />
    </ErrorBoundary>
  );
}

function AICopilotWrapper(_props: IDockviewPanelProps) {
  return (
    <ErrorBoundary>
      <AICopilotPanel client={devAiClient} />
    </ErrorBoundary>
  );
}

/** Legend & state tracker need visualization engine wiring — friendly placeholder. */
function PanelComingSoon({ api }: IDockviewPanelProps) {
  const title = api.title ?? 'Panel';
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[var(--ss-surface)] px-6 text-center">
      <p className="text-sm font-medium text-[var(--ss-text)]">{title}</p>
      <p className="max-w-xs text-xs text-[var(--ss-text-muted)]">
        Hooked for a future v3 release: needs shared visualization context (engine ref). Add other
        panels from the catalog for now.
      </p>
    </div>
  );
}

function RecordingsCloudPlaceholder(_props: IDockviewPanelProps) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[var(--ss-surface)] px-6 text-center">
      <p className="text-sm font-medium text-[var(--ss-text)]">Cloud recordings</p>
      <p className="max-w-xs text-xs text-[var(--ss-text-muted)]">
        Connect Azure storage in environment config to list uploads. Use the local Recording panel
        for MDF/traces on disk.
      </p>
    </div>
  );
}

const DOCKVIEW_COMPONENTS: Record<string, React.FC<IDockviewPanelProps>> = {
  'message-window': MessageWindowPanel,
  visualization: VisualizationPanel,
  'signal-watch': SignalWatchPanel,
  'bus-statistics': BusStatisticsPanelWrapper,
  hardware: HardwarePanelWrapper,
  filter: FilterPanelWrapper,
  recordings: RecordingPanelWrapper,
  replay: ReplayPanelWrapper,
  project: ProjectPanelWrapper,
  database: DatabasePanelWrapper,
  legend: PanelComingSoon,
  'hardware-onboarding': HardwareOnboardingWrapper,
  'browser-compatibility': BrowserCompatibilityPanel,
  'virtual-bus-config': VirtualBusConfigWrapper,
  'dtc-panel': DTCPanelWrapper,
  'xcp-session': XCPSessionWrapper,
  'flash-workflow': FlashWorkflowWrapper,
  'recordings-cloud': RecordingsCloudPlaceholder,
  'script-editor': ScriptEditorWrapper,
  'state-tracker': PanelComingSoon,
  'signal-discovery': SignalDiscoveryWrapper,
  'ai-copilot': AICopilotWrapper,
};

const workspaceManager = new WorkspaceManager();

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export default function Home() {
  const theme = useThemeStore((s) => s.theme);
  const dockviewThemeClass = useMemo(
    () => (theme === 'light' ? 'dockview-theme-light' : 'dockview-theme-abyss'),
    [theme],
  );
  const switchPreset = usePresetStore((s) => s.switchPreset);
  const isMobile = useIsMobile();
  const sidebarCollapsed = useSidebarStore((s) => s.collapsed);
  const sidebarToggle = useSidebarStore((s) => s.toggle);

  const dockviewApiRef = useRef<DockviewApi | null>(null);
  const [panelCount, setPanelCount] = useState(0);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [commandBarOpen, setCommandBarOpen] = useState(false);

  // Auto-start virtual bus demo mode (Req 27.1)
  useVirtualBus();

  // Bridge hardware store frames → MessageWindowModel
  const lastBridgedRef = useRef(0);
  useEffect(() => {
    let mounted = true;
    let rafId = 0;
    const tick = () => {
      if (!mounted) return;
      rafId = requestAnimationFrame(tick);
      const frames = useHardwareStore.getState().frames;
      const prev = lastBridgedRef.current;
      if (frames.length <= prev) return;
      let seq = prev;
      for (let i = prev; i < frames.length; i++) {
        const f = frames[i];
        messageModel.addFrame({ ...f, sequenceNumber: seq++ });
      }
      lastBridgedRef.current = frames.length;
    };
    rafId = requestAnimationFrame(tick);
    return () => { mounted = false; cancelAnimationFrame(rafId); };
  }, []);

  // Apply theme on mount and changes
  useEffect(() => { applyTheme(theme); }, [theme]);

  // Cmd+K shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCommandBarOpen((o) => !o);
      }
      if (e.key === 'Escape') {
        setCatalogOpen(false);
        setCommandBarOpen(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const syncPanelCount = useCallback(() => {
    const api = dockviewApiRef.current;
    if (api) setPanelCount(api.panels.length);
  }, []);

  const handleDockviewReady = useCallback(
    (event: DockviewReadyEvent) => {
      dockviewApiRef.current = event.api;

      // Auto-open default panels for demo mode
      workspaceManager.addPanel('message-window', event.api);
      workspaceManager.addPanel('visualization', event.api);
      workspaceManager.addPanel('signal-watch', event.api);

      syncPanelCount();
      event.api.onDidAddPanel(() => syncPanelCount());
      event.api.onDidRemovePanel(() => syncPanelCount());
    },
    [syncPanelCount],
  );

  const handleAddPanel = useCallback((type: PanelType) => {
    const api = dockviewApiRef.current;
    if (!api) return;
    workspaceManager.addPanel(type, api);
  }, []);

  const handleOpenCatalog = useCallback(() => setCatalogOpen(true), []);
  const handleOpenCommandBar = useCallback(() => setCommandBarOpen(true), []);

  const handleCommandExecute = useCallback(
    (actionId: string) => {
      const [category, value] = actionId.split(':');
      switch (category) {
        case 'panel':
          handleAddPanel(value as PanelType);
          useToastStore.getState().push(`Panel added: ${value.replace(/-/g, ' ')}`, 'info');
          break;
        case 'theme':
          useThemeStore.getState().setTheme(value as 'light' | 'dark' | 'dark-blue');
          useToastStore.getState().push(`Theme: ${value}`, 'success');
          break;
        case 'preset':
          try {
            switchPreset(value);
            useToastStore.getState().push(`Preset: ${value}`, 'success');
          } catch {
            useToastStore.getState().push('Preset not found', 'warning');
          }
          break;
      }
    },
    [handleAddPanel, switchPreset],
  );

  const handleLoadProject = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.click();
  }, []);

  const handleApplyPreset = useCallback(() => {
    try {
      switchPreset('Measurement');
      const api = dockviewApiRef.current;
      if (api) {
        workspaceManager.addPanel('message-window', api);
        workspaceManager.addPanel('visualization', api);
        workspaceManager.addPanel('signal-watch', api);
      }
    } catch { /* preset not found */ }
  }, [switchPreset]);

  // Mobile tabs (Req 21.13)
  const mobileTabs = useMemo<MobileTab[]>(() => [
    { id: 'messages', label: 'Messages', content: <MessageWindow model={messageModel} /> },
    { id: 'signals', label: 'Signals', content: <SignalWatch /> },
    { id: 'viz', label: 'Graph', content: <Visualization /> },
  ], []);

  return (
    <div className="ss-v3-theme-root flex h-screen w-screen overflow-hidden bg-[var(--ss-bg)] font-[var(--ss-font-ui)] antialiased">
      {!isMobile && <AppSidebar dockviewApi={dockviewApiRef.current} onOpenCatalog={handleOpenCatalog} />}
      <div className="flex flex-col flex-1 min-w-0">
        <BrowserCompatibilityBanner />
        <div className="flex items-center shrink-0">
          {sidebarCollapsed && !isMobile && (
            <button
              onClick={sidebarToggle}
              aria-label="Expand sidebar (⌘B)"
              style={{
                width: 32,
                height: 48,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--ss-surface)',
                border: 'none',
                borderBottom: '1px solid var(--ss-toolbar-bd)',
                borderRight: '1px solid var(--ss-border)',
                color: 'var(--ss-text-muted)',
                cursor: 'pointer',
                fontSize: 14,
                flexShrink: 0,
              }}
            >
              ›
            </button>
          )}
          <div className="flex-1 min-w-0">
            <Toolbar
              onOpenPanelCatalog={handleOpenCatalog}
              onOpenCommandBar={handleOpenCommandBar}
            />
          </div>
        </div>
        <div className="ss-workspace-area">
          {isMobile ? (
            <MobileLayout tabs={mobileTabs} />
          ) : (
            <>
              {panelCount === 0 && (
                <WelcomeOverlay
                  onOpenCatalog={handleOpenCatalog}
                  onLoadProject={handleLoadProject}
                  onApplyPreset={handleApplyPreset}
                />
              )}
              <div style={panelCount === 0 ? { position: 'absolute', inset: 0, zIndex: -1 } : { height: '100%', width: '100%' }}>
                <DockviewReact
                  className={cn('h-full w-full', dockviewThemeClass)}
                  onReady={handleDockviewReady}
                  components={DOCKVIEW_COMPONENTS}
                />
              </div>
            </>
          )}
        </div>
        <StatusBar />

        {/* Overlays */}
        {catalogOpen && (
          <PanelCatalog onAddPanel={handleAddPanel} onClose={() => setCatalogOpen(false)} />
        )}
        <CommandBar
          open={commandBarOpen}
          onClose={() => setCommandBarOpen(false)}
          onExecute={handleCommandExecute}
        />
        <ToastHost />
      </div>
    </div>
  );
}
