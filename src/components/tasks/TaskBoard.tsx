'use client';

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { useMemo, useState } from 'react';
import SchedulePill from '@/components/tasks/SchedulePill';
import { GitChips, toneBg, toneText, type TaskExtras } from '@/components/tasks/TaskMeta';
import CategoryChip from '@/components/ui/CategoryChip';
import RowOverflowMenu from '@/components/ui/RowOverflowMenu';
import { addDays, calendarDateInAppTz, priorityRank, todayDate } from '@/lib/dates';
import { useHub } from '@/lib/hub/HubProvider';
import { compareByTime } from '@/lib/schedule';
import { toastError, toastSuccess, toastUndo } from '@/lib/toast';
import type { Task, TaskStatus } from '@/types/models';

export type BoardGroup = 'status' | 'project';

type Column = { id: string; title: string; color?: string; tasks: Task[]; hint?: string };

const STATUS_COLUMNS: { id: TaskStatus; title: string }[] = [
  { id: 'todo', title: 'Todo' },
  { id: 'in_progress', title: 'In progress' },
  { id: 'blocked', title: 'On hold' },
  { id: 'done', title: 'Done' },
];

const STATUS_DOT: Record<string, string> = {
  todo: '#64748b',
  in_progress: 'var(--color-accent)',
  blocked: 'var(--color-danger)',
  done: 'var(--color-success)',
};

function sortCards(a: Task, b: Task) {
  const pr = priorityRank(a.priority) - priorityRank(b.priority);
  if (pr) return pr;
  const ad = a.due_date ?? '9999-12-31';
  const bd = b.due_date ?? '9999-12-31';
  if (ad !== bd) return ad.localeCompare(bd);
  return compareByTime(a, b);
}

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

type CardProps = {
  task: Task;
  extras: TaskExtras;
  moveTargets: { id: string; title: string }[];
  onMove: (columnId: string) => void;
  onOpen: () => void;
};

