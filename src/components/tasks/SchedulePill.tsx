'use client';

import { formatDate, todayDate } from '@/lib/dates';
import {
  dayOfSpan,
  hasEnded,
  isHappeningNow,
  isMultiDay,
  isOpen,
  isTaskOverdue,
  spanLabel,
  timeLabel,
} from '@/lib/schedule';
import type { Task } from '@/types/models';

const base = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium';

/**
 * One compact pill summarising when a task happens:
 * overdue · time range today · "Day 2 of 4" · span · due date.
 */
export default function SchedulePill({ task, compact = false }: { task: Task; compact?: boolean }) {
  const today = todayDate();
  const open = isOpen(task);
  const time = timeLabel(task);

  if (open && isTaskOverdue(task, today)) {
    return (
      <span className={`${base} bg-[var(--color-danger-soft)] text-[var(--color-danger)]`}>
        Overdue · {formatDate(task.due_date)}
      </span>
    );
  }

  const span = dayOfSpan(task, today);
  if (span) {
    return (
      <span className={`${base} bg-[var(--color-accent-soft)] text-[var(--color-accent)]`} title={spanLabel(task)}>
        {compact ? `Day ${span.n}/${span.total}` : `Day ${span.n} of ${span.total}`}
        {time && !compact ? ` · ${time}` : ''}
      </span>
    );
  }

  if (task.due_date === today || (task.start_date === today && !isMultiDay(task))) {
    if (time) {
      const now = isHappeningNow(task);
      const ended = hasEnded(task);
      return (
        <span
          className={`${base} tabular-nums ${
            now
              ? 'bg-[var(--color-success-soft)] text-[var(--color-success)]'
              : ended
                ? 'bg-[var(--color-chip)] text-[var(--color-muted)]'
                : 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]'
          }`}
        >
          {now ? 'Now · ' : ''}
          {time}
        </span>
      );
    }
    return <span className={`${base} bg-[var(--color-warning)]/15 text-[var(--color-warning)]`}>Today</span>;
  }

  if (!task.due_date && !task.start_date) return null;

  return (
    <span className="whitespace-nowrap text-xs text-[var(--color-muted)]">
      {spanLabel(task)}
      {time ? ` · ${time}` : ''}
    </span>
  );
}
