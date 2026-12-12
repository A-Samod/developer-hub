'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AttachmentsPanel from '@/components/attachments/AttachmentsPanel';
import MarkdownEditor from '@/components/markdown/MarkdownEditor';
import MarkdownPreview from '@/components/markdown/MarkdownPreview';
import MarkdownToolbar from '@/components/markdown/MarkdownToolbar';
import ProjectSelect from '@/components/projects/ProjectSelect';
import CategorySelect from '@/components/ui/CategorySelect';
import { confirmToast } from '@/lib/confirm';
import RowOverflowMenu from '@/components/ui/RowOverflowMenu';
import TagChipInput from '@/components/ui/TagChipInput';
import { formatDateTime, formatRelativeTime } from '@/lib/dates';
import { useHub } from '@/lib/hub/HubProvider';
import { countMarkdownWords } from '@/lib/markdownInsert';
import { toastError, toastSuccess } from '@/lib/toast';
import type { Note } from '@/types/models';

type EditorMode = 'edit' | 'split' | 'preview';
type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

type Draft = {
  title: string;
  content_md: string;
  category_id: string;
  project_id: string;
  tags: string[];
  is_favorite: boolean;
  is_sensitive: boolean;
};

function draftOf(note?: Note): Draft {
  return {
    title: note?.title ?? '',
    content_md: note?.content_md ?? '',
    category_id: note?.category_id ?? '',
    project_id: note?.project_id ?? '',
    tags: note?.tags ?? [],
    is_favorite: note?.is_favorite ?? false,
    is_sensitive: note?.is_sensitive ?? false,
  };
}

function payloadOf(d: Draft) {
  return {
    title: d.title.trim(),
    content_md: d.content_md,
    category_id: d.category_id || null,
    project_id: d.project_id || null,
    tags: d.tags,
    is_favorite: d.is_favorite,
    is_sensitive: d.is_sensitive,
  };
}

const sideLabel = 'mb-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-muted)]';

/**
 * Note editor (mockup style): big title, full-width Markdown editor, details
 * in a side panel. Saves automatically — no Save button.
 */
