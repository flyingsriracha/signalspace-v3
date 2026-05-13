/**
 * MDF4 Local Save Utility
 *
 * Provides local file save for MDF4 recordings when no Azure connectivity
 * is available. Tries File System Access API (showSaveFilePicker) first,
 * falls back to a Blob URL download link.
 *
 * Requirements: 8.6
 */

/**
 * Generate a timestamped filename for an MDF4 recording.
 * Format: `recording_YYYY-MM-DD_HHmmss.mf4`
 */
export function generateFilename(date: Date = new Date()): string {
  const y = date.getFullYear();
  const mo = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const h = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  return `recording_${y}-${mo}-${d}_${h}${mi}${s}.mf4`;
}

/**
 * Check whether the File System Access API (showSaveFilePicker) is available.
 */
export function hasFileSystemAccess(): boolean {
  return typeof window !== 'undefined' && 'showSaveFilePicker' in window;
}

/**
 * Save an ArrayBuffer to a local file.
 *
 * Tries the File System Access API (`showSaveFilePicker`) first for a native
 * save dialog experience. Falls back to creating a temporary `<a download>`
 * Blob URL when the API is unavailable or the user cancels.
 */
export async function saveToFile(
  buffer: ArrayBuffer,
  filename?: string,
): Promise<void> {
  const name = filename ?? generateFilename();

  if (hasFileSystemAccess()) {
    try {
      await saveViaFileSystemAccess(buffer, name);
      return;
    } catch (err: unknown) {
      // User cancelled the picker — AbortError is expected, don't fallback
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      // For any other error, fall through to download fallback
    }
  }

  saveViaDownloadLink(buffer, name);
}


/**
 * Save using the File System Access API (showSaveFilePicker).
 */
async function saveViaFileSystemAccess(
  buffer: ArrayBuffer,
  filename: string,
): Promise<void> {
  // showSaveFilePicker is not in all TS lib typings yet
  const handle = await (window as unknown as FileSystemAccessWindow).showSaveFilePicker({
    suggestedName: filename,
    types: [
      {
        description: 'MDF4 Measurement File',
        accept: { 'application/octet-stream': ['.mf4'] },
      },
    ],
  });
  const writable = await handle.createWritable();
  await writable.write(buffer);
  await writable.close();
}

/**
 * Fallback: save via a temporary `<a download>` element with a Blob URL.
 */
function saveViaDownloadLink(buffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Type augmentation for File System Access API
// ---------------------------------------------------------------------------

interface FileSystemAccessWindow {
  showSaveFilePicker(options?: SaveFilePickerOptions): Promise<FileSystemFileHandle>;
}

interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: FilePickerAcceptType[];
}

interface FilePickerAcceptType {
  description?: string;
  accept: Record<string, string[]>;
}
