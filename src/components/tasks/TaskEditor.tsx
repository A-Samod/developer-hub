'use client';

import { confirmToast } from '@/lib/confirm';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AttachmentsPanel from '@/components/attachments/AttachmentsPanel';
import MarkdownEditor from '@/components/markdown/MarkdownEditor';
import MarkdownPreview from '@/components/markdown/MarkdownPreview';
import ProjectSelect from '@/components/projects/ProjectSelect';
import WhenPicker, { type Schedule } from '@/components/tasks/WhenPicker';
import CategorySelect from '@/components/ui/CategorySelect';
import ResourceMultiSelect from '@/components/ui/ResourceMultiSelect';
import SelectDropdown from '@/components/ui/SelectDropdown';
import {
  addDays,
  calendarDateInAppTz,
  dateToCompletedAtIso,
  formatDate,
  formatDateTime,
  todayDate,
} from '@/lib/dates';
import { branchName } from '@/lib/gitLinks';
import { useHub } from '@/lib/hub/HubProvider';
import { RECURRENCE_OPTIONS, recurrenceKey } from '@/lib/recurrence';
import { effortLabel, isTaskOverdue, parseEffort, validateSchedule } from '@/lib/schedule';
import { newSubtaskId } from '@/lib/taskSubtasks';
import { toastError, toastSuccess } from '@/lib/toast';
import { usePreferences } from '@/lib/usePreferences';
import type { Priority, Task, TaskLink, TaskStatus } from '@/types/models';
import { formatPriority, formatTaskStatus, PRIORITIES, TASK_STATUSES } from '@/types/models';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';
type TextDraft = {
  title: string;
  description: string;
  waiting_on: string;
  effort: string;
  schedule: Schedule;
};

const LINK_ICONS: Record<TaskLink['kind'], string> = {
  pull_request: '⇅',
  branch: '⎇',
  commit: '◦',
  issue: '!',
  url: '↗',
};
const LINK_KIND_LABEL: Record<TaskLink['kind'], string> = {
  pull_request: 'PR',
  branch: 'branch',
  commit: 'commit',
  issue: 'issue',
  url: 'link',
};

function scheduleOf(task: Task): Schedule {
  return {
    start_date: task.start_date,
    due_date: task.due_date,
    start_time: task.start_time ? task.start_time.slice(0, 5) : null,
    end_time: task.end_time ? task.end_time.slice(0, 5) : null,
  };
}

function draftOf(task: Task, workdayHours: number): TextDraft {
  return {
    title: task.title,
    description: task.description,
    waiting_on: task.waiting_on ?? '',
    effort: effortLabel(task.estimate_minutes, workdayHours).replace(/^~/, ''),
    schedule: scheduleOf(task),
  };
}

function sameSchedule(a: Schedule, b: Schedule) {
  return (
    a.start_date === b.start_date &&
    a.due_date === b.due_date &&
    a.start_time === b.start_time &&
    a.end_time === b.end_time
  );
}

/**
 * Task editor with autosave. Selects save immediately; text fields and the
 * schedule save 700 ms after you stop typing (and on close).
 */
