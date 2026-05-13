'use client';

/**
 * Welcome Overlay — Shown when workspace is empty
 *
 * Centered design matching mockup: dashed icon box, title, description,
 * action buttons, and ⌘K hint.
 *
 * Requirements: 21.1
 */

export interface WelcomeOverlayProps {
  onOpenCatalog: () => void;
  onLoadProject: () => void;
  onApplyPreset: () => void;
}

export function WelcomeOverlay({ onOpenCatalog, onLoadProject, onApplyPreset }: WelcomeOverlayProps) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        height: '100%',
        background: 'var(--ss-bg)',
      }}
      data-testid="welcome-overlay"
    >
      <div style={{ textAlign: 'center', maxWidth: 440, padding: 32 }}>
        {/* Icon */}
        <div
          style={{
            width: 56,
            height: 56,
            margin: '0 auto 16px',
            borderRadius: 14,
            background: 'var(--ss-surface-alt)',
            border: '2px dashed var(--ss-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--ss-text-muted)',
          }}
        >
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <line x1="12" y1="8" x2="12" y2="16" />
            <line x1="8" y1="12" x2="16" y2="12" />
          </svg>
        </div>

        {/* Title */}
        <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 6, color: 'var(--ss-text)' }}>
          SignalSpace v3
        </h2>

        {/* Description */}
        <p style={{ fontSize: 13, color: 'var(--ss-text-muted)', lineHeight: 1.5, marginBottom: 20 }}>
          Workspace is empty. The virtual bus demo starts automatically when panels are open — add
          panels from the catalog or apply the Measurement preset. Use ⌘K for quick actions.
        </p>

        {/* Actions */}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          <ActionButton primary onClick={onOpenCatalog} label="＋ Add Panel" />
          <ActionButton onClick={onApplyPreset} label='Apply "Measurement"' />
        </div>

        {/* Hint */}
        <div
          style={{
            display: 'inline-block',
            padding: '2px 6px',
            borderRadius: 4,
            background: 'var(--ss-code-bg, var(--ss-surface-alt))',
            fontSize: 10,
            fontFamily: 'monospace',
            color: 'var(--ss-text-muted)',
            marginTop: 14,
          }}
        >
          ⌘K to open Command Bar
        </div>
      </div>
    </div>
  );
}

function ActionButton({ onClick, label, primary }: { onClick: () => void; label: string; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '8px 16px',
        borderRadius: 7,
        fontSize: 13,
        fontWeight: 500,
        cursor: 'pointer',
        transition: 'all .12s',
        fontFamily: 'inherit',
        border: primary ? '1px solid var(--ss-accent)' : '1px solid var(--ss-border)',
        background: primary ? 'var(--ss-accent)' : 'var(--ss-surface)',
        color: primary ? '#fff' : 'var(--ss-text)',
      }}
    >
      {label}
    </button>
  );
}
