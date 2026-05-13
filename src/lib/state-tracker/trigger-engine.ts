/**
 * Trigger Engine — Component 20 (State Tracker and Event Analysis)
 *
 * Pure logic for evaluating trigger conditions against state transitions.
 * No UI dependencies.
 *
 * Requirements: 20.5
 */

import type { TriggerRule, TriggerEvent } from './types';

export class TriggerEngine {
  private readonly rules = new Map<string, TriggerRule>();
  private readonly matchedEvents: TriggerEvent[] = [];

  /**
   * Register a trigger rule.
   * If a rule with the same condition ID already exists, it is replaced.
   */
  addRule(rule: TriggerRule): void {
    this.rules.set(rule.condition.id, rule);
  }

  /**
   * Unregister a trigger rule by its condition ID.
   */
  removeRule(ruleId: string): void {
    this.rules.delete(ruleId);
  }

  /**
   * Enable or disable a rule without removing it.
   */
  enableRule(ruleId: string, enabled: boolean): void {
    const existing = this.rules.get(ruleId);
    if (!existing) return;
    this.rules.set(ruleId, {
      ...existing,
      condition: { ...existing.condition, enabled },
    });
  }

  /**
   * Evaluate a state transition against all enabled rules.
   * Returns the list of TriggerEvents for rules that matched.
   * Matched events are also accumulated internally for timeline highlighting.
   */
  evaluateTransition(
    signalName: string,
    timestamp: number,
    fromState: number,
    toState: number,
  ): TriggerEvent[] {
    const matched: TriggerEvent[] = [];

    for (const rule of this.rules.values()) {
      if (!rule.condition.enabled) continue;
      if (rule.condition.signalName !== signalName) continue;
      if (rule.condition.fromState !== fromState) continue;
      if (rule.condition.toState !== toState) continue;

      const event: TriggerEvent = {
        ruleId: rule.condition.id,
        timestamp,
        signalName,
        fromState,
        toState,
      };
      matched.push(event);
      this.matchedEvents.push(event);
    }

    return matched;
  }

  /**
   * Return all accumulated matched events (for timeline highlighting).
   */
  getMatchedEvents(): readonly TriggerEvent[] {
    return this.matchedEvents;
  }

  /**
   * Return all registered rules.
   */
  getRules(): readonly TriggerRule[] {
    return Array.from(this.rules.values());
  }

  /**
   * Return a single rule by ID, or undefined.
   */
  getRule(ruleId: string): TriggerRule | undefined {
    return this.rules.get(ruleId);
  }

  /**
   * Reset all matched events. Rules are preserved.
   */
  clear(): void {
    this.matchedEvents.length = 0;
  }
}
