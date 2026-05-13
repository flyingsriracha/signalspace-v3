'use client';

/**
 * Hardware Panel
 *
 * Displays connected/detected USB hardware adapters with status badges.
 * Reads from the useHardwareStore Zustand store.
 *
 * Requirements: 1.3
 */

import { useHardwareStore } from '@/stores/hardware';
import type { AdapterStatus } from '@/lib/webusb/types';
import type { BusStatistics } from '@/lib/protocols/bus-statistics';
import type { BridgeStatus, BridgeChannel, BridgeNetworkInterface } from '@/lib/bridge/types';
import { VirtualBusCard } from './VirtualBusCard';

const STATUS_CONFIG: Record<AdapterStatus, { label: string; color: string; bg: string }> = {
  connected:     { label: 'Connected',     color: 'var(--ss-status-connected, #16a34a)',     bg: 'var(--ss-status-connected-bg, #dcfce7)' },
  disconnected:  { label: 'Disconnected',  color: 'var(--ss-status-disconnected, #6b7280)',  bg: 'var(--ss-status-disconnected-bg, #f3f4f6)' },
  connecting:    { label: 'Connecting',     color: 'var(--ss-status-connecting, #ca8a04)',    bg: 'var(--ss-status-connecting-bg, #fef9c3)' },
  error:         { label: 'Error',          color: 'var(--ss-status-error, #dc2626)',         bg: 'var(--ss-status-error-bg, #fee2e2)' },
  auto_detected: { label: 'Auto-detected',  color: 'var(--ss-status-auto-detected, #2563eb)', bg: 'var(--ss-status-auto-detected-bg, #dbeafe)' },
};

const BRIDGE_STATUS_CONFIG: Record<BridgeStatus, { label: string; color: string; bg: string }> = {
  connected:    { label: 'Connected',    color: 'var(--ss-status-connected, #16a34a)',    bg: 'var(--ss-status-connected-bg, #dcfce7)' },
  disconnected: { label: 'Disconnected', color: 'var(--ss-status-disconnected, #6b7280)', bg: 'var(--ss-status-disconnected-bg, #f3f4f6)' },
  connecting:   { label: 'Connecting',   color: 'var(--ss-status-connecting, #ca8a04)',   bg: 'var(--ss-status-connecting-bg, #fef9c3)' },
  error:        { label: 'Error',        color: 'var(--ss-status-error, #dc2626)',        bg: 'var(--ss-status-error-bg, #fee2e2)' },
};

/** Maps bridge hardwareType identifiers to human-readable labels (Req 26.8). */
export const HARDWARE_TYPE_LABELS: Record<string, string> = {
  etas_boa: 'ETAS BOA',
  socketcan: 'SocketCAN',
  peak: 'PEAK',
  vector: 'Vector',
  kvaser: 'Kvaser',
};

/** Returns a human-readable label for a bridge hardware type. */
export function getHardwareTypeLabel(hardwareType: string): string {
  return HARDWARE_TYPE_LABELS[hardwareType] ?? hardwareType;
}

/** Formats a baud rate in bit/s to a compact human-readable string. */
export function formatBaudRate(baudRate: number): string {
  if (baudRate >= 1_000_000) {
    const mbit = baudRate / 1_000_000;
    return Number.isInteger(mbit) ? `${mbit} Mbit/s` : `${mbit.toFixed(1)} Mbit/s`;
  }
  if (baudRate >= 1_000) {
    const kbit = baudRate / 1_000;
    return Number.isInteger(kbit) ? `${kbit} kbit/s` : `${kbit.toFixed(1)} kbit/s`;
  }
  return `${baudRate} bit/s`;
}

