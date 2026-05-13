'use client';

/**
 * XCP Session Panel
 *
 * A2L file loading, parameter browser, DAQ list configuration,
 * calibration parameter read/write, XCP error code display.
 * Registered as 'xcp-session' panel type in workspace.
 *
 * Requirements: 11.1, 11.5, 11.6
 */

import { useState, useCallback, useMemo, useRef } from 'react';
import { useXCPStore } from '@/stores/xcp';
import { XCPErrorName } from '@/lib/xcp/types';
import type { A2LMeasurement, A2LCharacteristic } from '@/lib/parsers/a2l';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ROW_HEIGHT = 28;
const MAX_DOM_ROWS = 100;

type TransportType = 'can' | 'ethernet';
type TabId = 'parameters' | 'daq' | 'calibration' | 'values';

// ---------------------------------------------------------------------------
// Error description map
// ---------------------------------------------------------------------------

const XCP_ERROR_DESCRIPTIONS: Record<number, string> = {
  0x00: 'Command processor synchronization error',
  0x10: 'Command processor busy, retry later',
  0x11: 'DAQ processor is already active',
  0x12: 'Programming processor is already active',
  0x20: 'Unknown or unsupported command',
  0x21: 'Command syntax error',
  0x22: 'Parameter out of valid range',
  0x23: 'Write access to protected memory',
  0x24: 'Access denied — insufficient privilege',
  0x25: 'Resource is locked (seed/key required)',
  0x26: 'Requested page is not valid',
  0x27: 'Requested mode is not valid',
  0x28: 'Requested segment is not valid',
  0x29: 'Sequence error in command execution',
  0x2a: 'DAQ configuration error',
  0x30: 'Memory overflow during operation',
  0x31: 'Generic error (unspecified)',
  0x32: 'Verification failed after download',
};

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function ErrorDisplay({ error }: { error: string }) {
  const codeMatch = error.match(/0x([0-9A-Fa-f]+)/);
  const errorCode = codeMatch ? parseInt(codeMatch[1], 16) : null;
  const codeName = errorCode !== null ? (XCPErrorName[errorCode] ?? null) : null;
  const description = errorCode !== null ? (XCP_ERROR_DESCRIPTIONS[errorCode] ?? null) : null;

  return (
    <div
      className="shrink-0 px-2 py-1.5 text-[11px]"
      style={{
        backgroundColor: 'var(--ss-error-bg, rgba(239, 68, 68, 0.1))',
        color: 'var(--ss-error-text, #dc2626)',
        borderBottom: '1px solid var(--ss-border, #e5e7eb)',
      }}
      data-testid="xcp-error"
    >
      <div className="font-semibold">{error}</div>
      {codeName && description && (
        <div className="mt-0.5 opacity-80" data-testid="xcp-error-description">
          {codeName}: {description}
        </div>
      )}
    </div>
  );
}

function MeasurementRow({ m }: { m: A2LMeasurement }) {
  return (
    <div
      className="flex items-center px-2 hover:bg-black/5"
      style={{
        height: ROW_HEIGHT,
        lineHeight: `${ROW_HEIGHT}px`,
        borderBottom: '1px solid var(--ss-border, #e5e7eb)',
      }}
      data-testid="xcp-measurement-row"
    >
      <span className="w-40 shrink-0 truncate font-medium">{m.name}</span>
      <span className="w-20 shrink-0 text-center text-[10px] opacity-70">{m.dataType}</span>
      <span className="w-24 shrink-0 text-center text-[10px] font-mono">
        0x{m.address.toString(16).toUpperCase()}
      </span>
      <span className="flex-1 min-w-0 truncate text-[10px] opacity-60">{m.longIdentifier}</span>
    </div>
  );
}

