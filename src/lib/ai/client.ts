/**
 * AI Copilot Client — Component 17
 *
 * Connects to Azure OpenAI via Azure Functions proxy for context-aware
 * script generation and anomaly detection. Includes a DevAICopilotClient
 * for local/PoC testing without Azure backend.
 *
 * Requirements: 24.1
 */

import type {
  AICopilotConfig,
  MeasurementContext,
  ChatMessage,
  ChatResponse,
} from './types';

// ---------------------------------------------------------------------------
// System Prompt Builder
// ---------------------------------------------------------------------------

/**
 * Build a system prompt that includes the current measurement context.
 * Exported for testing.
 */
export function buildSystemPrompt(context: MeasurementContext): string {
  const parts: string[] = [
    'You are SignalSpace AI Copilot, an automotive telemetry assistant.',
    'You help engineers write automation scripts and analyze signal data.',
  ];

  if (context.loadedDatabases.length > 0) {
    parts.push(`Loaded databases: ${context.loadedDatabases.join(', ')}.`);
  }

  if (context.activeSignals.length > 0) {
    parts.push(`Active signals: ${context.activeSignals.join(', ')}.`);
  }

  parts.push(`Measurement state: ${context.measurementState}.`);

  if (context.selectedTimeRange) {
    parts.push(
      `Selected time range: ${context.selectedTimeRange.start}s – ${context.selectedTimeRange.end}s.`,
    );
  }

  return parts.join(' ');
}


// ---------------------------------------------------------------------------
// AICopilotClient (Azure Functions proxy)
// ---------------------------------------------------------------------------

export class AICopilotClient {
  private readonly config: AICopilotConfig;
  private context: MeasurementContext;
  private history: ChatMessage[] = [];

  constructor(config: AICopilotConfig) {
    this.config = config;
    this.context = {
      loadedDatabases: [],
      activeSignals: [],
      measurementState: 'idle',
    };
  }

  /** Update the measurement context sent with each request. */
  setContext(context: MeasurementContext): void {
    this.context = context;
  }

  /** Send a user message with context to the Azure Functions proxy. */
  async sendMessage(message: string): Promise<ChatResponse> {
    const userMsg: ChatMessage = {
      role: 'user',
      content: message,
      timestamp: Date.now(),
    };
    this.history.push(userMsg);

    const systemPrompt = buildSystemPrompt(this.context);
    const systemMsg: ChatMessage = {
      role: 'system',
      content: systemPrompt,
      timestamp: Date.now(),
    };

    const endpoint = this.config.endpoint.replace(/\/+$/, '');
    const url = `${endpoint}/api/chat`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.config.apiKey) {
      headers['x-api-key'] = this.config.apiKey;
    }

    const body = JSON.stringify({
      messages: [systemMsg, ...this.history],
      model: this.config.model,
    });

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err: unknown) {
      const errorMessage =
        err instanceof Error ? err.message : 'Network error';
      throw new Error(`AI Copilot request failed: ${errorMessage}`);
    }

    if (!response.ok) {
      const text = await response.text().catch(() => 'Unknown error');
      throw new Error(
        `AI Copilot API error (${response.status}): ${text}`,
      );
    }

    const data: ChatResponse = await response.json();

    const assistantMsg: ChatMessage = {
      role: 'assistant',
      content: data.message,
      timestamp: Date.now(),
    };
    this.history.push(assistantMsg);

    return data;
  }

  /** Return the full conversation history. */
  getHistory(): readonly ChatMessage[] {
    return this.history;
  }

  /** Reset the conversation history. */
  clearHistory(): void {
    this.history = [];
  }
}


// ---------------------------------------------------------------------------
// DevAICopilotClient (mock for local/PoC testing)
// ---------------------------------------------------------------------------

/**
 * Development mock client that returns canned responses without
 * requiring an Azure backend. Useful for PoC demos and testing.
 */
export class DevAICopilotClient {
  private context: MeasurementContext;
  private history: ChatMessage[] = [];

  constructor() {
    this.context = {
      loadedDatabases: [],
      activeSignals: [],
      measurementState: 'idle',
    };
  }

  /** Update the measurement context. */
  setContext(context: MeasurementContext): void {
    this.context = context;
  }

  /** Return a mock response based on the user message. */
  async sendMessage(message: string): Promise<ChatResponse> {
    const userMsg: ChatMessage = {
      role: 'user',
      content: message,
      timestamp: Date.now(),
    };
    this.history.push(userMsg);

    const response = this.generateMockResponse(message);

    const assistantMsg: ChatMessage = {
      role: 'assistant',
      content: response.message,
      timestamp: Date.now(),
    };
    this.history.push(assistantMsg);

    return response;
  }

  /** Return the full conversation history. */
  getHistory(): readonly ChatMessage[] {
    return this.history;
  }

  /** Reset the conversation history. */
  clearHistory(): void {
    this.history = [];
  }

  /** Build the system prompt (exposed for testing). */
  getSystemPrompt(): string {
    return buildSystemPrompt(this.context);
  }

  private generateMockResponse(message: string): ChatResponse {
    const lower = message.toLowerCase();

    if (lower.includes('script') || lower.includes('write')) {
      return {
        message: 'Here is a generated script for your request.',
        generatedScript: [
          '// Auto-generated SignalSpace script',
          `// Context: ${this.context.loadedDatabases.length} database(s) loaded`,
          'console.log("Hello from SignalSpace script");',
        ].join('\n'),
      };
    }

    if (lower.includes('anomal') || lower.includes('detect')) {
      return {
        message: 'Anomaly analysis complete for the selected time range.',
        anomalies:
          this.context.activeSignals.length > 0
            ? [
                {
                  signalName: this.context.activeSignals[0],
                  type: 'spike',
                  startTime: this.context.selectedTimeRange?.start ?? 0,
                  endTime: this.context.selectedTimeRange?.end ?? 1,
                  description: `Detected spike in ${this.context.activeSignals[0]}`,
                },
              ]
            : [],
      };
    }

    return {
      message: `I understand your question about "${message}". How can I help further?`,
    };
  }
}
