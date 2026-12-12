'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import QuickAdd from '@/components/tasks/QuickAdd';
import { toneText } from '@/components/tasks/TaskMeta';
import { addDays, calendarDateInAppTz, formatRelativeTime, formatWeekdayDate, todayDate } from '@/lib/dates';
import { useHub } from '@/lib/hub/HubProvider';
import {
  compareByTime,
  dayOfSpan,
  hasEnded,
  isHappeningNow,
  isInMyDay,
  isOpen,
  isTaskOverdue,
  minutesUntil,
  nowTime,
  timeLabel,
  weekdayIndex,
} from '@/lib/schedule';
import { buildStandup, standupMarkdown, type StandupRange } from '@/lib/standup';
import { stripMarkdownPreview } from '@/lib/textPreview';
import { toastError, toastSuccess, toastUndo } from '@/lib/toast';
import { usePreferences } from '@/lib/usePreferences';
import type { Task } from '@/types/models';

const card = 'rounded-[14px] border border-[var(--color-border)] bg-[var(--color-panel)]';
const subLabel = 'text-[11px] font-semibold uppercase tracking-[0.08em]';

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
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const quickAddRef = useRef<HTMLInputElement>(null);
  // Quick add opens from "+ Task" (the mockup keeps Home free of an always-on input).
  const quickAddVisible = showQuickAdd;

  useEffect(() => {
    if (showQuickAdd) quickAddRef.current?.focus();
  }, [showQuickAdd]);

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
    () => state.tasks.filter((t) => t.status === 'done' && t.start_time && t.due_date === today).sort(compareByTime),
    [state.tasks, today],
  );

  const stats = useMemo(() => {
    const open = state.tasks.filter((t) => !t.archived_at && isOpen(t));
    const weekStart = addDays(today, -((weekdayIndex(today) + 6) % 7)); // Monday
    const weekEnd = addDays(weekStart, 6);
    return {
      dueToday: open.filter((t) => isInMyDay(t, today) && !isTaskOverdue(t, today)).length,
      overdue: open.filter((t) => isTaskOverdue(t, today)).length,
      inProgress: open.filter((t) => t.status === 'in_progress').length,
      doneWeek: state.tasks.filter(
        (t) => t.status === 'done' && calendarDateInAppTz(t.completed_at ?? t.updated_at) >= weekStart,
      ).length,
      laterThisWeek: open.filter((t) => t.due_date && t.due_date > today && t.due_date <= weekEnd && !isInMyDay(t, today)).length,
    };
  }, [state.tasks, today]);

  const standup = useMemo(() => buildStandup(state.tasks, today, range), [state.tasks, today, range]);

  const pinned = useMemo(() => {
    const items = [
      ...state.tasks
        .filter((t) => t.is_favorite && t.status !== 'done' && t.status !== 'cancelled')
        .map((t) => ({
          id: t.id,
          kind: 'Task',
          label: [hub.taskKey(t), hub.getProject(t.project_id)?.name].filter(Boolean).join(' · '),
          title: t.title,
          href: `/tasks?task=${t.id}`,
          at: t.updated_at,
          sensitive: false,
          code: '',
        })),
      ...state.notes
        .filter((n) => n.is_favorite)
        .map((n) => ({
          id: n.id,
          kind: 'Note',
          label: n.is_sensitive ? 'Sensitive' : (hub.getCategory(n.category_id)?.name ?? ''),
          title: n.title,
          href: `/notes/${n.id}`,
          at: n.updated_at,
          sensitive: n.is_sensitive,
          code: '',
        })),
      ...state.snippets
        .filter((s) => s.is_favorite)
        .map((s) => {
          const firstLine = s.code.trim().split('\n')[0] ?? '';
          return {
            id: s.id,
            kind: 'Snippet',
            label: [s.language, hub.getProject(s.project_id)?.name].filter(Boolean).join(' · '),
            title: s.title,
            href: `/snippets/${s.id}`,
            at: s.updated_at,
            sensitive: false,
            code: s.code.trim().split('\n').length === 1 && firstLine.length <= 48 ? firstLine : '',
          };
        }),
    ];
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  }, [state.tasks, state.notes, state.snippets, hub]);

  const recentNotes = useMemo(
    () => [...state.notes].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 5),
    [state.notes],
  );

  async function toggle(task: Task) {
    try {
      const done = task.status === 'done';
      const prev = { status: task.status, completed_at: task.completed_at };
      await hub.updateTask(task.id, { status: done ? 'todo' : 'done' });
      if (!done) {
        toastUndo(`${hub.taskKey(task)} completed`, async () => {
          await hub.updateTask(task.id, prev);
        });
      }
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
  const nothingToday = !scheduled.length && !anytime.length && !overdue.length && !doneTodayTimed.length;

  function scheduledRow(task: Task, faded: boolean) {
    const live = !faded && isHappeningNow(task, today, now);
    const until = minutesUntil(task, now);
    const isNext = !faded && task.id === nextUp?.id;
    const link = hub.listTaskLinks(task.id).find((l) => l.kind === 'url' && /teams|zoom|meet\./i.test(l.url));
    return (
      <li
        key={task.id}
        className={`flex items-center gap-3 border-b border-[#eef0f3] py-2.5 text-sm last:border-b-0 dark:border-[var(--color-border)] ${
          live || isNext ? '-mx-2.5 bg-[#f4f8ff] px-2.5 shadow-[inset_3px_0_0_var(--color-accent)] dark:bg-[var(--color-accent-soft)]' : ''
        } ${faded ? 'text-[var(--color-muted)]' : ''}`}
      >
        <input type="checkbox" checked={faded} aria-label={`${faded ? 'Reopen' : 'Complete'} ${task.title}`} onChange={() => void toggle(task)} />
        <span
          className={`w-[92px] shrink-0 font-mono text-xs tabular-nums ${
            live || isNext ? 'font-semibold text-[var(--color-accent)]' : 'text-[var(--color-muted)]'
          }`}
        >
          {timeLabel(task).replace('at ', '')}
        </span>
        <Link href={`/tasks?task=${task.id}`} className={`min-w-0 flex-1 truncate ${faded ? '' : 'font-medium'}`}>
          {task.title}
        </Link>
        {live && <span className="shrink-0 text-xs font-semibold text-[var(--color-success)]">Now</span>}
        {isNext && !live && until !== null && until > 0 && (
          <span className="shrink-0 text-xs font-medium text-[var(--color-accent)]">
            {untilLabel(until)}
            {link ? ' · join' : ''}
          </span>
        )}
        {faded && task.recurrence && <span className="shrink-0 text-xs">↻</span>}
      </li>
    );
  }

  function anytimeRow(task: Task) {
    const isOverdue = isTaskOverdue(task, today);
    const span = dayOfSpan(task, today);
    const project = hub.getProject(task.project_id);
    return (
      <li key={task.id} className="flex items-center gap-3 border-b border-[#eef0f3] py-2.5 text-sm last:border-b-0 dark:border-[var(--color-border)]">
        <input type="checkbox" checked={false} aria-label={`Complete ${task.title}`} onChange={() => void toggle(task)} />
        <span className="w-[92px] shrink-0 font-mono text-xs text-[var(--color-muted)]">{hub.taskKey(task)}</span>
        <Link href={`/tasks?task=${task.id}`} className="min-w-0 flex-1 truncate font-medium">
          {task.title}
        </Link>
        {isOverdue ? (
          <span className="shrink-0 text-xs font-medium text-[var(--color-danger)]">
            Overdue{task.status === 'blocked' || task.waiting_on ? ' · On hold' : ''}
          </span>
        ) : span ? (
          <span className="shrink-0 rounded-full bg-[var(--color-chip)] px-2 py-0.5 text-xs text-[var(--color-chip-text)]">
            Day {span.n} of {span.total}
          </span>
        ) : project ? (
          <span className="shrink-0 truncate text-xs" style={{ color: toneText(project.color) }}>
            {project.name}
          </span>
        ) : null}
      </li>
    );
  }

  const statTiles = [
    { label: 'Due today', value: stats.dueToday, href: '/tasks?view=my_day', tone: 'text-[var(--color-ink)]' },
    { label: 'Overdue', value: stats.overdue, href: '/tasks?view=my_day', tone: stats.overdue ? 'text-[var(--color-danger)]' : 'text-[var(--color-ink)]' },
    { label: 'In progress', value: stats.inProgress, href: '/tasks?view=in_progress', tone: 'text-[var(--color-accent)]' },
    { label: 'Done this week', value: stats.doneWeek, href: '/tasks?view=completed', tone: 'text-[var(--color-success)]' },
  ];

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-[var(--color-muted)]">
            {formatWeekdayDate()} ·{' '}
            <span style={{ color: hub.workspace?.color }}>● {hub.workspace?.name}</span>
          </p>
          <h1 className="mt-1 text-[28px] font-semibold leading-tight tracking-tight">Home</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              if (quickAddVisible) quickAddRef.current?.focus();
              else setShowQuickAdd(true);
            }}
          >
            + Task
          </button>
          <Link href="/notes/new" className="btn-secondary">
            + Note
          </Link>
          <Link href="/snippets/new" className="btn-secondary">
            + Snippet
          </Link>
        </div>
      </div>

      {quickAddVisible && (
        <div className="-mb-4">
          <QuickAdd
            ref={quickAddRef}
            defaults={{ due_date: today }}
            placeholder="Add to today… e.g. Call with client 15:00-15:30 @project"
            onCreated={() => setShowQuickAdd(false)}
          />
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {statTiles.map((s) => (
          <Link key={s.label} href={s.href} className={`${card} px-4 py-3 transition hover:border-[#c9ced8]`}>
            <div className={`${subLabel} text-[var(--color-muted)]`}>{s.label}</div>
            <div className={`mt-1 text-2xl font-semibold tabular-nums ${s.tone}`}>{s.value}</div>
          </Link>
        ))}
      </div>

      <section className={`${card} flex flex-col gap-4 px-[22px] py-5`}>
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="flex-1 text-base font-semibold">Standup</h2>
          <div role="group" aria-label="Range" className="flex rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-[3px]">
            {(['daily', 'weekly'] as const).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={range === r}
                className={`rounded-md px-2.5 py-[5px] text-xs ${
                  range === r ? 'bg-[var(--color-chip)] font-semibold text-[var(--color-ink)]' : 'font-medium text-[var(--color-muted)]'
                }`}
                onClick={() => setRange(r)}
              >
                {r === 'daily' ? 'Daily' : 'Weekly'}
              </button>
            ))}
          </div>
          <button type="button" className="btn-soft btn-sm" onClick={() => void copyStandup()}>
            Copy as Markdown
          </button>
        </div>
        <div className="flex flex-wrap gap-6">
          {[
            { title: `${standup.doneLabel} · done`, items: standup.done, time: false, tone: 'text-[var(--color-success)]' },
            { title: 'Today · planned', items: standup.today, time: true, tone: 'text-[var(--color-accent)]' },
            { title: 'On hold', items: standup.blocked, time: false, tone: 'text-[var(--color-danger)]' },
          ].map((sec) => (
            <div key={sec.title} className="min-w-[220px] flex-1">
              <div className={`${subLabel} mb-2 ${sec.tone}`}>{sec.title}</div>
              {sec.items.length === 0 ? (
                <p className="text-sm text-[var(--color-muted)]">—</p>
              ) : (
                <ul className="list-disc pl-4 text-sm leading-[1.65] text-[var(--color-chip-text)]">
                  {sec.items.slice(0, 8).map((t) => (
                    <li key={t.id}>
                      {sec.time && t.start_time ? `${t.start_time.slice(0, 5)} ` : ''}
                      {hub.taskKey(t)} {t.title}
                      {t.waiting_on ? ` — waiting on ${t.waiting_on}` : ''}
                    </li>
                  ))}
                  {sec.items.length > 8 && <li className="list-none text-xs text-[var(--color-muted)]">+{sec.items.length - 8} more</li>}
                </ul>
              )}
            </div>
          ))}
        </div>
        <p className="text-xs text-[var(--color-muted)]">
          Built from {range === 'weekly' ? 'this week’s' : 'yesterday’s'} completed tasks, today’s My day list and on-hold tasks in
          this workspace.
        </p>
      </section>

      <div className="flex flex-wrap items-start gap-5">
        <section className={`${card} flex min-w-0 flex-[2_1_520px] flex-col px-[22px] py-[18px]`}>
          <div className="mb-1.5 flex items-center justify-between">
            <h2 className="text-base font-semibold">Today</h2>
            <Link href="/tasks?view=my_day" className="text-[13px] text-[var(--color-accent)] hover:underline">
              Open Tasks
            </Link>
          </div>
          {nothingToday ? (
            <p className="py-6 text-center text-sm text-[var(--color-muted)]">
              Nothing planned today.{' '}
              <button type="button" className="text-[var(--color-accent)] hover:underline" onClick={() => setShowQuickAdd(true)}>
                Add a task
              </button>{' '}
              or plan from{' '}
              <Link href="/tasks?view=upcoming" className="text-[var(--color-accent)] hover:underline">
                Upcoming
              </Link>
              .
            </p>
          ) : (
            <>
              {(scheduled.length > 0 || doneTodayTimed.length > 0) && (
                <>
                  <div className={`${subLabel} pb-1 pt-2.5 text-[var(--color-muted)]`}>Scheduled</div>
                  <ul>
                    {[...doneTodayTimed.map((t) => ({ t, done: true })), ...scheduled.map((t) => ({ t, done: false }))]
                      .sort((a, b) => compareByTime(a.t, b.t))
                      .map(({ t, done }) => scheduledRow(t, done))}
                  </ul>
                </>
              )}
              {(overdue.length > 0 || anytime.length > 0) && (
                <>
                  <div className={`${subLabel} pb-1 pt-3.5 text-[var(--color-muted)]`}>Anytime today</div>
                  <ul>{[...overdue, ...anytime].map(anytimeRow)}</ul>
                </>
              )}
            </>
          )}
          {stats.laterThisWeek > 0 && (
            <div className="mt-2.5 flex items-center gap-2.5 rounded-[10px] border border-dashed border-[#d5dae2] bg-[#fafbfc] px-3 py-2.5 text-[13px] text-[var(--color-muted)] dark:border-[var(--color-border)] dark:bg-[var(--color-surface)]">
              <span className="flex-1">
                {stats.laterThisWeek} task{stats.laterThisWeek === 1 ? ' is' : 's are'} due later this week.
              </span>
              <Link href="/tasks?view=upcoming" className="font-medium text-[var(--color-accent)] hover:underline">
                Plan them
              </Link>
            </div>
          )}
        </section>

        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-5">
          {prefs.dashboardBlocks.pinned && (
            <section className={`${card} flex flex-col gap-2.5 px-[22px] py-[18px]`}>
              <h2 className="mb-0.5 text-base font-semibold">Pinned</h2>
              {pinned.length === 0 ? (
                <p className="text-sm text-[var(--color-muted)]">Star tasks, notes or snippets to pin them here.</p>
              ) : (
                pinned.map((item) => (
                  <Link
                    key={`${item.kind}-${item.id}`}
                    href={item.href}
                    className="block rounded-[10px] border border-[#eef0f3] px-3 py-2.5 transition hover:border-[var(--color-border)] hover:bg-[var(--color-surface)] dark:border-[var(--color-border)]"
                  >
                    <div className="flex justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-muted)]">
                      <span className="truncate">
                        {item.kind}
                        {item.label ? ` · ${item.label}` : ''}
                      </span>
                      {item.sensitive && <span className="text-[var(--color-warning)]">hidden</span>}
                    </div>
                    {item.code ? (
                      <div className="mt-1 truncate font-mono text-[13px] text-[var(--color-chip-text)]">{item.code}</div>
                    ) : (
                      <div className="mt-0.5 truncate text-sm font-medium">{item.title}</div>
                    )}
                    {item.sensitive && <div className="mt-0.5 text-[13px] tracking-[0.1em] text-[var(--color-muted)]">•••• •••• ••••</div>}
                  </Link>
                ))
              )}
            </section>
          )}

          {prefs.dashboardBlocks.recentNotes && recentNotes.length > 0 && (
            <section className={`${card} flex flex-col px-[22px] py-[18px]`}>
              <div className="mb-1 flex items-center justify-between">
                <h2 className="text-base font-semibold">Recent notes</h2>
                <Link href="/notes" className="text-[13px] text-[var(--color-accent)] hover:underline">
                  View all
                </Link>
              </div>
              <ul>
                {recentNotes.map((note) => (
                  <li key={note.id} className="border-b border-[#eef0f3] last:border-b-0 dark:border-[var(--color-border)]">
                    <Link href={`/notes/${note.id}`} className="flex items-start gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{note.title}</div>
                        <p className="mt-0.5 line-clamp-1 text-[13px] text-[var(--color-muted)]">
                          {note.is_sensitive ? '•••••••• sensitive' : stripMarkdownPreview(note.content_md)}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs text-[var(--color-muted)]">{formatRelativeTime(note.updated_at)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