function CharacteristicRow({
  c,
  onRead,
  onWrite,
}: {
  c: A2LCharacteristic;
  onRead: (address: number) => void;
  onWrite: (address: number) => void;
}) {
  return (
    <div
      className="flex items-center px-2 hover:bg-black/5"
      style={{
        height: ROW_HEIGHT,
        lineHeight: `${ROW_HEIGHT}px`,
        borderBottom: '1px solid var(--ss-border, #e5e7eb)',
      }}
      data-testid="xcp-characteristic-row"
    >
      <span className="w-40 shrink-0 truncate font-medium">{c.name}</span>
      <span className="w-16 shrink-0 text-center text-[10px] opacity-70">{c.type}</span>
      <span className="w-24 shrink-0 text-center text-[10px] font-mono">
        0x{c.address.toString(16).toUpperCase()}
      </span>
      <span className="flex-1 min-w-0 truncate text-[10px] opacity-60">{c.longIdentifier}</span>
      <button
        type="button"
        className="px-1.5 py-0.5 text-[9px] rounded mr-1"
        style={{
          backgroundColor: 'var(--ss-accent, #3b82f6)',
          color: '#fff',
          border: 'none',
          cursor: 'pointer',
        }}
        onClick={() => onRead(c.address)}
        data-testid="xcp-read-btn"
      >
        Read
      </button>
      <button
        type="button"
        className="px-1.5 py-0.5 text-[9px] rounded"
        style={{
          backgroundColor: 'transparent',
          color: 'var(--ss-text, #1f2937)',
          border: '1px solid var(--ss-border, #e5e7eb)',
          cursor: 'pointer',
        }}
        onClick={() => onWrite(c.address)}
        data-testid="xcp-write-btn"
      >
        Write
      </button>
    </div>
  );
}

