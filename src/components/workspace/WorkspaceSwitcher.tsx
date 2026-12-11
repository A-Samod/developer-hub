'use client';

import { useEffect, useRef, useState } from 'react';
import { useHub } from '@/lib/hub/HubProvider';

/** Sidebar control: current workspace, click to switch (⌘1/⌘2 also work). */
export default function WorkspaceSwitcher() {
  const hub = useHub();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const current = hub.workspace;
  if (!current) return null;

  const openCount = (wsId: string) =>
    hub.allState.tasks.filter(
      (t) => t.workspace_id === wsId && !t.archived_at && t.status !== 'done' && t.status !== 'cancelled',
    ).length;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className="flex w-full items-center gap-2.5 rounded-xl border border-[var(--color-border)] px-3 py-2 text-left transition hover:bg-[var(--color-surface)]"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold text-white"
          style={{ backgroundColor: current.color }}
          aria-hidden
        >
          {current.task_prefix.slice(0, 3)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{current.name}</span>
          <span className="block text-xs text-[var(--color-muted)]">Workspace</span>
        </span>
        <span className="text-xs text-[var(--color-muted)]" aria-hidden>
          ▾
        </span>
      </button>
      {open && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] py-1 shadow-lg"
        >
          {hub.workspaces.map((ws, i) => (
            <li key={ws.id}>
              <button
                type="button"
                role="option"
                aria-selected={ws.id === current.id}
                className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-[var(--color-surface)] ${
                  ws.id === current.id ? 'font-semibold' : ''
                }`}
                onClick={() => {
                  hub.switchWorkspace(ws.id);
                  setOpen(false);
                }}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: ws.color }} aria-hidden />
                <span className="flex-1 truncate">{ws.name}</span>
                <span className="text-xs tabular-nums text-[var(--color-muted)]">{openCount(ws.id)}</span>
                {i < 9 && (
                  <kbd className="hidden rounded border border-[var(--color-border)] px-1 text-[10px] text-[var(--color-muted)] lg:inline">
                    {isMac ? '⌘' : 'Ctrl+'}
                    {i + 1}
                  </kbd>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
