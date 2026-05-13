'use client';

/**
 * Toolbar — Persistent top toolbar matching mockup design
 *
 * Start/Stop/Record buttons with labels, separator, Add Panel,
 * Load DB, hardware status dots, 3-button theme switcher, ⌘K button.
 *
 * Requirements: 21.4, 6.1
 */

import { useCallback } from 'react';
import { useHardwareStore } from '@/stores/hardware';
import { useRecordingStore } from '@/stores/recording';
import { useThemeStore } from '@/stores/theme';
import type { ThemeChoice } from '@/lib/config/types';

export interface ToolbarProps {
  onOpenPanelCatalog: () => void;
  onOpenCommandBar: () => void;
  onLoadDatabase?: () => void;
}

export function Toolbar({ onOpenPanelCatalog, onOpenCommandBar, onLoadDatabase }: ToolbarProps) {
  const measuring = useHardwareStore((s) => s.measuring);
  const startMeasurement = useHardwareStore((s) => s.startMeasurement);
  const stopMeasurement = useHardwareStore((s) => s.stopMeasurement);

  const isRecording = useRecordingStore((s) => s.isRecording);
  const startRecording = useRecordingStore((s) => s.startRecording);
  const stopRecording = useRecordingStore((s) => s.stopRecording);

  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  const handleToggleRecording = useCallback(() => {
    if (isRecording) stopRecording();
    else startRecording();
  }, [isRecording, startRecording, stopRecording]);

  const handleLoadDB = useCallback(() => {
    if (onLoadDatabase) {
      onLoadDatabase();
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.dbc,.ldf,.arxml';
    input.click();
  }, [onLoadDatabase]);

  return (
    <div
      className="ss-toolbar-v3"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '0 16px',
        height: 48,
        background: 'var(--ss-toolbar-bg)',
        borderBottom: '1px solid var(--ss-toolbar-bd)',
        flexShrink: 0,
        zIndex: 100,
      }}
      role="toolbar"
      aria-label="Main toolbar"
    >
      {/* Measurement controls */}
      {/* Start */}
      <ToolbarButton
        onClick={startMeasurement}
        disabled={measuring}
        variant="ok"
        label="▶ Start"
        ariaLabel="Start measurement"
      />
      {/* Stop */}
      <ToolbarButton
        onClick={stopMeasurement}
        disabled={!measuring}
        variant="err"
        label="■ Stop"
        ariaLabel="Stop measurement"
      />
      {/* Record */}
      <ToolbarButton
        onClick={handleToggleRecording}
        variant={isRecording ? 'rec' : 'default'}
        label={isRecording ? '⏺ Rec' : '⏺ Record'}
        ariaLabel={isRecording ? 'Stop recording' : 'Start recording'}
      />

      <Separator />

      {/* Add Panel */}
      <ToolbarButton onClick={onOpenPanelCatalog} label="＋ Add Panel" ariaLabel="Add panel" />
      {/* Load DB */}
      <ToolbarButton onClick={handleLoadDB} label="📁 Load DB" ariaLabel="Load database" />

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Hardware status */}
      <HardwareStatus />

      <Separator />

      {/* Theme switcher */}
      <ThemeSwitcher theme={theme} setTheme={setTheme} />

      {/* Command bar */}
      <ToolbarButton onClick={onOpenCommandBar} label="⌘K" ariaLabel="Open command bar (Ctrl+K)" />
    </div>
  );
}


// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function Separator() {
  return (
    <div
      style={{
        width: 1,
        height: 20,
        background: 'var(--ss-border)',
        margin: '0 3px',
        flexShrink: 0,
      }}
    />
  );
}

interface ToolbarButtonProps {
  onClick: () => void;
  label: string;
  ariaLabel: string;
  disabled?: boolean;
  variant?: 'default' | 'ok' | 'err' | 'pri' | 'rec';
}

function ToolbarButton({ onClick, label, ariaLabel, disabled, variant = 'default' }: ToolbarButtonProps) {
  const variantStyles: Record<string, React.CSSProperties> = {
    default: {
      border: '1px solid var(--ss-border)',
      color: 'var(--ss-text-sec)',
      background: 'var(--ss-surface)',
    },
    ok: {
      border: '1px solid var(--ss-ok)',
      color: 'var(--ss-ok)',
      background: 'var(--ss-surface)',
    },
    err: {
      border: '1px solid var(--ss-err)',
      color: 'var(--ss-err)',
      background: 'var(--ss-surface)',
    },
    pri: {
      border: '1px solid var(--ss-accent)',
      color: '#fff',
      background: 'var(--ss-accent)',
    },
    rec: {
      border: '1px solid var(--ss-err)',
      color: 'var(--ss-err)',
      background: 'var(--ss-surface)',
      animation: 'ss-pulse 1.5s infinite',
    },
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        height: 30,
        padding: '0 12px',
        borderRadius: 6,
        fontSize: 12,
        fontWeight: 500,
        cursor: disabled ? 'default' : 'pointer',
        transition: 'all .12s',
        whiteSpace: 'nowrap',
        fontFamily: 'inherit',
        opacity: disabled ? 0.3 : 1,
        pointerEvents: disabled ? 'none' : 'auto',
        ...variantStyles[variant],
      }}
    >
      {label}
    </button>
  );
}

function HardwareStatus() {
  const adapters = useHardwareStore((s) => s.adapters);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        fontSize: 11,
        color: 'var(--ss-text-muted)',
      }}
    >
      {adapters.length === 0 ? (
        <>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: 'var(--ss-text-muted)',
              flexShrink: 0,
            }}
          />
          No hardware
        </>
      ) : (
        <>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: 'var(--ss-virtual)',
              flexShrink: 0,
            }}
          />
          Virtual CAN
          <span style={{ margin: '0 2px' }}>·</span>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: 'var(--ss-ok)',
              flexShrink: 0,
            }}
          />
          {adapters.length} adapter{adapters.length !== 1 ? 's' : ''}
        </>
      )}
    </div>
  );
}

function ThemeSwitcher({ theme, setTheme }: { theme: ThemeChoice; setTheme: (t: ThemeChoice) => void }) {
  const themes: { key: ThemeChoice; label: string }[] = [
    { key: 'light', label: 'Light' },
    { key: 'dark', label: 'Dark' },
    { key: 'dark-blue', label: 'Navy' },
  ];

  return (
    <div
      style={{
        display: 'flex',
        border: '1px solid var(--ss-border)',
        borderRadius: 5,
        overflow: 'hidden',
      }}
    >
      {themes.map((t, i) => (
        <button
          key={t.key}
          type="button"
          onClick={() => setTheme(t.key)}
          aria-label={`Switch to ${t.label} theme`}
          aria-pressed={theme === t.key}
          style={{
            padding: '4px 9px',
            fontSize: 10.5,
            border: 'none',
            background: theme === t.key ? 'var(--ss-accent)' : 'var(--ss-surface)',
            color: theme === t.key ? '#fff' : 'var(--ss-text-muted)',
            cursor: 'pointer',
            transition: 'all .12s',
            fontFamily: 'inherit',
            minWidth: 42,
            textAlign: 'center' as const,
            borderRight: i < themes.length - 1 ? '1px solid var(--ss-border)' : 'none',
          }}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
