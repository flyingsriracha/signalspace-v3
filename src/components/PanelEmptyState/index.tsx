'use client';

/**
 * PanelEmptyState — Task 15.2
 *
 * Contextual empty state for panels with no data.
 * Shows icon, message, and optional action hint.
 *
 * Requirements: 5D.12
 */

import { cn } from '@/lib/utils';

export interface PanelEmptyStateProps {
  icon: React.ReactNode;
  message: string;
  hint?: string;
  onAction?: () => void;
}

export function PanelEmptyState({ icon, message, hint, onAction }: PanelEmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center h-full w-full gap-3 select-none">
      <div className="text-[var(--ss-text-disabled)]">{icon}</div>
      <p className="text-xs text-[var(--ss-text-muted)]">{message}</p>
      {hint && onAction && (
        <button
          type="button"
          onClick={onAction}
          className={cn(
            'text-xs text-[var(--ss-accent)] hover:underline cursor-pointer',
            'bg-transparent border-none font-[inherit]',
          )}
        >
          {hint}
        </button>
      )}
    </div>
  );
}

/**
 * PanelSkeleton — Task 15.2
 *
 * Animated skeleton loading placeholder matching expected content layout.
 *
 * Requirements: 5D.13
 */
export function PanelSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-2 p-3 animate-pulse">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="h-5 rounded bg-[var(--ss-surface-alt)]"
          style={{ width: `${70 + Math.random() * 30}%` }}
        />
      ))}
    </div>
  );
}