function CardBody({ task, extras, moveTargets, onMove, onOpen }: CardProps) {
  const hub = useHub();
  const project = hub.getProject(task.project_id);
  const category = hub.getCategory(task.category_id);
  const done = task.status === 'done';
  const subDone = task.subtasks.filter((s) => s.done).length;
  const branch = extras.links.find((l) => l.kind === 'branch');
  const prs = extras.links.filter((l) => l.kind === 'pull_request');

  if (done) {
    const day = calendarDateInAppTz(task.completed_at ?? task.updated_at);
    const [y, m, d] = day.split('-').map(Number);
    const wd = WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return (
      <button type="button" className="block w-full text-left" onClick={onOpen} onPointerDown={(e) => e.stopPropagation()}>
        <span className="block font-mono text-xs text-[var(--color-muted)]">
          {hub.taskKey(task)} · ✓ {day === todayDate() ? 'Today' : wd}
        </span>
        <span className="mt-1.5 block text-sm text-[var(--color-muted)]">{task.title}</span>
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-mono text-[var(--color-muted)]">{hub.taskKey(task)}</span>
        <span className="flex items-center gap-1">
          <SchedulePill task={task} compact />
          {moveTargets.length > 0 && (
            <span onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} className="-my-1 -mr-1">
              <RowOverflowMenu
                label="Card actions"
                items={[
                  { label: 'Open', onClick: onOpen },
                  ...moveTargets.map((t) => ({ label: `Move to ${t.title}`, onClick: () => onMove(t.id) })),
                ]}
              />
            </span>
          )}
        </span>
      </div>
      <button
        type="button"
        className="text-left text-sm font-medium leading-[1.35] hover:text-[var(--color-accent)]"
        onClick={onOpen}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {task.title}
      </button>
      {(project || category || task.priority === 'high' || task.priority === 'urgent') && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {project && (
            <span className="rounded-md px-[7px] py-px" style={{ color: toneText(project.color), background: toneBg(project.color) }}>
              {project.name}
            </span>
          )}
          {category && <CategoryChip name={category.name} color={category.color} />}
          {task.priority === 'high' && <span className="font-medium text-[#9a4a00] dark:text-[var(--color-warning)]">High</span>}
          {task.priority === 'urgent' && <span className="font-medium text-[var(--color-danger)]">Urgent</span>}
        </div>
      )}
      {branch?.ref && (
        <div className="truncate font-mono text-xs text-[var(--color-chip-text)]" title={branch.ref}>
          ⎇ {branch.ref}
        </div>
      )}
      {task.waiting_on && <div className="text-xs text-[var(--color-muted)]">Waiting on: {task.waiting_on}</div>}
      {(prs.length > 0 || task.subtasks.length > 0 || extras.fileCount > 0) && (
        <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--color-muted)]">
          <GitChips links={prs} max={1} />
          {task.subtasks.length > 0 && (
            <span className="tabular-nums">
              ☑ {subDone}/{task.subtasks.length}
            </span>
          )}
          {extras.fileCount > 0 && (
            <span>
              {extras.fileCount} file{extras.fileCount === 1 ? '' : 's'}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

const cardClass =
  'relative rounded-[10px] border border-[var(--color-border)] bg-[var(--color-panel)] p-3 transition hover:border-[var(--color-border-hover)] hover:shadow-[0_2px_8px_rgba(21,26,35,.08)]';

function Card(props: CardProps) {
  const { task } = props;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={(e) => {
        // Click (not drag) anywhere on the card opens it.
        if ((e.target as HTMLElement).closest('button, a, input, [role="menu"]')) return;
        props.onOpen();
      }}
      className={`${cardClass} cursor-pointer touch-manipulation active:cursor-grabbing ${
        isDragging ? 'opacity-30' : ''
      } ${task.status === 'done' ? 'opacity-75' : ''}`}
    >
      <CardBody {...props} />
    </div>
  );
}

function ColumnView({
  column,
  dragging,
  onAdd,
  footer,
  children,
}: {
  column: Column;
  dragging: boolean;
  onAdd?: (title: string) => Promise<void>;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const isDone = column.id === 'status:done';
  const dropZone = isDone && dragging;
  return (
    <section
      ref={setNodeRef}
      className={`flex w-[85vw] max-w-[340px] shrink-0 snap-start flex-col gap-2.5 rounded-xl sm:w-auto sm:max-w-none ${
        dropZone || isOver
          ? 'border-2 border-dashed border-[var(--color-accent)] bg-[#f4f8ff] p-2 dark:bg-[var(--color-accent-soft)]'
          : 'bg-[#f1f3f6] p-2.5 dark:bg-[var(--color-surface)]'
      }`}
      aria-label={column.title}
    >
      <header className="flex items-center gap-2 px-1 py-0.5">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: column.color ?? '#64748b' }} aria-hidden />
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">
          {column.title}
          {column.hint && <span className="ml-1 text-xs font-normal text-[var(--color-muted)]">{column.hint}</span>}
        </h3>
        <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2 py-px text-xs tabular-nums text-[var(--color-muted)]">
          {column.tasks.length}
        </span>
        {onAdd && (
          <button
            type="button"
            className="flex h-[26px] w-[26px] items-center justify-center rounded-md text-lg leading-none text-[var(--color-muted)] hover:bg-[var(--color-panel)] hover:text-[var(--color-ink)]"
            aria-label={`Add task to ${column.title}`}
            onClick={() => setAdding((v) => !v)}
          >
            +
          </button>
        )}
      </header>
      {adding && onAdd && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!title.trim()) return;
            await onAdd(title.trim());
            setTitle('');
          }}
        >
          <input
            autoFocus
            className="input"
            placeholder="Task title, then Enter"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setAdding(false);
                setTitle('');
              }
            }}
            onBlur={() => !title.trim() && setAdding(false)}
          />
        </form>
      )}
      {dropZone && (
        <div className="rounded-[10px] border-[1.5px] border-dashed border-[#9dbcf5] bg-[var(--color-panel)] p-4 text-center text-[13px] font-medium text-[var(--color-accent)]">
          Drop to complete
        </div>
      )}
      <div className="flex min-h-[60px] flex-1 flex-col gap-2.5">
        {children}
        {column.tasks.length === 0 && !dropZone && (
          <p className="rounded-[10px] border border-dashed border-[#d5dae2] px-3 py-5 text-center text-xs text-[var(--color-muted)] dark:border-[var(--color-border)]">
            Nothing here
          </p>
        )}
      </div>
      {footer}
    </section>
  );
}

/**
 * Board for one person: columns by status (Done shows the last 7 days) or by
 * project. Drag to move; on phones use the card menu → Move to.
 */
