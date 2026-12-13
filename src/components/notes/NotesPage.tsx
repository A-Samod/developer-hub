'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import ProjectSelect from '@/components/projects/ProjectSelect';
import { confirmToast } from '@/lib/confirm';
import ViewToggle from '@/components/ui/ViewToggle';
import LoadMoreButton from '@/components/ui/LoadMoreButton';
import RowOverflowMenu from '@/components/ui/RowOverflowMenu';
import SelectDropdown from '@/components/ui/SelectDropdown';
import { toneText } from '@/lib/tone';
import CategoryChip, { TagChip } from '@/components/ui/CategoryChip';
import GridSizeToggle from '@/components/ui/GridSizeToggle';
import { GRID_CLASS, useGridColumns } from '@/lib/useGridColumns';
import { formatRelativeTime } from '@/lib/dates';
import { useHub } from '@/lib/hub/HubProvider';
import { stripMarkdownPreview } from '@/lib/textPreview';
import { toastError, toastSuccess, toastUndo } from '@/lib/toast';
import { useLoadMore } from '@/lib/useLoadMore';
import { useViewMode } from '@/lib/useViewMode';
import type { Note } from '@/types/models';

function notePreview(note: Note): string {
  return note.content_md ? stripMarkdownPreview(note.content_md) : '';
}

