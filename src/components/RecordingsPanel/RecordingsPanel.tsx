/**
 * RecordingsPanel Component — Cloud Recordings
 *
 * Displays Azure-stored recordings with metadata, upload progress,
 * storage quota, and download/delete actions.
 *
 * Requirements: 9.4, 9.5, 9.7
 */

'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useRecordings } from '@/hooks/useRecordings';
import type { AzureStorageClient } from '@/lib/azure/api';
import type { RecordingMetadata } from '@/lib/azure/types';

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface RecordingsPanelProps {
  client: AzureStorageClient;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function RecordingsPanel({ client }: RecordingsPanelProps) {
  const {
    recordings, isLoading, error, uploadProgress, isUploading, quota,
    fetchRecordings, uploadRecording, downloadRecording, deleteRecording,
    fetchQuota, clearError,
  } = useRecordings({ client });

  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void fetchRecordings();
    void fetchQuota();
  }, [fetchRecordings, fetchQuota]);

  const handleUploadClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    await uploadRecording(new Uint8Array(buffer), file.name);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [uploadRecording]);

  const handleDelete = useCallback(async (id: string) => {
    await deleteRecording(id);
    setDeleteConfirmId(null);
  }, [deleteRecording]);

  const handleDownload = useCallback((rec: RecordingMetadata) => {
    void downloadRecording(rec.id, rec.filename);
  }, [downloadRecording]);

  const progressPercent = uploadProgress
    ? Math.round((uploadProgress.bytesUploaded / uploadProgress.totalBytes) * 100)
    : 0;

  return (
    <div className="ss-recordings-panel" style={panelStyle}>
      <div style={headerStyle}>
        <span style={titleStyle}>Cloud Recordings</span>
        <button type="button" onClick={handleUploadClick} disabled={isUploading}
          style={uploadBtnStyle} aria-label="Upload recording">
          ⬆ Upload
        </button>
        <input ref={fileInputRef} type="file" accept=".mf4,.mdf"
          onChange={handleFileChange} style={{ display: 'none' }} aria-hidden="true" />
      </div>

      {quota && (
        <div style={quotaStyle} role="status" aria-label="Storage quota">
          <span style={smallTextStyle}>
            Storage: {formatSize(quota.usedBytes)} / {formatSize(quota.limitBytes)}
          </span>
          <div style={barContainerStyle}>
            <div style={{
              ...barFillStyle,
              width: `${Math.min(100, (quota.usedBytes / quota.limitBytes) * 100)}%`,
            }} />
          </div>
        </div>
      )}

      {isUploading && uploadProgress && (
        <div style={progressStyle} role="progressbar"
          aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100}
          aria-label="Upload progress">
          <span style={smallTextStyle}>
            Uploading… Block {uploadProgress.blockIndex + 1}/{uploadProgress.totalBlocks} ({progressPercent}%)
          </span>
          <div style={barContainerStyle}>
            <div style={{ ...progressFillStyle, width: `${progressPercent}%` }} />
          </div>
        </div>
      )}

      {error && (
        <div style={errorStyle} role="alert">
          <span>{error}</span>
          <button type="button" onClick={clearError} style={dismissStyle}
            aria-label="Dismiss error">✕</button>
        </div>
      )}

      {isLoading && <div style={emptyStyle} role="status">Loading recordings…</div>}

      {!isLoading && recordings.length === 0 && (
        <div style={emptyStyle} role="status">
          No cloud recordings yet. Upload an MDF4 file to get started.
        </div>
      )}

      {!isLoading && recordings.length > 0 && (
        <div style={tableStyle} role="table" aria-label="Recordings list">
          <div style={rowHeaderStyle} role="row">
            <span style={cFile} role="columnheader">Filename</span>
            <span style={cDate} role="columnheader">Date</span>
            <span style={cDur} role="columnheader">Duration</span>
            <span style={cSize} role="columnheader">Size</span>
            <span style={cBus} role="columnheader">Bus Types</span>
            <span style={cAct} role="columnheader">Actions</span>
          </div>
          {recordings.map((rec) => (
            <div key={rec.id} style={rowStyle} role="row">
              <span style={cFile} role="cell" title={rec.filename}>{rec.filename}</span>
              <span style={cDate} role="cell">{formatDate(rec.date)}</span>
              <span style={cDur} role="cell">{formatDuration(rec.duration)}</span>
              <span style={cSize} role="cell">{formatSize(rec.size)}</span>
              <span style={cBus} role="cell">{rec.busTypes.join(', ')}</span>
              <span style={cAct} role="cell">
                {deleteConfirmId === rec.id ? (
                  <span style={confirmWrapStyle}>
                    <span>Delete?</span>
                    <button type="button" onClick={() => handleDelete(rec.id)}
                      style={confirmYesStyle}
                      aria-label={`Confirm delete ${rec.filename}`}>Yes</button>
                    <button type="button" onClick={() => setDeleteConfirmId(null)}
                      style={confirmNoStyle} aria-label="Cancel delete">No</button>
                  </span>
                ) : (
                  <span style={actionsWrapStyle}>
                    <button type="button" onClick={() => handleDownload(rec)}
                      style={actionBtnStyle}
                      aria-label={`Download ${rec.filename}`}>⬇</button>
                    <button type="button" onClick={() => setDeleteConfirmId(rec.id)}
                      style={deleteBtnStyle}
                      aria-label={`Delete ${rec.filename}`}>🗑</button>
                  </span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inline styles using --ss-* CSS custom properties
// ---------------------------------------------------------------------------

const panelStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px',
  fontFamily: 'var(--ss-font, system-ui, sans-serif)',
  color: 'var(--ss-text, #1a1a1a)',
  backgroundColor: 'var(--ss-surface, #ffffff)',
  borderRadius: '6px', border: '1px solid var(--ss-border, #e0e0e0)',
  height: '100%', overflow: 'auto',
};

const headerStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
};

const titleStyle: React.CSSProperties = { fontWeight: 600, fontSize: '14px' };

const uploadBtnStyle: React.CSSProperties = {
  padding: '5px 12px', borderRadius: '4px', border: 'none', cursor: 'pointer',
  fontWeight: 500, fontSize: '12px',
  backgroundColor: 'var(--ss-accent, #3182ce)', color: '#fff',
};

const quotaStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: '4px',
};

const smallTextStyle: React.CSSProperties = { fontSize: '12px', color: 'var(--ss-text-secondary, #666)' };

const barContainerStyle: React.CSSProperties = {
  height: '6px', borderRadius: '3px',
  backgroundColor: 'var(--ss-border, #e0e0e0)', overflow: 'hidden',
};

const barFillStyle: React.CSSProperties = {
  height: '100%', borderRadius: '3px',
  backgroundColor: 'var(--ss-accent, #3182ce)', transition: 'width 0.3s ease',
};

const progressStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: '4px',
};

const progressFillStyle: React.CSSProperties = {
  height: '100%', borderRadius: '3px',
  backgroundColor: '#38a169', transition: 'width 0.2s ease',
};

const errorStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
  padding: '8px 10px', borderRadius: '4px', fontSize: '12px',
  backgroundColor: '#fed7d7', color: '#c53030', border: '1px solid #feb2b2',
};

const dismissStyle: React.CSSProperties = {
  background: 'none', border: 'none', cursor: 'pointer',
  color: '#c53030', fontWeight: 600, fontSize: '14px', padding: '0 4px',
};

const emptyStyle: React.CSSProperties = {
  textAlign: 'center', padding: '24px 12px', fontSize: '13px',
  color: 'var(--ss-text-secondary, #888)',
};

const tableStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', fontSize: '12px',
};

const rowBase: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '2fr 1.5fr 0.8fr 0.8fr 1fr 0.8fr',
  gap: '6px', alignItems: 'center', padding: '6px 4px',
};

