'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { todayDate } from '@/lib/dates';
import { branchName } from '@/lib/gitLinks';
import { useHub } from '@/lib/hub/HubProvider';
import { parseQuickAdd } from '@/lib/quickAdd';
import { toastError, toastSuccess } from '@/lib/toast';
import { usePreferences } from '@/lib/usePreferences';

type Item = {
  id: string;
  group: 'Create' | 'Tasks' | 'Notes' | 'Snippets' | 'Go to' | 'Workspace';
  label: string;
  hint?: string;
  keywords?: string;
  /** Highlighted first when it is the likely intent (e.g. a new task title). */
  preferred?: boolean;
  run: (shift: boolean) => void | Promise<void>;
};

function score(text: string, q: string): number {
  const t = text.toLowerCase();
  if (!q) return 1;
  if (t === q) return 100;
  if (t.startsWith(q)) return 50;
  const i = t.indexOf(q);
  if (i >= 0) return 30 - Math.min(i, 20);
  // all words present
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every((w) => t.includes(w))) return 10;
  return 0;
}

/** ⌘K: create, jump to and act on anything in the current workspace. */
export default function CommandPalette() {
  const hub = useHub();
  const prefs = usePreferences();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    }
    function onOpen() {
      setOpen(true);
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('developer-hub:open-palette', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('developer-hub:open-palette', onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const close = () => setOpen(false);
  const go = (href: string) => {
    close();
    router.push(href);
  };
  const copy = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toastSuccess(msg);
    } catch {
      toastError('Could not copy');
    }
  };

  const items = useMemo<Item[]>(() => {
    if (!open) return [];
    const query = q.trim().toLowerCase();
    const out: { item: Item; s: number }[] = [];
    const add = (item: Item, text: string, base = 0) => {
      const s = score(`${text} ${item.keywords ?? ''}`, query);
      if (s > 0 || !query) out.push({ item, s: s + base });
    };

    if (query) {
      const parsed = parseQuickAdd(q, {
        today: todayDate(),
        workdayHours: prefs.workdayHours,
        projects: hub.listProjects(),
        categories: hub.listCategories('task'),
        workspaces: hub.workspaces,
      });
      if (parsed.title) {
        out.push({
          s: 5,
          item: {
            id: 'create-task',
            group: 'Create',
            label: `Create task “${parsed.title}”`,
            hint: parsed.tokens.length ? parsed.tokens.map((t) => t.raw).join(' ') : 'Enter',
            run: async () => {
              try {
                const task = await hub.createTask({
                  title: parsed.title,
                  workspace_id: parsed.workspaceId,
                  project_id: parsed.projectId ?? null,
                  category_id: parsed.categoryId ?? null,
                  priority: parsed.priority ?? 'medium',
                  start_date: parsed.startDate ?? null,
                  due_date: parsed.dueDate ?? null,
                  start_time: parsed.startTime ?? null,
                  end_time: parsed.endTime ?? null,
                  estimate_minutes: parsed.estimateMinutes ?? null,
                  recurrence: parsed.recurrence ?? null,
                });
                toastSuccess(`${hub.taskKey(task)} created`);
                close();
              } catch (e) {
                toastError(e instanceof Error ? e.message : 'Could not create task');
              }
            },
          },
        });
      }
      const byKey = hub.findTaskByKey(query);
      if (byKey) {
        out.push({
          s: 200,
          item: {
            id: `key-${byKey.id}`,
            group: 'Tasks',
            label: `${hub.taskKey(byKey)} ${byKey.title}`,
            hint: 'Open',
            run: () => {
              if (byKey.workspace_id !== hub.workspaceId) hub.switchWorkspace(byKey.workspace_id);
              go(`/tasks?task=${byKey.id}`);
            },
          },
        });
      }
    }

    for (const t of hub.state.tasks) {
      if (t.archived_at) continue;
      const key = hub.taskKey(t);
      const doneBias = t.status === 'done' || t.status === 'cancelled' ? -15 : 0;
      add(
        {
          id: `task-${t.id}`,
          group: 'Tasks',
          label: `${key} ${t.title}`,
          hint: '⇧↵ copy branch',
          run: (shift) => {
            if (shift) {
              void copy(branchName(key, t.title), `Copied ${branchName(key, t.title)}`);
              close();
            } else go(`/tasks?task=${t.id}`);
          },
        },
        `${key} ${t.title}`,
        doneBias,
      );
    }
    for (const n of hub.state.notes) {
      add({ id: `note-${n.id}`, group: 'Notes', label: n.title, run: () => go(`/notes/${n.id}`) }, n.title);
    }
    for (const s of hub.state.snippets) {
      add(
        {
          id: `snippet-${s.id}`,
          group: 'Snippets',
          label: s.title,
          hint: '↵ copy · ⇧↵ open',
          run: (shift) => {
            if (shift) go(`/snippets/${s.id}`);
            else {
              void copy(s.code, `Copied “${s.title}”`);
              close();
            }
          },
        },
        `${s.title} ${s.language} ${s.tags.join(' ')}`,
      );
    }

    if (query) {
      add(
        {
          id: 'search-all',
          group: 'Go to',
          label: `Search everywhere for “${q.trim()}”`,
          hint: 'full text',
          run: () => go(`/search?q=${encodeURIComponent(q.trim())}`),
        },
        query,
        -1,
      );
    }
    const nav: [string, string, string?][] = [
      ['Search', '/search', 'find full text'],
      ['Home', '/'],
      ['My day', '/tasks?view=my_day', 'today'],
      ['Upcoming', '/tasks?view=upcoming'],
      ['All tasks', '/tasks?view=all'],
      ['Notes', '/notes'],
      ['Snippets', '/snippets'],
      ['Settings', '/settings'],
      ['New note', '/notes/new', 'create'],
      ['New snippet', '/snippets/new', 'create'],
      ['Manage projects', '/settings#projects'],
      ['Manage workspaces', '/settings#workspaces', 'new workspace add'],
    ];
    for (const [label, href, kw] of nav) {
      add({ id: `nav-${href}`, group: 'Go to', label, keywords: kw, run: () => go(href) }, label, -5);
    }
    for (const p of hub.listProjects()) {
      add({ id: `proj-${p.id}`, group: 'Go to', label: `Project: ${p.name}`, run: () => go(`/projects/${p.id}`) }, `project ${p.name}`, -5);
    }
    hub.workspaces.forEach((w, i) => {
      if (w.id === hub.workspaceId) return;
      add(
        {
          id: `ws-${w.id}`,
          group: 'Workspace',
          label: `Switch to ${w.name}`,
          hint: `⌘${i + 1}`,
          run: () => {
            hub.switchWorkspace(w.id);
            toastSuccess(`Switched to ${w.name}`);
            close();
          },
        },
        `switch workspace ${w.name}`,
        -2,
      );
    });

    // Typing a new task: highlight "Create task" so one Enter adds it. Only when it
    // looks like a task (quick-add tokens, or 2+ words with no existing item that
    // starts with the text) so plain navigation searches don't create tasks.
    const create = out.find((o) => o.item.id === 'create-task');
    if (create) {
      const bestOther = Math.max(0, ...out.filter((o) => o !== create).map((o) => o.s));
      const words = query.split(/\s+/).filter(Boolean).length;
      const hasTokens = parseQuickAdd(q, {
        today: todayDate(),
        workdayHours: prefs.workdayHours,
        projects: hub.listProjects(),
        categories: hub.listCategories('task'),
        workspaces: hub.workspaces,
      }).tokens.length > 0;
      create.item.preferred = hasTokens || (words >= 2 && bestOther < 50);
    }

    const limitPerGroup = query ? 6 : 4;
    const counts = new Map<string, number>();
    const sorted = out.sort((a, b) => b.s - a.s);
    const result: Item[] = [];
    const seen = new Set<string>();
    for (const { item } of sorted) {
      if (seen.has(item.id) || seen.has(item.id.replace(/^key-/, 'task-'))) continue;
      const n = counts.get(item.group) ?? 0;
      if (!query && (item.group === 'Tasks' || item.group === 'Notes' || item.group === 'Snippets')) continue;
      if (n >= limitPerGroup && item.group !== 'Create') continue;
      counts.set(item.group, n + 1);
      seen.add(item.id);
      if (item.id.startsWith('key-')) seen.add(item.id.replace(/^key-/, 'task-'));
      result.push(item);
    }
    // keep groups together in a stable order
    const order: Item['group'][] = ['Tasks', 'Create', 'Snippets', 'Notes', 'Go to', 'Workspace'];
    return result.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, q, hub, prefs.workdayHours]);

  // New query → highlight the likely intent (Create task for a new task title), else the first row.
  useEffect(() => {
    setActive(Math.max(0, items.findIndex((i) => i.preferred)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  let lastGroup = '';
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-3 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Command palette">
      <button type="button" className="absolute inset-0 bg-black/40" aria-label="Close" onClick={close} />
      <div className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] shadow-2xl">
        <input
          ref={inputRef}
          className="w-full border-b border-[var(--color-border)] bg-transparent px-4 py-3.5 text-base outline-none"
          placeholder={`Search ${hub.workspace?.name ?? ''}, type a task ID, or create a task…`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') close();
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(items.length - 1, i + 1));
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              // ⌘/Ctrl+Enter always creates the task typed in the box.
              const target =
                e.metaKey || e.ctrlKey ? (items.find((i) => i.id === 'create-task') ?? items[active]) : items[active];
              void target?.run(e.shiftKey);
            }
          }}
        />
        <ul ref={listRef} className="max-h-[55vh] overflow-y-auto py-1" role="listbox">
          {items.length === 0 && <li className="px-4 py-6 text-center text-sm text-[var(--color-muted)]">No matches</li>}
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <li key={item.id}>
                {header && (
                  <div className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted)]">
                    {header}
                  </div>
                )}
                <button
                  type="button"
                  data-idx={i}
                  role="option"
                  aria-selected={i === active}
                  className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm ${
                    i === active ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : ''
                  }`}
                  onMouseEnter={() => setActive(i)}
                  onClick={(e) => void item.run(e.shiftKey)}
                >
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint && i === active && <span className="shrink-0 text-xs text-[var(--color-muted)]">{item.hint}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex gap-3 border-t border-[var(--color-border)] px-4 py-2 text-[11px] text-[var(--color-muted)]">
          <span>↑↓ move</span>
          <span>↵ run</span>
          <span>⇧↵ alt action</span>
          <span>⌘↵ create task</span>
          <span className="ml-auto">Esc close</span>
        </div>
      </div>
    </div>
  );
}
