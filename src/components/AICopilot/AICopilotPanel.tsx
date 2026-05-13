'use client';

/**
 * AI Copilot Chat Panel
 *
 * Chat interface for the AI-powered telemetry assistant.
 * Supports conversation history, script generation with "Apply to Script Engine"
 * action, anomaly display cards, and clear history.
 *
 * Requirements: 24.1, 24.2
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DevAICopilotClient, AICopilotClient } from '@/lib/ai/client';
import type { ChatResponse, AnomalyReport } from '@/lib/ai/types';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface AICopilotPanelProps {
  /** AI client instance (DevAICopilotClient for testing, AICopilotClient for prod). */
  client: DevAICopilotClient | AICopilotClient;
  /** Called when user clicks "Apply to Script Engine" on a generated script. */
  onApplyScript?: (script: string) => void;
}

// ---------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------

interface DisplayMessage {
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly timestamp: number;
  readonly generatedScript?: string;
  readonly anomalies?: AnomalyReport[];
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function AnomalyCard({ anomaly }: { anomaly: AnomalyReport }) {
  return (
    <div
      className="rounded px-2 py-1.5 text-[11px] mt-1"
      style={{
        backgroundColor: 'var(--ss-error-bg, rgba(239, 68, 68, 0.08))',
        border: '1px solid var(--ss-border, #e5e7eb)',
      }}
      data-testid="anomaly-card"
    >
      <div className="flex items-center gap-1 font-semibold">
        <span data-testid="anomaly-type">{anomaly.type}</span>
        <span className="opacity-50">·</span>
        <span data-testid="anomaly-signal">{anomaly.signalName}</span>
      </div>
      <div className="opacity-60 mt-0.5" data-testid="anomaly-time">
        {anomaly.startTime.toFixed(3)}s – {anomaly.endTime.toFixed(3)}s
      </div>
      <div className="mt-0.5" data-testid="anomaly-description">
        {anomaly.description}
      </div>
    </div>
  );
}

function ScriptBlock({
  code,
  onApply,
}: {
  code: string;
  onApply?: (script: string) => void;
}) {
  return (
    <div
      className="mt-1.5 rounded overflow-hidden text-[11px]"
      style={{ border: '1px solid var(--ss-border, #e5e7eb)' }}
      data-testid="script-block"
    >
      <pre
        className="p-2 overflow-x-auto font-mono"
        style={{
          backgroundColor: 'var(--ss-surface, #f9fafb)',
          color: 'var(--ss-text, #1f2937)',
          margin: 0,
        }}
      >
        {code}
      </pre>
      {onApply && (
        <button
          type="button"
          onClick={() => onApply(code)}
          className="w-full px-2 py-1 text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--ss-accent, #3b82f6)',
            color: '#ffffff',
            borderTop: '1px solid var(--ss-border, #e5e7eb)',
            cursor: 'pointer',
          }}
          data-testid="apply-script-btn"
        >
          Apply to Script Engine
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function AICopilotPanel({ client, onApplyScript }: AICopilotPanelProps) {
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const handleSend = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || loading) return;

    const userMsg: DisplayMessage = {
      role: 'user',
      content: trimmed,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const response: ChatResponse = await client.sendMessage(trimmed);

      const assistantMsg: DisplayMessage = {
        role: 'assistant',
        content: response.message,
        timestamp: Date.now(),
        generatedScript: response.generatedScript,
        anomalies: response.anomalies,
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: unknown) {
      const errorText =
        err instanceof Error ? err.message : 'Unknown error';
      const errorMsg: DisplayMessage = {
        role: 'assistant',
        content: `Error: ${errorText}`,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setLoading(false);
    }
  }, [input, loading, client]);

  const handleClearHistory = useCallback(() => {
    setMessages([]);
    client.clearHistory();
  }, [client]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  return (
    <div
      className="flex flex-col h-full"
      style={{
        backgroundColor: 'var(--ss-bg, #ffffff)',
        color: 'var(--ss-text, #1f2937)',
        fontSize: '12px',
      }}
      data-testid="ai-copilot-panel"
    >
      {/* Toolbar */}
      <div
        className="flex items-center gap-2 shrink-0 px-2 border-b"
        style={{
          height: 36,
          borderColor: 'var(--ss-border, #e5e7eb)',
          backgroundColor: 'var(--ss-surface, #f9fafb)',
        }}
        data-testid="copilot-toolbar"
      >
        <span className="text-[11px] font-semibold">AI Copilot</span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={handleClearHistory}
          className="px-2 py-0.5 text-[11px] rounded"
          style={{
            backgroundColor: 'transparent',
            color: 'var(--ss-text, #1f2937)',
            border: '1px solid var(--ss-border, #e5e7eb)',
            cursor: 'pointer',
          }}
          data-testid="clear-history-btn"
        >
          Clear History
        </button>
      </div>

      {/* Conversation history */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-2 py-2 space-y-2"
        data-testid="conversation-history"
      >
        {messages.length === 0 && !loading && (
          <div
            className="text-center py-8 opacity-40 text-[11px]"
            data-testid="empty-state"
          >
            Ask the AI Copilot to write scripts, analyze signals, or detect anomalies.
          </div>
        )}

        {messages.map((msg, idx) => (
          <div
            key={`${msg.timestamp}-${idx}`}
            className="flex flex-col"
            data-testid={`message-${msg.role}`}
          >
            <div className="text-[10px] font-semibold mb-0.5 uppercase tracking-wide opacity-50">
              {msg.role === 'user' ? 'You' : 'Copilot'}
            </div>
            <div
              className="rounded px-2 py-1.5 text-[12px]"
              style={{
                backgroundColor:
                  msg.role === 'user'
                    ? 'var(--ss-accent-bg, rgba(59, 130, 246, 0.08))'
                    : 'var(--ss-surface, #f9fafb)',
                border: '1px solid var(--ss-border, #e5e7eb)',
              }}
            >
              {msg.content}
            </div>

            {msg.generatedScript && (
              <ScriptBlock code={msg.generatedScript} onApply={onApplyScript} />
            )}

            {msg.anomalies && msg.anomalies.length > 0 && (
              <div data-testid="anomaly-list">
                {msg.anomalies.map((anomaly, aIdx) => (
                  <AnomalyCard
                    key={`${anomaly.signalName}-${anomaly.startTime}-${aIdx}`}
                    anomaly={anomaly}
                  />
                ))}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div
            className="text-[11px] opacity-50 animate-pulse"
            data-testid="loading-indicator"
          >
            Copilot is thinking...
          </div>
        )}
      </div>

      {/* Input area */}
      <div
        className="shrink-0 flex items-center gap-2 px-2 py-2 border-t"
        style={{
          borderColor: 'var(--ss-border, #e5e7eb)',
          backgroundColor: 'var(--ss-surface, #f9fafb)',
        }}
        data-testid="input-area"
      >
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask the AI Copilot..."
          disabled={loading}
          className="flex-1 px-2 py-1 text-[12px] rounded"
          style={{
            backgroundColor: 'var(--ss-bg, #ffffff)',
            color: 'var(--ss-text, #1f2937)',
            border: '1px solid var(--ss-border, #e5e7eb)',
            outline: 'none',
          }}
          aria-label="Chat message input"
          data-testid="chat-input"
        />
        <button
          type="button"
          onClick={handleSend}
          disabled={loading || !input.trim()}
          className="px-3 py-1 text-[11px] font-medium rounded"
          style={{
            backgroundColor: 'var(--ss-accent, #3b82f6)',
            color: '#ffffff',
            cursor: loading || !input.trim() ? 'not-allowed' : 'pointer',
            opacity: loading || !input.trim() ? 0.5 : 1,
          }}
          data-testid="send-btn"
        >
          Send
        </button>
      </div>
    </div>
  );
}
