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
import ProjectChip from '@/components/projects/ProjectChip';
import SchedulePill from '@/components/tasks/SchedulePill';
import CategoryChip from '@/components/ui/CategoryChip';
import RowOverflowMenu from '@/components/ui/RowOverflowMenu';
import { addDays, calendarDateInAppTz, priorityRank, todayDate } from '@/lib/dates';
import { useHub } from '@/lib/hub/HubProvider';
import { compareByTime, effortLabel, isTaskOverdue } from '@/lib/schedule';
import { toastError, toastUndo } from '@/lib/toast';
import type { Task, TaskStatus } from '@/types/models';

export type BoardGroup = 'status' | 'project';

type Column = { id: string; title: string; color?: string; tasks: Task[]; hint?: string };

const STATUS_COLUMNS: { id: TaskStatus; title: string }[] = [
  { id: 'todo', title: 'Todo' },
  { id: 'in_progress', title: 'In progress' },
  { id: 'blocked', title: 'Blocked' },
  { id: 'done', title: 'Done' },
];

const PRIORITY_BAR: Record<Task['priority'], string> = {
  urgent: 'var(--color-priority-urgent)',
  high: 'var(--color-priority-high)',
  medium: 'transparent',
  low: 'transparent',
};

function sortCards(a: Task, b: Task) {
  const pr = priorityRank(a.priority) - priorityRank(b.priority);
  if (pr) return pr;
  const ad = a.due_date ?? '9999-12-31';
  const bd = b.due_date ?? '9999-12-31';
  if (ad !== bd) return ad.localeCompare(bd);
  return compareByTime(a, b);
}

type CardProps = {
  task: Task;
  moveTargets: { id: string; title: string }[];
  onMove: (columnId: string) => void;
  onOpen: () => void;
};

function CardBody({ task, moveTargets, onMove, onOpen }: CardProps) {
  const hub = useHub();
  const project = hub.getProject(task.project_id);
  const category = hub.getCategory(task.category_id);
  const effort = effortLabel(task.estimate_minutes);
  const done = task.status === 'done';
  return (
    <>
      <div className="flex items-start gap-2">
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={onOpen}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span className="block font-mono text-[11px] text-[var(--color-muted)]">{hub.taskKey(task)}</span>
          <span className={`mt-0.5 block text-sm font-medium leading-snug ${done ? 'text-[var(--color-muted)] line-through' : ''}`}>
            {task.title}
          </span>
        </button>
        {moveTargets.length > 0 && (
          <div onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            <RowOverflowMenu
              label="Card actions"
              items={[
                { label: 'Open', onClick: onOpen },
                ...moveTargets.map((t) => ({ label: `Move to ${t.title}`, onClick: () => onMove(t.id) })),
              ]}
            />
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {project && <ProjectChip project={project} />}
        {category && <CategoryChip name={category.name} color={category.color} />}
        {!done && <SchedulePill task={task} compact />}
        {effort && <span className="text-[11px] text-[var(--color-muted)]">{effort}</span>}
        {task.subtasks.length > 0 && (
          <span className="text-[11px] tabular-nums text-[var(--color-muted)]">
            ☑ {task.subtasks.filter((s) => s.done).length}/{task.subtasks.length}
          </span>
        )}
        {task.waiting_on && !done && <span className="text-[11px] text-[var(--color-warning)]">⏳ {task.waiting_on}</span>}
      </div>
    </>
  );
}

const cardClass =
  'relative rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-3 shadow-sm';

function Card(props: CardProps) {
  const { task } = props;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`${cardClass} cursor-grab touch-manipulation transition active:cursor-grabbing ${
        isDragging ? 'opacity-30' : ''
      } ${isTaskOverdue(task) ? 'border-[var(--color-danger)]/40' : ''}`}
      style={{ borderLeft: `3px solid ${PRIORITY_BAR[task.priority]}` }}
    >
      <CardBody {...props} />
    </div>
  );
}

function ColumnView({
  column,
  children,
}: {
  column: Column;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  return (
    <section
      ref={setNodeRef}
      className={`flex w-[85vw] max-w-[320px] shrink-0 snap-start flex-col rounded-2xl border p-2 sm:w-[300px] ${
        isOver ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]/50' : 'border-transparent bg-[var(--color-surface)]'
      }`}
      aria-label={column.title}
    >
      <header className="flex items-center gap-2 px-1.5 pb-2 pt-1">
        {column.color && <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: column.color }} aria-hidden />}
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted)]">{column.title}</h3>
        <span className="text-xs tabular-nums text-[var(--color-muted)]">{column.tasks.length}</span>
        {column.hint && <span className="ml-auto text-[11px] text-[var(--color-muted)]">{column.hint}</span>}
      </header>
      <div className="flex min-h-[80px] flex-1 flex-col gap-2">
        {children}
        {column.tasks.length === 0 && (
          <p className="rounded-xl border border-dashed border-[var(--color-border)] px-3 py-6 text-center text-xs text-[var(--color-muted)]">
            Drop here
          </p>
        )}
      </div>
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
}: {
  tasks: Task[];
  group: BoardGroup;
  onOpen: (id: string) => void;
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

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
      <div className="-mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-4 sm:mx-0 sm:snap-none sm:px-0">
        {columns.map((col) => (
          <ColumnView key={col.id} column={col}>
            {col.tasks.map((t) => (
              <Card
                key={t.id}
                task={t}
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
          <div className={`${cardClass} rotate-1 shadow-lg`} style={{ borderLeft: `3px solid ${PRIORITY_BAR[active.priority]}` }}>
            <CardBody task={active} moveTargets={[]} onMove={() => undefined} onOpen={() => undefined} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
