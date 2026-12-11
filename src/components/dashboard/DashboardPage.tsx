'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import ProjectChip from '@/components/projects/ProjectChip';
import QuickAdd from '@/components/tasks/QuickAdd';
import SchedulePill from '@/components/tasks/SchedulePill';
import { formatRelativeTime, formatWeekdayDate, todayDate } from '@/lib/dates';
import { useHub } from '@/lib/hub/HubProvider';
import {
  compareByTime,
  dayOfSpan,
  hasEnded,
  isHappeningNow,
  isInMyDay,
  isTaskOverdue,
  minutesUntil,
  nowTime,
  timeLabel,
} from '@/lib/schedule';
import { buildStandup, standupMarkdown, type StandupRange } from '@/lib/standup';
import { stripMarkdownPreview } from '@/lib/textPreview';
import { toastError, toastSuccess, toastUndo } from '@/lib/toast';
import { usePreferences } from '@/lib/usePreferences';
import type { Task } from '@/types/models';

const h2 = 'text-sm font-semibold uppercase tracking-wide text-[var(--color-muted)]';

function untilLabel(mins: number): string {
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `in ${h} h ${m} m` : `in ${h} h`;
}

export default function DashboardPage() {
  const hub = useHub();
  const prefs = usePreferences();
  const { state, loading, error } = hub;
  const today = todayDate();
  const [range, setRange] = useState<StandupRange>('daily');

  const { scheduled, anytime, overdue } = useMemo(() => {
    const open = state.tasks.filter((t) => !t.archived_at && isInMyDay(t, today));
    const overdue = open.filter((t) => isTaskOverdue(t, today));
    const current = open.filter((t) => !overdue.includes(t));
    return {
      scheduled: current.filter((t) => t.start_time).sort(compareByTime),
      anytime: current.filter((t) => !t.start_time),
      overdue,
    };
  }, [state.tasks, today]);

  // Done today stays visible (faded) in the agenda so the day reads like a log.
  const doneTodayTimed = useMemo(
    () =>
      state.tasks
        .filter((t) => t.status === 'done' && t.start_time && t.due_date === today)
        .sort(compareByTime),
    [state.tasks, today],
  );

  const standup = useMemo(() => buildStandup(state.tasks, today, range), [state.tasks, today, range]);

  const pinned = useMemo(() => {
    const items = [
      ...state.tasks
        .filter((t) => t.is_favorite && t.status !== 'done' && t.status !== 'cancelled')
        .map((t) => ({ id: t.id, title: t.title, type: hub.taskKey(t), href: `/tasks?task=${t.id}`, at: t.updated_at })),
      ...state.notes
        .filter((n) => n.is_favorite)
        .map((n) => ({ id: n.id, title: n.title, type: 'Note', href: `/notes/${n.id}`, at: n.updated_at })),
      ...state.snippets
        .filter((s) => s.is_favorite)
        .map((s) => ({ id: s.id, title: s.title, type: 'Snippet', href: `/snippets/${s.id}`, at: s.updated_at })),
    ];
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  }, [state.tasks, state.notes, state.snippets, hub]);

  const recentNotes = useMemo(
    () => [...state.notes].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 5),
    [state.notes],
  );

  async function complete(task: Task) {
    try {
      const prev = { status: task.status, completed_at: task.completed_at };
      await hub.updateTask(task.id, { status: 'done' });
      toastUndo(`${hub.taskKey(task)} completed`, async () => {
        await hub.updateTask(task.id, prev);
      });
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not update task');
    }
  }

  async function copyStandup() {
    try {
      await navigator.clipboard.writeText(standupMarkdown(standup, hub.taskKey));
      toastSuccess('Standup copied as Markdown');
    } catch {
      toastError('Could not copy');
    }
  }

  if (loading) return <p className="text-sm text-[var(--color-muted)]">Loading…</p>;
  if (error) {
    return <div className="panel px-5 py-8 text-[var(--color-danger)]">Failed to load data: {error}</div>;
  }

  const now = nowTime();
  const nextUp = scheduled.find((t) => !hasEnded(t, today, now));

  function AgendaRow({ task, faded = false }: { task: Task; faded?: boolean }) {
    const live = isHappeningNow(task, today, now);
    const until = minutesUntil(task, now);
    const project = hub.getProject(task.project_id);
    const span = dayOfSpan(task, today);
    const highlight = !faded && (live || task.id === nextUp?.id);
    return (
      <li
        className={`flex items-center gap-3 px-4 py-2.5 ${
          highlight ? 'bg-[var(--color-accent-soft)]' : ''
        } ${faded ? 'opacity-60' : ''}`}
      >
        {task.start_time ? (
          <span className="w-[5.5rem] shrink-0 font-mono text-xs tabular-nums text-[var(--color-muted)]">
            {timeLabel(task).replace('at ', '')}
          </span>
        ) : null}
        <button
          type="button"
          role="checkbox"
          aria-checked={faded}
          disabled={faded}
          className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 text-[10px] ${
            faded
              ? 'border-[var(--color-success)] bg-[var(--color-success)] text-white'
              : 'border-[var(--color-border)] hover:border-[var(--color-success)]'
          }`}
          aria-label={`Complete ${task.title}`}
          onClick={() => void complete(task)}
        >
          {faded ? '✓' : ''}
        </button>
        <Link href={`/tasks?task=${task.id}`} className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="shrink-0 font-mono text-[11px] text-[var(--color-muted)]">{hub.taskKey(task)}</span>
            <span className={`truncate text-sm font-medium ${faded ? 'line-through' : ''}`}>{task.title}</span>
          </span>
          {(project || span) && (
            <span className="mt-0.5 flex items-center gap-1.5">
              {project && <ProjectChip project={project} />}
              {span && !task.start_time && (
                <span className="text-xs text-[var(--color-accent)]">
                  Day {span.n} of {span.total}
                </span>
              )}
            </span>
          )}
        </Link>
        {!faded && live && <span className="shrink-0 text-xs font-semibold text-[var(--color-success)]">Now</span>}
        {!faded && !live && task.id === nextUp?.id && until !== null && until > 0 && (
          <span className="shrink-0 text-xs font-medium text-[var(--color-accent)]">{untilLabel(until)}</span>
        )}
        {!faded && !task.start_time && !span && <SchedulePill task={task} compact />}
      </li>
    );
  }

  const nothingToday = !scheduled.length && !anytime.length && !overdue.length && !doneTodayTimed.length;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Home</h1>
          <p className="mt-1 text-sm text-[var(--color-muted)]">
            {formatWeekdayDate()} · {hub.workspace?.name}
            {scheduled.length > 0 && ` · ${scheduled.length} scheduled`}
            {overdue.length > 0 && <span className="text-[var(--color-danger)]"> · {overdue.length} overdue</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/notes/new" className="btn-secondary">
            New note
          </Link>
          <Link href="/snippets/new" className="btn-secondary">
            New snippet
          </Link>
        </div>
      </div>

      {prefs.dashboardBlocks.quickAdd && (
        <QuickAdd defaults={{ due_date: today }} placeholder="Add to today… e.g. Call with client 15:00-15:30 @project" />
      )}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-6">
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h2 className={h2}>Today</h2>
              <Link href="/tasks?view=my_day" className="text-sm text-[var(--color-accent)]">
                Open My day
              </Link>
            </div>
            {nothingToday ? (
              <div className="panel px-4 py-8 text-center text-sm text-[var(--color-muted)]">
                Nothing scheduled today. Add a task above or plan from{' '}
                <Link href="/tasks?view=upcoming" className="underline">
                  Upcoming
                </Link>
                .
              </div>
            ) : (
              <div className="panel overflow-hidden">
                {(scheduled.length > 0 || doneTodayTimed.length > 0) && (
                  <>
                    <div className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted)]">
                      Scheduled
                    </div>
                    <ul className="divide-y divide-[var(--color-border)]">
                      {[...doneTodayTimed.map((t) => ({ t, done: true })), ...scheduled.map((t) => ({ t, done: false }))]
                        .sort((a, b) => compareByTime(a.t, b.t))
                        .map(({ t, done }) => (
                          <AgendaRow key={t.id} task={t} faded={done} />
                        ))}
                    </ul>
                  </>
                )}
                {overdue.length > 0 && (
                  <>
                    <div className="border-t border-[var(--color-border)] px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-danger)]">
                      Overdue
                    </div>
                    <ul className="divide-y divide-[var(--color-border)]">
                      {overdue.map((t) => (
                        <AgendaRow key={t.id} task={t} />
                      ))}
                    </ul>
                  </>
                )}
                {anytime.length > 0 && (
                  <>
                    <div className="border-t border-[var(--color-border)] px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted)]">
                      Anytime today
                    </div>
                    <ul className="divide-y divide-[var(--color-border)]">
                      {anytime.map((t) => (
                        <AgendaRow key={t.id} task={t} />
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </section>

          {prefs.dashboardBlocks.recentNotes && (
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h2 className={h2}>Recent notes</h2>
                <Link href="/notes" className="text-sm text-[var(--color-accent)]">
                  View all
                </Link>
              </div>
              {recentNotes.length === 0 ? (
                <div className="panel px-4 py-6 text-sm text-[var(--color-muted)]">No notes yet.</div>
              ) : (
                <ul className="panel divide-y divide-[var(--color-border)]">
                  {recentNotes.map((note) => (
                    <li key={note.id}>
                      <Link href={`/notes/${note.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-[var(--color-surface)]">
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{note.title}</div>
                          <p className="mt-0.5 line-clamp-1 text-sm text-[var(--color-muted)]">
                            {note.is_sensitive ? '•••••••• sensitive' : stripMarkdownPreview(note.content_md)}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-[var(--color-muted)]">{formatRelativeTime(note.updated_at)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>

        <div className="flex flex-col gap-6">
          <section>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className={h2}>Standup</h2>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-[var(--color-border)] bg-[var(--color-chip)] p-0.5">
                  {(['daily', 'weekly'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={range === r}
                      className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                        range === r ? 'bg-[var(--color-panel)] shadow-sm' : 'text-[var(--color-muted)]'
                      }`}
                      onClick={() => setRange(r)}
                    >
                      {r === 'daily' ? 'Daily' : 'Weekly'}
                    </button>
                  ))}
                </div>
                <button type="button" className="btn-secondary min-h-8 px-2.5 py-1 text-xs" onClick={() => void copyStandup()}>
                  Copy
                </button>
              </div>
            </div>
            <div className="panel grid gap-3 p-4 text-sm">
              {[
                { title: standup.doneLabel, items: standup.done, time: false },
                { title: 'Today', items: standup.today, time: true },
                { title: 'Blockers', items: standup.blocked, time: false },
              ].map((sec) => (
                <div key={sec.title}>
                  <div className="mb-1 text-xs font-semibold text-[var(--color-muted)]">
                    {sec.title} · {sec.items.length}
                  </div>
                  {sec.items.length === 0 ? (
                    <p className="text-xs text-[var(--color-muted)]">—</p>
                  ) : (
                    <ul className="space-y-0.5">
                      {sec.items.slice(0, 8).map((t) => (
                        <li key={t.id} className="flex gap-2 truncate">
                          {sec.time && t.start_time && (
                            <span className="font-mono text-xs tabular-nums text-[var(--color-muted)]">{t.start_time.slice(0, 5)}</span>
                          )}
                          <span className="font-mono text-xs text-[var(--color-muted)]">{hub.taskKey(t)}</span>
                          <span className="truncate">{t.title}</span>
                          {t.waiting_on && <span className="shrink-0 text-xs text-[var(--color-warning)]">⏳ {t.waiting_on}</span>}
                        </li>
                      ))}
                      {sec.items.length > 8 && (
                        <li className="text-xs text-[var(--color-muted)]">+{sec.items.length - 8} more</li>
                      )}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>

          {prefs.dashboardBlocks.pinned && (
            <section>
              <h2 className={`mb-2 ${h2}`}>Pinned</h2>
              {pinned.length === 0 ? (
                <div className="panel px-4 py-6 text-sm text-[var(--color-muted)]">
                  Star tasks, notes or snippets to pin them here.
                </div>
              ) : (
                <ul className="panel divide-y divide-[var(--color-border)]">
                  {pinned.map((item) => (
                    <li key={`${item.type}-${item.id}`}>
                      <Link href={item.href} className="flex items-center justify-between gap-2 px-4 py-2.5 hover:bg-[var(--color-surface)]">
                        <span className="truncate text-sm font-medium">{item.title}</span>
                        <span className="shrink-0 font-mono text-xs text-[var(--color-muted)]">{item.type}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
