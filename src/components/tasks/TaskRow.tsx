'use client';

import Link from 'next/link';
import SchedulePill from '@/components/tasks/SchedulePill';
import TaskMeta, { type TaskExtras } from '@/components/tasks/TaskMeta';
import RowOverflowMenu, { type OverflowItem } from '@/components/ui/RowOverflowMenu';
import { formatDate } from '@/lib/dates';
import { isInMyDay } from '@/lib/schedule';
import type { Category, Project, Task } from '@/types/models';

type Props = {
  task: Task;
  taskKey: string;
  category?: Category;
  project?: Project;
  extras: TaskExtras;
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
  /** Row is the one open in the drawer. */
  active?: boolean;
  /** Compact row (title only), used beside the open drawer. */
  dense?: boolean;
  extraMenuItems?: OverflowItem[];
};

export default function TaskRow({
  task,
  taskKey,
  category,
  project,
  extras,
  workdayHours = 8,
  onToggleDone,
  onDuplicate,
  onDelete,
  onToggleMyDay,
  onOpen,
  selected = false,
  onSelect,
  focused = false,
  active = false,
  dense = false,
  extraMenuItems = [],
}: Props) {
  const done = task.status === 'done';
  const inMyDay = isInMyDay(task);
  const highlighted = active || focused || selected;

  const title = (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
      <span className="shrink-0 font-mono text-xs text-[var(--color-muted)]">{taskKey}</span>
      <span
        className={`min-w-0 text-sm transition-colors group-hover/title:text-[var(--color-accent)] ${active ? 'font-semibold text-[var(--color-accent)]' : 'font-medium'} ${
          done ? '!text-[var(--color-muted)]' : ''
        }`}
      >
        {task.title}
      </span>
    </span>
  );

  return (
    <li
      data-task-id={task.id}
      className={`group flex gap-3 border-b border-[#eef0f3] px-4 last:border-b-0 dark:border-[var(--color-border)] ${
        dense ? 'items-center py-3' : 'items-start py-3'
      } ${
        highlighted
          ? 'bg-[#f4f8ff] shadow-[inset_3px_0_0_var(--color-accent)] dark:bg-[var(--color-accent-soft)]'
          : 'hover:bg-[var(--color-hover)]'
      } ${onOpen ? 'cursor-pointer' : ''}`}
      onClick={(e) => {
        if (onSelect && (e.shiftKey || e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          onSelect(!selected, e.shiftKey);
          return;
        }
        // Click anywhere on the row opens the task (not on its own controls).
        const target = e.target as HTMLElement;
        if (!onOpen || target.closest('button, a, input, label, [role="menu"]')) return;
        if (window.getSelection()?.toString()) return; // selecting text, not clicking
        onOpen();
      }}
    >
      <input
        type="checkbox"
        className={dense ? '' : 'mt-[3px]'}
        checked={done}
        aria-label={done ? `Reopen ${taskKey}` : `Complete ${taskKey}`}
        onClick={(e) => e.stopPropagation()}
        onChange={() => onToggleDone(!done)}
      />
      <div className="min-w-0 flex-1">
        {onOpen ? (
          <button
            type="button"
            className="group/title block w-full text-left"
            onClick={(e) => {
              if (e.shiftKey || e.metaKey || e.ctrlKey) return;
              onOpen();
            }}
          >
            {title}
          </button>
        ) : (
          <Link href={`/tasks/${task.id}`} className="group/title block">
            {title}
          </Link>
        )}
        {!dense && (
          <TaskMeta task={task} category={category} project={project} extras={extras} workdayHours={workdayHours} />
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {done ? (
          <span className="hidden whitespace-nowrap text-xs text-[var(--color-muted)] sm:inline">
            ✓ {formatDate(task.completed_at ?? task.updated_at)}
          </span>
        ) : dense ? (
          task.recurrence && <span className="text-xs text-[var(--color-muted)]">↻</span>
        ) : (
          <SchedulePill task={task} />
        )}
        <span className={`${dense ? 'hidden' : ''} opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100`}>
          <RowOverflowMenu
            items={[
              { label: 'Open', ...(onOpen ? { onClick: onOpen } : { href: `/tasks/${task.id}` }) },
              { label: 'Open full page', href: `/tasks/${task.id}` },
              ...(onToggleMyDay && !done
                ? [{ label: inMyDay ? 'Remove from My day' : 'Add to My day', onClick: onToggleMyDay }]
                : []),
              ...(onSelect ? [{ label: selected ? 'Deselect' : 'Select', onClick: () => onSelect(!selected, false) }] : []),
              ...extraMenuItems,
              { label: 'Duplicate', onClick: onDuplicate },
              { label: 'Delete…', onClick: onDelete, danger: true },
            ]}
          />
        </span>
      </div>
    </li>
  );
}
