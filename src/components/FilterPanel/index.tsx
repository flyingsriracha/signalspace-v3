'use client';

/**
 * Filter Panel — Define, enable/disable, and prioritize filter rules
 *
 * Provides UI for managing pass/stop filter rules with criteria:
 * ID range, channel, direction, and frame type.
 * Rules can be individually toggled and reordered by priority.
 *
 * Requirements: 7.2, 7.4
 */

import { useState, useCallback } from 'react';
import { useFilterStore } from '@/stores/filters';
import type { FilterType, FilterCriteria } from '@/lib/filters';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const FRAME_TYPES = [
  { value: '', label: 'Any' },
  { value: 'can', label: 'CAN' },
  { value: 'canfd', label: 'CAN FD' },
  { value: 'lin', label: 'LIN' },
  { value: 'ethernet', label: 'Ethernet' },
] as const;

const DIRECTIONS = [
  { value: '', label: 'Any' },
  { value: 'rx', label: 'Rx' },
  { value: 'tx', label: 'Tx' },
] as const;

// ---------------------------------------------------------------------------
// Add Rule Form
// ---------------------------------------------------------------------------

interface AddRuleFormState {
  name: string;
  type: FilterType;
  idMin: string;
  idMax: string;
  channel: string;
  direction: string;
  frameType: string;
}

const INITIAL_FORM: AddRuleFormState = {
  name: '',
  type: 'pass',
  idMin: '',
  idMax: '',
  channel: '',
  direction: '',
  frameType: '',
};

let nextId = 1;

