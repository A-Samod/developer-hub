'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import SnippetCard from '@/components/snippets/SnippetCard';
import CodeBlock from '@/components/markdown/CodeBlock';
import ProjectChip from '@/components/projects/ProjectChip';
import ProjectSelect from '@/components/projects/ProjectSelect';
import CopyCodeButton from '@/components/snippets/CopyCodeButton';
import { confirmToast } from '@/lib/confirm';
import RowOverflowMenu from '@/components/ui/RowOverflowMenu';
import ViewToggle from '@/components/ui/ViewToggle';
import GridSizeToggle from '@/components/ui/GridSizeToggle';
import { GRID_CLASS, useGridColumns } from '@/lib/useGridColumns';
import LoadMoreButton from '@/components/ui/LoadMoreButton';
import SelectDropdown from '@/components/ui/SelectDropdown';
import { useHub } from '@/lib/hub/HubProvider';
import { toastError, toastSuccess, toastUndo } from '@/lib/toast';
import { useLoadMore } from '@/lib/useLoadMore';
import { useViewMode } from '@/lib/useViewMode';
import { formatSnippetLanguage, SNIPPET_LANGUAGES } from '@/types/models';

type SortKey = 'updated' | 'title';

/** `projectScope`: shown inside a project page — locked to that project, no page header. */
export default function SnippetsPage({ projectScope }: { projectScope?: string } = {}) {
  const hub = useHub();
  const categories = useMemo(() => hub.listCategories('snippet'), [hub, hub.state.categories]);
  const [query, setQuery] = useState('');
  const [language, setLanguage] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [gridCols, setGridCols] = useGridColumns('snippets');
  const [projectId, setProjectId] = useState(projectScope ?? '');
  const [layout, setLayout] = useViewMode('snippets', 'grid');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('updated');

  const hasFilters = Boolean(query.trim() || language || categoryId || favoritesOnly || projectId);

  const snippets = useMemo(() => {
    let items = [...hub.state.snippets];
    const q = query.trim().toLowerCase();
    if (q) {
      items = items.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q) ||
          s.tags.some((t) => t.toLowerCase().includes(q)),
      );
    }
    if (language) items = items.filter((s) => s.language === language);
    if (categoryId) items = items.filter((s) => s.category_id === categoryId);
    if (favoritesOnly) items = items.filter((s) => s.is_favorite);
    if (projectId) items = items.filter((s) => s.project_id === projectId);
    items.sort((a, b) =>
      sort === 'title' ? a.title.localeCompare(b.title) : b.updated_at.localeCompare(a.updated_at),
    );
    return items;
  }, [hub.state.snippets, query, language, categoryId, favoritesOnly, sort, projectId]);

  const filterKey = `${query}|${language}|${categoryId}|${favoritesOnly}|${sort}|${projectId}`;
  const {
    visibleItems: visibleSnippets,
    hasMore,
    remaining,
    loadMore,
    total,
    visibleCount,
  } = useLoadMore(snippets, filterKey);

  async function confirmDelete(id: string) {
    const snapshot = hub.getSnippet(id);
    const ok = await confirmToast({
      danger: true,
      title: snapshot ? `Delete “${snapshot.title}”?` : 'Delete this snippet?',
      message: 'The snippet is removed. You can undo for a few seconds.',
      confirmLabel: 'Delete snippet',
    });
    if (!ok) return;
    try {
      await hub.deleteSnippet(id);
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not delete');
      return;
    }
    if (!snapshot) return;
    toastUndo('Snippet deleted', async () => {
      await hub.createSnippet({
        title: snapshot.title,
        description: snapshot.description,
        language: snapshot.language,
        code: snapshot.code,
        category_id: snapshot.category_id,
        tags: [...snapshot.tags],
        is_favorite: snapshot.is_favorite,
        project_id: snapshot.project_id,
        workspace_id: snapshot.workspace_id,
      });
      toastSuccess('Snippet restored');
    });
  }

  if (hub.loading) {
    return <p className="text-sm text-[var(--color-muted)]">Loading snippets…</p>;
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className={projectScope ? 'hidden' : ''}>
          <h1 className="page-title">Snippets</h1>
          <p className="page-subtitle">{hub.workspace?.name} · reusable commands, scripts and prompts</p>
        </div>
        <Link
          href={projectScope ? `/snippets/new?project=${projectScope}` : '/snippets/new'}
          className="btn-primary ml-auto"
        >
          New snippet
        </Link>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="flex min-w-[220px] flex-[1_1_240px] items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 text-sm text-[var(--color-muted)] focus-within:border-[var(--color-accent)] focus-within:ring-2 focus-within:ring-[var(--color-accent-soft)]">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
            <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="1.8" />
            <path d="M20 20l-3.5-3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <input
            className="min-w-0 flex-1 bg-transparent py-2 text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)]"
            placeholder="Search snippets…"
            aria-label="Search snippets"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <SelectDropdown
          aria-label="Language"
          variant="toolbar"
          prefix="Language"
          value={language}
          onChange={setLanguage}
          options={[
            { value: '', label: 'All' },
            ...SNIPPET_LANGUAGES.map((lang) => ({
              value: lang,
              label: formatSnippetLanguage(lang),
            })),
          ]}
        />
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

      {hub.state.snippets.length === 0 ? (
        <div className="panel px-5 py-10 text-center">
          <p className="font-medium">No snippets yet</p>
          <p className="mt-1 text-sm text-[var(--color-muted)]">Save your first command or code block.</p>
          <Link href="/snippets/new" className="btn-primary mt-4 inline-flex">
            New snippet
          </Link>
        </div>
      ) : snippets.length === 0 && hasFilters ? (
        <div className="panel px-5 py-10 text-center text-sm text-[var(--color-muted)]">
          {projectScope && !query && !language && !categoryId && !favoritesOnly
            ? 'No snippets in this project yet'
            : 'No snippets match your filters'}
        </div>
      ) : (
        <>
          {layout === 'list' ? (
            <ul className="panel divide-y divide-[var(--color-border)]">
              {visibleSnippets.map((snippet) => {
                const cat = categories.find((c) => c.id === snippet.category_id);
                const project = hub.getProject(snippet.project_id);
                const open = expanded === snippet.id;
                return (
                  <li key={snippet.id} className="px-4 py-3 transition hover:bg-[var(--color-hover)]">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        className="w-5 shrink-0 rounded text-xs text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                        aria-label={open ? 'Hide code' : 'Show code'}
                        aria-expanded={open}
                        onClick={() => setExpanded(open ? null : snippet.id)}
                      >
                        {open ? '▾' : '▸'}
                      </button>
                      <Link
                        href={`/snippets/${snippet.id}`}
                        className="min-w-0 flex-1 hover:text-[var(--color-accent)]"
                      >
                        <span className="block truncate font-medium">
                          {snippet.is_favorite && (
                            <span className="mr-1 text-[var(--color-favorite)]" aria-label="Favorite">
                              ★
                            </span>
                          )}
                          {snippet.title}
                        </span>
                        {snippet.description && (
                          <span className="block truncate text-xs text-[var(--color-muted)]">
                            {snippet.description}
                          </span>
                        )}
                      </Link>
                      <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
                        <span className="chip">{formatSnippetLanguage(snippet.language)}</span>
                        {project && <ProjectChip project={project} />}
                        {cat && <span className="chip">{cat.name}</span>}
                      </div>
                      <CopyCodeButton code={snippet.code} label="Copy" className="min-h-8 px-3 py-1.5 text-xs" />
                      <RowOverflowMenu
                        items={[
                          { label: 'Edit', href: `/snippets/${snippet.id}` },
                          {
                            label: 'Duplicate',
                            onClick: async () => {
                              const copy = await hub.duplicateSnippet(snippet.id);
                              if (copy) toastSuccess('Snippet duplicated');
                            },
                          },
                          {
                            label: 'Delete…',
                            onClick: () => void confirmDelete(snippet.id),
                            danger: true,
                          },
                        ]}
                      />
                    </div>
                    {open && (
                      <div className="mt-3">
                        <CodeBlock code={snippet.code} language={snippet.language} showCopy={false} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="@container">
              <div className={GRID_CLASS[gridCols]}>
                {visibleSnippets.map((snippet) => {
                  const cat = categories.find((c) => c.id === snippet.category_id);
                  return (
                    <SnippetCard
                      key={snippet.id}
                      snippet={snippet}
                      category={cat}
                      project={hub.getProject(snippet.project_id)}
                      onToggleFavorite={() =>
                        void hub.updateSnippet(snippet.id, {
                          is_favorite: !snippet.is_favorite,
                        })
                      }
                      onDuplicate={async () => {
                        const copy = await hub.duplicateSnippet(snippet.id);
                        if (copy) toastSuccess('Snippet duplicated');
                      }}
                      onDelete={() => void confirmDelete(snippet.id)}
                    />
                  );
                })}
              </div>
            </div>
          )}
          <LoadMoreButton
            hasMore={hasMore}
            remaining={remaining}
            total={total}
            visibleCount={visibleCount}
            onLoadMore={loadMore}
            itemLabel="snippets"
          />
        </>
      )}
    </div>
  );
}
