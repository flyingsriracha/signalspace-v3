/**
 * Filter Store Tests
 *
 * Unit tests for the filter Zustand store actions:
 * addRule, removeRule, enableRule, disableRule, setRulePriority,
 * clearRules, applyFilters.
 *
 * Requirements: 7.2, 7.4
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useFilterStore } from './filters';
import type { FilterRule } from '@/lib/filters';
import type { TimestampedFrame, CANFrame } from '@/types/frames';

function makeRule(overrides: Partial<FilterRule> = {}): FilterRule {
  return {
    id: 'r1',
    name: 'Test Rule',
    type: 'pass',
    enabled: true,
    priority: 1,
    criteria: {},
    ...overrides,
  };
}

function makeFrame(overrides: Partial<CANFrame & { sequenceNumber: number }> = {}): TimestampedFrame {
  return {
    type: 'can',
    timestamp: 1000,
    channel: 0,
    direction: 'rx',
    id: 0x100,
    extended: false,
    data: new Uint8Array([0x01, 0x02]),
    dlc: 2,
    sequenceNumber: 1,
    ...overrides,
  };
}

describe('useFilterStore', () => {
  beforeEach(() => {
    useFilterStore.getState().clearRules();
  });

  it('starts with empty rules', () => {
    expect(useFilterStore.getState().rules).toEqual([]);
  });

  it('addRule adds a rule and updates state', () => {
    useFilterStore.getState().addRule(makeRule());
    expect(useFilterStore.getState().rules).toHaveLength(1);
    expect(useFilterStore.getState().rules[0].id).toBe('r1');
  });

  it('removeRule removes a rule by id', () => {
    useFilterStore.getState().addRule(makeRule());
    useFilterStore.getState().removeRule('r1');
    expect(useFilterStore.getState().rules).toHaveLength(0);
  });

  it('enableRule / disableRule toggles enabled state (Req 7.4)', () => {
    useFilterStore.getState().addRule(makeRule({ enabled: true }));
    useFilterStore.getState().disableRule('r1');
    expect(useFilterStore.getState().rules[0].enabled).toBe(false);
    useFilterStore.getState().enableRule('r1');
    expect(useFilterStore.getState().rules[0].enabled).toBe(true);
  });

  it('setRulePriority changes rule priority and re-sorts', () => {
    useFilterStore.getState().addRule(makeRule({ id: 'a', priority: 1 }));
    useFilterStore.getState().addRule(makeRule({ id: 'b', priority: 2 }));
    useFilterStore.getState().setRulePriority('b', 0);
    const rules = useFilterStore.getState().rules;
    expect(rules[0].id).toBe('b');
    expect(rules[1].id).toBe('a');
  });

  it('clearRules removes all rules', () => {
    useFilterStore.getState().addRule(makeRule({ id: 'a' }));
    useFilterStore.getState().addRule(makeRule({ id: 'b' }));
    useFilterStore.getState().clearRules();
    expect(useFilterStore.getState().rules).toHaveLength(0);
  });

  it('applyFilters passes all frames when no rules defined', () => {
    const frames = [makeFrame({ sequenceNumber: 1 }), makeFrame({ sequenceNumber: 2 })];
    const result = useFilterStore.getState().applyFilters(frames);
    expect(result).toHaveLength(2);
  });

  it('applyFilters filters frames based on active rules (Req 7.2)', () => {
    useFilterStore.getState().addRule(
      makeRule({
        type: 'pass',
        criteria: { idMin: 0x100, idMax: 0x100 },
      }),
    );
    const frames = [
      makeFrame({ id: 0x100, sequenceNumber: 1 }),
      makeFrame({ id: 0x200, sequenceNumber: 2 }),
    ];
    const result = useFilterStore.getState().applyFilters(frames);
    expect(result).toHaveLength(1);
    expect((result[0] as CANFrame & { sequenceNumber: number }).id).toBe(0x100);
  });

  it('disabled rules do not affect filtering (Req 7.4)', () => {
    useFilterStore.getState().addRule(
      makeRule({
        type: 'stop',
        enabled: false,
        criteria: { idMin: 0x100, idMax: 0x100 },
      }),
    );
    const frames = [makeFrame({ id: 0x100, sequenceNumber: 1 })];
    const result = useFilterStore.getState().applyFilters(frames);
    expect(result).toHaveLength(1);
  });
});