export default function NoteFormPage({ noteId }: { noteId?: string }) {
  const hub = useHub();
  const router = useRouter();
  // A new note keeps this editor after its first save (no remount, so focus and
  // cursor stay put); the URL is swapped to /notes/<id> in place.
  const [createdId, setCreatedId] = useState<string | undefined>();
  const currentId = noteId ?? createdId;
  const existing = currentId ? hub.getNote(currentId) : undefined;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const tagSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const n of hub.state.notes) for (const t of n.tags) set.add(t);
    for (const s of hub.state.snippets) for (const t of s.tags) set.add(t);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [hub.state.notes, hub.state.snippets]);

  const [draft, setDraft] = useState<Draft>(() => draftOf(existing));
  const [revealed, setRevealed] = useState(!existing?.is_sensitive);
  const [mode, setMode] = useState<EditorMode>('edit');
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const dirtyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const creatingRef = useRef(false);
  const noteIdRef = useRef<string | undefined>(noteId);
  if (noteId) noteIdRef.current = noteId;
  const loadedIdRef = useRef<string | undefined>(existing?.id);

  // Load once the note arrives (e.g. after a hard refresh) — not after we created it here.
  useEffect(() => {
    if (!existing || loadedIdRef.current === existing.id) return;
    loadedIdRef.current = existing.id;
    setDraft(draftOf(existing));
    setRevealed(!existing.is_sensitive);
    dirtyRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing?.id]);

  const flush = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!dirtyRef.current) return;
    const d = draftRef.current;
    if (!d.title.trim()) {
      setSaveState('pending');
      return;
    }
    dirtyRef.current = false;
    setSaveState('saving');
    try {
      const id = noteIdRef.current;
      if (id) {
        await hub.updateNote(id, payloadOf(d));
      } else {
        if (creatingRef.current) {
          // Still creating: the follow-up save below picks these edits up.
          dirtyRef.current = true;
          return;
        }
        creatingRef.current = true;
        const note = await hub.createNote(payloadOf(d));
        noteIdRef.current = note.id;
        loadedIdRef.current = note.id;
        setCreatedId(note.id);
        window.history.replaceState(window.history.state, '', `/notes/${note.id}`);
        // Save anything typed while the note was being created.
        if (dirtyRef.current) {
          void flush();
          return;
        }
      }
      setSaveState(dirtyRef.current ? 'pending' : 'saved');
    } catch (e) {
      dirtyRef.current = true;
      creatingRef.current = false;
      setSaveState('error');
      toastError(e instanceof Error ? e.message : 'Could not save note');
    }
  }, [hub]);
  const flushRef = useRef(flush);
  flushRef.current = flush;

  // "+ Note" again after creating one here: start a fresh note.
  // Only react when the path changes back to /notes/new (the URL swap after
  // creating may reach usePathname a render later).
  const pathname = usePathname();
  const prevPathRef = useRef(pathname);
  useEffect(() => {
    const cameBack = prevPathRef.current !== pathname && pathname === '/notes/new';
    prevPathRef.current = pathname;
    if (noteId || !createdId || !cameBack) return;
    void flushRef.current();
    setCreatedId(undefined);
    noteIdRef.current = undefined;
    loadedIdRef.current = undefined;
    creatingRef.current = false;
    dirtyRef.current = false;
    draftRef.current = draftOf();
    setDraft(draftRef.current);
    setSaveState('idle');
  }, [pathname, noteId, createdId]);

  // Save pending edits when leaving the page (only on unmount).
  useEffect(() => {
    return () => {
      void flushRef.current();
    };
  }, []);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flush();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flush]);

  function edit(patch: Partial<Draft>, immediate = false) {
    const next = { ...draftRef.current, ...patch };
    draftRef.current = next;
    setDraft(next);
    dirtyRef.current = true;
    setSaveState('pending');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void flush(), immediate ? 0 : 800);
  }

  if (hub.loading) {
    return <p className="text-sm text-[var(--color-muted)]">Loading…</p>;
  }

  if (noteId && !existing) {
    return (
      <div className="panel px-5 py-8">
        <p className="font-medium">Note not found</p>
        <Link href="/notes" className="btn-secondary mt-4">
          Back to notes
        </Link>
      </div>
    );
  }

  async function removeConfirmed() {
    if (!existing) return;
    const ok = await confirmToast({
      danger: true,
      title: `Delete “${existing.title}”?`,
      message: 'The note and its files are removed permanently. This cannot be undone.',
      confirmLabel: 'Delete note',
    });
    if (!ok) return;
    try {
      dirtyRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      await hub.deleteNote(existing.id);
      toastSuccess('Note deleted');
      router.push('/notes');
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not delete');
    }
  }

  const wordCount = countMarkdownWords(draft.content_md);
  const linkedTasks = existing
    ? hub.state.task_resources
        .filter((r) => r.resource_type === 'note' && r.resource_id === existing.id)
        .map((r) => hub.getTask(r.task_id))
        .filter((t): t is NonNullable<typeof t> => !!t)
    : [];

  const status =
    saveState === 'saving' ? (
      <span>Saving…</span>
    ) : saveState === 'error' ? (
      <span className="text-[var(--color-danger)]">Not saved — will retry on next edit</span>
    ) : saveState === 'pending' ? (
      <span>{draft.title.trim() ? 'Editing…' : 'Add a title to save'}</span>
    ) : existing ? (
      <span className="text-[var(--color-success)]">
        ✓ Saved <span className="text-[var(--color-muted)]">· {formatRelativeTime(existing.updated_at)}</span>
      </span>
    ) : (
      <span>New note · saves as you type</span>
    );

  const modeToggle = (
    <div className="inline-flex rounded-[9px] bg-[#eef0f3] p-[3px] dark:bg-[var(--color-chip)]" role="group" aria-label="Editor mode">
      {(
        [
          ['edit', 'Write'],
          ['split', 'Split'],
          ['preview', 'Preview'],
        ] as const
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={mode === key}
          className={`rounded-[7px] px-[11px] py-1 text-[13px] transition ${key === 'split' ? 'hidden md:block' : ''} ${
            mode === key
              ? 'bg-[var(--color-panel)] font-semibold text-[var(--color-ink)] shadow-[0_1px_2px_rgba(21,26,35,.1)]'
              : 'font-medium text-[var(--color-chip-text)] hover:text-[var(--color-ink)]'
          }`}
          onClick={() => setMode(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="mx-auto max-w-[1200px]">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Link href="/notes" className="btn-ghost btn-sm -ml-2">
          ← Notes
        </Link>
        <span className="min-w-0 truncate text-xs text-[var(--color-muted)]" aria-live="polite">
          {status}
        </span>
        <span className="flex-1" />
        {modeToggle}
        <button
          type="button"
          className={`btn-ghost btn-sm ${draft.is_favorite ? '!text-[var(--color-favorite)]' : ''}`}
          aria-pressed={draft.is_favorite}
          title={draft.is_favorite ? 'Unpin from Home' : 'Pin to Home'}
          onClick={() => edit({ is_favorite: !draft.is_favorite }, true)}
        >
          {draft.is_favorite ? '★' : '☆'}
          <span className="hidden sm:inline">{draft.is_favorite ? 'Pinned' : 'Pin'}</span>
        </button>
        {existing && <RowOverflowMenu items={[{ label: 'Delete note…', onClick: () => void removeConfirmed(), danger: true }]} />}
      </div>


      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <input
            autoFocus={!existing}
            className="mb-3 w-full bg-transparent text-[26px] font-semibold leading-tight tracking-tight outline-none placeholder:text-[var(--color-muted)]/60"
            placeholder="Untitled note"
            aria-label="Title"
            value={draft.title}
            onChange={(e) => edit({ title: e.target.value })}
            onBlur={() => void flush()}
          />

          {!revealed ? (
            <div className="card flex min-h-[320px] flex-col items-center justify-center gap-3 p-6 text-center">
              <span className="rounded-full bg-[#fff4e5] px-2 py-0.5 text-[11px] font-semibold tracking-[0.04em] text-[var(--color-warning)] dark:bg-[#3a2a12]">
                SENSITIVE
              </span>
              <p className="text-sm text-[var(--color-muted)]">This note is hidden until you reveal it.</p>
              <button type="button" className="btn-secondary" onClick={() => setRevealed(true)}>
                Reveal content
              </button>
            </div>
          ) : (
            <div className="card overflow-hidden">
              {mode !== 'preview' && (
                <div className="border-b border-[var(--color-border)] bg-[#fafbfc] px-2 py-1.5 dark:bg-[var(--color-surface)]">
                  <MarkdownToolbar textareaRef={textareaRef} value={draft.content_md} onChange={(v) => edit({ content_md: v })} />
                </div>
              )}
              {mode === 'edit' && (
                <MarkdownEditor
                  ref={textareaRef}
                  value={draft.content_md}
                  onChange={(v) => edit({ content_md: v })}
                  rows={22}
                  className="min-h-[460px] !rounded-none !border-0 !shadow-none focus:!ring-0"
                  placeholder="Write in Markdown… paste a screenshot to attach it"
                  aria-label="Note content"
                />
              )}
              {mode === 'preview' && (
                <div className="min-h-[460px] p-5">
                  {draft.content_md ? (
                    <MarkdownPreview content={draft.content_md} />
                  ) : (
                    <p className="text-sm text-[var(--color-muted)]">Nothing to preview yet.</p>
                  )}
                </div>
              )}
              {mode === 'split' && (
                <div className="grid md:grid-cols-2">
                  <MarkdownEditor
                    ref={textareaRef}
                    value={draft.content_md}
                    onChange={(v) => edit({ content_md: v })}
                    rows={22}
                    className="min-h-[460px] resize-none !rounded-none !border-0 !shadow-none focus:!ring-0 md:border-r"
                    aria-label="Note content"
                  />
                  <div className="min-h-[460px] overflow-y-auto border-t border-[var(--color-border)] p-5 md:border-l md:border-t-0">
                    <MarkdownPreview content={draft.content_md} />
                  </div>
                </div>
              )}
              <div className="border-t border-[var(--color-border)] px-4 py-2 text-xs text-[var(--color-muted)]">
                {wordCount} word{wordCount === 1 ? '' : 's'} · Markdown
              </div>
            </div>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <section className="card flex flex-col gap-3 p-4">
            <div>
              <span className={sideLabel}>Project</span>
              <ProjectSelect value={draft.project_id} onChange={(v) => edit({ project_id: v }, true)} />
            </div>
            <div>
              <span className={sideLabel}>Category</span>
              <CategorySelect entityType="note" value={draft.category_id} onChange={(v) => edit({ category_id: v }, true)} />
            </div>
            <div>
              <span className={sideLabel}>Tags</span>
              <TagChipInput value={draft.tags} onChange={(v) => edit({ tags: v }, true)} suggestions={tagSuggestions} placeholder="Add tag…" />
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--color-border)] px-3 py-2.5">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={draft.is_sensitive}
                onChange={(e) => edit({ is_sensitive: e.target.checked }, true)}
              />
              <span className="text-sm">
                <span className="font-medium">Sensitive</span>
                <span className="mt-0.5 block text-xs text-[var(--color-muted)]">
                  Hidden in lists, search and Home until you reveal it. Keep real passwords in a password manager.
                </span>
              </span>
            </label>
          </section>

          <section className="card p-4">
            {existing ? (
              <AttachmentsPanel ownerType="note" ownerId={existing.id} />
            ) : (
              <>
                <div className="mb-1 text-[13px] font-semibold">Attachments</div>
                <p className="text-xs text-[var(--color-muted)]">Add a title first — then you can drop or paste files here.</p>
              </>
            )}
          </section>

          {linkedTasks.length > 0 && (
            <section className="card p-4">
              <div className="mb-2 text-[13px] font-semibold">Linked tasks</div>
              <div className="flex flex-col gap-1.5">
                {linkedTasks.map((t) => (
                  <Link
                    key={t.id}
                    href={`/tasks?task=${t.id}`}
                    className="flex items-baseline gap-2 rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-[13px] hover:bg-[var(--color-surface)]"
                  >
                    <span className="font-mono text-xs text-[var(--color-muted)]">{hub.taskKey(t)}</span>
                    <span className={`truncate ${t.status === 'done' ? 'text-[var(--color-muted)]' : ''}`}>{t.title}</span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {existing && (
            <p className="px-1 text-xs text-[var(--color-muted)]">
              Created {formatDateTime(existing.created_at)}
              <br />
              Updated {formatDateTime(existing.updated_at)}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
