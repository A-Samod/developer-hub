'use client';

import type { ReactNode } from 'react';
import type { ViewMode } from '@/lib/preferences';

const LABELS: Record<ViewMode, string> = { list: 'List', board: 'Board', grid: 'Grid' };

const ICONS: Record<ViewMode, ReactNode> = {
  list: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  board: (
    <>
      <rect x="3" y="4" width="5" height="16" rx="1.5" stroke="currentColor" strokeWidth="2" />
      <rect x="10" y="4" width="5" height="11" rx="1.5" stroke="currentColor" strokeWidth="2" />
      <rect x="17" y="4" width="4" height="7" rx="1.5" stroke="currentColor" strokeWidth="2" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="2" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="2" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="2" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="2" />
    </>
  ),
};

/** Segmented control for List / Grid / Board (mockup style). */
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
    <div className="inline-flex shrink-0 rounded-[9px] bg-[#eef0f3] p-[3px] dark:bg-[var(--color-chip)]" role="group" aria-label="View">
      {options.map((mode) => {
        const on = value === mode;
        return (
          <button
            key={mode}
            type="button"
            aria-pressed={on}
            className={`flex items-center gap-1.5 rounded-[7px] px-[11px] py-[5px] text-[13px] transition ${
              on
                ? 'bg-[var(--color-panel)] font-semibold text-[var(--color-ink)] shadow-[0_1px_2px_rgba(21,26,35,.1)]'
                : 'font-medium text-[var(--color-chip-text)] hover:text-[var(--color-ink)]'
            }`}
            onClick={() => onChange(mode)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
              {ICONS[mode]}
            </svg>
            {LABELS[mode]}
          </button>
        );
      })}
    </div>
  );
}
