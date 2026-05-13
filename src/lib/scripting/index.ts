/**
 * Scripting Module — Barrel Export
 *
 * Requirements: 18.1, 18.2, 18.3, 18.5
 */

export type {
  ScriptState,
  ScriptConsoleEntry,
  ScriptWorkerCommand,
  ScriptWorkerEvent,
  ScriptAPI,
} from './types';

export {
  createSandboxedFunction,
  executeSandboxed,
  extractLineNumber,
  WRAPPER_PREAMBLE_LINES,
} from './sandbox';
export type { SandboxResult } from './sandbox';

export { ScriptEngine } from './engine';
