'use client';

import Link from 'next/link';
import ProjectChip from '@/components/projects/ProjectChip';
import SchedulePill from '@/components/tasks/SchedulePill';
import { PriorityBadge, StatusBadge } from '@/components/tasks/StatusBadge';
import CategoryChip from '@/components/ui/CategoryChip';
import RowOverflowMenu, { type OverflowItem } from '@/components/ui/RowOverflowMenu';
import { formatDate } from '@/lib/dates';
import { recurrenceLabel } from '@/lib/recurrence';
import { effortLabel, isInMyDay } from '@/lib/schedule';
import type { Category, Project, Task } from '@/types/models';

type Props = {
  task: Task;
  taskKey: string;
  category?: Category;
  project?: Project;
  linkCount?: number;
  workdayHours?: number;
  onToggleDone: (done: boolean) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onToggleMyDay?: () => void;
  /** Open in the drawer instead of navigating. */
  onOpen?: () => void;
  selected?: boolean;
  onSelect?: (selected: boolean, shift: boolean) => void;
  focused?: boolean;
  extraMenuItems?: OverflowItem[];
};

function SunIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M5.6 18.4l1.1-1.1M17.3 6.7l1.1-1.1"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function TaskRow({
  task,
  taskKey,
  category,
  project,
  linkCount = 0,
  workdayHours = 8,
  onToggleDone,
  onDuplicate,
  onDelete,
  onToggleMyDay,
  onOpen,
  selected = false,
  onSelect,
  focused = false,
  extraMenuItems = [],
}: Props) {
  const done = task.status === 'done';
  const inMyDay = isInMyDay(task);
  const showRail = Boolean(category && !done);
  const showPriority = !done && task.priority !== 'medium';
  const showStatus = !done && task.status !== 'todo';
  const effort = effortLabel(task.estimate_minutes, workdayHours);
  const subDone = task.subtasks.filter((s) => s.done).length;

  const title = (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="shrink-0 font-mono text-xs text-[var(--color-muted)]">{taskKey}</span>
      <span className={`min-w-0 font-medium ${done ? 'text-[var(--color-muted)] line-through' : ''}`}>
        {task.title}
      </span>
    </span>
  );

  return (
    <li
      data-task-id={task.id}
      className={`group flex items-start gap-3 border-l-[3px] py-3 pl-3.5 pr-4 hover:bg-[var(--color-surface)] ${
        selected ? 'bg-[var(--color-accent-soft)]/60' : ''
      } ${focused ? 'outline outline-2 -outline-offset-2 outline-[var(--color-accent)]/50' : ''}`}
      style={{ borderLeftColor: showRail ? category!.color : 'transparent' }}
    >
      {onSelect && (
        <input
          type="checkbox"
          className={`mt-1 ${selected ? '' : 'opacity-40 group-hover:opacity-100'}`}
          checked={selected}
          aria-label={`Select ${task.title}`}
          onClick={(e) => onSelect(!selected, e.shiftKey)}
          onChange={() => undefined}
        />
      )}
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 text-[10px] transition ${
          done
            ? 'border-[var(--color-success)] bg-[var(--color-success)] text-white'
            : 'border-[var(--color-border)] hover:border-[var(--color-success)]'
        }`}
        aria-label={done ? `Reopen ${task.title}` : `Complete ${task.title}`}
        onClick={() => onToggleDone(!done)}
      >
        {done ? '✓' : ''}
      </button>
      <div className="min-w-0 flex-1">
        {onOpen ? (
          <button type="button" className="block w-full text-left" onClick={onOpen}>
            {title}
          </button>
        ) : (
          <Link href={`/tasks/${task.id}`} className="block">
            {title}
          </Link>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {project && <ProjectChip project={project} />}
          {category && <CategoryChip name={category.name} color={category.color} />}
          {showPriority &&
            (task.priority === 'high' ? (
              <span className="inline-flex items-center gap-0.5 text-xs font-medium text-[var(--color-warning)]">
                ⚑ High
              </span>
            ) : (
              <PriorityBadge priority={task.priority} />
            ))}
          {showStatus && <StatusBadge status={task.status} />}
          {task.waiting_on && !done && (
            <span className="text-xs text-[var(--color-warning)]">⏳ {task.waiting_on}</span>
          )}
          {effort && <span className="text-xs text-[var(--color-muted)]">Effort {effort}</span>}
          {task.subtasks.length > 0 && (
            <span className="text-xs tabular-nums text-[var(--color-muted)]">
              ☑ {subDone}/{task.subtasks.length}
            </span>
          )}
          {linkCount > 0 && (
            <span className="text-xs text-[var(--color-muted)]" title="Git / external links">
              ⑂ {linkCount}
            </span>
          )}
          {task.recurrence && (
            <span className="text-xs text-[var(--color-muted)]" title={recurrenceLabel(task.recurrence)}>
              ↻ {recurrenceLabel(task.recurrence)}
            </span>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {done ? (
          <span className="hidden px-1 text-xs text-[var(--color-muted)] sm:inline">
            Completed {formatDate(task.completed_at ?? task.updated_at)}
          </span>
        ) : (
          <>
            <SchedulePill task={task} />
            {onToggleMyDay && (
              <button
                type="button"
                className={`hidden h-8 w-8 items-center justify-center rounded-lg transition sm:inline-flex ${
                  inMyDay
                    ? 'text-[var(--color-warning)] hover:bg-[var(--color-warning)]/10'
                    : 'text-[var(--color-muted)] hover:bg-[var(--color-chip)] hover:text-[var(--color-ink)]'
                }`}
                aria-label={inMyDay ? 'Remove from My day' : 'Add to My day'}
                title={inMyDay ? 'Remove from My day' : 'Add to My day'}
                onClick={onToggleMyDay}
              >
                <SunIcon />
              </button>
            )}
          </>
        )}
        <RowOverflowMenu
          items={[
            { label: 'Open', ...(onOpen ? { onClick: onOpen } : { href: `/tasks/${task.id}` }) },
            { label: 'Open full page', href: `/tasks/${task.id}` },
            ...extraMenuItems,
            { label: 'Duplicate', onClick: onDuplicate },
            { label: 'Delete…', onClick: onDelete, danger: true },
          ]}
        />
      </div>
    </li>
  );
}
