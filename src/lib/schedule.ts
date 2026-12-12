import { addDays, APP_TIMEZONE, todayDate } from '@/lib/dates';
import type { Task } from '@/types/models';

/**
 * Scheduling rules (docs/PRODUCT_PLAN.md §4.6). Everything is optional:
 * - only due_date: behaves like before
 * - start_date + due_date: multi-day span
 * - start_time / end_time: optional time; none = all-day
 */

type Schedulable = Pick<Task, 'start_date' | 'due_date' | 'start_time' | 'end_time' | 'status'>;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function isOpen(task: Pick<Task, 'status'>): boolean {
  return task.status !== 'done' && task.status !== 'cancelled';
}

/** First and last day of a task, or null when it has no dates. */
export function taskSpan(task: Schedulable): { start: string; end: string } | null {
  const start = task.start_date ?? task.due_date;
  const end = task.due_date ?? task.start_date;
  if (!start || !end) return null;
  return start <= end ? { start, end } : { start: end, end: start };
}

export function isMultiDay(task: Schedulable): boolean {
  const span = taskSpan(task);
  return !!span && span.start !== span.end;
}

export function occursOn(task: Schedulable, day: string): boolean {
  const span = taskSpan(task);
  return !!span && span.start <= day && day <= span.end;
}

/** Overdue only when the due day is in the past — the middle of a span is not overdue. */
export function isTaskOverdue(task: Schedulable, today = todayDate()): boolean {
  return isOpen(task) && !!task.due_date && task.due_date < today;
}

/** My day: today is inside the span, or the task is overdue. */
export function isInMyDay(task: Schedulable, today = todayDate()): boolean {
  return isOpen(task) && (occursOn(task, today) || isTaskOverdue(task, today));
}

/** Upcoming: starts after today. */
export function isTaskUpcoming(task: Schedulable, today = todayDate()): boolean {
  const span = taskSpan(task);
  return !!span && span.start > today;
}

export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** "Day 2 of 4" for multi-day tasks (calendar days). */
export function dayOfSpan(task: Schedulable, day = todayDate()): { n: number; total: number } | null {
  const span = taskSpan(task);
  if (!span || span.start === span.end || day < span.start || day > span.end) return null;
  return { n: daysBetween(span.start, day) + 1, total: daysBetween(span.start, span.end) + 1 };
}

export function weekdayIndex(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Count Mon–Fri days in an inclusive range. */
export function workdaysInSpan(start: string, end: string): number {
  let count = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const wd = weekdayIndex(d);
    if (wd !== 0 && wd !== 6) count += 1;
  }
  return count;
}

export function shortTime(t: string | null | undefined): string {
  return t ? t.slice(0, 5) : '';
}

/** "14:00–15:00", "at 15:00", or "" when untimed. */
export function timeLabel(task: Schedulable): string {
  if (!task.start_time) return '';
  if (task.end_time) return `${shortTime(task.start_time)}–${shortTime(task.end_time)}`;
  return `at ${shortTime(task.start_time)}`;
}

/** "Mon 14 Dec" (year shown only if not the current year). */
export function shortDay(day: string, withMonth = true): string {
  const [y, m, d] = day.split('-').map(Number);
  const wd = WEEKDAYS[weekdayIndex(day)];
  const year = y !== Number(todayDate().slice(0, 4)) ? ` ${y}` : '';
  return withMonth ? `${wd} ${d} ${MONTHS[m - 1]}${year}` : `${wd} ${d}`;
}

/** "Fri 11 → Mon 14 Dec" for spans, "Mon 14 Dec" for single days. */
export function spanLabel(task: Schedulable): string {
  const span = taskSpan(task);
  if (!span) return '';
  if (span.start === span.end) return shortDay(span.start);
  const sameMonth = span.start.slice(0, 7) === span.end.slice(0, 7);
  return `${shortDay(span.start, !sameMonth)} → ${shortDay(span.end)}`;
}

