/**
 * AI Copilot Types — Component 17
 *
 * Type definitions for the AI-powered telemetry assistant client,
 * connecting to Azure OpenAI via Azure Functions proxy.
 *
 * Requirements: 24.1
 */

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface AICopilotConfig {
  /** Azure Functions proxy URL (e.g., "https://my-func.azurewebsites.net") */
  readonly endpoint: string;
  /** Optional API key for authentication (if not using Entra ID) */
  readonly apiKey?: string;
  /** Azure OpenAI model deployment name (e.g., "gpt-4o") */
  readonly model?: string;
}

// ---------------------------------------------------------------------------
// Measurement Context
// ---------------------------------------------------------------------------

export interface MeasurementContext {
  /** Names of currently loaded database files (.dbc, .ldf, .a2l) */
  readonly loadedDatabases: string[];
  /** Names of currently monitored/active signals */
  readonly activeSignals: string[];
  /** Optional selected time range on the visualization */
  readonly selectedTimeRange?: { readonly start: number; readonly end: number };
  /** Current measurement session state */
  readonly measurementState: 'idle' | 'running' | 'recording';
}

// ---------------------------------------------------------------------------
// Chat Messages
// ---------------------------------------------------------------------------

export interface ChatMessage {
  readonly role: 'user' | 'assistant' | 'system';
  readonly content: string;
  readonly timestamp: number;
}

// ---------------------------------------------------------------------------
// Chat Response
// ---------------------------------------------------------------------------

export interface ChatResponse {
  /** The assistant's reply text */
  readonly message: string;
  /** Optional generated SignalSpace script code */
  readonly generatedScript?: string;
  /** Optional anomaly reports detected in the selected time range */
  readonly anomalies?: AnomalyReport[];
}

// ---------------------------------------------------------------------------
// Anomaly Report
// ---------------------------------------------------------------------------

export interface AnomalyReport {
  readonly signalName: string;
  readonly type: 'spike' | 'dropout' | 'drift' | 'flatline' | 'out_of_range';
  readonly startTime: number;
  readonly endTime: number;
  readonly description: string;
}
