'use client';

/**
 * Global toast stack — GUI v3 (Req 7 feedback patterns).
 */

import { useToastStore } from '@/stores/toast';
import { cn } from '@/lib/utils';

export function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-10 left-1/2 z-[10000] flex w-full max-w-md -translate-x-1/2 flex-col gap-2 px-4"
      role="region"
      aria-label="Notifications"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.variant === 'error' ? 'alert' : 'status'}
          className={cn(
            'pointer-events-auto flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg transition-opacity duration-200',
            t.variant === 'error' &&
              'border-[var(--ss-err,#dc2626)] bg-[var(--ss-surface,#fff)] text-[var(--ss-text)]',
            t.variant === 'success' &&
              'border-[var(--ss-ok,#059669)] bg-[var(--ss-surface,#fff)] text-[var(--ss-text)]',
            t.variant === 'warning' &&
              'border-amber-500/50 bg-[var(--ss-surface,#fff)] text-[var(--ss-text)]',
            t.variant === 'info' &&
              'border-[var(--ss-border,#e5e7eb)] bg-[var(--ss-surface,#fff)] text-[var(--ss-text)]',
          )}
        >
          <span className="min-w-0 flex-1 leading-snug">{t.message}</span>
          <button
            type="button"
            onClick={() => dismiss(t.id)}
            className="shrink-0 rounded px-1 text-[var(--ss-text-muted)] hover:bg-[var(--ss-surface-alt)]"
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
