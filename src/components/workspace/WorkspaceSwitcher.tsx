'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import ColorSwatchPicker from '@/components/ui/ColorSwatchPicker';
import { useHub } from '@/lib/hub/HubProvider';
import { toastError, toastSuccess } from '@/lib/toast';

function initials(name: string, prefix: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (prefix || name).slice(0, 2).toUpperCase();
}

function suggestPrefix(name: string): string {
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const p = letters.replace(/^[0-9]+/, '').slice(0, 3);
  return p || 'WS';
}

function Badge({ name, prefix, color, size = 26 }: { name: string; prefix: string; color: string; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-[7px] font-bold text-white"
      style={{ backgroundColor: color, width: size, height: size, fontSize: size > 24 ? 12 : 10 }}
      aria-hidden
    >
      {initials(name, prefix)}
    </span>
  );
}

/** Sidebar control: current workspace, switch, or add a new one. */
export default function WorkspaceSwitcher({ onNavigate }: { onNavigate?: () => void }) {
  const hub = useHub();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [prefix, setPrefix] = useState('');
  const [prefixTouched, setPrefixTouched] = useState(false);
  const [color, setColor] = useState('#7c3aed');
  const [saving, setSaving] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) close();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') close();
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function close() {
    setOpen(false);
    setAdding(false);
  }

  const current = hub.workspace;
  if (!current) return null;

  const openCount = (wsId: string) =>
    hub.allState.tasks.filter(
      (t) => t.workspace_id === wsId && !t.archived_at && t.status !== 'done' && t.status !== 'cancelled',
    ).length;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const ws = await hub.createWorkspace({ name, task_prefix: prefix || suggestPrefix(name), color });
      hub.switchWorkspace(ws.id);
      toastSuccess(`Workspace “${ws.name}” created`);
      setName('');
      setPrefix('');
      setPrefixTouched(false);
      close();
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not create workspace');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className={`flex w-full items-center gap-2.5 rounded-[10px] border bg-[var(--color-surface)] px-2.5 py-2 text-left transition hover:border-[var(--color-border-hover)] ${
          open ? 'border-[var(--color-accent)]' : 'border-[var(--color-border)]'
        }`}
        aria-label="Switch workspace"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Badge name={current.name} prefix={current.task_prefix} color={current.color} />
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--color-muted)]">
            Workspace
          </span>
          <span className="block truncate text-sm font-semibold">{current.name}</span>
        </span>
        <svg className="h-3.5 w-3.5 shrink-0 text-[var(--color-muted)]" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="m7 9 5-5 5 5M7 15l5 5 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Workspaces"
          className="absolute left-0 right-0 z-50 mt-1.5 rounded-xl border border-[#d5dae2] bg-[var(--color-panel)] p-1.5 shadow-[0_16px_40px_rgba(21,26,35,.16)] dark:border-[var(--color-border)]"
        >
          {hub.workspaces.map((ws) => {
            const selected = ws.id === current.id;
            const n = openCount(ws.id);
            return (
              <button
                key={ws.id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium ${
                  selected ? 'bg-[var(--color-accent-soft)]' : 'hover:bg-[var(--color-hover)]'
                }`}
                onClick={() => {
                  hub.switchWorkspace(ws.id);
                  close();
                }}
              >
                <Badge name={ws.name} prefix={ws.task_prefix} color={ws.color} size={22} />
                <span className="min-w-0 flex-1 truncate">{ws.name}</span>
                {selected ? (
                  <span className="text-[var(--color-accent)]" aria-hidden>
                    ✓
                  </span>
                ) : (
                  n > 0 && <span className="text-xs text-[var(--color-muted)]">{n} open</span>
                )}
              </button>
            );
          })}
          <div className="mx-1 my-1.5 h-px bg-[var(--color-border)]" />
          {adding ? (
            <form className="flex flex-col gap-2 p-1.5" onSubmit={(e) => void create(e)}>
              <input
                autoFocus
                className="input"
                placeholder="Workspace name"
                aria-label="Workspace name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!prefixTouched) setPrefix(suggestPrefix(e.target.value));
                }}
              />
              <div className="flex items-center gap-2">
                <input
                  className="input w-24 font-mono uppercase"
                  placeholder="ID"
                  aria-label="Task ID prefix"
                  title="Used in task IDs, e.g. ABC-12"
                  maxLength={6}
                  value={prefix}
                  onChange={(e) => {
                    setPrefixTouched(true);
                    setPrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                  }}
                />
                <span className="text-xs text-[var(--color-muted)]">{(prefix || 'ID') + '-1'}</span>
              </div>
              <ColorSwatchPicker value={color} onChange={setColor} size="sm" />
              <div className="flex gap-2">
                <button type="submit" className="btn-primary btn-sm flex-1" disabled={!name.trim() || saving}>
                  {saving ? 'Creating…' : 'Create'}
                </button>
                <button type="button" className="btn-ghost btn-sm" onClick={() => setAdding(false)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                className="block w-full rounded-lg px-2.5 py-2 text-left text-[13px] text-[var(--color-chip-text)] hover:bg-[var(--color-hover)]"
                onClick={() => setAdding(true)}
              >
                + New workspace
              </button>
              <Link
                href="/settings#workspaces"
                role="menuitem"
                className="block w-full rounded-lg px-2.5 py-2 text-left text-[13px] text-[var(--color-chip-text)] hover:bg-[var(--color-hover)]"
                onClick={() => {
                  close();
                  onNavigate?.();
                }}
              >
                Manage workspaces…
              </Link>
            </>
          )}
        </div>
      )}
    </div>
  );
}
