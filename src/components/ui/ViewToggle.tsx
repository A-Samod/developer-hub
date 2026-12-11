'use client';

import type { ViewMode } from '@/lib/preferences';

const LABELS: Record<ViewMode, string> = { list: 'List', board: 'Board', grid: 'Grid' };

/** Segmented control for List / Grid / Board. */
export default function ViewToggle({
  value,
  options,
  onChange,
}: {
  value: ViewMode;
  options: ViewMode[];
  onChange: (mode: ViewMode) => void;
}) {
  return (
    <div
      className="inline-flex shrink-0 rounded-xl border border-[var(--color-border)] bg-[var(--color-chip)] p-0.5"
      role="group"
      aria-label="View"
    >
      {options.map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={value === mode}
          className={`min-h-8 rounded-lg px-3 py-1 text-xs font-medium transition ${
            value === mode
              ? 'bg-[var(--color-panel)] text-[var(--color-ink)] shadow-sm'
              : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
          }`}
          onClick={() => onChange(mode)}
        >
          {LABELS[mode]}
        </button>
      ))}
    </div>
  );
}
