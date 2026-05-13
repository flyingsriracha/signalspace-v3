/**
 * ProjectPanel Component
 *
 * Provides Save/Load buttons for project configuration files,
 * displays the current project name, and shows a warning banner
 * when the loaded project references hardware not currently connected.
 *
 * Requirements: 13.2, 13.3, 13.7
 */

'use client';

import { useRef } from 'react';
import { useProjectStore } from '@/stores/project';

export function ProjectPanel() {
  const {
    currentProject, isDirty, missingHardware,
    saveProject, loadProject, clearProject,
  } = useProjectStore();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleLoad = () => { fileInputRef.current?.click(); };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { loadProject(reader.result as string); };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="flex flex-col gap-3 p-3 h-full font-[family-name:var(--ss-font-ui)] text-[var(--ss-text)] bg-[var(--ss-surface)]">
      {/* Header */}
      <div className="flex items-center justify-between">
        <span className="font-semibold text-sm">Project</span>
      </div>

      {/* Current project info */}
      {currentProject ? (
        <div className="flex items-center justify-between px-2 py-1.5 bg-[var(--ss-bg)] rounded-[var(--ss-radius-sm)] text-[13px]">
          <span className="font-medium overflow-hidden text-ellipsis whitespace-nowrap">
            {currentProject.name}
            {isDirty && <span className="text-[var(--ss-err)]"> ●</span>}
          </span>
          <button
            type="button"
            onClick={clearProject}
            className="bg-transparent border-none cursor-pointer text-xs text-[var(--ss-text-muted)] px-1 hover:text-[var(--ss-text)]"
            aria-label="Close project"
          >
            ✕
          </button>
        </div>
      ) : (
        <div className="text-[13px] text-[var(--ss-text-muted)]">No project loaded</div>
      )}

      {/* Missing hardware warning (Req 13.7) */}
      {missingHardware.length > 0 && (
        <div className="flex gap-2 px-2.5 py-2 bg-[color-mix(in_srgb,var(--ss-warn)_10%,transparent)] border border-[var(--ss-warn)] rounded-[var(--ss-radius-sm)] text-xs text-[var(--ss-warn)]" role="alert">
          <span className="text-sm shrink-0">⚠</span>
          <div>
            <div className="font-semibold mb-0.5">Missing hardware</div>
            <ul className="m-0 pl-4">
              {missingHardware.map((hw) => (
                <li key={hw.adapterId}>{hw.adapterId} ({hw.protocol})</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Controls */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleLoad}
          className="px-3 py-1.5 rounded-[var(--ss-radius-sm)] border-none cursor-pointer font-medium text-[13px] bg-[var(--ss-accent)] text-white hover:bg-[var(--ss-accent-hover)] transition-colors"
          aria-label="Load project"
        >
          📂 Load
        </button>
        <button
          type="button"
          onClick={saveProject}
          className="px-3 py-1.5 rounded-[var(--ss-radius-sm)] border-none cursor-pointer font-medium text-[13px] bg-[var(--ss-accent)] text-white hover:bg-[var(--ss-accent-hover)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          disabled={!currentProject}
          aria-label="Save project"
        >
          💾 Save
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.signalspace.json"
          onChange={handleFileChange}
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
        />
      </div>
    </div>
  );
}
