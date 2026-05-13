'use client';

/**
 * Mobile Layout — Responsive fallback for small screens
 *
 * Replaces the dockview workspace with a tabbed interface on viewports
 * narrower than 768px. Provides tabs for key panels: Messages, Signals,
 * Hardware, and Settings.
 *
 * Requirements: 21.13
 */

import { useState, useCallback, type ReactNode } from 'react';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface MobileTab {
  id: string;
  label: string;
  content: ReactNode;
}

export interface MobileLayoutProps {
  tabs: MobileTab[];
  /** Optional default active tab id. Defaults to first tab. */
  defaultTab?: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function MobileLayout({ tabs, defaultTab }: MobileLayoutProps) {
  const [activeTab, setActiveTab] = useState(defaultTab ?? tabs[0]?.id ?? '');

  const handleTabChange = useCallback((tabId: string) => {
    setActiveTab(tabId);
  }, []);

  const activeContent = tabs.find((t) => t.id === activeTab)?.content ?? null;

  return (
    <div
      className="flex flex-col h-full w-full"
      style={{
        backgroundColor: 'var(--ss-bg, #ffffff)',
        color: 'var(--ss-text, #1f2937)',
      }}
      data-testid="mobile-layout"
    >
      {/* Tab bar */}
      <div
        className="flex shrink-0 overflow-x-auto"
        style={{
          borderBottom: '2px solid var(--ss-border, #d1d5db)',
          backgroundColor: 'var(--ss-surface, #f4f5f7)',
        }}
        role="tablist"
        aria-label="Panel tabs"
        data-testid="mobile-tab-bar"
      >
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`mobile-tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={`mobile-tabpanel-${tab.id}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => handleTabChange(tab.id)}
              onKeyDown={(e) => {
                const idx = tabs.findIndex((t) => t.id === tab.id);
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  const next = tabs[(idx + 1) % tabs.length];
                  handleTabChange(next.id);
                  document.getElementById(`mobile-tab-${next.id}`)?.focus();
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
                  handleTabChange(prev.id);
                  document.getElementById(`mobile-tab-${prev.id}`)?.focus();
                }
              }}
              className="px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
              style={{
                color: isActive
                  ? 'var(--ss-accent, #2563eb)'
                  : 'var(--ss-text-muted, #6b7280)',
                borderBottom: isActive
                  ? '2px solid var(--ss-accent, #2563eb)'
                  : '2px solid transparent',
                marginBottom: '-2px',
                backgroundColor: 'transparent',
              }}
              data-testid={`mobile-tab-${tab.id}`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab panel */}
      <div
        role="tabpanel"
        id={`mobile-tabpanel-${activeTab}`}
        aria-labelledby={`mobile-tab-${activeTab}`}
        className="flex-1 min-h-0 overflow-auto"
        data-testid="mobile-tabpanel"
      >
        {activeContent}
      </div>
    </div>
  );
}
