'use client';

/**
 * StatusBar — Task 14.2
 *
 * Fixed 26px height, monospace font, three zones (left/center/right).
 * Tailwind-only — no inline style={{}} objects.
 *
 * Requirements: 5C.8, 5C.9
 */

import { useEffect, useRef, useState } from 'react';
import { useHardwareStore } from '@/stores/hardware';
import { useRecordingStore } from '@/stores/recording';
import { useThemeStore } from '@/stores/theme';
import { cn } from '@/lib/utils';

/** Format seconds as HH:MM:SS.mmm */
export function formatDuration(seconds: number): string {
  const s = Math.floor(seconds);
  const ms = Math.round((seconds - s) * 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(sec)}.${pad(ms, 3)}`;
}

/** Compute average bus load across all channels. */
export function averageBusLoad(stats: Map<number, { busLoadPercent: number }>): number {
  if (stats.size === 0) return 0;
  let total = 0;
  for (const s of stats.values()) total += s.busLoadPercent;
  return total / stats.size;
}

const THEME_LABELS: Record<string, string> = {
  light: 'Light',
  dark: 'Dark',
  'dark-blue': 'Dark Blue',
};

export function StatusBar() {
  const measuring = useHardwareStore((s) => s.measuring);
  const measurementStartTime = useHardwareStore((s) => s.measurementStartTime);
  const adapterCount = useHardwareStore((s) => s.adapters.length);
  const busStatistics = useHardwareStore((s) => s.busStatistics);
  const frameCount = useHardwareStore((s) => s.frames.length);

  const isRecording = useRecordingStore((s) => s.isRecording);
  const recordingDuration = useRecordingStore((s) => s.recordingDuration);
  const updateDuration = useRecordingStore((s) => s.updateDuration);

  const theme = useThemeStore((s) => s.theme);

  const [measurementDuration, setMeasurementDuration] = useState(0);
  const measureTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Measurement timer
  useEffect(() => {
    if (measuring && measurementStartTime) {
      measureTimerRef.current = setInterval(() => {
        setMeasurementDuration((Date.now() - measurementStartTime) / 1000);
      }, 100);
    } else {
      if (measureTimerRef.current) {
        clearInterval(measureTimerRef.current);
        measureTimerRef.current = null;
      }
      if (!measuring) setMeasurementDuration(0);
    }
    return () => { if (measureTimerRef.current) clearInterval(measureTimerRef.current); };
  }, [measuring, measurementStartTime]);

  // Recording timer
  useEffect(() => {
    if (isRecording) {
      recTimerRef.current = setInterval(() => updateDuration(), 1000);
    } else if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    return () => { if (recTimerRef.current) clearInterval(recTimerRef.current); };
  }, [isRecording, updateDuration]);

  const busLoad = averageBusLoad(busStatistics);

  return (
    <div
      className="ss-statusbar-v3 flex items-center gap-3.5 px-3 h-[28px] bg-[var(--ss-surface)] border-t border-[var(--ss-border-lt)] text-[10.5px] text-[var(--ss-text-muted)] font-[var(--ss-font-mono)] shrink-0 tabular-nums"
      role="status"
      aria-label="Status bar"
    >
      {/* Left zone — measurement duration + frame count */}
      <span className="flex items-center gap-1">
        <StatusDot active={measuring} color="ok" />
        <span className={cn('font-mono', measuring && 'text-[var(--ss-text-sec)]')}>
          {formatDuration(measurementDuration)}
        </span>
      </span>

      <span className="font-mono tabular-nums">
        {frameCount.toLocaleString()} frames
      </span>

      {/* Center zone — bus load + recording */}
      <div className="flex-1 flex justify-center items-center gap-3">
        <BusLoadPill load={busLoad} />

        {isRecording && (
          <span className="flex items-center gap-1">
            <StatusDot active color="err" />
            <span className="text-[var(--ss-err)]">REC · {formatDuration(recordingDuration)}</span>
          </span>
        )}
      </div>

      {/* Right zone — worker status + theme */}
      <span>{THEME_LABELS[theme] ?? theme}</span>
      <span className="text-[var(--ss-text-disabled)]">SignalSpace v3</span>
    </div>
  );
}

function StatusDot({ active, color }: { active: boolean; color: 'ok' | 'err' }) {
  return (
    <span
      className={cn(
        'inline-block w-1.5 h-1.5 rounded-full mr-0.5',
        active && color === 'ok' && 'bg-[var(--ss-ok)]',
        active && color === 'err' && 'bg-[var(--ss-err)] animate-[ss-pulse_1.5s_infinite]',
        !active && 'bg-[var(--ss-text-muted)]',
      )}
    />
  );
}

function BusLoadPill({ load }: { load: number }) {
  return (
    <span
      className={cn(
        'px-2 py-px rounded-full text-[10px] font-mono transition-colors duration-500',
        load < 50 && 'bg-[var(--ss-ok)]/10 text-[var(--ss-ok)]',
        load >= 50 && load < 80 && 'bg-[var(--ss-warn)]/10 text-[var(--ss-warn)]',
        load >= 80 && 'bg-[var(--ss-err)]/10 text-[var(--ss-err)]',
      )}
    >
      Bus: {load.toFixed(0)}%
    </span>
  );
}
