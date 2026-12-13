'use client';

import type { GridColumns } from '@/lib/useGridColumns';

/** Column picker (2–5) shown next to the List | Grid toggle; hidden on phones. */
export default function GridSizeToggle({
  value,
  onChange,
}: {
  value: GridColumns;
  onChange: (n: GridColumns) => void;
}) {
  const options: GridColumns[] = [2, 3, 4, 5];
  return (
    <div
      className="hidden shrink-0 items-center rounded-[9px] bg-[#eef0f3] p-[3px] sm:inline-flex dark:bg-[var(--color-chip)]"
      role="group"
      aria-label="Grid columns"
    >
      {options.map((n) => {
        const on = value === n;
        return (
          <button
            key={n}
            type="button"
            aria-pressed={on}
            title={`${n} columns`}
            className={`flex h-[26px] min-w-[28px] items-center justify-center rounded-[7px] px-1.5 text-[13px] tabular-nums transition ${
              on
                ? 'bg-[var(--color-panel)] font-semibold text-[var(--color-ink)] shadow-[0_1px_2px_rgba(21,26,35,.1)]'
                : 'font-medium text-[var(--color-chip-text)] hover:text-[var(--color-ink)]'
            }`}
            onClick={() => onChange(n)}
          >
            {n}
          </button>
        );
      })}
    </div>
  );
}