export default function TaskEditor({
  task,
  onDeleted,
  variant = 'page',
  headerActions,
}: {
  task: Task;
  onDeleted?: () => void;
  variant?: 'page' | 'drawer';
  /** Buttons at the right of the header bar (drawer: expand / close). */
  headerActions?: React.ReactNode;
}) {
  const hub = useHub();
  const prefs = usePreferences();
  const [draft, setDraft] = useState<TextDraft>(() => draftOf(task, prefs.workdayHours));
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [descMode, setDescMode] = useState<'edit' | 'preview'>(task.description ? 'preview' : 'edit');
  const [newSubtask, setNewSubtask] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const dirtyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const key = hub.taskKey(task);
  const links = hub.listTaskLinks(task.id);
  const resources = hub.listTaskResources(task.id);
  const selectedResources = useMemo(
    () => resources.map((r) => `${r.resource_type}:${r.resource_id}`),
    [resources],
  );
  const resourceOptions = useMemo(
    () => [
      ...hub.state.notes.map((n) => ({ key: `note:${n.id}`, label: n.title, href: `/notes/${n.id}`, typeLabel: 'Note' })),
      ...hub.state.snippets.map((s) => ({
        key: `snippet:${s.id}`,
        label: s.title,
        href: `/snippets/${s.id}`,
        typeLabel: 'Snippet',
      })),
    ],
    [hub.state.notes, hub.state.snippets],
  );

  // Reset when switching to another task.
  useEffect(() => {
    setDraft(draftOf(task, prefs.workdayHours));
    setDescMode(task.description ? 'preview' : 'edit');
    dirtyRef.current = false;
    setSaveState('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id]);

  // Follow outside changes (e.g. completed from the list) when we have no pending edits.
  useEffect(() => {
    if (dirtyRef.current) return;
    setDraft(draftOf(task, prefs.workdayHours));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.updated_at, prefs.workdayHours]);

  const run = useCallback(
    async (fn: () => Promise<unknown>, okToast?: string) => {
      setSaveState('saving');
      try {
        await fn();
        setSaveState('saved');
        if (okToast) toastSuccess(okToast);
      } catch (e) {
        setSaveState('error');
        toastError(e instanceof Error ? e.message : 'Could not save');
      }
    },
    [],
  );

  const flush = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!dirtyRef.current) return;
    const d = draftRef.current;
    const current = hub.getTask(task.id);
    if (!current) return;
    const patch: Partial<Task> = {};
    if (d.title.trim() && d.title.trim() !== current.title) patch.title = d.title.trim();
    if (d.description !== current.description) patch.description = d.description;
    const waiting = d.waiting_on.trim() || null;
    if (waiting !== (current.waiting_on ?? null)) patch.waiting_on = waiting;
    const effort = parseEffort(d.effort, prefs.workdayHours);
    if (!Number.isNaN(effort) && effort !== current.estimate_minutes) patch.estimate_minutes = effort;
    if (!validateSchedule(d.schedule) && !sameSchedule(d.schedule, scheduleOf(current))) {
      Object.assign(patch, d.schedule);
    }
    dirtyRef.current = false;
    if (Object.keys(patch).length === 0) return;
    await run(() => hub.updateTask(task.id, patch));
  }, [hub, task.id, prefs.workdayHours, run]);

  // Save pending text when the editor closes or the task changes.
  useEffect(() => {
    return () => {
      void flush();
    };
  }, [flush]);

  function edit(patch: Partial<TextDraft>) {
    setDraft((d) => ({ ...d, ...patch }));
    dirtyRef.current = true;
    setSaveState('idle');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void flush(), 700);
  }

  function saveNow(patch: Partial<Task>, okToast?: string) {
    return run(() => hub.updateTask(task.id, patch), okToast);
  }

  function setSubtasks(next: Task['subtasks']) {
    void saveNow({ subtasks: next });
  }

  async function addLink() {
    const url = linkUrl.trim();
    if (!url) return;
    await run(async () => {
      await hub.addTaskLink(task.id, url);
      setLinkUrl('');
    });
  }

  async function copyBranch() {
    const name = branchName(key, task.title);
    try {
      await navigator.clipboard.writeText(name);
      toastSuccess(`Copied ${name}`);
    } catch {
      toastError('Could not copy');
    }
  }

  async function remove() {
    const ok = await confirmToast({
      danger: true,
      title: `Delete ${key}?`,
      message: `“${task.title}” is removed permanently. This cannot be undone.`,
      confirmLabel: 'Delete task',
    });
    if (!ok) return;
    try {
      await hub.deleteTask(task.id);
      toastSuccess('Task deleted');
      onDeleted?.();
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not delete');
    }
  }

  const done = task.status === 'done';
  const effortInvalid = Number.isNaN(parseEffort(draft.effort, prefs.workdayHours));
  const project = hub.getProject(task.project_id);
  const otherWorkspaces = hub.workspaces.filter((w) => w.id !== task.workspace_id);
  const subDone = task.subtasks.filter((s) => s.done).length;

  const ws = hub.workspaces.find((w) => w.id === task.workspace_id);
  const overdue = !done && isTaskOverdue(task);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const fieldLabel = 'mb-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-muted)]';
  const boxTitle = 'text-[13px] font-semibold';

  const statusText =
    saveState === 'saving'
      ? 'Saving…'
      : saveState === 'error'
        ? 'Not saved'
        : saveState === 'saved'
          ? '✓ Saved'
          : `Updated ${formatDateTime(task.updated_at)}`;

  return (
    <div className="flex flex-col">
      <div
        className={`flex items-center gap-2 border-b border-[var(--color-border)] text-xs text-[var(--color-muted)] ${
          variant === 'drawer' ? 'sticky top-0 z-10 bg-[var(--color-panel)] px-5 py-3' : 'mb-5 pb-3'
        }`}
      >
        <span className="font-mono text-[var(--color-chip-text)]">{key}</span>
        <span className="min-w-0 truncate">
          · {ws?.name}
          {project ? ` / ${project.name}` : ''}
        </span>
        <span className="flex-1" />
        <span
          aria-live="polite"
          className={`shrink-0 ${
            saveState === 'error' ? 'text-[var(--color-danger)]' : saveState === 'saved' ? 'text-[var(--color-success)]' : ''
          }`}
        >
          {statusText}
        </span>
        {headerActions}
      </div>

      <div className={`flex flex-col gap-5 ${variant === 'drawer' ? 'p-5' : ''}`}>
        <div className="flex items-start gap-3">
          <textarea
            className={`min-w-0 flex-1 resize-none bg-transparent font-semibold leading-[1.3] outline-none ${
              variant === 'drawer' ? 'text-xl' : 'text-2xl'
            }`}
            rows={Math.min(4, Math.max(1, Math.ceil(draft.title.length / (variant === 'drawer' ? 40 : 60))))}
            value={draft.title}
            aria-label="Title"
            placeholder="Task title"
            onChange={(e) => edit({ title: e.target.value.replace(/\n/g, ' ') })}
            onBlur={() => void flush()}
          />
          {!done ? (
            <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => void saveNow({ status: 'done' }, 'Task completed')}>
              ✓ Mark done
            </button>
          ) : (
            <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => void saveNow({ status: 'todo' }, 'Task reopened')}>
              Reopen
            </button>
          )}
        </div>
        {!draft.title.trim() && <p className="-mt-4 text-xs text-[var(--color-danger)]">Title is required</p>}

        <div className="grid grid-cols-2 gap-x-3.5 gap-y-3 sm:grid-cols-3">
          <div>
            <span className={fieldLabel}>Status</span>
            <SelectDropdown
              aria-label="Status"
              value={task.status}
              onChange={(v) => void saveNow({ status: v as TaskStatus })}
              options={TASK_STATUSES.map((st) => ({ value: st, label: formatTaskStatus(st) }))}
            />
          </div>
          <div>
            <span className={fieldLabel}>Priority</span>
            <SelectDropdown
              aria-label="Priority"
              value={task.priority}
              onChange={(v) => void saveNow({ priority: v as Priority })}
              options={PRIORITIES.map((p) => ({ value: p, label: formatPriority(p) }))}
            />
          </div>
          <div>
            <label className={fieldLabel} htmlFor="task-effort">
              Effort
            </label>
            <input
              id="task-effort"
              className={`input ${effortInvalid ? '!border-[var(--color-danger)]' : ''}`}
              placeholder="45m, 6h, 1d"
              title={effortInvalid ? `Use m, h or d (1d = ${prefs.workdayHours}h)` : 'Work time, separate from dates'}
              value={draft.effort}
              onChange={(e) => edit({ effort: e.target.value })}
              onBlur={() => void flush()}
            />
          </div>
          <div>
            <span className={fieldLabel}>Project</span>
            <ProjectSelect value={task.project_id ?? ''} onChange={(v) => void saveNow({ project_id: v || null })} />
          </div>
          <div>
            <span className={fieldLabel}>Category</span>
            <CategorySelect entityType="task" value={task.category_id ?? ''} onChange={(v) => void saveNow({ category_id: v || null })} />
          </div>
          <div>
            <span className={fieldLabel}>Repeats</span>
            <SelectDropdown
              aria-label="Repeats"
              value={recurrenceKey(task.recurrence)}
              onChange={(v) => {
                const rule = RECURRENCE_OPTIONS.find((o) => o.value === v)?.rule ?? null;
                void saveNow({
                  recurrence: rule,
                  ...(rule && !task.due_date ? { due_date: todayDate() } : {}),
                });
              }}
              options={RECURRENCE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            />
          </div>
        </div>
        {effortInvalid && (
          <p className="-mt-3 text-xs text-[var(--color-danger)]">Effort: use m, h or d (1d = {prefs.workdayHours}h)</p>
        )}

        <div className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--color-border)] px-3.5 py-3">
          <div className="flex items-center gap-2">
            <span className="flex-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-muted)]">When</span>
            {overdue && (
              <span className="text-xs font-medium text-[var(--color-danger)]">overdue since {formatDate(task.due_date)}</span>
            )}
          </div>
          <WhenPicker value={draft.schedule} onChange={(schedule) => edit({ schedule })} />
        </div>

        {done && (
          <div className="max-w-xs">
            <label className={fieldLabel} htmlFor="task-completed">
              Completed on
            </label>
            <input
              id="task-completed"
              type="date"
              className="input"
              value={task.completed_at ? calendarDateInAppTz(task.completed_at) : todayDate()}
              max={todayDate()}
              onChange={(e) => e.target.value && void saveNow({ completed_at: dateToCompletedAtIso(e.target.value) })}
            />
            <div className="mt-2 flex gap-1.5">
              {[
                { label: 'Today', value: todayDate() },
                { label: 'Yesterday', value: addDays(todayDate(), -1) },
              ].map((o) => (
                <button
                  key={o.label}
                  type="button"
                  className="rounded-full border border-[var(--color-border)] px-2.5 py-1 text-xs font-medium text-[var(--color-chip-text)] hover:text-[var(--color-ink)]"
                  onClick={() => void saveNow({ completed_at: dateToCompletedAtIso(o.value) })}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="flex flex-col gap-1" htmlFor="task-waiting">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-muted)]">Waiting on</span>
          <input
            id="task-waiting"
            className="input bg-[var(--color-surface)]"
            placeholder="Person or thing (optional)"
            value={draft.waiting_on}
            onChange={(e) => edit({ waiting_on: e.target.value })}
            onBlur={() => void flush()}
          />
        </label>

        <div className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--color-border)] p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`${boxTitle} flex-1`}>Git</span>
            <button type="button" className="btn-secondary btn-sm" onClick={() => void copyBranch()} title={branchName(key, task.title)}>
              ⎘ Copy branch name
            </button>
            <button type="button" className="btn-dashed" onClick={() => setShowLinkInput((v) => !v)}>
              + Paste link
            </button>
          </div>
          {links.map((l) => (
            <div key={l.id} className="group flex items-center gap-2.5 text-[13px]">
              <span className="w-[22px] shrink-0 text-center text-[var(--color-muted)]">{LINK_ICONS[l.kind]}</span>
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`min-w-0 flex-1 truncate hover:underline ${l.kind === 'branch' || l.kind === 'commit' ? 'font-mono text-[var(--color-chip-text)]' : 'text-[var(--color-accent)]'}`}
                title={l.url}
              >
                {l.kind === 'branch' || l.kind === 'commit' ? (l.ref ?? l.title ?? l.url) : (l.title ?? l.url)}
                {l.kind === 'pull_request' && l.repo && <span className="text-[var(--color-muted)]"> · {l.repo}</span>}
              </a>
              {l.status ? (
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
                    l.status === 'open' ? 'bg-[var(--color-success-soft)] text-[var(--color-success)]' : 'bg-[var(--color-chip)] text-[var(--color-chip-text)]'
                  }`}
                >
                  {l.status}
                </span>
              ) : (
                <span className="shrink-0 text-xs text-[var(--color-muted)]">{LINK_KIND_LABEL[l.kind]}</span>
              )}
              <button
                type="button"
                className="shrink-0 rounded px-1 text-xs text-[var(--color-muted)] opacity-0 hover:text-[var(--color-danger)] focus:opacity-100 group-hover:opacity-100"
                aria-label={`Remove link ${l.title ?? l.url}`}
                onClick={() => void run(() => hub.removeTaskLink(l.id))}
              >
                ✕
              </button>
            </div>
          ))}
          {links.length === 0 && !showLinkInput && (
            <p className="text-xs text-[var(--color-muted)]">No links yet. Paste a PR, branch or commit URL.</p>
          )}
          {showLinkInput && (
            <div className="flex gap-2">
              <input
                autoFocus
                className="input flex-1"
                placeholder="Paste a PR, branch, commit or any URL"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void addLink();
                  }
                  if (e.key === 'Escape') setShowLinkInput(false);
                }}
              />
              <button type="button" className="btn-secondary" onClick={() => void addLink()} disabled={!linkUrl.trim()}>
                Add
              </button>
            </div>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex justify-between text-[13px]">
            <span className="font-semibold">Subtasks</span>
            {task.subtasks.length > 0 && (
              <span className="text-[var(--color-muted)]">
                {subDone} of {task.subtasks.length}
              </span>
            )}
          </div>
          <ul>
            {task.subtasks.map((item) => (
              <li key={item.id} className="group flex items-center gap-2.5 py-[5px]">
                <input
                  type="checkbox"
                  checked={item.done}
                  aria-label={item.title}
                  onChange={() => setSubtasks(task.subtasks.map((st) => (st.id === item.id ? { ...st, done: !st.done } : st)))}
                />
                <span className={`min-w-0 flex-1 text-sm ${item.done ? 'text-[var(--color-muted)] line-through' : ''}`}>{item.title}</span>
                <button
                  type="button"
                  className="px-1 text-xs text-[var(--color-muted)] opacity-0 hover:text-[var(--color-danger)] focus:opacity-100 group-hover:opacity-100"
                  aria-label={`Remove ${item.title}`}
                  onClick={() => setSubtasks(task.subtasks.filter((st) => st.id !== item.id))}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <input
            className="mt-1 w-full border-b border-dashed border-[var(--color-border)] bg-transparent py-1.5 text-sm outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)]"
            placeholder="+ Add subtask"
            value={newSubtask}
            onChange={(e) => setNewSubtask(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newSubtask.trim()) {
                e.preventDefault();
                setSubtasks([...task.subtasks, { id: newSubtaskId(), title: newSubtask.trim(), done: false }]);
                setNewSubtask('');
              }
            }}
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[13px]">
            <span className="font-semibold">Description</span>
            <span className="flex items-center gap-2 text-xs text-[var(--color-muted)]">
              <span className="hidden sm:inline">Markdown</span>
              {descMode === 'edit' && draft.description && (
                <button type="button" className="font-medium text-[var(--color-accent)] hover:underline" onClick={() => setDescMode('preview')}>
                  Done
                </button>
              )}
            </span>
          </div>
          {descMode === 'edit' ? (
            <MarkdownEditor
              value={draft.description}
              onChange={(v) => edit({ description: v })}
              rows={variant === 'drawer' ? 6 : 8}
              placeholder="Notes, acceptance criteria… (Markdown)"
            />
          ) : (
            <button
              type="button"
              className="block min-h-[64px] w-full rounded-lg border border-[var(--color-border)] bg-[#fafbfc] px-3 py-2.5 text-left transition hover:border-[var(--color-border-hover)] dark:bg-[var(--color-surface)]"
              onClick={() => setDescMode('edit')}
              title="Click to edit"
            >
              {draft.description ? (
                <MarkdownPreview content={draft.description} />
              ) : (
                <span className="text-sm text-[var(--color-muted)]">No description — click to add.</span>
              )}
            </button>
          )}
        </div>

        <AttachmentsPanel ownerType="task" ownerId={task.id} />

        {(['note', 'snippet'] as const).map((kind) => {
          const prefix = `${kind}:`;
          const mine = selectedResources.filter((k) => k.startsWith(prefix));
          const others = selectedResources.filter((k) => !k.startsWith(prefix));
          return (
            <div key={kind}>
              <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
                {kind === 'note' ? 'Notes' : 'Snippets'}
                {mine.length > 0 && <span className="font-normal text-[var(--color-muted)]">{mine.length}</span>}
              </div>
              <ResourceMultiSelect
                singleType
                options={resourceOptions.filter((o) => o.key.startsWith(prefix))}
                value={mine}
                addLabel={kind === 'note' ? '+ Link note' : '+ Link snippet'}
                placeholder={kind === 'note' ? 'Search notes…' : 'Search snippets…'}
                emptyText={kind === 'note' ? 'No notes linked' : 'No snippets linked'}
                onChange={(keys) =>
                  void run(() =>
                    hub.setTaskResources(
                      task.id,
                      [...others, ...keys].map((k) => {
                        const [resource_type, resource_id] = k.split(':') as ['note' | 'snippet', string];
                        return { resource_type, resource_id };
                      }),
                    ),
                  )
                }
              />
            </div>
          );
        })}

        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3 text-xs text-[var(--color-muted)]">
          <span>Created {formatDateTime(task.created_at)}</span>
          {otherWorkspaces.length > 0 && (
            <SelectDropdown
              aria-label="Move to workspace"
              variant="toolbar"
              value=""
              onChange={(wsId) => {
                const target = hub.workspaces.find((w) => w.id === wsId);
                if (!target) return;
                void saveNow({ workspace_id: wsId }, `Moved to ${target.name}`);
              }}
              options={[
                { value: '', label: 'Move to workspace…' },
                ...otherWorkspaces.map((w) => ({ value: w.id, label: w.name, color: w.color })),
              ]}
            />
          )}
          <button type="button" className="btn-ghost btn-sm ml-auto text-[var(--color-danger)]" onClick={() => void remove()}>
            Delete task
          </button>
        </div>
      </div>
    </div>
  );
}
