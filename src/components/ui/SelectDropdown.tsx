'use client';

import { useEffect, useId, useRef, useState } from 'react';

export type SelectOption = {
  value: string;
  label: string;
  color?: string;
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
  /** "toolbar": compact button like "Project: All ▾" (mockup filter buttons). */
  variant?: 'field' | 'toolbar';
  /** Shown before the value in the toolbar variant, e.g. "Project". */
  prefix?: string;
};

export default function SelectDropdown({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  className = '',
  'aria-label': ariaLabel,
  variant = 'field',
  prefix,
}: Props) {
  const toolbar = variant === 'toolbar';
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        className={
          toolbar
            ? `btn-secondary btn-sm max-w-[16rem] justify-between ${value ? 'text-[var(--color-ink)]' : 'text-[var(--color-chip-text)]'}`
            : 'input flex w-full items-center justify-between gap-2 text-left'
        }
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected?.color && (
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: selected.color }}
            />
          )}
          <span className="truncate">
            {toolbar && prefix ? `${prefix}: ` : ''}
            {selected?.label ?? placeholder}
          </span>
        </span>
        <span className="shrink-0 text-[var(--color-muted)]" aria-hidden>
          ▾
        </span>
      </button>

      {open && (
        <ul
          id={listId}
          role="listbox"
          className={`absolute left-0 z-40 mt-1 max-h-60 ${toolbar ? 'min-w-[12rem]' : 'right-0'} overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] py-1 shadow-lg`}
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <li key={opt.value || '__empty'}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm transition-colors ${
                    active
                      ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]'
                      : 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'
                  }`}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                >
                  {opt.color ? (
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: opt.color }}
                    />
                  ) : (
                    <span className="h-2.5 w-2.5 shrink-0" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{opt.label}</span>
                  {active && <span aria-hidden>✓</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