function formatRawBytes(raw: Uint8Array): string {
  return Array.from(raw)
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface XCPSessionProps {
  onConnect?: (transportType: TransportType) => void;
  onDisconnect?: () => void;
  onLoadA2L?: (content: string) => void;
  onStartDaq?: () => void;
  onStopDaq?: () => void;
  onReadParam?: (address: number) => void;
  onWriteParam?: (address: number, value: string) => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function XCPSession({
  onConnect,
  onDisconnect,
  onLoadA2L,
  onStartDaq,
  onStopDaq,
  onReadParam,
  onWriteParam,
}: XCPSessionProps) {
  const session = useXCPStore((s) => s.session);
  const a2lFile = useXCPStore((s) => s.a2lFile);
  const measurements = useXCPStore((s) => s.measurements);
  const characteristics = useXCPStore((s) => s.characteristics);
  const measuredValues = useXCPStore((s) => s.measuredValues);
  const error = useXCPStore((s) => s.error);
  const loading = useXCPStore((s) => s.loading);
  const daqLists = useXCPStore((s) => s.daqLists);

  const [activeTab, setActiveTab] = useState<TabId>('parameters');
  const [transportType, setTransportType] = useState<TransportType>('can');
  const [canRequestId, setCanRequestId] = useState('0x600');
  const [canResponseId, setCanResponseId] = useState('0x601');
  const [ethHost, setEthHost] = useState('192.168.1.100');
  const [ethPort, setEthPort] = useState('5555');
  const [writeAddress, setWriteAddress] = useState('');
  const [writeValue, setWriteValue] = useState('');
  const [selectedMeasurements, setSelectedMeasurements] = useState<Set<string>>(new Set());
  const [daqEventChannel, setDaqEventChannel] = useState('1');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const isConnected = session !== null && session.state !== 'disconnected';
  const isDaqRunning = session?.state === 'daq_running';

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const content = reader.result as string;
        onLoadA2L?.(content);
        useXCPStore.getState().loadA2L(content);
      };
      reader.readAsText(file);
      e.target.value = '';
    },
    [onLoadA2L],
  );

  const handleConnect = useCallback(() => {
    onConnect?.(transportType);
  }, [onConnect, transportType]);

  const handleDisconnect = useCallback(() => {
    onDisconnect?.();
  }, [onDisconnect]);

  const handleReadParam = useCallback(
    (address: number) => {
      onReadParam?.(address);
    },
    [onReadParam],
  );

  const handleWriteParam = useCallback(() => {
    if (!writeAddress || !writeValue) return;
    const addr = parseInt(writeAddress, 16);
    if (isNaN(addr)) return;
    onWriteParam?.(addr, writeValue);
    setWriteValue('');
  }, [writeAddress, writeValue, onWriteParam]);

  const toggleMeasurement = useCallback((name: string) => {
    setSelectedMeasurements((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);

  const visibleMeasurements = useMemo(
    () => measurements.slice(0, MAX_DOM_ROWS),
    [measurements],
  );
  const visibleCharacteristics = useMemo(
    () => characteristics.slice(0, MAX_DOM_ROWS),
    [characteristics],
  );

  const tabs: { id: TabId; label: string }[] = [
    { id: 'parameters', label: 'Parameters' },
    { id: 'daq', label: 'DAQ' },
    { id: 'calibration', label: 'Calibration' },
    { id: 'values', label: 'Live Values' },
  ];

  return (
    <div
      className="flex flex-col h-full"
      style={{
        backgroundColor: 'var(--ss-bg, #ffffff)',
        color: 'var(--ss-text, #1f2937)',
        fontSize: '12px',
        fontFamily: 'monospace',
      }}
      data-testid="xcp-session-panel"
      role="region"
      aria-label="XCP Session"
    >
      {/* Toolbar */}
      <div
        className="flex items-center gap-2 shrink-0 border-b px-2"
        style={{
          height: 36,
          borderColor: 'var(--ss-border, #e5e7eb)',
          backgroundColor: 'var(--ss-surface, #f9fafb)',
        }}
        data-testid="xcp-toolbar"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".a2l"
          className="hidden"
          onChange={handleFileChange}
          data-testid="xcp-a2l-input"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="px-2 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: 'transparent',
            color: 'var(--ss-text, #1f2937)',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: 'pointer',
          }}
          data-testid="xcp-load-a2l-btn"
        >
          Load A2L
        </button>

        {!isConnected ? (
          <button
            type="button"
            onClick={handleConnect}
            disabled={loading}
            className="px-2 py-0.5 text-[11px] rounded"
            style={{
              backgroundColor: 'var(--ss-accent, #3b82f6)',
              color: '#ffffff',
              border: 'none',
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.6 : 1,
            }}
            data-testid="xcp-connect-btn"
          >
            Connect
          </button>
        ) : (
          <button
            type="button"
            onClick={handleDisconnect}
            disabled={loading}
            className="px-2 py-0.5 text-[11px] rounded"
            style={{
              backgroundColor: 'transparent',
              color: 'var(--ss-error-text, #dc2626)',
              border: '1px solid var(--ss-border, #e5e7eb)',
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.6 : 1,
            }}
            data-testid="xcp-disconnect-btn"
          >
            Disconnect
          </button>
        )}

        {isConnected && !isDaqRunning && (
          <button
            type="button"
            onClick={onStartDaq}
            disabled={loading || daqLists.length === 0}
            className="px-2 py-0.5 text-[11px] rounded"
            style={{
              backgroundColor: 'var(--ss-success-bg, #16a34a)',
              color: '#ffffff',
              border: 'none',
              cursor: loading || daqLists.length === 0 ? 'not-allowed' : 'pointer',
              opacity: loading || daqLists.length === 0 ? 0.6 : 1,
            }}
            data-testid="xcp-start-daq-btn"
          >
            Start DAQ
          </button>
        )}
        {isDaqRunning && (
          <button
            type="button"
            onClick={onStopDaq}
            disabled={loading}
            className="px-2 py-0.5 text-[11px] rounded"
            style={{
              backgroundColor: 'transparent',
              color: 'var(--ss-error-text, #dc2626)',
              border: '1px solid var(--ss-border, #e5e7eb)',
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.6 : 1,
            }}
            data-testid="xcp-stop-daq-btn"
          >
            Stop DAQ
          </button>
        )}

        <span className="ml-auto flex items-center gap-2 text-[10px]">
          {a2lFile && (
            <span data-testid="xcp-a2l-indicator" style={{ color: 'var(--ss-success-text, #16a34a)' }}>
              ● A2L loaded
            </span>
          )}
          <span
            data-testid="xcp-session-state"
            style={{
              color: isConnected
                ? 'var(--ss-success-text, #16a34a)'
                : 'var(--ss-muted-text, #9ca3af)',
            }}
          >
            {session?.state ?? 'disconnected'}
          </span>
        </span>
      </div>

      {error && <ErrorDisplay error={error} />}

      {/* Connection config (when disconnected) */}
      {!isConnected && (
        <div
          className="shrink-0 px-2 py-2 border-b flex flex-wrap items-center gap-2 text-[11px]"
          style={{ borderColor: 'var(--ss-border, #e5e7eb)' }}
          data-testid="xcp-connection-config"
        >
          <label className="flex items-center gap-1">
            Transport:
            <select
              value={transportType}
              onChange={(e) => setTransportType(e.target.value as TransportType)}
              className="px-1 py-0.5 rounded text-[11px]"
              style={{
                backgroundColor: 'var(--ss-bg, #ffffff)',
                color: 'var(--ss-text, #1f2937)',
                border: '1px solid var(--ss-border, #e5e7eb)',
              }}
              data-testid="xcp-transport-select"
            >
              <option value="can">CAN</option>
              <option value="ethernet">Ethernet</option>
            </select>
          </label>

          {transportType === 'can' ? (
            <>
              <label className="flex items-center gap-1">
                Req ID:
                <input
                  type="text"
                  value={canRequestId}
                  onChange={(e) => setCanRequestId(e.target.value)}
                  className="w-16 px-1 py-0.5 rounded text-[11px] font-mono"
                  style={{
                    backgroundColor: 'var(--ss-bg, #ffffff)',
                    color: 'var(--ss-text, #1f2937)',
                    border: '1px solid var(--ss-border, #e5e7eb)',
                  }}
                  data-testid="xcp-can-request-id"
                />
              </label>
              <label className="flex items-center gap-1">
                Res ID:
                <input
                  type="text"
                  value={canResponseId}
                  onChange={(e) => setCanResponseId(e.target.value)}
                  className="w-16 px-1 py-0.5 rounded text-[11px] font-mono"
                  style={{
                    backgroundColor: 'var(--ss-bg, #ffffff)',
                    color: 'var(--ss-text, #1f2937)',
                    border: '1px solid var(--ss-border, #e5e7eb)',
                  }}
                  data-testid="xcp-can-response-id"
                />
              </label>
            </>
          ) : (
            <>
              <label className="flex items-center gap-1">
                Host:
                <input
                  type="text"
                  value={ethHost}
                  onChange={(e) => setEthHost(e.target.value)}
                  className="w-28 px-1 py-0.5 rounded text-[11px] font-mono"
                  style={{
                    backgroundColor: 'var(--ss-bg, #ffffff)',
                    color: 'var(--ss-text, #1f2937)',
                    border: '1px solid var(--ss-border, #e5e7eb)',
                  }}
                  data-testid="xcp-eth-host"
                />
              </label>
              <label className="flex items-center gap-1">
                Port:
                <input
                  type="text"
                  value={ethPort}
                  onChange={(e) => setEthPort(e.target.value)}
                  className="w-14 px-1 py-0.5 rounded text-[11px] font-mono"
                  style={{
                    backgroundColor: 'var(--ss-bg, #ffffff)',
                    color: 'var(--ss-text, #1f2937)',
                    border: '1px solid var(--ss-border, #e5e7eb)',
                  }}
                  data-testid="xcp-eth-port"
                />
              </label>
            </>
          )}
        </div>
      )}

      {/* Tab bar */}
      <div
        className="flex shrink-0 border-b"
        style={{ borderColor: 'var(--ss-border, #e5e7eb)' }}
        data-testid="xcp-tab-bar"
        role="tablist"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className="px-3 py-1.5 text-[11px]"
            style={{
              backgroundColor: activeTab === tab.id
                ? 'var(--ss-bg, #ffffff)'
                : 'var(--ss-surface, #f9fafb)',
              color: activeTab === tab.id
                ? 'var(--ss-accent, #3b82f6)'
                : 'var(--ss-text, #1f2937)',
              borderBottom: activeTab === tab.id
                ? '2px solid var(--ss-accent, #3b82f6)'
                : '2px solid transparent',
              cursor: 'pointer',
              fontWeight: activeTab === tab.id ? 600 : 400,
            }}
            data-testid={`xcp-tab-${tab.id}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-y-auto" data-testid="xcp-tab-content">
        {activeTab === 'parameters' && (
          <ParametersTab
            measurements={visibleMeasurements}
            characteristics={visibleCharacteristics}
            totalMeasurements={measurements.length}
            totalCharacteristics={characteristics.length}
          />
        )}
        {activeTab === 'daq' && (
          <DaqTab
            measurements={measurements}
            selectedMeasurements={selectedMeasurements}
            onToggle={toggleMeasurement}
            eventChannel={daqEventChannel}
            onEventChannelChange={setDaqEventChannel}
            isDaqRunning={isDaqRunning}
          />
        )}
        {activeTab === 'calibration' && (
          <CalibrationTab
            characteristics={visibleCharacteristics}
            totalCharacteristics={characteristics.length}
            onRead={handleReadParam}
            onWrite={(addr) => {
              setWriteAddress(`0x${addr.toString(16)}`);
            }}
            writeAddress={writeAddress}
            writeValue={writeValue}
            onWriteAddressChange={setWriteAddress}
            onWriteValueChange={setWriteValue}
            onSubmitWrite={handleWriteParam}
            isConnected={isConnected}
          />
        )}
        {activeTab === 'values' && (
          <LiveValuesTab measuredValues={measuredValues} />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab: Parameters (A2L browser)
// ---------------------------------------------------------------------------

function ParametersTab({
  measurements,
  characteristics,
  totalMeasurements,
  totalCharacteristics,
}: {
  measurements: A2LMeasurement[];
  characteristics: A2LCharacteristic[];
  totalMeasurements: number;
  totalCharacteristics: number;
}) {
  if (measurements.length === 0 && characteristics.length === 0) {
    return (
      <p className="p-4 text-sm opacity-60" data-testid="xcp-params-empty">
        No A2L file loaded. Click &quot;Load A2L&quot; to browse parameters.
      </p>
    );
  }

  return (
    <div>
      <div
        className="px-2 py-1 text-[10px] font-semibold"
        style={{ backgroundColor: 'var(--ss-surface, #f9fafb)' }}
        data-testid="xcp-measurements-header"
      >
        Measurements ({totalMeasurements})
      </div>
      {measurements.map((m) => (
        <MeasurementRow key={m.name} m={m} />
      ))}
      {totalMeasurements > MAX_DOM_ROWS && (
        <div className="px-2 py-1 text-[10px] opacity-50" data-testid="xcp-measurements-truncated">
          Showing {MAX_DOM_ROWS} of {totalMeasurements}
        </div>
      )}

      <div
        className="px-2 py-1 text-[10px] font-semibold mt-1"
        style={{ backgroundColor: 'var(--ss-surface, #f9fafb)' }}
        data-testid="xcp-characteristics-header"
      >
        Characteristics ({totalCharacteristics})
      </div>
      {characteristics.map((c) => (
        <CharacteristicRow key={c.name} c={c} onRead={() => {}} onWrite={() => {}} />
      ))}
      {totalCharacteristics > MAX_DOM_ROWS && (
        <div className="px-2 py-1 text-[10px] opacity-50" data-testid="xcp-characteristics-truncated">
          Showing {MAX_DOM_ROWS} of {totalCharacteristics}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab: DAQ configuration
// ---------------------------------------------------------------------------

function DaqTab({
  measurements,
  selectedMeasurements,
  onToggle,
  eventChannel,
  onEventChannelChange,
  isDaqRunning,
}: {
  measurements: A2LMeasurement[];
  selectedMeasurements: Set<string>;
  onToggle: (name: string) => void;
  eventChannel: string;
  onEventChannelChange: (v: string) => void;
  isDaqRunning: boolean;
}) {
  const visible = measurements.slice(0, MAX_DOM_ROWS);

  return (
    <div>
      <div
        className="px-2 py-1.5 flex items-center gap-2 text-[11px] border-b"
        style={{ borderColor: 'var(--ss-border, #e5e7eb)' }}
      >
        <label className="flex items-center gap-1">
          Event Channel:
          <input
            type="text"
            value={eventChannel}
            onChange={(e) => onEventChannelChange(e.target.value)}
            disabled={isDaqRunning}
            className="w-12 px-1 py-0.5 rounded text-[11px] font-mono"
            style={{
              backgroundColor: 'var(--ss-bg, #ffffff)',
              color: 'var(--ss-text, #1f2937)',
              border: '1px solid var(--ss-border, #e5e7eb)',
            }}
            data-testid="xcp-daq-event-channel"
          />
        </label>
        <span className="text-[10px] opacity-60">
          Selected: {selectedMeasurements.size}
        </span>
      </div>

      {visible.length === 0 ? (
        <p className="p-4 text-sm opacity-60" data-testid="xcp-daq-empty">
          Load an A2L file to select measurements for DAQ.
        </p>
      ) : (
        visible.map((m) => (
          <div
            key={m.name}
            className="flex items-center px-2 hover:bg-black/5"
            style={{
              height: ROW_HEIGHT,
              lineHeight: `${ROW_HEIGHT}px`,
              borderBottom: '1px solid var(--ss-border, #e5e7eb)',
            }}
            data-testid="xcp-daq-measurement-row"
          >
            <input
              type="checkbox"
              checked={selectedMeasurements.has(m.name)}
              onChange={() => onToggle(m.name)}
              disabled={isDaqRunning}
              className="mr-2"
              data-testid="xcp-daq-checkbox"
            />
            <span className="w-40 shrink-0 truncate">{m.name}</span>
            <span className="w-24 shrink-0 text-center text-[10px] font-mono">
              0x{m.address.toString(16).toUpperCase()}
            </span>
            <span className="w-16 shrink-0 text-center text-[10px] opacity-70">{m.dataType}</span>
            <span className="flex-1 min-w-0 truncate text-[10px] opacity-60">{m.longIdentifier}</span>
          </div>
        ))
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab: Calibration (read/write)
// ---------------------------------------------------------------------------

function CalibrationTab({
  characteristics,
  totalCharacteristics,
  onRead,
  onWrite,
  writeAddress,
  writeValue,
  onWriteAddressChange,
  onWriteValueChange,
  onSubmitWrite,
  isConnected,
}: {
  characteristics: A2LCharacteristic[];
  totalCharacteristics: number;
  onRead: (address: number) => void;
  onWrite: (address: number) => void;
  writeAddress: string;
  writeValue: string;
  onWriteAddressChange: (v: string) => void;
  onWriteValueChange: (v: string) => void;
  onSubmitWrite: () => void;
  isConnected: boolean;
}) {
  return (
    <div>
      <div
        className="px-2 py-2 border-b flex flex-wrap items-center gap-2 text-[11px]"
        style={{ borderColor: 'var(--ss-border, #e5e7eb)' }}
        data-testid="xcp-write-form"
      >
        <label className="flex items-center gap-1">
          Address:
          <input
            type="text"
            value={writeAddress}
            onChange={(e) => onWriteAddressChange(e.target.value)}
            placeholder="0x..."
            className="w-20 px-1 py-0.5 rounded text-[11px] font-mono"
            style={{
              backgroundColor: 'var(--ss-bg, #ffffff)',
              color: 'var(--ss-text, #1f2937)',
              border: '1px solid var(--ss-border, #e5e7eb)',
            }}
            data-testid="xcp-write-address"
          />
        </label>
        <label className="flex items-center gap-1">
          Value (hex):
          <input
            type="text"
            value={writeValue}
            onChange={(e) => onWriteValueChange(e.target.value)}
            placeholder="FF 00 ..."
            className="w-28 px-1 py-0.5 rounded text-[11px] font-mono"
            style={{
              backgroundColor: 'var(--ss-bg, #ffffff)',
              color: 'var(--ss-text, #1f2937)',
              border: '1px solid var(--ss-border, #e5e7eb)',
            }}
            data-testid="xcp-write-value"
          />
        </label>
        <button
          type="button"
          onClick={onSubmitWrite}
          disabled={!isConnected || !writeAddress || !writeValue}
          className="px-2 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: 'var(--ss-accent, #3b82f6)',
            color: '#ffffff',
            border: 'none',
            cursor: !isConnected || !writeAddress || !writeValue ? 'not-allowed' : 'pointer',
            opacity: !isConnected || !writeAddress || !writeValue ? 0.6 : 1,
          }}
          data-testid="xcp-write-submit-btn"
        >
          Write
        </button>
      </div>

      {characteristics.length === 0 ? (
        <p className="p-4 text-sm opacity-60" data-testid="xcp-cal-empty">
          Load an A2L file to browse calibration parameters.
        </p>
      ) : (
        <>
          {characteristics.map((c) => (
            <CharacteristicRow key={c.name} c={c} onRead={onRead} onWrite={onWrite} />
          ))}
          {totalCharacteristics > MAX_DOM_ROWS && (
            <div className="px-2 py-1 text-[10px] opacity-50">
              Showing {MAX_DOM_ROWS} of {totalCharacteristics}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab: Live Values (DAQ output)
// ---------------------------------------------------------------------------

function LiveValuesTab({
  measuredValues,
}: {
  measuredValues: Map<string, import('@/lib/xcp/types').MeasuredParameter>;
}) {
  const entries = Array.from(measuredValues.values()).slice(0, MAX_DOM_ROWS);

  if (entries.length === 0) {
    return (
      <p className="p-4 text-sm opacity-60" data-testid="xcp-values-empty">
        No live values. Configure and start DAQ to see measurements.
      </p>
    );
  }

  return (
    <div>
      <div
        className="flex px-2 text-[10px] font-semibold"
        style={{
          height: ROW_HEIGHT,
          lineHeight: `${ROW_HEIGHT}px`,
          backgroundColor: 'var(--ss-surface, #f9fafb)',
          borderBottom: '1px solid var(--ss-border, #e5e7eb)',
        }}
      >
        <span className="w-40 shrink-0">Name</span>
        <span className="w-24 shrink-0 text-center">Address</span>
        <span className="flex-1 min-w-0">Raw Value</span>
        <span className="w-24 shrink-0 text-right">Timestamp</span>
      </div>
      {entries.map((p) => (
        <div
          key={p.name}
          className="flex items-center px-2 hover:bg-black/5"
          style={{
            height: ROW_HEIGHT,
            lineHeight: `${ROW_HEIGHT}px`,
            borderBottom: '1px solid var(--ss-border, #e5e7eb)',
          }}
          data-testid="xcp-live-value-row"
        >
          <span className="w-40 shrink-0 truncate font-medium">{p.name}</span>
          <span className="w-24 shrink-0 text-center text-[10px] font-mono">
            0x{p.address.toString(16).toUpperCase()}
          </span>
          <span className="flex-1 min-w-0 text-[10px] font-mono">
            {formatRawBytes(p.rawValue)}
          </span>
          <span className="w-24 shrink-0 text-right text-[10px] opacity-60">
            {p.timestamp.toFixed(1)}ms
          </span>
        </div>
      ))}
      {measuredValues.size > MAX_DOM_ROWS && (
        <div className="px-2 py-1 text-[10px] opacity-50">
          Showing {MAX_DOM_ROWS} of {measuredValues.size}
        </div>
      )}
    </div>
  );
}