const rowHeaderStyle: React.CSSProperties = {
  ...rowBase, fontWeight: 600, borderBottom: '1px solid var(--ss-border, #e0e0e0)',
  color: 'var(--ss-text-secondary, #666)',
};

const rowStyle: React.CSSProperties = {
  ...rowBase, borderBottom: '1px solid var(--ss-border, #f0f0f0)',
};

const cFile: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const cDate: React.CSSProperties = { whiteSpace: 'nowrap' };
const cDur: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };
const cSize: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };
const cBus: React.CSSProperties = { textTransform: 'uppercase', fontSize: '11px' };
const cAct: React.CSSProperties = { display: 'flex', gap: '4px', justifyContent: 'flex-end' };

const btnBase: React.CSSProperties = {
  padding: '2px 6px', borderRadius: '3px', border: '1px solid var(--ss-border, #ccc)',
  cursor: 'pointer', fontSize: '12px', backgroundColor: 'var(--ss-surface, #fff)',
};

const actionBtnStyle: React.CSSProperties = { ...btnBase };
const deleteBtnStyle: React.CSSProperties = { ...btnBase };

const confirmWrapStyle: React.CSSProperties = { display: 'flex', gap: '4px', alignItems: 'center', fontSize: '11px' };
const actionsWrapStyle: React.CSSProperties = { display: 'flex', gap: '4px' };

const confirmYesStyle: React.CSSProperties = {
  ...btnBase, backgroundColor: '#e53e3e', color: '#fff', border: 'none', fontSize: '11px',
};

const confirmNoStyle: React.CSSProperties = {
  ...btnBase, fontSize: '11px',
};
