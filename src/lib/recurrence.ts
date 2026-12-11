import { addDays, todayDate } from '@/lib/dates';
import { daysBetween, weekdayIndex } from '@/lib/schedule';
import type { Recurrence, Task } from '@/types/models';

export const RECURRENCE_OPTIONS: { value: string; label: string; rule: Recurrence | null }[] = [
  { value: '', label: 'Does not repeat', rule: null },
  { value: 'daily', label: 'Every day', rule: { freq: 'daily', interval: 1 } },
  { value: 'weekdays', label: 'Every weekday', rule: { freq: 'weekdays', interval: 1 } },
  { value: 'weekly', label: 'Every week', rule: { freq: 'weekly', interval: 1 } },
  { value: 'biweekly', label: 'Every 2 weeks', rule: { freq: 'weekly', interval: 2 } },
  { value: 'monthly', label: 'Every month', rule: { freq: 'monthly', interval: 1 } },
];

export function recurrenceKey(rule: Recurrence | null | undefined): string {
  if (!rule) return '';
  if (rule.freq === 'weekly' && (rule.interval ?? 1) === 2) return 'biweekly';
  return rule.freq;
}

export function recurrenceLabel(rule: Recurrence | null | undefined): string {
  const key = recurrenceKey(rule);
  return RECURRENCE_OPTIONS.find((o) => o.value === key)?.label ?? '';
}

function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** Next due date after `from` for a rule. */
export function nextDate(rule: Recurrence, from: string): string {
  const n = Math.max(1, rule.interval ?? 1);
  switch (rule.freq) {
    case 'daily':
      return addDays(from, n);
    case 'weekdays': {
      let d = addDays(from, 1);
      while (weekdayIndex(d) === 0 || weekdayIndex(d) === 6) d = addDays(d, 1);
      return d;
    }
    case 'weekly':
      return addDays(from, 7 * n);
    case 'monthly':
      return addMonths(from, n);
  }
}

/**
 * Fields for the next occurrence of a completed recurring task. Dates move by the
 * rule (skipping past dates so a late completion doesn't create overdue copies);
 * times, project, category and the subtask list (unticked) carry over.
 */
export function nextOccurrence(task: Task, today = todayDate()): Partial<Task> | null {
  if (!task.recurrence) return null;
  const base = task.due_date ?? today;
  let due = nextDate(task.recurrence, base);
  while (due < today) due = nextDate(task.recurrence, due);
  const shift = daysBetween(base, due);
  return {
    due_date: due,
    start_date: task.start_date ? addDays(task.start_date, shift) : null,
    subtasks: (task.subtasks ?? []).map((s) => ({ ...s, done: false })),
  };
}
