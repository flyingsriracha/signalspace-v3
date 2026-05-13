'use client';

/**
 * Virtual Bus Config Panel — Configure virtual CAN bus simulation
 *
 * Form-based UI for creating/editing a VirtualBusConfig:
 * - Bus name, channel count (1–4)
 * - Message list with hex ID, DLC, cycle time, CAN FD toggle
 * - Signal list per message with pattern selector and min/max
 * - Noise config: error rate, bus-off probability, drop rate
 * - Create / Update button wired to hardware store
 *
 * Requirements: 27.2, 27.3, 27.7
 */

import { useState, useCallback } from 'react';
import { useHardwareStore } from '@/stores/hardware';
import type {
  VirtualBusConfig,
  SimulatedMessage,
  SignalSimConfig,
  SimulationPattern,
  NoiseConfig,
} from '@/lib/virtual-bus/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let busCounter = 0;

function generateBusId(): string {
  return `vbus-${Date.now()}-${++busCounter}`;
}

function defaultNoise(): NoiseConfig {
  return { errorRate: 0, busOffProbability: 0, dropRate: 0 };
}

function defaultSignal(): SignalSimConfig {
  return {
    signalName: '',
    pattern: { type: 'ramp', periodMs: 1000 },
    minValue: 0,
    maxValue: 100,
  };
}

function defaultMessage(): SimulatedMessage {
  return {
    messageId: 0,
    extended: false,
    dlc: 8,
    cycleTimeMs: 100,
    signals: [],
    isFD: false,
  };
}

// ---------------------------------------------------------------------------
// Shared styles
// ---------------------------------------------------------------------------

const inputStyle = {
  borderColor: 'var(--ss-border, #e5e7eb)',
  backgroundColor: 'var(--ss-bg, #ffffff)',
  color: 'var(--ss-text, #1f2937)',
};

// ---------------------------------------------------------------------------
// Pattern type helpers
// ---------------------------------------------------------------------------

function getPatternType(pattern: SimulationPattern): string {
  return pattern.type;
}

function buildPattern(type: string, prev: SimulationPattern): SimulationPattern {
  switch (type) {
    case 'ramp':
      return { type: 'ramp', periodMs: 1000 };
    case 'sine':
      return { type: 'sine', frequencyHz: 1 };
    case 'random':
      return { type: 'random' };
    case 'step':
      return { type: 'step', stepValues: [0, 50, 100], intervalMs: 500 };
    default:
      return prev;
  }
}

// ---------------------------------------------------------------------------
// Signal Editor
// ---------------------------------------------------------------------------

interface SignalEditorProps {
  signal: SignalSimConfig;
  index: number;
  onChange: (index: number, signal: SignalSimConfig) => void;
  onRemove: (index: number) => void;
}

