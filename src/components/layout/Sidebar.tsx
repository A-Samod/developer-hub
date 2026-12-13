'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ThemeIconButton } from '@/components/layout/ThemeToggle';
import WorkspaceSwitcher from '@/components/workspace/WorkspaceSwitcher';
import { isInMyDay, isOpen } from '@/lib/schedule';
import { useHub } from '@/lib/hub/HubProvider';
import { createClient } from '@/lib/supabase/client';

function NavIcon({ name }: { name: string }) {
  const common = 'h-4 w-4 shrink-0';
  const icons: Record<string, ReactNode> = {
    dashboard: (
      <svg className={common} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5z"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
      </svg>
    ),
    tasks: (
      <svg className={common} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      </svg>
    ),
    notes: (
      <svg className={common} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <path d="M14 3v5h5M9 13h6M9 17h4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      </svg>
    ),
    snippets: (
      <svg className={common} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M8 8 4.5 12 8 16M16 8l3.5 4L16 16M13 5l-2 14"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
    settings: (
      <svg className={common} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <path
          d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.86 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  };
  return <>{icons[name] ?? null}</>;
}

const links = [
  { href: '/', label: 'Home', key: 'dashboard' },
  { href: '/tasks', label: 'Tasks', key: 'tasks', countKey: 'tasks' as const },
  { href: '/notes', label: 'Notes', key: 'notes', countKey: 'notes' as const },
  { href: '/snippets', label: 'Snippets', key: 'snippets', countKey: 'snippets' as const },
];

interface Props {
  current?: string;
  onNavigate?: () => void;
  mobile?: boolean;
  onClose?: () => void;
}

export default function Sidebar({
  current = '',
  onNavigate,
  mobile = false,
  onClose,
}: Props) {
  const hub = useHub();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const activeProject =
    current === 'projects' ? pathname.split('/')[2] : current === 'tasks' ? searchParams.get('project') : null;
  const activeView = current === 'tasks' ? searchParams.get('view') : null;
  const projects = hub.listProjects();
  const [email, setEmail] = useState('');

  const counts = useMemo(() => {
    const openTasks = hub.state.tasks.filter(
      (t) => !t.archived_at && t.status !== 'done' && t.status !== 'cancelled',
    ).length;
    const open = hub.state.tasks.filter((t) => !t.archived_at && isOpen(t));
    const byProject = new Map<string, number>();
    for (const t of open) {
      if (t.project_id) byProject.set(t.project_id, (byProject.get(t.project_id) ?? 0) + 1);
    }
    return {
      tasks: openTasks,
      notes: hub.state.notes.length,
      snippets: hub.state.snippets.length,
      myDay: open.filter((t) => isInMyDay(t)).length,
      waiting: open.filter((t) => t.waiting_on || t.status === 'blocked').length,
      byProject,
    };
  }, [hub.state.tasks, hub.state.notes.length, hub.state.snippets.length]);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? '');
    });
  }, []);


  const navItem = (active: boolean) =>
    `flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition ${
      active
        ? 'bg-[var(--color-accent-soft)] font-semibold text-[var(--color-accent)]'
        : 'text-[var(--color-chip-text)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]'
    }`;
  const subItem = (active: boolean) =>
    `flex items-center gap-2 rounded-lg px-2.5 py-[7px] text-[13px] transition ${
      active
        ? 'bg-[var(--color-accent-soft)] font-medium text-[var(--color-accent)]'
        : 'text-[var(--color-chip-text)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]'
    }`;

  return (
    <aside className="flex h-full w-[248px] shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-4">
      <div className="mb-3 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <WorkspaceSwitcher onNavigate={onNavigate} />
        </div>
        {mobile && (
          <button
            type="button"
            className="btn-ghost btn-sm mt-1.5 shrink-0 lg:hidden"
            aria-label="Close menu"
            onClick={onClose}
          >
            ✕
          </button>
        )}
      </div>

      <button
        type="button"
        className="mb-2 flex w-full items-center gap-2 rounded-lg border border-[var(--color-border)] px-2.5 py-[7px] text-left text-[13px] text-[var(--color-muted)] transition hover:border-[var(--color-border-hover)] hover:text-[var(--color-ink)]"
        onClick={() => {
          onNavigate?.();
          window.dispatchEvent(new Event('developer-hub:open-palette'));
        }}
      >
        <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden>
          <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="1.8" />
          <path d="M20 20l-3.5-3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <span className="flex-1">Search…</span>
      </button>

      <nav className="-mx-1 flex flex-1 flex-col gap-[3px] overflow-y-auto px-1" aria-label="Main">
        {links.map((link) => {
          const active = current === link.key;
          const count = 'countKey' in link && link.countKey ? counts[link.countKey] : null;
          return (
            <Link key={link.key} href={link.href} onClick={() => onNavigate?.()} className={`${navItem(active)} justify-between`}>
              <span>{link.label}</span>
              {count != null && count > 0 && (
                <span className={`text-xs tabular-nums ${active ? '' : 'text-[var(--color-muted)]'}`}>{count}</span>
              )}
            </Link>
          );
        })}

        <div className="section-label mt-5 px-2.5 pb-1">Views</div>
        {[
          { key: 'my_day', label: 'My day', count: counts.myDay },
          { key: 'upcoming', label: 'Upcoming', count: null },
          { key: 'waiting', label: 'On hold', count: counts.waiting },
        ].map((v) => (
          <Link
            key={v.key}
            href={`/tasks?view=${v.key}`}
            onClick={() => onNavigate?.()}
            className={subItem(activeView === v.key && !activeProject)}
          >
            <span className="flex-1 truncate">{v.label}</span>
            {v.count != null && v.count > 0 && (
              <span className="text-xs tabular-nums text-[var(--color-muted)]">{v.count}</span>
            )}
          </Link>
        ))}

        <div className="section-label mt-5 flex items-center justify-between px-2.5 pb-1">
          <span>Projects</span>
          <Link
            href="/settings#projects"
            onClick={() => onNavigate?.()}
            className="rounded px-1 text-sm leading-none hover:text-[var(--color-ink)]"
            aria-label="Add project"
            title="Add project"
          >
            +
          </Link>
        </div>
        {projects.length === 0 ? (
          <p className="px-2.5 py-1 text-xs text-[var(--color-muted)]">
            No projects yet.{' '}
            <Link href="/settings#projects" className="text-[var(--color-accent)] hover:underline" onClick={() => onNavigate?.()}>
              Add one
            </Link>
          </p>
        ) : (
          projects.map((p) => {
            const n = counts.byProject.get(p.id) ?? 0;
            return (
              <Link
                key={p.id}
                href={`/projects/${p.id}`}
                onClick={() => onNavigate?.()}
                className={subItem(activeProject === p.id)}
              >
                <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ backgroundColor: p.color }} aria-hidden />
                <span className="flex-1 truncate">{p.name}</span>
                {n > 0 && <span className="text-xs tabular-nums text-[var(--color-muted)]">{n}</span>}
              </Link>
            );
          })
        )}
      </nav>

      <div className="mt-3 border-t border-[var(--color-border)] pt-3">
        <Link href="/settings" onClick={() => onNavigate?.()} className={navItem(current === 'settings')}>
          <NavIcon name="settings" />
          <span>Settings</span>
        </Link>
        <div className="mt-1 flex items-center gap-1 px-1">
          <span className="min-w-0 flex-1 truncate text-xs text-[var(--color-muted)]" title={email}>
            {email}
          </span>
          <ThemeIconButton />
        </div>
      </div>
    </aside>
  );
}
