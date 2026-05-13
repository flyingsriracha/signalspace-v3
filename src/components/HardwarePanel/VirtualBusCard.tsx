'use client';

/**
 * VirtualBusCard — Hardware Panel integration for virtual bus
 *
 * Displays a virtual bus as a "Virtual" channel in the hardware panel
 * alongside real adapters. Provides start/stop toggle, channel count,
 * message count, and active/inactive status.
 *
 * Requirements: 27.5, 27.6
 */

import type { VirtualBusConfig } from '@/lib/virtual-bus/types';

interface VirtualBusCardProps {
  config: VirtualBusConfig;
  active: boolean;
  onToggleActive: (busId: string, active: boolean) => void;
}

export function VirtualBusCard({ config, active, onToggleActive }: VirtualBusCardProps) {
  return (
    <li
      data-testid={`virtual-bus-${config.busId}`}
      className="flex flex-col gap-1 rounded-md border p-3 text-sm"
      style={{
        borderColor: 'var(--ss-border, #e5e7eb)',
        backgroundColor: 'var(--ss-surface, #f9fafb)',
      }}
    >
      <div className="flex items-center justify-between">
        <span className="font-medium">{config.name}</span>
        <div className="flex items-center gap-1.5">
          <span
            data-testid={`virtual-bus-status-${config.busId}`}
            className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium"
            style={{
              color: active
                ? 'var(--ss-status-connected, #16a34a)'
                : 'var(--ss-status-disconnected, #6b7280)',
              backgroundColor: active
                ? 'var(--ss-status-connected-bg, #dcfce7)'
                : 'var(--ss-status-disconnected-bg, #f3f4f6)',
            }}
          >
            {active ? 'Active' : 'Inactive'}
          </span>
          <span
            data-testid={`virtual-badge-${config.busId}`}
            className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium"
            style={{
              color: 'var(--ss-status-virtual, #0891b2)',
              backgroundColor: 'var(--ss-status-virtual-bg, #cffafe)',
            }}
          >
            Virtual
          </span>
        </div>
      </div>
      <div
        className="flex items-center gap-3 text-xs"
        style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.75 }}
      >
        <span>{config.channelCount} channel{config.channelCount !== 1 ? 's' : ''}</span>
        <span>{config.messages.length} message{config.messages.length !== 1 ? 's' : ''}</span>
      </div>
      <div className="mt-1">
        <button
          type="button"
          data-testid={`virtual-bus-toggle-${config.busId}`}
          className="rounded px-3 py-1 text-xs font-medium"
          style={{
            backgroundColor: active
              ? 'var(--ss-status-error, #dc2626)'
              : 'var(--ss-status-connected, #16a34a)',
            color: '#ffffff',
          }}
          onClick={() => onToggleActive(config.busId, !active)}
        >
          {active ? 'Stop' : 'Start'}
        </button>
      </div>
    </li>
  );
}