function AddRuleForm({ onAdd }: { onAdd: () => void }) {
  const [form, setForm] = useState<AddRuleFormState>(INITIAL_FORM);
  const addRule = useFilterStore((s) => s.addRule);
  const rules = useFilterStore((s) => s.rules);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();

      const criteria: FilterCriteria = {};
      if (form.idMin !== '') criteria.idMin = parseInt(form.idMin, 16);
      if (form.idMax !== '') criteria.idMax = parseInt(form.idMax, 16);
      if (form.channel !== '') criteria.channel = Number(form.channel);
      if (form.direction) criteria.direction = form.direction as 'rx' | 'tx';
      if (form.frameType) criteria.frameType = form.frameType as FilterCriteria['frameType'];

      const maxPriority = rules.length > 0
        ? Math.max(...rules.map((r) => r.priority))
        : 0;

      addRule({
        id: `filter-${nextId++}`,
        name: form.name || `Filter ${nextId - 1}`,
        type: form.type,
        enabled: true,
        priority: maxPriority + 1,
        criteria,
      });

      setForm(INITIAL_FORM);
      onAdd();
    },
    [form, addRule, rules, onAdd],
  );

  const update = <K extends keyof AddRuleFormState>(key: K, value: AddRuleFormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const inputStyle = {
    borderColor: 'var(--ss-border, #e5e7eb)',
    backgroundColor: 'var(--ss-bg, #ffffff)',
    color: 'var(--ss-text, #1f2937)',
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2" data-testid="fp-add-form">
      {/* Name + Type row */}
      <div className="flex gap-2">
        <input
          type="text"
          placeholder="Rule name"
          value={form.name}
          onChange={(e) => update('name', e.target.value)}
          className="flex-1 rounded border px-2 py-1 text-xs"
          style={inputStyle}
          data-testid="fp-name-input"
        />
        <select
          value={form.type}
          onChange={(e) => update('type', e.target.value as FilterType)}
          className="rounded border px-2 py-1 text-xs"
          style={inputStyle}
          data-testid="fp-type-select"
        >
          <option value="pass">Pass</option>
          <option value="stop">Stop</option>
        </select>
      </div>

      {/* ID range row */}
      <div className="flex gap-2 items-center">
        <span className="text-[10px] opacity-60 w-8 shrink-0">ID:</span>
        <input
          type="text"
          placeholder="Min (hex)"
          value={form.idMin}
          onChange={(e) => update('idMin', e.target.value)}
          className="flex-1 rounded border px-2 py-1 text-xs font-mono"
          style={inputStyle}
          data-testid="fp-id-min"
        />
        <span className="text-[10px] opacity-40">–</span>
        <input
          type="text"
          placeholder="Max (hex)"
          value={form.idMax}
          onChange={(e) => update('idMax', e.target.value)}
          className="flex-1 rounded border px-2 py-1 text-xs font-mono"
          style={inputStyle}
          data-testid="fp-id-max"
        />
      </div>

      {/* Channel + Direction + Frame type row */}
      <div className="flex gap-2 items-center">
        <input
          type="text"
          placeholder="Ch"
          value={form.channel}
          onChange={(e) => update('channel', e.target.value)}
          className="w-12 rounded border px-2 py-1 text-xs"
          style={inputStyle}
          data-testid="fp-channel"
        />
        <select
          value={form.direction}
          onChange={(e) => update('direction', e.target.value)}
          className="rounded border px-2 py-1 text-xs"
          style={inputStyle}
          data-testid="fp-direction"
        >
          {DIRECTIONS.map((d) => (
            <option key={d.value} value={d.value}>{d.label}</option>
          ))}
        </select>
        <select
          value={form.frameType}
          onChange={(e) => update('frameType', e.target.value)}
          className="rounded border px-2 py-1 text-xs"
          style={inputStyle}
          data-testid="fp-frame-type"
        >
          {FRAME_TYPES.map((ft) => (
            <option key={ft.value} value={ft.value}>{ft.label}</option>
          ))}
        </select>
      </div>

      <button
        type="submit"
        className="rounded px-3 py-1 text-xs font-medium self-end"
        style={{
          backgroundColor: 'var(--ss-accent, #2563eb)',
          color: '#ffffff',
        }}
        data-testid="fp-add-btn"
      >
        Add Filter
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Rule List Item
// ---------------------------------------------------------------------------

function criteriaSummary(c: FilterCriteria): string {
  const parts: string[] = [];
  if (c.idMin !== undefined || c.idMax !== undefined) {
    const min = c.idMin !== undefined ? `0x${c.idMin.toString(16).toUpperCase()}` : '*';
    const max = c.idMax !== undefined ? `0x${c.idMax.toString(16).toUpperCase()}` : '*';
    parts.push(`ID ${min}–${max}`);
  }
  if (c.channel !== undefined) parts.push(`Ch${c.channel}`);
  if (c.direction) parts.push(c.direction.toUpperCase());
  if (c.frameType) parts.push(c.frameType.toUpperCase());
  return parts.length > 0 ? parts.join(', ') : 'All frames';
}

interface RuleItemProps {
  rule: {
    id: string;
    name: string;
    type: FilterType;
    enabled: boolean;
    priority: number;
    criteria: FilterCriteria;
  };
  isFirst: boolean;
  isLast: boolean;
}

function RuleItem({ rule, isFirst, isLast }: RuleItemProps) {
  const enableRule = useFilterStore((s) => s.enableRule);
  const disableRule = useFilterStore((s) => s.disableRule);
  const removeRule = useFilterStore((s) => s.removeRule);
  const setRulePriority = useFilterStore((s) => s.setRulePriority);
  const rules = useFilterStore((s) => s.rules);

  const handleToggle = useCallback(() => {
    if (rule.enabled) {
      disableRule(rule.id);
    } else {
      enableRule(rule.id);
    }
  }, [rule.id, rule.enabled, enableRule, disableRule]);

  const handleMoveUp = useCallback(() => {
    const idx = rules.findIndex((r) => r.id === rule.id);
    if (idx > 0) {
      const above = rules[idx - 1];
      setRulePriority(rule.id, above.priority);
      setRulePriority(above.id, rule.priority);
    }
  }, [rule.id, rule.priority, rules, setRulePriority]);

  const handleMoveDown = useCallback(() => {
    const idx = rules.findIndex((r) => r.id === rule.id);
    if (idx < rules.length - 1) {
      const below = rules[idx + 1];
      setRulePriority(rule.id, below.priority);
      setRulePriority(below.id, rule.priority);
    }
  }, [rule.id, rule.priority, rules, setRulePriority]);

  const typeBadgeBg = rule.type === 'pass'
    ? 'var(--ss-status-connected-bg, #dcfce7)'
    : 'var(--ss-status-error-bg, #fee2e2)';
  const typeBadgeColor = rule.type === 'pass'
    ? 'var(--ss-status-connected, #16a34a)'
    : 'var(--ss-status-error, #dc2626)';

  return (
    <li
      className="flex items-center gap-2 rounded border p-2 text-xs"
      style={{
        borderColor: 'var(--ss-border, #e5e7eb)',
        backgroundColor: 'var(--ss-surface, #f9fafb)',
        opacity: rule.enabled ? 1 : 0.5,
      }}
      data-testid="fp-rule-item"
    >
      {/* Enable/disable toggle */}
      <button
        type="button"
        onClick={handleToggle}
        aria-pressed={rule.enabled}
        aria-label={`Toggle ${rule.name}`}
        className="w-8 h-4 rounded-full relative shrink-0"
        style={{
          backgroundColor: rule.enabled
            ? 'var(--ss-accent, #2563eb)'
            : 'var(--ss-border, #d1d5db)',
        }}
        data-testid="fp-rule-toggle"
      >
        <span
          className="absolute top-0.5 w-3 h-3 rounded-full transition-all"
          style={{
            backgroundColor: '#ffffff',
            left: rule.enabled ? '17px' : '2px',
          }}
        />
      </button>

      {/* Type badge */}
      <span
        className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase shrink-0"
        style={{ backgroundColor: typeBadgeBg, color: typeBadgeColor }}
        data-testid="fp-rule-type"
      >
        {rule.type}
      </span>

      {/* Name + criteria */}
      <div className="flex-1 min-w-0">
        <div className="font-medium truncate">{rule.name}</div>
        <div className="text-[10px] opacity-60 truncate">{criteriaSummary(rule.criteria)}</div>
      </div>

      {/* Priority reorder buttons */}
      <div className="flex flex-col gap-0.5 shrink-0">
        <button
          type="button"
          onClick={handleMoveUp}
          disabled={isFirst}
          aria-label={`Move ${rule.name} up`}
          className="text-[10px] leading-none px-1 rounded disabled:opacity-30"
          style={{ color: 'var(--ss-text, #1f2937)' }}
          data-testid="fp-rule-up"
        >
          ▲
        </button>
        <button
          type="button"
          onClick={handleMoveDown}
          disabled={isLast}
          aria-label={`Move ${rule.name} down`}
          className="text-[10px] leading-none px-1 rounded disabled:opacity-30"
          style={{ color: 'var(--ss-text, #1f2937)' }}
          data-testid="fp-rule-down"
        >
          ▼
        </button>
      </div>

      {/* Remove button */}
      <button
        type="button"
        onClick={() => removeRule(rule.id)}
        aria-label={`Remove ${rule.name}`}
        className="text-xs px-1 rounded shrink-0"
        style={{ color: 'var(--ss-status-error, #dc2626)' }}
        data-testid="fp-rule-remove"
      >
        ✕
      </button>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Main Panel
// ---------------------------------------------------------------------------

export function FilterPanel() {
  const [showForm, setShowForm] = useState(false);
  const rules = useFilterStore((s) => s.rules);
  const clearRules = useFilterStore((s) => s.clearRules);

  return (
    <div
      className="flex flex-col gap-3 p-4 h-full"
      style={{
        backgroundColor: 'var(--ss-bg, #ffffff)',
        color: 'var(--ss-text, #1f2937)',
      }}
      data-testid="filter-panel"
    >
      {/* Header */}
      <div className="flex items-center justify-between shrink-0">
        <h2 className="text-sm font-semibold">Filters</h2>
        <div className="flex gap-1">
          {rules.length > 0 && (
            <button
              type="button"
              onClick={clearRules}
              className="rounded px-2 py-1 text-xs"
              style={{
                color: 'var(--ss-status-error, #dc2626)',
                border: '1px solid var(--ss-border, #e5e7eb)',
              }}
              data-testid="fp-clear-btn"
            >
              Clear All
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="rounded px-3 py-1 text-xs font-medium"
            style={{
              backgroundColor: 'var(--ss-accent, #2563eb)',
              color: '#ffffff',
            }}
            data-testid="fp-new-btn"
          >
            {showForm ? 'Cancel' : '+ New'}
          </button>
        </div>
      </div>

      {/* Add form (collapsible) */}
      {showForm && (
        <div
          className="rounded border p-3"
          style={{
            borderColor: 'var(--ss-border, #e5e7eb)',
            backgroundColor: 'var(--ss-surface, #f9fafb)',
          }}
        >
          <AddRuleForm onAdd={() => setShowForm(false)} />
        </div>
      )}

      {/* Rule list */}
      {rules.length === 0 ? (
        <p
          className="text-xs opacity-60"
          data-testid="fp-empty"
        >
          No filters defined. All frames are displayed.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5 overflow-y-auto flex-1 min-h-0">
          {rules.map((rule, idx) => (
            <RuleItem
              key={rule.id}
              rule={rule}
              isFirst={idx === 0}
              isLast={idx === rules.length - 1}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
