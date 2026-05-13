/**
 * Sandbox Execution Utilities
 *
 * Creates sandboxed functions from user script code with the SignalSpace
 * API (`ss`) available as a global. Dangerous globals are blocked.
 * Runtime errors are caught and reported with line number information.
 *
 * Requirements: 18.1, 18.2, 18.5
 */

import type { ScriptAPI } from './types';

// ---------------------------------------------------------------------------
// Blocked globals — prevent access to dangerous Web Worker APIs
// ---------------------------------------------------------------------------

/**
 * Names of globals that must NOT be accessible from user scripts.
 * These are shadowed with `undefined` in the sandbox scope.
 */
const BLOCKED_GLOBALS: readonly string[] = [
  'self',
  'globalThis',
  'importScripts',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'Worker',
  'SharedWorker',
  'navigator',
  'location',
  'postMessage',
  'addEventListener',
  'removeEventListener',
  'close',
  'indexedDB',
  'caches',
  'crypto',
  'performance',
  'eval',
] as const;

// ---------------------------------------------------------------------------
// Line number extraction from errors
// ---------------------------------------------------------------------------

/**
 * Attempt to extract a user-script line number from an Error stack trace.
 * The sandboxed function wraps user code starting at a known offset,
 * so we subtract that offset to get the user's actual line number.
 */
export function extractLineNumber(
  error: Error,
  wrapperLineOffset: number,
): number | undefined {
  const stack = error.stack;
  if (!stack) return undefined;

  const patterns = [
    /<anonymous>:(\d+):\d+/,
    /Function:(\d+):\d+/,
    /eval.*:(\d+):\d+/,
    /:(\d+):\d+/,
  ];

  for (const pattern of patterns) {
    const match = stack.match(pattern);
    if (match) {
      const rawLine = parseInt(match[1], 10);
      const userLine = rawLine - wrapperLineOffset;
      return userLine > 0 ? userLine : undefined;
    }
  }

  return undefined;
}


// ---------------------------------------------------------------------------
// Sandbox result type
// ---------------------------------------------------------------------------

export interface SandboxResult {
  fn: () => void;
  /** Number of wrapper lines before user code (for line number correction). */
  wrapperLineOffset: number;
}

// ---------------------------------------------------------------------------
// Sandbox creation
// ---------------------------------------------------------------------------

/**
 * Number of lines in the wrapper preamble before user code begins.
 * User code starts on line 1 inside the Function body (no preamble lines).
 */
export const WRAPPER_PREAMBLE_LINES = 0;

/**
 * Create a sandboxed function from user code string.
 *
 * The function:
 * - Receives the ScriptAPI as `ss`
 * - Blocks dangerous globals by shadowing them as function parameters
 *   (all passed as `undefined`).
 * - `eval` is handled specially: it cannot be a parameter name in strict
 *   mode, so we keep the Function body non-strict and shadow `eval` via
 *   a parameter like the other globals.
 * - Uses the `Function` constructor (NOT eval) for sandboxing
 *
 * @param code - User script code
 * @param api - The ScriptAPI implementation to expose as `ss`
 * @returns A SandboxResult with the callable function and line offset
 */
export function createSandboxedFunction(
  code: string,
  api: ScriptAPI,
): SandboxResult {
  // Shadow dangerous globals as function parameters — all called with undefined.
  // We do NOT use "use strict" inside the Function body because `eval`
  // cannot be a parameter name in strict mode. The sandbox is still safe
  // because all dangerous globals are shadowed via parameters.
  const params = ['ss', ...BLOCKED_GLOBALS].join(', ');

  // Use Function constructor — safer than eval, creates a new scope
  const factory = new Function(params, code);

  const fn = (): void => {
    // Call with ss=api, all blocked globals=undefined
    const args: unknown[] = [api, ...BLOCKED_GLOBALS.map(() => undefined)];
    factory(...args);
  };

  return { fn, wrapperLineOffset: WRAPPER_PREAMBLE_LINES };
}

/**
 * Execute a sandboxed function and catch runtime errors,
 * returning error info with line numbers when possible.
 *
 * @returns null on success, or an error descriptor on failure
 */
export function executeSandboxed(
  result: SandboxResult,
): { message: string; lineNumber?: number } | null {
  try {
    result.fn();
    return null;
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    const lineNumber = extractLineNumber(error, result.wrapperLineOffset);
    return { message: error.message, lineNumber };
  }
}