function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${Math.round(n / 1024 / 1024)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

const SENSITIVE_DOTS = '•••••••• •••••••••••• ••••••••';

type SortKey = 'updated' | 'title';

/** `projectScope`: shown inside a project page — locked to that project, no page header. */
export default function NotesPage({ projectScope }: { projectScope?: string } = {}) {
  const hub = useHub();
  const categories = useMemo(() => hub.listCategories('note'), [hub, hub.state.categories]);
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [gridCols, setGridCols] = useGridColumns('notes');
  const [projectId, setProjectId] = useState(projectScope ?? '');
  const [layout, setLayout] = useViewMode('notes', 'grid');
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<SortKey>('updated');

  const hasFilters = Boolean(query.trim() || categoryId || favoritesOnly || projectId);

  const notes = useMemo(() => {
    let items = [...hub.state.notes];
    const q = query.trim().toLowerCase();
    if (q) {
      items = items.filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          (!n.is_sensitive && n.content_md.toLowerCase().includes(q)) ||
          n.tags.some((t) => t.toLowerCase().includes(q)),
      );
    }
    if (categoryId) items = items.filter((n) => n.category_id === categoryId);
    if (favoritesOnly) items = items.filter((n) => n.is_favorite);
    if (projectId) items = items.filter((n) => n.project_id === projectId);
    items.sort((a, b) => (sort === 'title' ? a.title.localeCompare(b.title) : b.updated_at.localeCompare(a.updated_at)));
    return items;
  }, [hub.state.notes, query, categoryId, favoritesOnly, sort, projectId]);

  const filterKey = `${query}|${categoryId}|${favoritesOnly}|${sort}|${projectId}`;
  const { visibleItems: visibleNotes, hasMore, remaining, loadMore, total, visibleCount } = useLoadMore(notes, filterKey);

  const extras = useMemo(() => {
    const files = new Map<string, { images: number; other: number }>();
    for (const a of hub.state.attachments) {
      if (a.owner_type !== 'note') continue;
      const e = files.get(a.owner_id) ?? { images: 0, other: 0 };
      if (a.mime_type?.startsWith('image/')) e.images++;
      else e.other++;
      files.set(a.owner_id, e);
    }
    const tasks = new Map<string, string[]>();
    for (const r of hub.state.task_resources) {
      if (r.resource_type !== 'note') continue;
      const t = hub.getTask(r.task_id);
      if (t) tasks.set(r.resource_id, [...(tasks.get(r.resource_id) ?? []), hub.taskKey(t)]);
    }
    return { files, tasks };
  }, [hub]);
  const storageBytes = hub.allState.attachments.reduce((sum, a) => sum + a.size_bytes, 0);

  function toggleReveal(id: string) {
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function metaLine(note: Note) {
    const cat = categories.find((c) => c.id === note.category_id);
    const project = hub.getProject(note.project_id);
    const f = extras.files.get(note.id);
    const linked = extras.tasks.get(note.id) ?? [];
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--color-muted)]">
        {cat && <CategoryChip name={cat.name} color={cat.color} />}
        {project && <span style={{ color: toneText(project.color) }}>■ {project.name}</span>}
        {f && f.images > 0 && (
          <span>
            {f.images} image{f.images === 1 ? '' : 's'}
          </span>
        )}
        {f && f.other > 0 && (
          <span>
            {f.other} file{f.other === 1 ? '' : 's'}
          </span>
        )}
        {linked.length > 0 && (
          <span>
            linked to {linked.slice(0, 2).join(', ')}
            {linked.length > 2 ? '…' : ''}
          </span>
        )}
        {note.is_sensitive && !revealed.has(note.id) && <span>hidden on Home and in search previews</span>}
        {note.tags.slice(0, 3).map((t) => (
          <TagChip key={t} name={t} />
        ))}
      </div>
    );
  }

  function previewOf(note: Note, clamp: string) {
    const hidden = note.is_sensitive && !revealed.has(note.id);
    const text = hidden ? SENSITIVE_DOTS : notePreview(note);
    const code = !hidden && /^(sudo |docker |npm |git |cd |ssh |curl )/.test(text);
    return (
      <p className={`text-[13px] text-[var(--color-muted)] ${clamp} ${hidden ? 'tracking-[0.12em]' : ''} ${code ? 'font-mono' : ''}`}>
        {text || 'Empty note'}
      </p>
    );
  }

  function sensitiveBadge(note: Note) {
    if (!note.is_sensitive) return null;
    return (
      <span className="shrink-0 rounded-full bg-[#fff4e5] px-2 py-0.5 text-[11px] font-semibold tracking-[0.04em] text-[var(--color-warning)] dark:bg-[#3a2a12]">
        SENSITIVE
      </span>
    );
  }

  function revealButton(note: Note) {
    if (!note.is_sensitive) return null;
    return (
      <button
        type="button"
        className="rounded-[7px] border border-[#f3d19c] px-2.5 py-1 text-xs font-medium text-[#9a4a00] hover:bg-[#fff4e5] dark:border-[var(--color-warning)]/40 dark:text-[var(--color-warning)] dark:hover:bg-[#3a2a12]"
        onClick={() => toggleReveal(note.id)}
      >
        {revealed.has(note.id) ? 'Hide' : 'Reveal'}
      </button>
    );
  }

  async function confirmDelete(id: string) {
    const snapshot = hub.getNote(id);
    const ok = await confirmToast({
      danger: true,
      title: snapshot ? `Delete “${snapshot.title}”?` : 'Delete this note?',
      message: (() => {
        const files = hub.state.attachments.filter((a) => a.owner_type === 'note' && a.owner_id === id).length;
        return files
          ? `Its ${files} file${files === 1 ? ' is' : 's are'} deleted for good; undo brings back the text only.`
          : 'You can undo for a few seconds.';
      })(),
      confirmLabel: 'Delete note',
    });
    if (!ok) return;
    try {
      await hub.deleteNote(id);
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not delete');
      return;
    }
    if (!snapshot) return;
    toastUndo('Note deleted', async () => {
      await hub.createNote({
        title: snapshot.title,
        content_md: snapshot.content_md,
        category_id: snapshot.category_id,
        tags: [...snapshot.tags],
        is_favorite: snapshot.is_favorite,
        is_sensitive: snapshot.is_sensitive,
        project_id: snapshot.project_id,
        workspace_id: snapshot.workspace_id,
      });
      toastSuccess('Note restored');
    });
  }

  if (hub.loading) {
    return <p className="text-sm text-[var(--color-muted)]">Loading notes…</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className={projectScope ? 'hidden' : ''}>
          <h1 className="page-title">Notes</h1>
          <p className="page-subtitle">{hub.workspace?.name} · runbooks, environment info and technical docs</p>
        </div>
        <Link href={projectScope ? `/notes/new?project=${projectScope}` : '/notes/new'} className="btn-primary ml-auto">
          New note
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-[220px] flex-[1_1_260px] items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 text-sm text-[var(--color-muted)] focus-within:border-[var(--color-accent)] focus-within:ring-2 focus-within:ring-[var(--color-accent-soft)]">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
            <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="1.8" />
            <path d="M20 20l-3.5-3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <input
            className="min-w-0 flex-1 bg-transparent py-2 text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)]"
            placeholder="Search notes…"
            aria-label="Search notes"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {!projectScope && <ProjectSelect variant="toolbar" value={projectId} onChange={setProjectId} allowAll />}
        <SelectDropdown
          aria-label="Category"
          variant="toolbar"
          prefix="Category"
          value={categoryId}
          onChange={setCategoryId}
          options={[
            { value: '', label: 'All' },
            ...categories.map((c) => ({
              value: c.id,
              label: c.name,
              color: c.color,
            })),
          ]}
        />
        <SelectDropdown
          aria-label="Sort"
          variant="toolbar"
          prefix="Sort"
          value={sort}
          onChange={(v) => setSort(v as SortKey)}
          options={[
            { value: 'updated', label: 'Updated' },
            { value: 'title', label: 'Title' },
          ]}
        />
        <button
          type="button"
          className={`btn-secondary btn-sm ${favoritesOnly ? '!border-[#c9dafb] !text-[var(--color-accent)]' : ''}`}
          aria-pressed={favoritesOnly}
          onClick={() => setFavoritesOnly((v) => !v)}
        >
          ★ Favorites
        </button>
        {layout !== 'list' && <GridSizeToggle value={gridCols} onChange={setGridCols} />}
        <ViewToggle value={layout === 'board' ? 'grid' : layout} options={['list', 'grid']} onChange={setLayout} />
      </div>

      {hub.state.notes.length === 0 ? (
        <div className="panel px-5 py-10 text-center">
          <p className="font-medium">No notes yet</p>
          <p className="mt-1 text-sm text-[var(--color-muted)]">Create your first technical note.</p>
          <Link href="/notes/new" className="btn-primary mt-4">
            New note
          </Link>
        </div>
      ) : notes.length === 0 && hasFilters ? (
        <div className="panel px-5 py-10 text-center text-sm text-[var(--color-muted)]">
          {projectScope && !query && !categoryId && !favoritesOnly ? 'No notes in this project yet' : 'No notes match your filters'}
        </div>
      ) : (
        <>
          {layout !== 'list' ? (
            <div className="@container">
              <div className={GRID_CLASS[gridCols]}>
                {visibleNotes.map((note) => (
                  <article key={note.id} className="group panel flex flex-col gap-2 p-4 transition hover:border-[var(--color-border-hover)]">
                    <div className="flex items-start gap-2">
                      <Link href={`/notes/${note.id}`} className="min-w-0 flex-1 hover:text-[var(--color-accent)]">
                        <h3 className="line-clamp-2 text-[15px] font-semibold">{note.title}</h3>
                      </Link>
                      {note.is_favorite && (
                        <span className="text-sm text-[var(--color-favorite)]" aria-label="Favorite">
                          ★
                        </span>
                      )}
                      {sensitiveBadge(note)}
                      <span className="sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                        <RowOverflowMenu
                          items={[
                            { label: 'Edit', href: `/notes/${note.id}` },
                            {
                              label: 'Delete…',
                              onClick: () => void confirmDelete(note.id),
                              danger: true,
                            },
                          ]}
                        />
                      </span>
                    </div>
                    <Link href={`/notes/${note.id}`} className="flex-1">
                      {previewOf(note, 'line-clamp-4')}
                    </Link>
                    {metaLine(note)}
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-[var(--color-muted)]">{formatRelativeTime(note.updated_at)}</span>
                      {revealButton(note)}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ) : (
            <section className="panel overflow-hidden">
              {visibleNotes.map((note) => (
                <div
                  key={note.id}
                  className="group flex gap-3.5 border-b border-[#eef0f3] px-[18px] py-3.5 last:border-b-0 hover:bg-[var(--color-hover)] dark:border-[var(--color-border)]"
                >
                  <Link href={`/notes/${note.id}`} className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] font-semibold group-hover:text-[var(--color-accent)]">{note.title}</span>
                      {note.is_favorite && (
                        <span className="text-sm leading-none text-[var(--color-favorite)]" aria-label="Favorite">
                          ★
                        </span>
                      )}
                      {sensitiveBadge(note)}
                    </span>
                    {previewOf(note, 'line-clamp-1')}
                    <span className="mt-1">{metaLine(note)}</span>
                  </Link>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <span className="flex items-center gap-1">
                      <span className="whitespace-nowrap text-xs text-[var(--color-muted)]">{formatRelativeTime(note.updated_at)}</span>
                      <span className="sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                        <RowOverflowMenu
                          items={[
                            { label: 'Edit', href: `/notes/${note.id}` },
                            {
                              label: 'Delete…',
                              onClick: () => void confirmDelete(note.id),
                              danger: true,
                            },
                          ]}
                        />
                      </span>
                    </span>
                    {revealButton(note)}
                  </div>
                </div>
              ))}
            </section>
          )}
          <LoadMoreButton hasMore={hasMore} remaining={remaining} total={total} visibleCount={visibleCount} onLoadMore={loadMore} itemLabel="notes" />
        </>
      )}

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-[#d5dae2] bg-[var(--color-panel)] px-[18px] py-3.5 text-[13px] text-[var(--color-muted)] dark:border-[var(--color-border)]">
        <span className="flex-1">Drop files on any note to attach them, or paste a screenshot while editing. Files stay private to you.</span>
        <span>Storage: {formatBytes(storageBytes)} of 1 GB</span>
      </div>
    </div>
  );
}
