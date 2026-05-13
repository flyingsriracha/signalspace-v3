/**
 * ScriptEditor Panel
 *
 * Textarea-based script editor with line numbers, run/stop controls,
 * example script selector, and a console output panel.
 *
 * Requirements: 18.4, 18.6
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import { useScripting } from '@/hooks/useScripting';
import { EXAMPLE_SCRIPTS, type ExampleScript } from './examples';
import type { ScriptConsoleEntry } from '@/lib/scripting/types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Maximum console entries rendered in the DOM to avoid perf issues. */
const MAX_VISIBLE_CONSOLE_ENTRIES = 100;

// ---------------------------------------------------------------------------
// Console Entry Row
// ---------------------------------------------------------------------------

interface ConsoleEntryRowProps {
  entry: ScriptConsoleEntry;
}

function ConsoleEntryRow({ entry }: ConsoleEntryRowProps) {
  const levelClass =
    entry.level === 'error'
      ? 'text-red-500'
      : entry.level === 'warn'
        ? 'text-yellow-500'
        : 'text-[var(--ss-text,#1f2937)]';

  const ts = new Date(entry.timestamp).toLocaleTimeString(undefined, {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div
      className={`font-mono text-xs leading-5 px-2 whitespace-pre-wrap break-all ${levelClass}`}
      role="listitem"
    >
      <span className="opacity-50 mr-2 select-none">[{ts}]</span>
      {entry.lineNumber != null && entry.level === 'error' && (
        <span className="mr-1 opacity-70">L{entry.lineNumber}:</span>
      )}
      {entry.message}
    </div>
  );
}


// ---------------------------------------------------------------------------
// ScriptEditor Component
// ---------------------------------------------------------------------------

export function ScriptEditor() {
  const {
    scriptCode,
    state,
    consoleOutput,
    setCode,
    executeScript,
    stopScript,
    clearConsole,
  } = useScripting();

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const consoleEndRef = useRef<HTMLDivElement>(null);
  const lineNumberRef = useRef<HTMLDivElement>(null);

  const [selectedExample, setSelectedExample] = useState('');

  // Compute line numbers from code
  const lineCount = useMemo(() => {
    const count = scriptCode.split('\n').length;
    return Math.max(count, 1);
  }, [scriptCode]);

  // Visible console entries (capped at MAX_VISIBLE_CONSOLE_ENTRIES)
  const visibleEntries = useMemo(() => {
    if (consoleOutput.length <= MAX_VISIBLE_CONSOLE_ENTRIES) {
      return consoleOutput;
    }
    return consoleOutput.slice(consoleOutput.length - MAX_VISIBLE_CONSOLE_ENTRIES);
  }, [consoleOutput]);

  // Auto-scroll console to bottom
  useEffect(() => {
    if (consoleEndRef.current && typeof consoleEndRef.current.scrollIntoView === 'function') {
      consoleEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [visibleEntries.length]);

  // Sync line number scroll with textarea scroll
  const handleTextareaScroll = useCallback(() => {
    if (textareaRef.current && lineNumberRef.current) {
      lineNumberRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  }, []);

  const handleCodeChange = useCallback(
    (e: ChangeEvent<HTMLTextAreaElement>) => {
      setCode(e.target.value);
    },
    [setCode],
  );

  const handleExampleChange = useCallback(
    (e: ChangeEvent<HTMLSelectElement>) => {
      const id = e.target.value;
      setSelectedExample(id);
      if (!id) return;
      const example = EXAMPLE_SCRIPTS.find(
        (ex: ExampleScript) => ex.id === id,
      );
      if (example) {
        setCode(example.code);
      }
    },
    [setCode],
  );

  const handleRun = useCallback(() => {
    executeScript();
  }, [executeScript]);

  const handleStop = useCallback(() => {
    stopScript();
  }, [stopScript]);

  const handleClearConsole = useCallback(() => {
    clearConsole();
  }, [clearConsole]);

  // Keyboard shortcut: Ctrl/Cmd+Enter to run
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        executeScript();
      }
    },
    [executeScript],
  );

  const isRunning = state === 'running';

  return (
    <div
      className="flex flex-col h-full bg-[var(--ss-bg,#ffffff)] text-[var(--ss-text,#1f2937)]"
      data-testid="script-editor-panel"
    >
      {/* Toolbar */}
      <div
        className="flex items-center gap-2 px-3 py-2 border-b border-[var(--ss-border,#e5e7eb)] bg-[var(--ss-surface,#f9fafb)]"
        role="toolbar"
        aria-label="Script editor toolbar"
      >
        <button
          type="button"
          onClick={handleRun}
          disabled={isRunning}
          aria-label="Run script"
          className="px-3 py-1 text-xs font-medium rounded bg-green-600 text-white hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-1"
        >
          Run
        </button>
        <button
          type="button"
          onClick={handleStop}
          disabled={!isRunning}
          aria-label="Stop script"
          className="px-3 py-1 text-xs font-medium rounded bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1"
        >
          Stop
        </button>

        <div className="w-px h-5 bg-[var(--ss-border,#e5e7eb)]" />

        <label htmlFor="example-selector" className="sr-only">
          Example scripts
        </label>
        <select
          id="example-selector"
          value={selectedExample}
          onChange={handleExampleChange}
          aria-label="Example scripts"
          className="px-2 py-1 text-xs rounded border border-[var(--ss-border,#e5e7eb)] bg-[var(--ss-bg,#ffffff)] text-[var(--ss-text,#1f2937)] focus:outline-none focus:ring-2 focus:ring-[var(--ss-accent,#3b82f6)]"
        >
          <option value="">Load example...</option>
          {EXAMPLE_SCRIPTS.map((ex: ExampleScript) => (
            <option key={ex.id} value={ex.id}>
              {ex.title}
            </option>
          ))}
        </select>

        <div className="flex-1" />

        <button
          type="button"
          onClick={handleClearConsole}
          aria-label="Clear console"
          className="px-3 py-1 text-xs font-medium rounded border border-[var(--ss-border,#e5e7eb)] hover:bg-[var(--ss-surface,#f9fafb)] focus:outline-none focus:ring-2 focus:ring-[var(--ss-accent,#3b82f6)] focus:ring-offset-1"
        >
          Clear Console
        </button>
      </div>

      {/* Editor area with line numbers */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Line numbers */}
        <div
          ref={lineNumberRef}
          className="flex-shrink-0 w-10 overflow-hidden bg-[var(--ss-surface,#f9fafb)] border-r border-[var(--ss-border,#e5e7eb)] select-none"
          aria-hidden="true"
        >
          <div className="py-2 px-1 text-right font-mono text-xs leading-5 text-[var(--ss-text,#1f2937)] opacity-40">
            {Array.from({ length: lineCount }, (_, i) => (
              <div key={i}>{i + 1}</div>
            ))}
          </div>
        </div>

        {/* Textarea */}
        <textarea
          ref={textareaRef}
          value={scriptCode}
          onChange={handleCodeChange}
          onScroll={handleTextareaScroll}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          aria-label="Script code editor"
          className="flex-1 resize-none p-2 font-mono text-xs leading-5 bg-[var(--ss-bg,#ffffff)] text-[var(--ss-text,#1f2937)] outline-none border-none focus:ring-0"
          placeholder="// Write your SignalSpace script here...&#10;// Use ss.log(), ss.sendFrame(), ss.setTimer(), etc.&#10;// Press Ctrl+Enter to run."
        />
      </div>

      {/* Console output panel */}
      <div
        className="flex-shrink-0 h-40 border-t border-[var(--ss-border,#e5e7eb)] bg-[var(--ss-surface,#f9fafb)] overflow-y-auto"
        role="log"
        aria-label="Script console output"
        aria-live="polite"
        data-testid="console-output"
      >
        <div className="py-1">
          {visibleEntries.length === 0 && (
            <div className="px-2 py-1 text-xs text-[var(--ss-text,#1f2937)] opacity-40 font-mono">
              Console output will appear here...
            </div>
          )}
          <div role="list">
            {visibleEntries.map((entry, idx) => (
              <ConsoleEntryRow key={`${entry.timestamp}-${idx}`} entry={entry} />
            ))}
          </div>
          <div ref={consoleEndRef} />
        </div>
      </div>
    </div>
  );
}