export default function TaskBoard({
  tasks,
  group,
  onOpen,
  extras,
  onShowCompleted,
}: {
  tasks: Task[];
  group: BoardGroup;
  onOpen: (id: string) => void;
  extras: Map<string, TaskExtras>;
  onShowCompleted?: () => void;
}) {
  const hub = useHub();
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  const columns = useMemo<Column[]>(() => {
    const weekAgo = addDays(todayDate(), -6);
    const visible = tasks.filter((t) => {
      if (t.archived_at || t.status === 'cancelled') return false;
      if (t.status !== 'done') return true;
      return calendarDateInAppTz(t.completed_at ?? t.updated_at) >= weekAgo;
    });
    if (group === 'project') {
      const open = visible.filter((t) => t.status !== 'done');
      const projects = hub.listProjects();
      return [
        ...projects.map((p) => ({
          id: `project:${p.id}`,
          title: p.name,
          color: p.color,
          tasks: open.filter((t) => t.project_id === p.id).sort(sortCards),
        })),
        { id: 'project:none', title: 'No project', tasks: open.filter((t) => !t.project_id || !projects.some((p) => p.id === t.project_id)).sort(sortCards) },
      ];
    }
    return STATUS_COLUMNS.map((c) => ({
      id: `status:${c.id}`,
      title: c.title,
      color: STATUS_DOT[c.id],
      hint: c.id === 'done' ? 'last 7 days' : undefined,
      tasks: visible
        .filter((t) => t.status === c.id)
        .sort(c.id === 'done' ? (a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? '') : sortCards),
    }));
  }, [tasks, group, hub]);

  async function move(task: Task, columnId: string) {
    const [kind, value] = columnId.split(':');
    try {
      if (kind === 'status') {
        const status = value as TaskStatus;
        if (status === task.status) return;
        const prev = { status: task.status, completed_at: task.completed_at };
        await hub.updateTask(task.id, { status });
        const title = STATUS_COLUMNS.find((c) => c.id === status)?.title ?? status;
        toastUndo(`${hub.taskKey(task)} → ${title}`, async () => {
          await hub.updateTask(task.id, prev);
        });
      } else {
        const projectId = value === 'none' ? null : value;
        if (projectId === task.project_id) return;
        const prev = task.project_id;
        await hub.updateTask(task.id, { project_id: projectId });
        toastUndo(`${hub.taskKey(task)} → ${hub.getProject(projectId)?.name ?? 'No project'}`, async () => {
          await hub.updateTask(task.id, { project_id: prev });
        });
      }
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not move task');
    }
  }

  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id));
  }

  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    if (!e.over) return;
    const task = hub.getTask(String(e.active.id));
    if (task) void move(task, String(e.over.id));
  }

  const active = activeId ? hub.getTask(activeId) : null;

  const noExtras: TaskExtras = { links: [], fileCount: 0, resourceCount: 0 };
  const doneTotal = tasks.filter((t) => t.status === 'done' && !t.archived_at).length;

  async function addToColumn(columnId: string, title: string) {
    const [kind, value] = columnId.split(':');
    try {
      const task = await hub.createTask({
        title,
        ...(kind === 'status' ? { status: value as TaskStatus } : { project_id: value === 'none' ? null : value }),
      });
      toastSuccess(`${hub.taskKey(task)} created`);
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not create task');
    }
  }

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
      <div
        className="-mx-3 flex snap-x snap-mandatory items-start gap-3.5 overflow-x-auto px-3 pb-4 sm:mx-0 sm:grid sm:snap-none sm:px-0"
        style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(220px, 1fr))` }}
      >
        {columns.map((col) => (
          <ColumnView
            key={col.id}
            column={col}
            dragging={!!activeId}
            onAdd={col.id === 'status:done' ? undefined : (title) => addToColumn(col.id, title)}
            footer={
              col.id === 'status:done' && onShowCompleted && doneTotal > 0 ? (
                <button type="button" className="p-1 text-center text-[13px] text-[var(--color-accent)] hover:underline" onClick={onShowCompleted}>
                  Show all completed ({doneTotal})
                </button>
              ) : null
            }
          >
            {col.tasks.map((t) => (
              <Card
                key={t.id}
                task={t}
                extras={extras.get(t.id) ?? noExtras}
                onOpen={() => onOpen(t.id)}
                moveTargets={columns.filter((c) => c.id !== col.id).map((c) => ({ id: c.id, title: c.title }))}
                onMove={(id) => void move(t, id)}
              />
            ))}
          </ColumnView>
        ))}
      </div>
      <DragOverlay>
        {active ? (
          <div className={`${cardClass} -rotate-2 border-[var(--color-accent)] shadow-[0_14px_30px_rgba(21,26,35,.18)]`}>
            <CardBody task={active} extras={extras.get(active.id) ?? noExtras} moveTargets={[]} onMove={() => undefined} onOpen={() => undefined} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
