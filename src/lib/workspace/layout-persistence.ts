/**
 * Workspace Layout Serialization & Persistence
 *
 * Serialize/deserialize dockview layout to JSON and persist to
 * localStorage so panel arrangements survive page refreshes.
 *
 * Requirements: 21.11
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** localStorage key used to persist the dockview layout. */
export const LAYOUT_STORAGE_KEY = 'signalspace:workspace-layout';

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

/**
 * Serialize a dockview layout object to a JSON string.
 */
export function serializeLayout(layout: Record<string, unknown>): string {
  return JSON.stringify(layout);
}

/**
 * Deserialize a JSON string back into a dockview layout object.
 *
 * @throws {Error} If the input is not valid JSON or does not produce a
 *   non-null object.
 */
export function deserializeLayout(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid layout: expected a non-null, non-array object');
  }

  return parsed as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Persistence (localStorage)
// ---------------------------------------------------------------------------

/**
 * Persist a dockview layout to localStorage.
 *
 * Silently catches write errors (e.g. quota exceeded, private browsing)
 * so callers don't need to handle storage failures.
 */
export function persistLayout(layout: Record<string, unknown>): void {
  try {
    const json = serializeLayout(layout);
    localStorage.setItem(LAYOUT_STORAGE_KEY, json);
  } catch {
    // Storage may be unavailable (quota, private browsing, SSR).
    // Swallow — layout persistence is best-effort.
  }
}

/**
 * Restore a previously persisted dockview layout from localStorage.
 *
 * @returns The layout object, or `null` if nothing is stored or the
 *   stored value is invalid.
 */
export function restoreLayout(): Record<string, unknown> | null {
  try {
    const json = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (json === null) {
      return null;
    }
    return deserializeLayout(json);
  } catch {
    // Corrupt data or storage unavailable — treat as empty.
    return null;
  }
}

/**
 * Remove the persisted layout from localStorage.
 */
export function clearPersistedLayout(): void {
  try {
    localStorage.removeItem(LAYOUT_STORAGE_KEY);
  } catch {
    // Swallow — same rationale as persistLayout.
  }
}
