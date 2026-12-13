'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import NotesPage from '@/components/notes/NotesPage';
import SnippetsPage from '@/components/snippets/SnippetsPage';
import TasksPage from '@/components/tasks/TasksPage';
import { formatRelativeTime } from '@/lib/dates';
import { useHub } from '@/lib/hub/HubProvider';
import { isOpen } from '@/lib/schedule';

type Tab = 'tasks' | 'notes' | 'snippets';
const TABS: { key: Tab; label: string }[] = [
  { key: 'tasks', label: 'Tasks' },
  { key: 'notes', label: 'Notes' },
  { key: 'snippets', label: 'Snippets' },
];

/** One project: its tasks, notes and snippets in tabs (reuses the list pages, scoped). */
export default function ProjectPage({ projectId }: { projectId: string }) {
  const hub = useHub();
  const pathname = usePathname();
  const params = useSearchParams();
  const tabParam = params.get('tab');
  const tab: Tab = tabParam === 'notes' || tabParam === 'snippets' ? tabParam : 'tasks';

  if (hub.loading) return <p className="text-sm text-[var(--color-muted)]">Loading project…</p>;

  const project = hub.getProject(projectId);
  if (!project) {
    return (
      <div className="panel px-5 py-8">
        <p className="font-medium">Project not found</p>
        <p className="mt-1 text-sm text-[var(--color-muted)]">It may belong to another workspace or have been deleted.</p>
        <Link href="/tasks" className="btn-secondary mt-4">
          Go to Tasks
        </Link>
      </div>
    );
  }

  const tasks = hub.allState.tasks.filter((t) => t.project_id === project.id && !t.archived_at);
  const notes = hub.allState.notes.filter((n) => n.project_id === project.id);
  const snippets = hub.allState.snippets.filter((s) => s.project_id === project.id);
  const openCount = tasks.filter(isOpen).length;
  const lastActivity = [...tasks, ...notes, ...snippets].map((x) => x.updated_at).sort().at(-1);
  const counts: Record<Tab, number> = { tasks: openCount, notes: notes.length, snippets: snippets.length };

  // Switching tabs drops the other tab's URL state (task panel, view).
  const tabHref = (key: Tab) => (key === 'tasks' ? pathname : `${pathname}?tab=${key}`);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="page-title flex items-center gap-2.5">
            <span className="h-3.5 w-3.5 shrink-0 rounded-[4px]" style={{ backgroundColor: project.color }} aria-hidden />
            <span className="truncate">{project.name}</span>
            {project.archived_at && (
              <span className="rounded-full bg-[var(--color-chip)] px-2 py-0.5 text-xs font-medium text-[var(--color-chip-text)]">
                Archived
              </span>
            )}
          </h1>
          <p className="page-subtitle">
            {hub.workspace?.name} · {openCount} open task{openCount === 1 ? '' : 's'} · {notes.length} note
            {notes.length === 1 ? '' : 's'} · {snippets.length} snippet{snippets.length === 1 ? '' : 's'}
            {lastActivity && <> · active {formatRelativeTime(lastActivity)}</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {project.repo_url && (
            <a href={project.repo_url} target="_blank" rel="noopener noreferrer" className="btn-secondary btn-sm">
              Repository ↗
            </a>
          )}
          <Link href="/settings#projects" className="btn-secondary btn-sm">
            Project settings
          </Link>
        </div>
      </div>

      <nav aria-label="Project sections" className="mb-4 flex gap-1 border-b border-[var(--color-border)]">
        {TABS.map((t) => {
          const on = t.key === tab;
          return (
            <Link
              key={t.key}
              href={tabHref(t.key)}
              aria-current={on ? 'page' : undefined}
              className={`-mb-px border-b-2 px-3 py-2 text-sm transition ${
                on
                  ? 'border-[var(--color-accent)] font-semibold text-[var(--color-accent)]'
                  : 'border-transparent font-medium text-[var(--color-chip-text)] hover:text-[var(--color-ink)]'
              }`}
            >
              {t.label} <span className="tabular-nums text-[var(--color-muted)]">{counts[t.key]}</span>
            </Link>
          );
        })}
      </nav>

      {tab === 'tasks' && <TasksPage key={project.id} projectScope={project.id} />}
      {tab === 'notes' && <NotesPage key={project.id} projectScope={project.id} />}
      {tab === 'snippets' && <SnippetsPage key={project.id} projectScope={project.id} />}
    </div>
  );
}
