/**
 * AI Copilot — barrel export
 */

export type {
  AICopilotConfig,
  MeasurementContext,
  ChatMessage,
  ChatResponse,
  AnomalyReport,
} from './types';

export {
  AICopilotClient,
  DevAICopilotClient,
  buildSystemPrompt,
} from './client';

export type { ScriptTemplate } from './script-templates';
export { getTemplates, generateScript } from './script-templates';

export type { AnomalyDetectorConfig } from './anomaly-detector';
export { detectAnomalies } from './anomaly-detector';
