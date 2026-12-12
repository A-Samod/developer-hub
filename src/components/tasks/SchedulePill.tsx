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

const pill = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-[3px] text-xs';

/**
 * One compact pill summarising when a task happens (as in the mockup):
 * overdue date (red) · time range today (blue) · "Day 2 of 4" (grey) · Today (amber) · date (text).
 */
export default function SchedulePill({ task, compact = false }: { task: Task; compact?: boolean }) {
  const today = todayDate();
  const open = isOpen(task);
  const time = timeLabel(task);

  if (open && isTaskOverdue(task, today)) {
    return (
      <span
        className={`${pill} bg-[var(--color-danger-soft)] font-medium text-[var(--color-danger)]`}
        title={`Overdue since ${formatDate(task.due_date)}`}
      >
        {formatDate(task.due_date)}
      </span>
    );
  }

  const span = dayOfSpan(task, today);
  if (span) {
    return (
      <span className={`${pill} bg-[var(--color-chip)] font-medium text-[var(--color-chip-text)]`} title={spanLabel(task)}>
        {compact ? `${spanLabel(task)} · day ${span.n}/${span.total}` : `Day ${span.n} of ${span.total}`}
        {time && !compact ? ` · ${time}` : ''}
      </span>
    );
  }

  if (task.due_date === today || (task.start_date === today && !isMultiDay(task))) {
    if (time) {
      const now = isHappeningNow(task);
      const ended = hasEnded(task) || !open;
      return (
        <span
          className={`${pill} font-semibold tabular-nums ${
            now
              ? 'bg-[var(--color-success-soft)] text-[var(--color-success)]'
              : 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]'
          } ${ended ? 'opacity-60' : ''}`}
        >
          {now ? 'Now · ' : ''}
          {time}
          {ended ? ' ✓' : ''}
        </span>
      );
    }
    return <span className={`${pill} bg-[#fff4e5] font-medium text-[var(--color-warning)] dark:bg-[#3a2a12]`}>Today</span>;
  }

  if (!task.due_date && !task.start_date) return null;

  return (
    <span className={`${pill} bg-[var(--color-chip)] font-medium text-[var(--color-chip-text)]`}>
      {spanLabel(task)}
      {time ? ` · ${time}` : ''}
    </span>
  );
}
