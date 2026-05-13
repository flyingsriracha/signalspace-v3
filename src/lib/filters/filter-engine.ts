/**
 * Filter Engine — Component 6
 *
 * Priority-based pass/stop filter evaluation for bus frames.
 * Requirements: 7.1, 7.2, 7.3, 7.4, 7.5
 */

import type { TimestampedFrame } from '@/types/frames';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type FilterType = 'pass' | 'stop';
export type FrameDirection = 'rx' | 'tx';

export interface FilterCriteria {
  idMin?: number;
  idMax?: number;
  channel?: number;
  direction?: FrameDirection;
  frameType?: 'can' | 'canfd' | 'lin' | 'ethernet';
}

export interface FilterRule {
  id: string;
  name: string;
  type: FilterType;
  enabled: boolean;
  priority: number; // lower = higher priority, evaluated first
  criteria: FilterCriteria;
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

export class FilterEngine {
  private rules: Map<string, FilterRule> = new Map();

  /** Add a filter rule. Throws if a rule with the same id already exists. */
  addRule(rule: FilterRule): void {
    if (this.rules.has(rule.id)) {
      throw new Error(`Filter rule with id "${rule.id}" already exists`);
    }
    this.rules.set(rule.id, { ...rule });
  }

  /** Remove a filter rule by id. */
  removeRule(id: string): void {
    this.rules.delete(id);
  }

  /** Enable a filter rule by id. */
  enableRule(id: string): void {
    const rule = this.rules.get(id);
    if (rule) {
      rule.enabled = true;
    }
  }

  /** Disable a filter rule by id (keeps definition). */
  disableRule(id: string): void {
    const rule = this.rules.get(id);
    if (rule) {
      rule.enabled = false;
    }
  }

  /** Update the priority of a rule. */
  setRulePriority(id: string, priority: number): void {
    const rule = this.rules.get(id);
    if (rule) {
      rule.priority = priority;
    }
  }

  /**
   * Evaluate a single frame against the active filter rules.
   * Returns `true` if the frame passes (should be displayed).
   *
   * Evaluation logic:
   * 1. Collect enabled rules, sorted by priority ascending (lower = first).
   * 2. Iterate in order — first matching rule wins:
   *    - 'pass' rule match → frame passes
   *    - 'stop' rule match → frame blocked
   * 3. If no rule matches:
   *    - If any enabled 'pass' rules exist → implicit deny (blocked)
   *    - Otherwise → frame passes
   */
  applyFilter(frame: TimestampedFrame): boolean {
    const enabled = this.getEnabledRulesSorted();

    if (enabled.length === 0) {
      return true; // no filters → pass all
    }

    for (const rule of enabled) {
      if (matchesCriteria(frame, rule.criteria)) {
        return rule.type === 'pass';
      }
    }

    // No rule matched — implicit deny if any pass rules exist
    const hasPassRules = enabled.some((r) => r.type === 'pass');
    return !hasPassRules;
  }

  /** Filter an array of frames, returning only those that pass. */
  applyFilters(frames: TimestampedFrame[]): TimestampedFrame[] {
    return frames.filter((f) => this.applyFilter(f));
  }

  /** Return all rules sorted by priority (ascending). */
  getRules(): FilterRule[] {
    return [...this.rules.values()].sort((a, b) => a.priority - b.priority);
  }

  /** Remove all rules. */
  clearRules(): void {
    this.rules.clear();
  }

  // -----------------------------------------------------------------------
  // Internal helpers
  // -----------------------------------------------------------------------

  private getEnabledRulesSorted(): FilterRule[] {
    return [...this.rules.values()]
      .filter((r) => r.enabled)
      .sort((a, b) => a.priority - b.priority);
  }
}

// ---------------------------------------------------------------------------
// Criteria matching (pure function, exported for testing)
// ---------------------------------------------------------------------------

export function matchesCriteria(
  frame: TimestampedFrame,
  criteria: FilterCriteria,
): boolean {
  // ID range check (only for frame types that have an `id` field)
  if (criteria.idMin !== undefined || criteria.idMax !== undefined) {
    if (!('id' in frame)) {
      return false; // Ethernet frames have no id
    }
    const id = (frame as { id: number }).id;
    if (criteria.idMin !== undefined && id < criteria.idMin) return false;
    if (criteria.idMax !== undefined && id > criteria.idMax) return false;
  }

  // Channel
  if (criteria.channel !== undefined && frame.channel !== criteria.channel) {
    return false;
  }

  // Direction
  if (criteria.direction !== undefined && frame.direction !== criteria.direction) {
    return false;
  }

  // Frame type
  if (criteria.frameType !== undefined && frame.type !== criteria.frameType) {
    return false;
  }

  return true;
}
