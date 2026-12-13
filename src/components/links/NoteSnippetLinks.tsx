'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import ResourceMultiSelect from '@/components/ui/ResourceMultiSelect';
import { useHub } from '@/lib/hub/HubProvider';
import { toastError } from '@/lib/toast';

type Props =
  | { from: 'note'; id: string | undefined }
  | { from: 'snippet'; id: string | undefined };

/**
 * "Snippets" section on a note, or "Notes" section on a snippet. Links save
 * right away (they don't wait for the editor's Save). Items from other
 * workspaces stay linked but aren't listed here.
 */
export default function NoteSnippetLinks({ from, id }: Props) {
  const hub = useHub();
  const [busy, setBusy] = useState(false);
  const other = from === 'note' ? 'snippet' : 'note';
  const title = from === 'note' ? 'Snippets' : 'Notes';

  const options = useMemo(
    () =>
      from === 'note'
        ? hub.state.snippets.map((s) => ({ key: s.id, label: s.title, href: `/snippets/${s.id}`, typeLabel: 'Snippet' }))
        : hub.state.notes.map((n) => ({ key: n.id, label: n.title, href: `/notes/${n.id}`, typeLabel: 'Note' })),
    [from, hub.state.snippets, hub.state.notes],
  );

  const linked = id ? (from === 'note' ? hub.linkedSnippetIds(id) : hub.linkedNoteIds(id)) : [];
  const visible = linked.filter((k) => options.some((o) => o.key === k));

  async function onChange(next: string[]) {
    if (!id || busy) return;
    const added = next.filter((k) => !visible.includes(k));
    const removed = visible.filter((k) => !next.includes(k));
    setBusy(true);
    try {
      for (const k of added) {
        await (from === 'note' ? hub.linkNoteSnippet(id, k) : hub.linkNoteSnippet(k, id));
      }
      for (const k of removed) {
        await (from === 'note' ? hub.unlinkNoteSnippet(id, k) : hub.unlinkNoteSnippet(k, id));
      }
    } catch (e) {
      toastError(e instanceof Error ? e.message : `Could not update linked ${other}s`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
        {title}
        {visible.length > 0 && <span className="font-normal text-[var(--color-muted)]">{visible.length}</span>}
      </div>
      {id ? (
        <ResourceMultiSelect
          singleType
          options={options}
          value={visible}
          onChange={(keys) => void onChange(keys)}
          addLabel={`+ Link ${other}`}
          placeholder={`Search ${other}s…`}
          emptyText={`No ${other}s linked`}
        />
      ) : (
        <p className="text-xs text-[var(--color-muted)]">Save the {from} first — then you can link {other}s.</p>
      )}
    </div>
  );
}

/** Read-only list of tasks that link to this note or snippet. */
export function LinkedTasksList({ type, id }: { type: 'note' | 'snippet'; id: string }) {
  const hub = useHub();
  const tasks = useMemo(() => {
    const taskIds = new Set(
      hub.state.task_resources.filter((r) => r.resource_type === type && r.resource_id === id).map((r) => r.task_id),
    );
    return hub.state.tasks.filter((t) => taskIds.has(t.id));
  }, [hub.state.task_resources, hub.state.tasks, type, id]);

  if (tasks.length === 0) return null;
  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
        Linked tasks <span className="font-normal text-[var(--color-muted)]">{tasks.length}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {tasks.map((t) => (
          <Link
            key={t.id}
            href={`/tasks?task=${t.id}`}
            className="flex items-baseline gap-2 rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-[13px] hover:bg-[var(--color-hover)]"
          >
            <span className="font-mono text-xs text-[var(--color-muted)]">{hub.taskKey(t)}</span>
            <span className={`truncate ${t.status === 'done' ? 'text-[var(--color-muted)]' : ''}`}>{t.title}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
