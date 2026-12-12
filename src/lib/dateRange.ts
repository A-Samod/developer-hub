import { addDays, calendarDateInAppTz } from '@/lib/dates';
import { taskSpan } from '@/lib/schedule';
import type { Task } from '@/types/models';

export type DatePreset =
  | 'any'
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_7'
  | 'this_month'
  | 'last_month'
  | 'custom';

export const DATE_PRESETS: { value: DatePreset; label: string }[] = [
  { value: 'any', label: 'Any date' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'this_week', label: 'This week' },
  { value: 'last_7', label: 'Last 7 days' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'custom', label: 'Custom range…' },
];

export type DateRange = { from: string; to: string };

/** Monday of the week containing `day` (YYYY-MM-DD). */
function startOfWeek(day: string): string {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(day, -((dow + 6) % 7));
}

/**
 * Turn a preset (or custom from/to) into an inclusive date range.
 * Returns null when nothing should be filtered. Either custom end may be empty (open-ended).
 */
export function resolveDateRange(preset: DatePreset, today: string, from = '', to = ''): DateRange | null {
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case 'this_week':
      return { from: startOfWeek(today), to: addDays(startOfWeek(today), 6) };
    case 'last_7':
      return { from: addDays(today, -6), to: today };
    case 'this_month': {
      const first = `${today.slice(0, 7)}-01`;
      const nextFirst = addDays(first, 32).slice(0, 7) + '-01';
      return { from: first, to: addDays(nextFirst, -1) };
    }
    case 'last_month': {
      const firstThis = `${today.slice(0, 7)}-01`;
      const lastPrev = addDays(firstThis, -1);
      return { from: `${lastPrev.slice(0, 7)}-01`, to: lastPrev };
    }
    case 'custom': {
      if (!from && !to) return null;
      const a = from || '0000-01-01';
      const b = to || '9999-12-31';
      return a <= b ? { from: a, to: b } : { from: b, to: a };
    }
    default:
      return null;
  }
}

/** Completed tasks: by the day they were completed. */
export function completedInRange(task: Task, range: DateRange | null): boolean {
  if (!range) return true;
  const day = calendarDateInAppTz(task.completed_at ?? task.updated_at);
  return day >= range.from && day <= range.to;
}

/** Open tasks: scheduled (start → due) overlapping the range. Undated tasks are excluded. */
export function scheduledInRange(task: Task, range: DateRange | null): boolean {
  if (!range) return true;
  const span = taskSpan(task);
  return !!span && span.start <= range.to && span.end >= range.from;
}

export function formatRangeLabel(range: DateRange): string {
  const fmt = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  if (range.from === '0000-01-01') return `until ${fmt(range.to)}`;
  if (range.to === '9999-12-31') return `from ${fmt(range.from)}`;
  return range.from === range.to ? fmt(range.from) : `${fmt(range.from)} – ${fmt(range.to)}`;
}
