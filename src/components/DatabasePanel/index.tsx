'use client';

/**
 * Database Panel — DBC File Loading UI
 *
 * Provides a file picker for .dbc files, wires to the Zustand database store,
 * and displays parse errors with line numbers. Includes an interpretation
 * toggle and unload button.
 *
 * Requirements: 6.1, 6.2, 6.5
 */

import { useRef, useState, useCallback } from 'react';
import { parseDBCFile } from '@/lib/parsers/dbc';
import type { DBCParseError } from '@/lib/parsers/dbc';
import { useDatabaseStore } from '@/stores/database';

export function DatabasePanel() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [parseErrors, setParseErrors] = useState<DBCParseError[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadedDatabase = useDatabaseStore((s) => s.loadedDatabase);
  const interpretationActive = useDatabaseStore((s) => s.interpretationActive);
  const loadDatabase = useDatabaseStore((s) => s.loadDatabase);
  const unloadDatabase = useDatabaseStore((s) => s.unloadDatabase);
  const setInterpretationActive = useDatabaseStore((s) => s.setInterpretationActive);

  const handleLoadClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      setLoading(true);
      setParseErrors([]);

      const reader = new FileReader();
      reader.onload = () => {
        const content = reader.result as string;
        const result = parseDBCFile(content);

        if (result.errors.length > 0) {
          setParseErrors(result.errors);
        }

        if (result.database) {
          loadDatabase(result.database);
          setFileName(file.name);
        }

        setLoading(false);
      };

      reader.onerror = () => {
        setParseErrors([
          { line: 0, column: 0, message: `Failed to read file: ${file.name}` },
        ]);
        setLoading(false);
      };

      reader.readAsText(file);

      // Reset input so the same file can be re-selected
      e.target.value = '';
    },
    [loadDatabase],
  );

  const handleUnload = useCallback(() => {
    unloadDatabase();
    setFileName(null);
    setParseErrors([]);
  }, [unloadDatabase]);

  const handleInterpretationToggle = useCallback(() => {
    setInterpretationActive(!interpretationActive);
  }, [interpretationActive, setInterpretationActive]);

  const messageCount = loadedDatabase ? loadedDatabase.messages.size : 0;

  return (
    <div
      className="flex flex-col gap-3 p-4"
      style={{
        backgroundColor: 'var(--ss-bg, #ffffff)',
        color: 'var(--ss-text, #1f2937)',
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Database</h2>
      </div>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".dbc"
        className="hidden"
        data-testid="db-file-input"
        onChange={handleFileChange}
      />

      {!loadedDatabase ? (
        /* No database loaded */
        <div className="flex flex-col gap-2">
          <button
            type="button"
            data-testid="db-load-btn"
            className="rounded px-3 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--ss-accent, #2563eb)',
              color: '#ffffff',
              cursor: loading ? 'wait' : 'pointer',
              opacity: loading ? 0.6 : 1,
            }}
            onClick={handleLoadClick}
            disabled={loading}
          >
            {loading ? 'Loading…' : 'Load DBC'}
          </button>
        </div>
      ) : (
        /* Database loaded */
        <div className="flex flex-col gap-2">
          <div
            className="flex flex-col gap-1 rounded-md border p-3 text-sm"
            style={{
              borderColor: 'var(--ss-border, #e5e7eb)',
              backgroundColor: 'var(--ss-surface, #f9fafb)',
            }}
            data-testid="db-info"
          >
            <div className="flex items-center justify-between">
              <span className="font-medium" data-testid="db-filename">
                {fileName}
              </span>
              <button
                type="button"
                data-testid="db-unload-btn"
                className="rounded px-2 py-0.5 text-xs"
                style={{
                  color: 'var(--ss-text, #6b7280)',
                  border: '1px solid var(--ss-border, #e5e7eb)',
                  cursor: 'pointer',
                }}
                onClick={handleUnload}
              >
                Unload
              </button>
            </div>
            <span
              className="text-xs"
              style={{ color: 'var(--ss-text, #6b7280)', opacity: 0.75 }}
              data-testid="db-message-count"
            >
              {messageCount} message{messageCount !== 1 ? 's' : ''}
            </span>
          </div>

          {/* Interpretation toggle */}
          <button
            type="button"
            data-testid="db-interpret-toggle"
            className="rounded px-3 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: interpretationActive
                ? 'var(--ss-accent, #2563eb)'
                : 'transparent',
              color: interpretationActive
                ? '#ffffff'
                : 'var(--ss-text, #1f2937)',
              border: '1px solid var(--ss-border, #e5e7eb)',
              cursor: 'pointer',
            }}
            aria-pressed={interpretationActive}
            onClick={handleInterpretationToggle}
          >
            {interpretationActive ? 'Interpretation On' : 'Interpretation Off'}
          </button>
        </div>
      )}

      {/* Parse errors display */}
      {parseErrors.length > 0 && (
        <div
          className="flex flex-col gap-1 rounded-md border p-3"
          style={{
            borderColor: 'var(--ss-status-error, #dc2626)',
            backgroundColor: 'var(--ss-status-error-bg, #fee2e2)',
          }}
          data-testid="db-parse-errors"
        >
          <span
            className="text-xs font-semibold"
            style={{ color: 'var(--ss-status-error, #dc2626)' }}
          >
            Parse Errors
          </span>
          <ul className="flex flex-col gap-0.5">
            {parseErrors.map((err, i) => (
              <li
                key={`${err.line}-${i}`}
                className="text-xs font-mono"
                style={{ color: 'var(--ss-status-error, #dc2626)' }}
                data-testid="db-parse-error-item"
              >
                {err.line > 0 ? `Line ${err.line}: ` : ''}{err.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