function toHex(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(4, '0')}`;
}

function StatusBadge({ status }: { status: AdapterStatus }) {
  const config = STATUS_CONFIG[status];
  return (
    <span
      data-testid={`status-badge-${status}`}
      className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ color: config.color, backgroundColor: config.bg }}
    >
      {config.label}
    </span>
  );
}

function AutoDetectIndicator() {
  return (
    <span
      data-testid="auto-detect-indicator"
      className="inline-flex items-center rounded-full px-1.5 py-0.5 text-xs"
      style={{
        color: 'var(--ss-accent, #2563eb)',
        backgroundColor: 'var(--ss-surface, #eff6ff)',
      }}
      title="Previously authorized — auto-reconnect available"
    >
      ⚡
    </span>
  );
}

function BusStatsRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.75 }}>{label}</span>
      <span className="font-mono font-medium">{value}</span>
    </div>
  );
}

function BridgeStatusCard() {
  const bridgeStatus = useHardwareStore((s) => s.bridgeStatus);
  const bridgeCapabilities = useHardwareStore((s) => s.bridgeCapabilities);
  const config = BRIDGE_STATUS_CONFIG[bridgeStatus];

  return (
    <div
      data-testid="bridge-status-card"
      className="flex flex-col gap-1 rounded-md border p-3 text-sm"
      style={{
        borderColor: 'var(--ss-border, #e5e7eb)',
        backgroundColor: 'var(--ss-surface, #f9fafb)',
      }}
    >
      <div className="flex items-center justify-between">
        <span className="font-medium">Local Hardware Bridge</span>
        <span
          data-testid={`bridge-status-badge-${bridgeStatus}`}
          className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium"
          style={{ color: config.color, backgroundColor: config.bg }}
        >
          {config.label}
        </span>
      </div>
      {bridgeStatus === 'connected' && bridgeCapabilities && (
        <div
          data-testid="bridge-capabilities"
          className="flex flex-col gap-0.5 text-xs"
          style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.75 }}
        >
          <div className="flex items-center gap-3">
            <span>Platform: {bridgeCapabilities.platform}</span>
            <span>v{bridgeCapabilities.version}</span>
          </div>
          <div className="flex items-center gap-3">
            <span>{bridgeCapabilities.canChannels.length} CAN channel{bridgeCapabilities.canChannels.length !== 1 ? 's' : ''}</span>
            {bridgeCapabilities.networkInterfaces.length > 0 && (
              <span>{bridgeCapabilities.networkInterfaces.length} network interface{bridgeCapabilities.networkInterfaces.length !== 1 ? 's' : ''}</span>
            )}
          </div>
        </div>
      )}
      {bridgeStatus === 'connecting' && (
        <div
          className="text-xs"
          style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.7 }}
        >
          Attempting to connect to wss://localhost:8443…
        </div>
      )}
      {bridgeStatus === 'disconnected' && (
        <div
          className="text-xs"
          style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.7 }}
        >
          Bridge not available — WebUSB-only mode
        </div>
      )}
    </div>
  );
}

function BridgeChannelCard({ channel }: { channel: BridgeChannel }) {
  return (
    <li
      data-testid={`bridge-channel-${channel.channelId}`}
      className="flex flex-col gap-1 rounded-md border p-3 text-sm"
      style={{
        borderColor: 'var(--ss-border, #e5e7eb)',
        backgroundColor: 'var(--ss-surface, #f9fafb)',
      }}
    >
      <div className="flex items-center justify-between">
        <span className="font-medium">{channel.deviceName}</span>
        <div className="flex items-center gap-1.5">
          {channel.supportsFD && (
            <span
              data-testid={`bridge-channel-fd-${channel.channelId}`}
              className="inline-flex items-center rounded px-1 py-0.5 text-xs font-medium"
              style={{ backgroundColor: 'var(--ss-accent, #2563eb)', color: '#ffffff' }}
            >
              FD
            </span>
          )}
          <span
            data-testid={`bridge-badge-${channel.channelId}`}
            className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium"
            style={{
              color: 'var(--ss-status-bridge, #7c3aed)',
              backgroundColor: 'var(--ss-status-bridge-bg, #ede9fe)',
            }}
          >
            Bridge
          </span>
        </div>
      </div>
      <div
        className="flex items-center gap-3 text-xs"
        style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.75 }}
      >
        <span>{getHardwareTypeLabel(channel.hardwareType)}</span>
        <span>CH {channel.channelIndex}</span>
      </div>
      {channel.supportedBaudRates.length > 0 && (
        <div
          data-testid={`bridge-channel-baud-${channel.channelId}`}
          className="flex flex-wrap items-center gap-1 text-xs"
          style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.75 }}
        >
          <span>Baud:</span>
          {channel.supportedBaudRates.map((rate) => (
            <span
              key={rate}
              className="rounded px-1.5 py-0.5"
              style={{ backgroundColor: 'var(--ss-surface, #f3f4f6)' }}
            >
              {formatBaudRate(rate)}
            </span>
          ))}
        </div>
      )}
    </li>
  );
}

function BridgeNetworkInterfaceCard({ iface }: { iface: BridgeNetworkInterface }) {
  return (
    <li
      data-testid={`bridge-iface-${iface.name}`}
      className="flex flex-col gap-1 rounded-md border p-3 text-sm"
      style={{
        borderColor: 'var(--ss-border, #e5e7eb)',
        backgroundColor: 'var(--ss-surface, #f9fafb)',
      }}
    >
      <div className="flex items-center justify-between">
        <span className="font-medium">{iface.name}</span>
        <span
          className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium"
          style={{
            color: 'var(--ss-status-bridge, #7c3aed)',
            backgroundColor: 'var(--ss-status-bridge-bg, #ede9fe)',
          }}
        >
          Ethernet
        </span>
      </div>
      {iface.description && (
        <div
          className="text-xs"
          style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.75 }}
        >
          {iface.description}
        </div>
      )}
    </li>
  );
}

function BusStatsDisplay({ stats }: { stats: BusStatistics }) {
  return (
    <div
      data-testid={`bus-stats-ch${stats.channel}`}
      className="flex flex-col gap-1 rounded border p-2"
      style={{
        borderColor: 'var(--ss-border, #e5e7eb)',
        backgroundColor: 'var(--ss-bg, #ffffff)',
      }}
    >
      <span className="text-xs font-semibold" style={{ color: 'var(--ss-text, #1f2937)' }}>
        Channel {stats.channel}
      </span>
      <BusStatsRow label="Bus Load" value={`${stats.busLoadPercent.toFixed(1)}%`} />
      <BusStatsRow label="Frame Rate" value={`${stats.frameRate.toFixed(1)} fps`} />
      <BusStatsRow label="Errors" value={String(stats.errorCount)} />
      <BusStatsRow label="Total" value={`${stats.totalFrames} (Tx: ${stats.txFrames} / Rx: ${stats.rxFrames})`} />
    </div>
  );
}

export function HardwarePanel() {
  const adapters = useHardwareStore((s) => s.adapters);
  const busStatistics = useHardwareStore((s) => s.busStatistics);
  const bridgeStatus = useHardwareStore((s) => s.bridgeStatus);
  const bridgeCapabilities = useHardwareStore((s) => s.bridgeCapabilities);
  const virtualBuses = useHardwareStore((s) => s.virtualBuses);
  const virtualBusActive = useHardwareStore((s) => s.virtualBusActive);
  const setVirtualBusActive = useHardwareStore((s) => s.setVirtualBusActive);
  const statsEntries = Array.from(busStatistics.values()).sort((a, b) => a.channel - b.channel);

  const bridgeChannels = bridgeStatus === 'connected' && bridgeCapabilities
    ? bridgeCapabilities.canChannels
    : [];
  const bridgeInterfaces = bridgeStatus === 'connected' && bridgeCapabilities
    ? bridgeCapabilities.networkInterfaces
    : [];
  const hasBridgeHardware = bridgeChannels.length > 0 || bridgeInterfaces.length > 0;

  return (
    <div
      className="flex flex-col gap-3 p-4"
      style={{
        backgroundColor: 'var(--ss-bg, #ffffff)',
        color: 'var(--ss-text, #1f2937)',
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Hardware</h2>
        <button
          type="button"
          className="rounded px-3 py-1 text-xs font-medium"
          style={{
            backgroundColor: 'var(--ss-accent, #2563eb)',
            color: '#ffffff',
          }}
          onClick={() => {
            /* placeholder — wired in task 3.12 */
          }}
        >
          Connect
        </button>
      </div>

      <BridgeStatusCard />

      {hasBridgeHardware && (
        <div className="flex flex-col gap-2" data-testid="bridge-hardware-section">
          <h3 className="text-xs font-semibold" style={{ color: 'var(--ss-text, #1f2937)' }}>
            Bridge Hardware
            {bridgeCapabilities && (
              <span
                className="ml-2 font-normal"
                style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.75 }}
              >
                ({bridgeCapabilities.platform})
              </span>
            )}
          </h3>
          <ul className="flex flex-col gap-2">
            {bridgeChannels.map((channel) => (
              <BridgeChannelCard key={channel.channelId} channel={channel} />
            ))}
            {bridgeInterfaces.map((iface) => (
              <BridgeNetworkInterfaceCard key={iface.name} iface={iface} />
            ))}
          </ul>
        </div>
      )}

      {adapters.length === 0 && !hasBridgeHardware && virtualBuses.length === 0 ? (
        <p
          data-testid="empty-state"
          className="text-sm"
          style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.7 }}
        >
          No adapters connected. Click Connect to add hardware.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {adapters.map((adapter) => (
            <li
              key={adapter.adapterId}
              className="flex flex-col gap-1 rounded-md border p-3 text-sm"
              style={{
                borderColor: 'var(--ss-border, #e5e7eb)',
                backgroundColor: 'var(--ss-surface, #f9fafb)',
              }}
            >
              <div className="flex items-center justify-between">
                <span className="font-medium">{adapter.productName}</span>
                <div className="flex items-center gap-1.5">
                  {adapter.previouslyAuthorized && <AutoDetectIndicator />}
                  <StatusBadge status={adapter.status} />
                </div>
              </div>
              <div
                className="flex items-center gap-3 text-xs"
                style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.75 }}
              >
                <span>VID: {toHex(adapter.vendorId)}</span>
                <span>PID: {toHex(adapter.productId)}</span>
                <span className="rounded bg-gray-100 px-1.5 py-0.5" style={{ backgroundColor: 'var(--ss-surface, #f3f4f6)' }}>
                  {adapter.protocol}
                </span>
              </div>
              {adapter.es58xInfo && (
                <div
                  data-testid={`es58x-info-${adapter.adapterId}`}
                  className="flex flex-col gap-0.5 text-xs"
                  style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.75 }}
                >
                  <div className="flex items-center gap-3">
                    <span className="font-medium" style={{ color: 'var(--ss-text, #1f2937)', opacity: 1 }}>
                      {adapter.es58xInfo.variantName}
                    </span>
                    <span>{adapter.es58xInfo.channelCount}ch</span>
                    {adapter.es58xInfo.supportsFD && (
                      <span className="rounded px-1 py-0.5" style={{ backgroundColor: 'var(--ss-accent, #2563eb)', color: '#ffffff', opacity: 1 }}>
                        FD
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {adapter.es58xInfo.firmwareVersion && (
                      <span>FW: {adapter.es58xInfo.firmwareVersion}</span>
                    )}
                    {adapter.es58xInfo.bootloaderVersion && (
                      <span>BL: {adapter.es58xInfo.bootloaderVersion}</span>
                    )}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {virtualBuses.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="virtual-bus-section">
          <h3 className="text-xs font-semibold" style={{ color: 'var(--ss-text, #1f2937)' }}>
            Virtual Buses
          </h3>
          <ul className="flex flex-col gap-2">
            {virtualBuses.map((vb) => (
              <VirtualBusCard
                key={vb.busId}
                config={vb}
                active={virtualBusActive.get(vb.busId) ?? false}
                onToggleActive={setVirtualBusActive}
              />
            ))}
          </ul>
        </div>
      )}

      {statsEntries.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="bus-statistics-section">
          <h3 className="text-xs font-semibold" style={{ color: 'var(--ss-text, #1f2937)' }}>
            Bus Statistics
          </h3>
          {statsEntries.map((stats) => (
            <BusStatsDisplay key={stats.channel} stats={stats} />
          ))}
        </div>
      )}
    </div>
  );
}
