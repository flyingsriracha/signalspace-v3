'use client';

/**
 * BusStatisticsPanel — Task 17.1
 *
 * Per-channel bus load %, frame rate, error count.
 * Reads from useHardwareStore.busStatistics, updates at 1Hz.
 *
 * Requirements: 4.2
 */

import { useHardwareStore } from '@/stores/hardware';
import { PanelEmptyState } from '@/components/PanelEmptyState';

export function BusStatisticsPanel() {
  const busStatistics = useHardwareStore((s) => s.busStatistics);

  if (busStatistics.size === 0) {
    return (
      <PanelEmptyState
        icon={<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 21V9" /></svg>}
        message="No bus statistics yet"
        hint="Start measurement to see bus load"
      />
    );
  }

  const channels = Array.from(busStatistics.entries()).sort((a, b) => a[0] - b[0]);

  return (
    <div className="h-full overflow-auto bg-[var(--ss-surface)]">
      <table className="ss-data-table">
        <thead>
          <tr>
            <th>Channel</th>
            <th data-numeric>Frames</th>
            <th data-numeric>TX</th>
            <th data-numeric>RX</th>
            <th data-numeric>Errors</th>
            <th data-numeric>Rate (f/s)</th>
            <th data-numeric>Bus Load</th>
          </tr>
        </thead>
        <tbody>
          {channels.map(([ch, stats]) => (
            <tr key={ch}>
              <td>CH {ch}</td>
              <td data-numeric>{stats.totalFrames.toLocaleString()}</td>
              <td data-numeric>{stats.txFrames.toLocaleString()}</td>
              <td data-numeric>{stats.rxFrames.toLocaleString()}</td>
              <td data-numeric>{stats.errorCount}</td>
              <td data-numeric>{stats.frameRate.toFixed(1)}</td>
              <td data-numeric>{stats.busLoadPercent.toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