function SignalEditor({ signal, index, onChange, onRemove }: SignalEditorProps) {
  const update = <K extends keyof SignalSimConfig>(key: K, value: SignalSimConfig[K]) => {
    onChange(index, { ...signal, [key]: value });
  };

  const patternType = getPatternType(signal.pattern);

  return (
    <div
      className="flex flex-col gap-1 rounded border p-2"
      style={{ borderColor: 'var(--ss-border, #e5e7eb)' }}
      data-testid="vbc-signal"
    >
      <div className="flex gap-2 items-center">
        <input
          type="text"
          placeholder="Signal name"
          value={signal.signalName}
          onChange={(e) => update('signalName', e.target.value)}
          className="flex-1 rounded border px-2 py-1 text-xs"
          style={inputStyle}
          data-testid="vbc-signal-name"
        />
        <select
          value={patternType}
          onChange={(e) => update('pattern', buildPattern(e.target.value, signal.pattern))}
          className="rounded border px-2 py-1 text-xs"
          style={inputStyle}
          data-testid="vbc-signal-pattern"
        >
          <option value="ramp">Ramp</option>
          <option value="sine">Sine</option>
          <option value="random">Random</option>
          <option value="step">Step</option>
        </select>
        <button
          type="button"
          onClick={() => onRemove(index)}
          className="text-xs px-1 rounded shrink-0"
          style={{ color: 'var(--ss-status-error, #dc2626)' }}
          data-testid="vbc-signal-remove"
          aria-label={`Remove signal ${signal.signalName || index}`}
        >
          ✕
        </button>
      </div>

      {/* Min / Max */}
      <div className="flex gap-2 items-center">
        <label className="text-[10px] opacity-60 w-8 shrink-0">Min</label>
        <input
          type="number"
          value={signal.minValue}
          onChange={(e) => update('minValue', Number(e.target.value))}
          className="flex-1 rounded border px-2 py-1 text-xs"
          style={inputStyle}
          data-testid="vbc-signal-min"
        />
        <label className="text-[10px] opacity-60 w-8 shrink-0">Max</label>
        <input
          type="number"
          value={signal.maxValue}
          onChange={(e) => update('maxValue', Number(e.target.value))}
          className="flex-1 rounded border px-2 py-1 text-xs"
          style={inputStyle}
          data-testid="vbc-signal-max"
        />
      </div>

      {/* Pattern-specific fields */}
      {signal.pattern.type === 'ramp' && (
        <div className="flex gap-2 items-center">
          <label className="text-[10px] opacity-60 shrink-0">Period (ms)</label>
          <input
            type="number"
            min={1}
            value={signal.pattern.periodMs}
            onChange={(e) =>
              update('pattern', { type: 'ramp', periodMs: Math.max(1, Number(e.target.value)) })
            }
            className="flex-1 rounded border px-2 py-1 text-xs"
            style={inputStyle}
            data-testid="vbc-signal-period"
          />
        </div>
      )}

      {signal.pattern.type === 'sine' && (
        <div className="flex gap-2 items-center">
          <label className="text-[10px] opacity-60 shrink-0">Freq (Hz)</label>
          <input
            type="number"
            min={0.01}
            step={0.1}
            value={signal.pattern.frequencyHz}
            onChange={(e) =>
              update('pattern', { type: 'sine', frequencyHz: Math.max(0.01, Number(e.target.value)) })
            }
            className="flex-1 rounded border px-2 py-1 text-xs"
            style={inputStyle}
            data-testid="vbc-signal-freq"
          />
        </div>
      )}

      {signal.pattern.type === 'step' && (
        <div className="flex flex-col gap-1">
          <div className="flex gap-2 items-center">
            <label className="text-[10px] opacity-60 shrink-0">Values (comma-sep)</label>
            <input
              type="text"
              value={signal.pattern.stepValues.join(', ')}
              onChange={(e) => {
                const vals = e.target.value
                  .split(',')
                  .map((s) => Number(s.trim()))
                  .filter((n) => !Number.isNaN(n));
                update('pattern', {
                  type: 'step',
                  stepValues: vals.length > 0 ? vals : [0],
                  intervalMs: signal.pattern.type === 'step' ? signal.pattern.intervalMs : 500,
                });
              }}
              className="flex-1 rounded border px-2 py-1 text-xs"
              style={inputStyle}
              data-testid="vbc-signal-step-values"
            />
          </div>
          <div className="flex gap-2 items-center">
            <label className="text-[10px] opacity-60 shrink-0">Interval (ms)</label>
            <input
              type="number"
              min={1}
              value={signal.pattern.intervalMs}
              onChange={(e) =>
                update('pattern', {
                  type: 'step',
                  stepValues: signal.pattern.type === 'step' ? signal.pattern.stepValues : [0],
                  intervalMs: Math.max(1, Number(e.target.value)),
                })
              }
              className="flex-1 rounded border px-2 py-1 text-xs"
              style={inputStyle}
              data-testid="vbc-signal-step-interval"
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Message Editor
// ---------------------------------------------------------------------------

interface MessageEditorProps {
  message: SimulatedMessage;
  index: number;
  onChange: (index: number, message: SimulatedMessage) => void;
  onRemove: (index: number) => void;
}

function MessageEditor({ message, index, onChange, onRemove }: MessageEditorProps) {
  const updateField = <K extends keyof SimulatedMessage>(key: K, value: SimulatedMessage[K]) => {
    onChange(index, { ...message, [key]: value });
  };

  const handleSignalChange = useCallback(
    (sigIdx: number, signal: SignalSimConfig) => {
      const next = [...message.signals];
      next[sigIdx] = signal;
      onChange(index, { ...message, signals: next });
    },
    [message, index, onChange],
  );

  const handleSignalRemove = useCallback(
    (sigIdx: number) => {
      onChange(index, {
        ...message,
        signals: message.signals.filter((_, i) => i !== sigIdx),
      });
    },
    [message, index, onChange],
  );

  const addSignal = useCallback(() => {
    onChange(index, {
      ...message,
      signals: [...message.signals, defaultSignal()],
    });
  }, [message, index, onChange]);

  return (
    <div
      className="flex flex-col gap-2 rounded border p-3"
      style={{
        borderColor: 'var(--ss-border, #e5e7eb)',
        backgroundColor: 'var(--ss-surface, #f9fafb)',
      }}
      data-testid="vbc-message"
    >
      {/* Message header row */}
      <div className="flex gap-2 items-center flex-wrap">
        <span className="text-[10px] opacity-60 shrink-0">ID (hex)</span>
        <input
          type="text"
          placeholder="1A0"
          value={message.messageId.toString(16).toUpperCase()}
          onChange={(e) => {
            const parsed = parseInt(e.target.value, 16);
            if (!Number.isNaN(parsed)) updateField('messageId', parsed);
          }}
          className="w-20 rounded border px-2 py-1 text-xs font-mono"
          style={inputStyle}
          data-testid="vbc-msg-id"
        />
        <span className="text-[10px] opacity-60 shrink-0">DLC</span>
        <input
          type="number"
          min={0}
          max={message.isFD ? 64 : 8}
          value={message.dlc}
          onChange={(e) => updateField('dlc', Math.min(message.isFD ? 64 : 8, Math.max(0, Number(e.target.value))))}
          className="w-14 rounded border px-2 py-1 text-xs"
          style={inputStyle}
          data-testid="vbc-msg-dlc"
        />
        <span className="text-[10px] opacity-60 shrink-0">Cycle (ms)</span>
        <input
          type="number"
          min={1}
          max={10000}
          value={message.cycleTimeMs}
          onChange={(e) => updateField('cycleTimeMs', Math.min(10000, Math.max(1, Number(e.target.value))))}
          className="w-20 rounded border px-2 py-1 text-xs"
          style={inputStyle}
          data-testid="vbc-msg-cycle"
        />
        <label className="flex items-center gap-1 text-[10px] shrink-0">
          <input
            type="checkbox"
            checked={message.isFD}
            onChange={(e) => updateField('isFD', e.target.checked)}
            data-testid="vbc-msg-fd"
          />
          FD
        </label>
        <button
          type="button"
          onClick={() => onRemove(index)}
          className="text-xs px-1 rounded shrink-0 ml-auto"
          style={{ color: 'var(--ss-status-error, #dc2626)' }}
          data-testid="vbc-msg-remove"
          aria-label={`Remove message 0x${message.messageId.toString(16).toUpperCase()}`}
        >
          ✕
        </button>
      </div>

      {/* Signals */}
      <div className="flex flex-col gap-1 pl-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-medium opacity-70">
            Signals ({message.signals.length})
          </span>
          <button
            type="button"
            onClick={addSignal}
            className="text-[10px] rounded px-2 py-0.5"
            style={{
              backgroundColor: 'var(--ss-accent, #2563eb)',
              color: '#ffffff',
            }}
            data-testid="vbc-add-signal"
          >
            + Signal
          </button>
        </div>
        {message.signals.map((sig, sigIdx) => (
          <SignalEditor
            key={sigIdx}
            signal={sig}
            index={sigIdx}
            onChange={handleSignalChange}
            onRemove={handleSignalRemove}
          />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Noise Config Section
// ---------------------------------------------------------------------------

interface NoiseEditorProps {
  noise: NoiseConfig;
  onChange: (noise: NoiseConfig) => void;
}

function NoiseEditor({ noise, onChange }: NoiseEditorProps) {
  const update = <K extends keyof NoiseConfig>(key: K, value: number) => {
    onChange({ ...noise, [key]: value });
  };

  return (
    <div
      className="flex flex-col gap-2 rounded border p-3"
      style={{
        borderColor: 'var(--ss-border, #e5e7eb)',
        backgroundColor: 'var(--ss-surface, #f9fafb)',
      }}
      data-testid="vbc-noise"
    >
      <span className="text-xs font-medium">Noise &amp; Error Injection</span>

      <div className="flex gap-2 items-center">
        <label className="text-[10px] opacity-60 w-24 shrink-0">Error Rate</label>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={noise.errorRate}
          onChange={(e) => update('errorRate', Number(e.target.value))}
          className="flex-1"
          data-testid="vbc-noise-error"
        />
        <span className="text-[10px] w-10 text-right font-mono">{noise.errorRate.toFixed(2)}</span>
      </div>

      <div className="flex gap-2 items-center">
        <label className="text-[10px] opacity-60 w-24 shrink-0">Bus-Off Prob</label>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={noise.busOffProbability}
          onChange={(e) => update('busOffProbability', Number(e.target.value))}
          className="flex-1"
          data-testid="vbc-noise-busoff"
        />
        <span className="text-[10px] w-10 text-right font-mono">{noise.busOffProbability.toFixed(2)}</span>
      </div>

      <div className="flex gap-2 items-center">
        <label className="text-[10px] opacity-60 w-24 shrink-0">Drop Rate</label>
        <input
          type="range"
          min={0}
          max={0.5}
          step={0.01}
          value={noise.dropRate}
          onChange={(e) => update('dropRate', Number(e.target.value))}
          className="flex-1"
          data-testid="vbc-noise-drop"
        />
        <span className="text-[10px] w-10 text-right font-mono">{noise.dropRate.toFixed(2)}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Panel
// ---------------------------------------------------------------------------

export interface VirtualBusConfigProps {
  /** Optional existing bus ID to edit instead of creating new. */
  editBusId?: string;
}

export function VirtualBusConfigPanel({ editBusId }: VirtualBusConfigProps) {
  const virtualBuses = useHardwareStore((s) => s.virtualBuses);
  const addVirtualBus = useHardwareStore((s) => s.addVirtualBus);
  const updateVirtualBusConfig = useHardwareStore((s) => s.updateVirtualBusConfig);

  const existing = editBusId ? virtualBuses.find((vb) => vb.busId === editBusId) : undefined;
  const isEdit = !!existing;

  const [name, setName] = useState(existing?.name ?? 'Virtual CAN 1');
  const [channelCount, setChannelCount] = useState(existing?.channelCount ?? 2);
  const [messages, setMessages] = useState<SimulatedMessage[]>(existing?.messages ?? []);
  const [noise, setNoise] = useState<NoiseConfig>(existing?.noise ?? defaultNoise());

  const handleMessageChange = useCallback((idx: number, msg: SimulatedMessage) => {
    setMessages((prev) => prev.map((m, i) => (i === idx ? msg : m)));
  }, []);

  const handleMessageRemove = useCallback((idx: number) => {
    setMessages((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  const addMessage = useCallback(() => {
    setMessages((prev) => [...prev, defaultMessage()]);
  }, []);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();

      const config: VirtualBusConfig = {
        busId: existing?.busId ?? generateBusId(),
        name,
        channelCount,
        messages,
        noise,
        active: existing?.active ?? false,
      };

      if (isEdit) {
        updateVirtualBusConfig(config.busId, config);
      } else {
        addVirtualBus(config);
      }
    },
    [name, channelCount, messages, noise, existing, isEdit, addVirtualBus, updateVirtualBusConfig],
  );

  return (
    <div
      className="flex flex-col gap-3 p-4 h-full overflow-y-auto"
      style={{
        backgroundColor: 'var(--ss-bg, #ffffff)',
        color: 'var(--ss-text, #1f2937)',
      }}
      data-testid="virtual-bus-config"
    >
      <h2 className="text-sm font-semibold shrink-0">
        {isEdit ? 'Edit Virtual Bus' : 'Create Virtual Bus'}
      </h2>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        {/* Bus name + channel count */}
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Bus name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="flex-1 rounded border px-2 py-1 text-xs"
            style={inputStyle}
            data-testid="vbc-name"
          />
          <div className="flex items-center gap-1">
            <label className="text-[10px] opacity-60 shrink-0">Channels</label>
            <select
              value={channelCount}
              onChange={(e) => setChannelCount(Number(e.target.value))}
              className="rounded border px-2 py-1 text-xs"
              style={inputStyle}
              data-testid="vbc-channels"
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Messages section */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">Messages ({messages.length})</span>
            <button
              type="button"
              onClick={addMessage}
              className="text-[10px] rounded px-2 py-0.5"
              style={{
                backgroundColor: 'var(--ss-accent, #2563eb)',
                color: '#ffffff',
              }}
              data-testid="vbc-add-message"
            >
              + Message
            </button>
          </div>
          {messages.map((msg, idx) => (
            <MessageEditor
              key={idx}
              message={msg}
              index={idx}
              onChange={handleMessageChange}
              onRemove={handleMessageRemove}
            />
          ))}
        </div>

        {/* Noise config */}
        <NoiseEditor noise={noise} onChange={setNoise} />

        {/* Submit */}
        <button
          type="submit"
          className="rounded px-4 py-1.5 text-xs font-medium self-end"
          style={{
            backgroundColor: 'var(--ss-accent, #2563eb)',
            color: '#ffffff',
          }}
          data-testid="vbc-submit"
        >
          {isEdit ? 'Update Virtual Bus' : 'Create Virtual Bus'}
        </button>
      </form>
    </div>
  );
}