/** "2 days", "1 h 30 m" etc. — derived duration, separate from effort. */
export function durationLabel(task: Schedulable): string {
  const span = taskSpan(task);
  if (span && span.start !== span.end) {
    const days = daysBetween(span.start, span.end) + 1;
    return `${days} days`;
  }
  if (task.start_time && task.end_time) {
    const mins = toMinutes(task.end_time) - toMinutes(task.start_time);
    if (mins > 0) return formatMinutes(mins);
  }
  return '';
}

export function toMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
}

export function fromMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(total, 23 * 60 + 59));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatMinutes(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} m`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} m`;
}

/** Effort: "~45m", "~6h", "~1d" (d = workday hours). */
export function effortLabel(minutes: number | null | undefined, workdayHours = 8): string {
  if (!minutes || minutes <= 0) return '';
  const day = workdayHours * 60;
  if (minutes >= day && minutes % day === 0) return `~${minutes / day}d`;
  if (minutes >= 60 && minutes % 30 === 0) {
    const h = minutes / 60;
    return `~${Number.isInteger(h) ? h : h.toFixed(1)}h`;
  }
  if (minutes >= 60) return `~${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `~${minutes}m`;
}

/** Current HH:MM in the app time zone. */
export function nowTime(): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
}

/** A timed task happening today that has already ended. */
export function hasEnded(task: Schedulable, today = todayDate(), now = nowTime()): boolean {
  if (!task.start_time || task.due_date !== today) return false;
  const end = task.end_time ?? task.start_time;
  return shortTime(end) <= now;
}

export function isHappeningNow(task: Schedulable, today = todayDate(), now = nowTime()): boolean {
  if (!task.start_time || !task.end_time || !occursOn(task, today)) return false;
  return shortTime(task.start_time) <= now && now < shortTime(task.end_time);
}

/** Minutes until a timed task starts today (negative = started). */
export function minutesUntil(task: Schedulable, now = nowTime()): number | null {
  if (!task.start_time) return null;
  return toMinutes(task.start_time) - toMinutes(now);
}

/** Agenda order: timed first by time, then untimed (caller decides tie-breaks). */
export function compareByTime(a: Schedulable, b: Schedulable): number {
  if (a.start_time && b.start_time) return a.start_time.localeCompare(b.start_time);
  if (a.start_time) return -1;
  if (b.start_time) return 1;
  return 0;
}

/** Validate a schedule before saving; returns an error message or null. */
export function validateSchedule(s: {
  start_date: string | null;
  due_date: string | null;
  start_time: string | null;
  end_time: string | null;
}): string | null {
  if (s.start_date && s.due_date && s.start_date > s.due_date) {
    return 'Start date must be on or before the due date';
  }
  if (s.end_time && !s.start_time) return 'Set a start time before an end time';
  const singleDay = !s.start_date || !s.due_date || s.start_date === s.due_date;
  if (singleDay && s.start_time && s.end_time && shortTime(s.end_time) <= shortTime(s.start_time)) {
    return 'End time must be after the start time';
  }
  return null;
}

/**
 * Parse an effort string: "~6h", "45m", "1.5d", "1h30m", "90" (minutes).
 * Returns minutes, null for empty, or NaN when it can't be read.
 */
export function parseEffort(text: string, workdayHours = 8): number | null {
  const s = text.trim().toLowerCase().replace(/^~/, '').replace(/\s+/g, '');
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  const re = /(\d+(?:\.\d+)?)(d|h|m)/g;
  let total = 0;
  let consumed = '';
  for (const m of s.matchAll(re)) {
    const n = Number(m[1]);
    total += m[2] === 'd' ? n * workdayHours * 60 : m[2] === 'h' ? n * 60 : n;
    consumed += m[0];
  }
  if (consumed !== s || total <= 0) return Number.NaN;
  return Math.round(total);
}
