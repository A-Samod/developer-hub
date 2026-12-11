import { addDays, calendarDateInAppTz } from '@/lib/dates';
import { compareByTime, isInMyDay, isOpen, shortTime, weekdayIndex } from '@/lib/schedule';
import type { Task } from '@/types/models';

export type StandupRange = 'daily' | 'weekly';

export type Standup = {
  doneLabel: string;
  done: Task[];
  today: Task[];
  blocked: Task[];
};

/** Previous workday (Mon → Fri). */
export function previousWorkday(today: string): string {
  const wd = weekdayIndex(today);
  const back = wd === 1 ? 3 : wd === 0 ? 2 : 1;
  return addDays(today, -back);
}

export function buildStandup(tasks: Task[], today: string, range: StandupRange): Standup {
  const from = range === 'weekly' ? addDays(today, -6) : previousWorkday(today);
  const to = range === 'weekly' ? today : addDays(today, -1);
  const done = tasks
    .filter((t) => {
      if (t.status !== 'done') return false;
      const day = calendarDateInAppTz(t.completed_at ?? t.updated_at);
      return day >= from && day <= to;
    })
    .sort((a, b) => (a.completed_at ?? '').localeCompare(b.completed_at ?? ''));
  const today_ = tasks
    .filter((t) => !t.archived_at && isInMyDay(t, today) && t.status !== 'blocked')
    .sort(compareByTime);
  const blocked = tasks.filter((t) => !t.archived_at && isOpen(t) && (t.status === 'blocked' || !!t.waiting_on));
  return {
    doneLabel: range === 'weekly' ? 'This week' : weekdayIndex(today) === 1 ? 'Since Friday' : 'Yesterday',
    done,
    today: today_,
    blocked,
  };
}

export function standupMarkdown(s: Standup, key: (t: Task) => string): string {
  const line = (t: Task, withTime = false) =>
    `- ${withTime && t.start_time ? `${shortTime(t.start_time)} ` : ''}${key(t)} ${t.title}${
      t.waiting_on ? ` (waiting on ${t.waiting_on})` : ''
    }`;
  const section = (title: string, items: Task[], withTime = false) =>
    `**${title}**\n${items.length ? items.map((t) => line(t, withTime)).join('\n') : '- —'}`;
  return [
    section(s.doneLabel, s.done),
    section('Today', s.today, true),
    section('Blockers', s.blocked),
  ].join('\n\n');
}
