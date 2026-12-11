'use client';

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
  formatDateTime,
  todayDate,
} from '@/lib/dates';
import { branchName } from '@/lib/gitLinks';
import { useHub } from '@/lib/hub/HubProvider';
import { RECURRENCE_OPTIONS, recurrenceKey } from '@/lib/recurrence';
import { effortLabel, parseEffort, validateSchedule } from '@/lib/schedule';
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
  pull_request: 'PR',
  branch: '⑂',
  commit: '#',
  issue: '!',
  url: '↗',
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
}: {
  task: Task;
  onDeleted?: () => void;
  variant?: 'page' | 'drawer';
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
    if (!window.confirm(`Delete ${key} “${task.title}”? This cannot be undone.`)) return;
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

  const statusText =
    saveState === 'saving'
      ? 'Saving…'
      : saveState === 'error'
        ? 'Not saved'
        : saveState === 'saved'
          ? 'Saved'
          : `Updated ${formatDateTime(task.updated_at)}`;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-muted)]">
        <span className="rounded-md bg-[var(--color-chip)] px-1.5 py-0.5 font-mono font-semibold text-[var(--color-ink)]">
          {key}
        </span>
        {project && <span>· {project.name}</span>}
        <span aria-live="polite" className={saveState === 'error' ? 'text-[var(--color-danger)]' : ''}>
          · {statusText}
        </span>
        <span className="ml-auto flex gap-1.5">
          {!done ? (
            <button
              type="button"
              className="btn-secondary min-h-8 px-3 py-1 text-xs"
              onClick={() => void saveNow({ status: 'done' }, 'Task completed')}
            >
              ✓ Mark done
            </button>
          ) : (
            <button
              type="button"
              className="btn-secondary min-h-8 px-3 py-1 text-xs"
              onClick={() => void saveNow({ status: 'todo' }, 'Task reopened')}
            >
              Reopen
            </button>
          )}
        </span>
      </div>

      <textarea
        className={`w-full resize-none bg-transparent font-semibold tracking-tight outline-none ${
          variant === 'drawer' ? 'text-xl' : 'text-2xl'
        }`}
        rows={Math.min(4, Math.max(1, Math.ceil(draft.title.length / 60)))}
        value={draft.title}
        aria-label="Title"
        placeholder="Task title"
        onChange={(e) => edit({ title: e.target.value.replace(/\n/g, ' ') })}
        onBlur={() => void flush()}
      />
      {!draft.title.trim() && <p className="-mt-4 text-xs text-[var(--color-danger)]">Title is required</p>}

      <div className={`grid gap-4 ${variant === 'drawer' ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
        <div>
          <label className="label">Status</label>
          <SelectDropdown
            aria-label="Status"
            value={task.status}
            onChange={(v) => void saveNow({ status: v as TaskStatus })}
            options={TASK_STATUSES.map((s) => ({ value: s, label: formatTaskStatus(s) }))}
          />
        </div>
        <div>
          <label className="label">Priority</label>
          <SelectDropdown
            aria-label="Priority"
            value={task.priority}
            onChange={(v) => void saveNow({ priority: v as Priority })}
            options={PRIORITIES.map((p) => ({ value: p, label: formatPriority(p) }))}
          />
        </div>
        <div>
          <label className="label">Project</label>
          <ProjectSelect value={task.project_id ?? ''} onChange={(v) => void saveNow({ project_id: v || null })} />
        </div>
        <div>
          <label className="label">Category</label>
          <CategorySelect
            entityType="task"
            value={task.category_id ?? ''}
            onChange={(v) => void saveNow({ category_id: v || null })}
          />
        </div>
      </div>

      <div>
        <label className="label">When</label>
        <WhenPicker value={draft.schedule} onChange={(schedule) => edit({ schedule })} />
      </div>

      <div className={`grid gap-4 ${variant === 'drawer' ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
        <div>
          <label className="label" htmlFor="task-effort">
            Effort
          </label>
          <input
            id="task-effort"
            className={`input ${effortInvalid ? 'border-[var(--color-danger)]' : ''}`}
            placeholder="e.g. 45m, 6h, 1d"
            value={draft.effort}
            onChange={(e) => edit({ effort: e.target.value })}
            onBlur={() => void flush()}
          />
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            {effortInvalid ? 'Use m, h or d (1d = ' + prefs.workdayHours + 'h)' : 'Work time, separate from dates'}
          </p>
        </div>
        <div>
          <label className="label">Repeats</label>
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
        <div className={variant === 'drawer' ? 'sm:col-span-2' : ''}>
          <label className="label" htmlFor="task-waiting">
            Waiting on
          </label>
          <input
            id="task-waiting"
            className="input"
            placeholder="Person or thing (optional)"
            value={draft.waiting_on}
            onChange={(e) => edit({ waiting_on: e.target.value })}
            onBlur={() => void flush()}
          />
        </div>
      </div>

      {done && (
        <div className="max-w-xs">
          <label className="label" htmlFor="task-completed">
            Completed on
          </label>
          <input
            id="task-completed"
            type="date"
            className="input"
            value={task.completed_at ? calendarDateInAppTz(task.completed_at) : todayDate()}
            max={todayDate()}
            onChange={(e) =>
              e.target.value && void saveNow({ completed_at: dateToCompletedAtIso(e.target.value) })
            }
          />
          <div className="mt-2 flex gap-1.5">
            {[
              { label: 'Today', value: todayDate() },
              { label: 'Yesterday', value: addDays(todayDate(), -1) },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                className="rounded-lg border border-[var(--color-border)] px-2.5 py-1 text-xs text-[var(--color-muted)] hover:text-[var(--color-ink)]"
                onClick={() => void saveNow({ completed_at: dateToCompletedAtIso(o.value) })}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <label className="label mb-0">Description</label>
          <div className="inline-flex rounded-xl border border-[var(--color-border)] bg-[var(--color-chip)] p-0.5">
            {(['edit', 'preview'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`min-h-7 rounded-lg px-3 py-0.5 text-xs font-medium ${
                  descMode === m ? 'bg-[var(--color-panel)] text-[var(--color-ink)] shadow-sm' : 'text-[var(--color-muted)]'
                }`}
                onClick={() => setDescMode(m)}
              >
                {m === 'edit' ? 'Write' : 'Preview'}
              </button>
            ))}
          </div>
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
            className="block min-h-[80px] w-full rounded-xl border border-[var(--color-border)] p-3 text-left"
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

      <div>
        <label className="label">
          Subtasks{task.subtasks.length ? ` · ${subDone} of ${task.subtasks.length}` : ''}
        </label>
        <ul className="space-y-0.5">
          {task.subtasks.map((item) => (
            <li key={item.id} className="group flex items-center gap-2 rounded-lg px-1 py-1">
              <input
                type="checkbox"
                checked={item.done}
                aria-label={item.title}
                onChange={() =>
                  setSubtasks(task.subtasks.map((s) => (s.id === item.id ? { ...s, done: !s.done } : s)))
                }
              />
              <span className={`min-w-0 flex-1 text-sm ${item.done ? 'text-[var(--color-muted)] line-through' : ''}`}>
                {item.title}
              </span>
              <button
                type="button"
                className="px-1 text-xs text-[var(--color-muted)] opacity-0 hover:text-[var(--color-danger)] group-hover:opacity-100 focus:opacity-100"
                aria-label={`Remove ${item.title}`}
                onClick={() => setSubtasks(task.subtasks.filter((s) => s.id !== item.id))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <input
          className="input mt-1"
          placeholder="Add subtask and press Enter"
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
        <div className="mb-2 flex items-center justify-between gap-2">
          <label className="label mb-0">Git & links</label>
          <button
            type="button"
            className="rounded-md px-1.5 py-0.5 text-xs font-medium text-[var(--color-accent)] hover:bg-[var(--color-accent-soft)]"
            onClick={() => void copyBranch()}
            title={branchName(key, task.title)}
          >
            Copy branch name
          </button>
        </div>
        {links.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-1.5">
            {links.map((l) => (
              <li
                key={l.id}
                className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[var(--color-border)] py-1 pl-2 pr-1 text-xs"
              >
                <span className="font-semibold text-[var(--color-muted)]">{LINK_ICONS[l.kind]}</span>
                <a
                  href={l.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="truncate font-medium hover:underline"
                  title={l.url}
                >
                  {l.repo ? `${l.repo} · ` : ''}
                  {l.title ?? l.url}
                </a>
                <button
                  type="button"
                  className="rounded px-1 text-[var(--color-muted)] hover:text-[var(--color-danger)]"
                  aria-label={`Remove link ${l.title ?? l.url}`}
                  onClick={() => void run(() => hub.removeTaskLink(l.id))}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <input
            className="input flex-1"
            placeholder="Paste a PR, branch, commit or any URL"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void addLink();
              }
            }}
          />
          <button type="button" className="btn-secondary" onClick={() => void addLink()} disabled={!linkUrl.trim()}>
            Add
          </button>
        </div>
      </div>

      <div>
        <label className="label">Related notes & snippets</label>
        <ResourceMultiSelect
          options={resourceOptions}
          value={selectedResources}
          onChange={(keys) =>
            void run(() =>
              hub.setTaskResources(
                task.id,
                keys.map((k) => {
                  const [resource_type, resource_id] = k.split(':') as ['note' | 'snippet', string];
                  return { resource_type, resource_id };
                }),
              ),
            )
          }
        />
      </div>

      <AttachmentsPanel ownerType="task" ownerId={task.id} />

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-4 text-xs text-[var(--color-muted)]">
        <span>Created {formatDateTime(task.created_at)}</span>
        {otherWorkspaces.length > 0 && (
          <SelectDropdown
            aria-label="Move to workspace"
            value=""
            onChange={(wsId) => {
              const ws = hub.workspaces.find((w) => w.id === wsId);
              if (!ws) return;
              void saveNow({ workspace_id: wsId }, `Moved to ${ws.name}`);
            }}
            options={[
              { value: '', label: 'Move to workspace…' },
              ...otherWorkspaces.map((w) => ({ value: w.id, label: w.name, color: w.color })),
            ]}
          />
        )}
        <button
          type="button"
          className="ml-auto rounded-md px-2 py-1 font-medium text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)]"
          onClick={() => void remove()}
        >
          Delete task
        </button>
      </div>
    </div>
  );
}
