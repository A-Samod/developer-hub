'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ProjectSelect from '@/components/projects/ProjectSelect';
import QuickAdd from '@/components/tasks/QuickAdd';
import TaskBoard, { type BoardGroup } from '@/components/tasks/TaskBoard';
import TaskDrawer from '@/components/tasks/TaskDrawer';
import type { TaskExtras } from '@/components/tasks/TaskMeta';
import TaskRow from '@/components/tasks/TaskRow';
import LoadMoreButton from '@/components/ui/LoadMoreButton';
import MultiSelectDropdown from '@/components/ui/MultiSelectDropdown';
import SelectDropdown from '@/components/ui/SelectDropdown';
import ViewToggle from '@/components/ui/ViewToggle';
import { groupTasksByCompletedDay, matchesCompletedBucket, sortByCompletedAtDesc } from '@/lib/completedTasks';
import { confirmToast } from '@/lib/confirm';
import {
  completedInRange,
  DATE_PRESETS,
  formatRangeLabel,
  resolveDateRange,
  scheduledInRange,
  type DatePreset,
} from '@/lib/dateRange';
import { priorityRank, todayDate } from '@/lib/dates';
import { useHub } from '@/lib/hub/HubProvider';
import { getPreferences } from '@/lib/preferences';
import {
  compareByTime,
  isInMyDay,
  isOpen,
  isTaskOverdue,
  isTaskUpcoming,
  nowTime,
  shortDay,
  taskSpan,
} from '@/lib/schedule';
import { toastError, toastSuccess, toastUndo } from '@/lib/toast';
import { useLoadMore } from '@/lib/useLoadMore';
import { usePreferences } from '@/lib/usePreferences';
import { useViewMode } from '@/lib/useViewMode';
import type { Priority, Task } from '@/types/models';
import { formatPriority, formatTaskStatus, PRIORITIES, TASK_STATUSES } from '@/types/models';

type ViewKey = 'my_day' | 'upcoming' | 'in_progress' | 'waiting' | 'all' | 'completed';
type SortKey = 'smart' | 'priority' | 'updated';

/** Tabs shown above the list (mockup). `in_progress` stays valid as a URL view. */
const VIEWS: { key: ViewKey; label: string }[] = [
  { key: 'my_day', label: 'My day' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'waiting', label: 'On hold' },
  { key: 'all', label: 'All open' },
  { key: 'completed', label: 'Completed' },
];
const VIEW_KEYS: ViewKey[] = ['my_day', 'upcoming', 'in_progress', 'waiting', 'all', 'completed'];

function filesNote(files: number, title: string) {
  return files
    ? `“${title}” and its ${files} file${files === 1 ? '' : 's'} are removed. Undo brings back the task without files (and with a new ID).`
    : `“${title}” is removed. You can undo for a few seconds (it gets a new ID).`;
}

function isViewKey(v: string | null): v is ViewKey {
  return !!v && VIEW_KEYS.includes(v as ViewKey);
}

/** Smart order: overdue → timed (by time) → due date → priority. */
function smartSort(a: Task, b: Task, today: string) {
  const ao = isTaskOverdue(a, today) ? 0 : 1;
  const bo = isTaskOverdue(b, today) ? 0 : 1;
  if (ao !== bo) return ao - bo;
  const aToday = isInMyDay(a, today);
  const bToday = isInMyDay(b, today);
  if (aToday && bToday) {
    const t = compareByTime(a, b);
    if (t) return t;
  }
  const ad = a.due_date ?? '9999-12-31';
  const bd = b.due_date ?? '9999-12-31';
  if (ad !== bd) return ad.localeCompare(bd);
  return priorityRank(a.priority) - priorityRank(b.priority);
}

/** `projectScope`: shown inside a project page — locked to that project, no page header. */
export default function TasksPage({ projectScope }: { projectScope?: string } = {}) {
  const hub = useHub();
  const prefs = usePreferences();
  const pathname = usePathname();
  const params = useSearchParams();
  const today = todayDate();

  const urlView = params.get('view');
  const projectId = projectScope ?? params.get('project') ?? '';
  const openTaskId = params.get('task');

  const [view, setViewState] = useState<ViewKey>(() => {
    if (isViewKey(urlView)) return urlView;
    if (projectId) return 'all';
    const pref = getPreferences().tasksDefaultView;
    return isViewKey(pref) ? pref : 'my_day';
  });
  const [layout, setLayout] = useViewMode('tasks', 'list');
  const [boardGroup, setBoardGroup] = useState<BoardGroup>('status');
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [statuses, setStatuses] = useState<string[]>([]);
  const [priority, setPriority] = useState('');
  const [sort, setSort] = useState<SortKey>('smart');
  const [showFilters, setShowFilters] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const [datePreset, setDatePreset] = useState<DatePreset>('any');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lastSelected, setLastSelected] = useState<string | null>(null);
  const [focusIdx, setFocusIdx] = useState(-1);
  const quickAddRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Follow sidebar links (?view= / ?project=)
  useEffect(() => {
    if (isViewKey(urlView)) setViewState(urlView);
    else if (projectId) setViewState('all');
  }, [urlView, projectId]);

  // Clear selection when switching workspace or view
  useEffect(() => {
    setSelected(new Set());
    setFocusIdx(-1);
  }, [hub.workspaceId, view, projectId]);

  const setParam = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      const qs = next.toString();
      // Native history update: Next keeps useSearchParams in sync without a
      // route transition, so the task panel opens instantly.
      window.history.replaceState(null, '', qs ? `${pathname}?${qs}` : pathname);
    },
    [params, pathname],
  );

  const setView = (v: ViewKey) => {
    setViewState(v);
    setParam({ view: v });
  };
  const openTask = useCallback((id: string) => setParam({ task: id }), [setParam]);
  const closeTask = useCallback(() => setParam({ task: null }), [setParam]);

  const project = hub.getProject(projectId);
  const categories = useMemo(() => hub.listCategories('task'), [hub]);

  const dateRange = useMemo(
    () => resolveDateRange(datePreset, today, dateFrom, dateTo),
    [datePreset, today, dateFrom, dateTo],
  );
  const dateKey = dateRange ? `${dateRange.from}..${dateRange.to}` : '';

  const base = useMemo(() => {
    let items = hub.state.tasks.filter((t) => !t.archived_at);
    const q = query.trim().toLowerCase();
    if (q) {
      items = items.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          hub.taskKey(t).toLowerCase() === q,
      );
    }
    if (projectId) items = items.filter((t) => t.project_id === projectId);
    if (categoryId) items = items.filter((t) => t.category_id === categoryId);
    if (priority) items = items.filter((t) => t.priority === priority);
    return items;
  }, [hub, query, projectId, categoryId, priority]);

  const openTasks = useMemo(() => {
    let items = base.filter(isOpen);
    switch (view) {
      case 'my_day':
        items = items.filter((t) => isInMyDay(t, today));
        break;
      case 'upcoming':
        items = items.filter((t) => isTaskUpcoming(t, today));
        break;
      case 'in_progress':
        items = items.filter((t) => t.status === 'in_progress');
        break;
      case 'waiting':
        items = items.filter((t) => t.status === 'blocked' || !!t.waiting_on);
        break;
      case 'completed':
        return [];
    }
    if (statuses.length) items = items.filter((t) => statuses.includes(t.status));
    if (dateRange) items = items.filter((t) => scheduledInRange(t, dateRange));
    items.sort((a, b) => {
      if (sort === 'updated') return b.updated_at.localeCompare(a.updated_at);
      if (sort === 'priority') {
        const pr = priorityRank(a.priority) - priorityRank(b.priority);
        if (pr) return pr;
      }
      if (view === 'upcoming') {
        const as = taskSpan(a)?.start ?? '';
        const bs = taskSpan(b)?.start ?? '';
        if (as !== bs) return as.localeCompare(bs);
        return compareByTime(a, b);
      }
      return smartSort(a, b, today);
    });
    return items;
  }, [base, view, statuses, sort, today, dateRange]);

  const completedTasks = useMemo(
    () => sortByCompletedAtDesc(base.filter((t) => t.status === 'done' && completedInRange(t, dateRange))),
    [base, dateRange],
  );
  const showCompletedList = view === 'completed' || (view === 'all' && showCompleted);
  const completedPaging = useLoadMore(
    completedTasks,
    `${hub.workspaceId}|${view}|${query}|${projectId}|${categoryId}|${priority}|${dateKey}`,
    view === 'completed' ? 15 : 6,
  );
  const completedGroups = useMemo(
    () => groupTasksByCompletedDay(completedPaging.visibleItems),
    [completedPaging.visibleItems],
  );

  // Rows shown in list order (for j/k and shift-select)
  const visibleRows = useMemo(
    () => [...openTasks, ...(showCompletedList ? completedPaging.visibleItems : [])],
    [openTasks, showCompletedList, completedPaging.visibleItems],
  );

  const extrasById = useMemo(() => {
    const m = new Map<string, TaskExtras>();
    const get = (id: string) => {
      let e = m.get(id);
      if (!e) m.set(id, (e = { links: [], fileCount: 0, resourceCount: 0 }));
      return e;
    };
    for (const l of hub.state.task_links) get(l.task_id).links.push(l);
    for (const a of hub.state.attachments) if (a.owner_type === 'task') get(a.owner_id).fileCount++;
    for (const r of hub.state.task_resources) get(r.task_id).resourceCount++;
    return m;
  }, [hub.state.task_links, hub.state.attachments, hub.state.task_resources]);
  const NO_EXTRAS: TaskExtras = { links: [], fileCount: 0, resourceCount: 0 };

  async function toggleDone(task: Task, done: boolean) {
    try {
      const prev = { status: task.status, completed_at: task.completed_at };
      await hub.updateTask(task.id, { status: done ? 'done' : 'todo' });
      if (done) {
        toastUndo(`${hub.taskKey(task)} completed`, async () => {
          await hub.updateTask(task.id, prev);
        });
      } else toastSuccess('Task reopened');
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not update task');
    }
  }

  async function toggleMyDay(task: Task) {
    const inMyDay = isInMyDay(task, today);
    await hub.updateTask(task.id, inMyDay ? { due_date: null, start_date: null, start_time: null, end_time: null } : { due_date: today, start_date: null });
    toastSuccess(inMyDay ? 'Removed from My day' : 'Added to My day');
  }

  async function duplicate(task: Task) {
    const copy = await hub.createTask({
      title: `${task.title} (copy)`,
      description: task.description,
      category_id: task.category_id,
      project_id: task.project_id,
      priority: task.priority,
      due_date: task.due_date,
      start_date: task.start_date,
      start_time: task.start_time,
      end_time: task.end_time,
      estimate_minutes: task.estimate_minutes,
      subtasks: task.subtasks.map((s) => ({ ...s, done: false })),
    });
    toastSuccess(`Duplicated as ${hub.taskKey(copy)}`);
    openTask(copy.id);
  }

  async function deleteTask(task: Task) {
    const ok = await confirmToast({
      danger: true,
      title: `Delete ${hub.taskKey(task)}?`,
      message: filesNote(hub.state.attachments.filter((a) => a.owner_type === 'task' && a.owner_id === task.id).length, task.title),
      confirmLabel: 'Delete task',
    });
    if (!ok) return;
    try {
      await hub.deleteTask(task.id);
      if (openTaskId === task.id) closeTask();
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not delete');
      return;
    }
    toastUndo('Task deleted', async () => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { id, user_id, created_at, updated_at, number, ...rest } = task;
      await hub.createTask(rest);
      toastSuccess('Task restored (with a new ID)');
    });
  }

  // ----- bulk actions -----
  const selectedTasks = visibleRows.filter((t) => selected.has(t.id));

  function select(task: Task, on: boolean, shift: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (shift && lastSelected) {
        const a = visibleRows.findIndex((t) => t.id === lastSelected);
        const b = visibleRows.findIndex((t) => t.id === task.id);
        if (a >= 0 && b >= 0) {
          for (const t of visibleRows.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(t.id);
          return next;
        }
      }
      if (on) next.add(task.id);
      else next.delete(task.id);
      return next;
    });
    setLastSelected(task.id);
  }

  async function bulk(patch: Partial<Task>, label: string) {
    const list = selectedTasks;
    try {
      for (const t of list) await hub.updateTask(t.id, patch);
      toastSuccess(`${label}: ${list.length} task${list.length === 1 ? '' : 's'}`);
      setSelected(new Set());
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Bulk update failed');
    }
  }

  async function bulkDelete() {
    const list = selectedTasks;
    if (list.length === 0) return;
    const ok = await confirmToast({
      danger: true,
      title: `Delete ${list.length} task${list.length === 1 ? '' : 's'}?`,
      message: 'They are removed permanently. This cannot be undone.',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    try {
      for (const t of list) await hub.deleteTask(t.id);
      toastSuccess(`Deleted ${list.length} task${list.length === 1 ? '' : 's'}`);
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Delete failed');
    } finally {
      setSelected(new Set());
    }
  }

  // ----- keyboard: n new, / search, j/k move, x select, e/Enter open, c complete -----
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (document.querySelector('[role="listbox"],[role="menu"],[role="alertdialog"]')) return;
      if (openTaskId) {
        // With the panel open, j / k step through the list.
        if (e.key !== 'j' && e.key !== 'k') return;
        const i = visibleRows.findIndex((t) => t.id === openTaskId);
        const next = visibleRows[e.key === 'j' ? i + 1 : i - 1];
        if (next) {
          e.preventDefault();
          openTask(next.id);
        }
        return;
      }
      const rows = layout === 'list' ? visibleRows : [];
      const current = rows[focusIdx];
      switch (e.key) {
        case 'n':
          e.preventDefault();
          quickAddRef.current?.focus();
          break;
        case '/':
          e.preventDefault();
          searchRef.current?.focus();
          break;
        case 'j':
        case 'ArrowDown':
          if (!rows.length) return;
          e.preventDefault();
          setFocusIdx((i) => Math.min(rows.length - 1, i + 1));
          break;
        case 'k':
        case 'ArrowUp':
          if (!rows.length) return;
          e.preventDefault();
          setFocusIdx((i) => Math.max(0, i - 1));
          break;
        case 'x':
          if (current) select(current, !selected.has(current.id), e.shiftKey);
          break;
        case 'e':
        case 'Enter':
          if (current) {
            e.preventDefault();
            openTask(current.id);
          }
          break;
        case 'c':
          if (current) void toggleDone(current, current.status !== 'done');
          break;
        case 'Escape':
          setSelected(new Set());
          setFocusIdx(-1);
          break;
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const t = visibleRows[focusIdx];
    if (t) document.querySelector(`[data-task-id="${t.id}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [focusIdx, visibleRows]);

  function renderRows(items: Task[]) {
    return items.map((task) => {
      const idx = visibleRows.indexOf(task);
      return (
        <TaskRow
          key={task.id}
          task={task}
          taskKey={hub.taskKey(task)}
          category={hub.getCategory(task.category_id)}
          project={projectId ? undefined : hub.getProject(task.project_id)}
          extras={extrasById.get(task.id) ?? NO_EXTRAS}
          workdayHours={prefs.workdayHours}
          onToggleDone={(d) => void toggleDone(task, d)}
          onDuplicate={() => void duplicate(task)}
          onDelete={() => void deleteTask(task)}
          onToggleMyDay={task.status === 'done' ? undefined : () => void toggleMyDay(task)}
          onOpen={() => openTask(task.id)}
          selected={selected.has(task.id)}
          onSelect={(on, shift) => select(task, on, shift)}
          focused={idx === focusIdx}
          active={task.id === openTaskId}
          dense={!!openTaskId}
          extraMenuItems={[
            {
              label: task.is_favorite ? 'Unpin from Home' : 'Pin to Home',
              onClick: () => void hub.updateTask(task.id, { is_favorite: !task.is_favorite }),
            },
          ]}
        />
      );
    });
  }

  const completedToday = useMemo(
    () => sortByCompletedAtDesc(base.filter((t) => t.status === 'done' && matchesCompletedBucket(t, 'today', ''))),
    [base],
  );

  function groupHeader({ label, count, tone, note, action }: { label: string; count?: number; tone?: 'danger'; note?: string; action?: React.ReactNode }) {
    return (
      <div
        className={`flex items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-[9px] text-[11px] font-semibold uppercase tracking-[0.08em] ${
          tone === 'danger'
            ? 'bg-[#fef7f7] text-[var(--color-danger)] dark:bg-[var(--color-danger-soft)]'
            : 'bg-[#fafbfc] text-[var(--color-muted)] dark:bg-[var(--color-surface)]'
        }`}
      >
        <span>
          {label}
          {count != null ? ` · ${count}` : ''}
          {note && <span className="font-medium normal-case tracking-normal"> · {note}</span>}
        </span>
        {action}
      </div>
    );
  }

  function group({ label, items, tone, note }: { label: string; items: Task[]; tone?: 'danger'; note?: string }, key?: string) {
    if (!items.length) return null;
    return (
      <Fragment key={key}>
        {groupHeader({ label, count: items.length, tone, note })}
        <ul>{renderRows(items)}</ul>
      </Fragment>
    );
  }

  function completedToggle({ items, label }: { items: Task[]; label: string }) {
    if (!items.length) return null;
    return (
      <>
        <div className="flex items-center justify-between bg-[#fafbfc] px-4 py-[9px] text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--color-muted)] dark:bg-[var(--color-surface)]">
          <span>
            {label} · {items.length}
          </span>
          <button
            type="button"
            className="text-[13px] font-medium normal-case tracking-normal text-[var(--color-accent)] hover:underline"
            onClick={() => setShowCompleted((v) => !v)}
          >
            {showCompleted ? 'Hide' : 'Show'}
          </button>
        </div>
        {showCompleted && <ul className="border-t border-[var(--color-border)]">{renderRows(items)}</ul>}
      </>
    );
  }

  function renderOpen() {
    const overdue = openTasks.filter((t) => isTaskOverdue(t, today));
    const rest = openTasks.filter((t) => !overdue.includes(t));

    if (view === 'upcoming') {
      const groups = new Map<string, Task[]>();
      for (const t of openTasks) {
        const day = taskSpan(t)?.start ?? '';
        groups.set(day, [...(groups.get(day) ?? []), t]);
      }
      if (!groups.size) return <Empty text="Nothing scheduled after today." />;
      return (
        <section className="panel mb-4 overflow-hidden">
          {[...groups.entries()].map(([day, items]) => (
            group({ label: shortDay(day), items }, day)
          ))}
        </section>
      );
    }

    if (view === 'my_day') {
      const timed = rest.filter((t) => t.start_time).sort(compareByTime);
      const untimed = rest.filter((t) => !t.start_time);
      if (!openTasks.length && !completedToday.length) {
        return <Empty text="Nothing for today. Add a task above, or pull one in from Upcoming." />;
      }
      return (
        <section className="panel mb-4 overflow-hidden">
          {group({ label: 'Overdue', items: overdue, tone: 'danger' })}
          {group({ label: 'Today', items: [...timed, ...untimed], note: timed.length ? 'timed first' : undefined })}
          {!openTasks.length && <div className="px-4 py-6 text-sm text-[var(--color-muted)]">All done for today.</div>}
          {completedToggle({ label: 'Completed today', items: completedToday })}
        </section>
      );
    }

    const label = view === 'waiting' ? 'On hold' : view === 'in_progress' ? 'In progress' : 'Open';
    if (!openTasks.length && view !== 'all') return <Empty text="No open tasks match." />;
    return (
      <section className="panel mb-4 overflow-hidden">
        {group({ label: 'Overdue', items: overdue, tone: 'danger' })}
        {group({ label, items: rest })}
        {!openTasks.length && <div className="px-4 py-6 text-sm text-[var(--color-muted)]">No open tasks match.</div>}
        {view === 'all' && completedTasks.length > 0 && (
          <>
            <div className="flex items-center justify-between bg-[#fafbfc] px-4 py-[9px] text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--color-muted)] dark:bg-[var(--color-surface)]">
              <span>Completed · {completedTasks.length}</span>
              <button
                type="button"
                className="text-[13px] font-medium normal-case tracking-normal text-[var(--color-accent)] hover:underline"
                onClick={() => setShowCompleted((v) => !v)}
              >
                {showCompleted ? 'Hide' : 'Show'}
              </button>
            </div>
            {showCompleted && renderCompleted()}
          </>
        )}
      </section>
    );
  }

  function renderCompleted() {
    if (!completedTasks.length) return <div className="px-4 py-6 text-sm text-[var(--color-muted)]">No completed tasks.</div>;
    return (
      <>
        {completedGroups.map((g) => (
          <div key={g.key}>
            {groupHeader({ label: g.label, count: g.tasks.length })}
            <ul>{renderRows(g.tasks)}</ul>
          </div>
        ))}
        {completedPaging.hasMore && (
          <div className="border-t border-[var(--color-border)] px-4 py-3">
            <LoadMoreButton
              hasMore={completedPaging.hasMore}
              remaining={completedPaging.remaining}
              total={completedPaging.total}
              visibleCount={completedPaging.visibleCount}
              onLoadMore={completedPaging.loadMore}
              itemLabel="completed"
            />
          </div>
        )}
      </>
    );
  }

  if (hub.loading) return <p className="text-sm text-[var(--color-muted)]">Loading tasks…</p>;

  const openAll = base.filter(isOpen);
  const boardTasks = dateRange
    ? base.filter((t) => (isOpen(t) ? scheduledInRange(t, dateRange) : t.status === 'done' && completedInRange(t, dateRange)))
    : base;
  const overdueCount = openAll.filter((t) => isTaskOverdue(t, today)).length;
  const blockedCount = openAll.filter((t) => t.status === 'blocked' || !!t.waiting_on).length;
  const nextMeeting = openAll
    .filter((t) => t.start_time && isInMyDay(t, today) && !isTaskOverdue(t, today) && (t.end_time ?? t.start_time ?? '').slice(0, 5) > nowTime())
    .sort(compareByTime)[0];
  const filterCount = Number(!!categoryId) + Number(!!priority) + Number(statuses.length > 0) + Number(!!dateRange);
  const tabCounts: Record<ViewKey, number> = {
    my_day: openAll.filter((t) => isInMyDay(t, today)).length,
    upcoming: openAll.filter((t) => isTaskUpcoming(t, today)).length,
    in_progress: openAll.filter((t) => t.status === 'in_progress').length,
    waiting: blockedCount,
    all: openAll.length,
    completed: base.filter((t) => t.status === 'done').length,
  };

  const subtitle = (
    <>
      {hub.workspace?.name}
      {layout === 'board' && ' · Board view'} · {openAll.length} open
      {overdueCount > 0 && <span className="text-[var(--color-danger)]"> · {overdueCount} overdue</span>}
      {blockedCount > 0 && layout === 'list' && <> · {blockedCount} on hold</>}
      {nextMeeting && layout === 'list' && <> · next meeting {nextMeeting.start_time?.slice(0, 5)}</>}
    </>
  );

  const filtersButton = (
    <button
      type="button"
      className={`btn-secondary btn-sm ${showFilters || filterCount ? '!border-[#c9dafb] !text-[var(--color-accent)]' : ''}`}
      aria-expanded={showFilters}
      onClick={() => setShowFilters((v) => !v)}
    >
      Filters{filterCount ? ` · ${filterCount}` : ''}
    </button>
  );

  return (
    <div className={openTaskId ? 'lg:pr-[min(540px,45vw)]' : ''}>
      <div className={`mb-4 flex flex-wrap items-center gap-3 ${projectScope ? 'justify-end' : 'justify-between'}`}>
        <div className={projectScope ? 'hidden' : 'min-w-0'}>
          <h1 className="page-title flex items-center gap-2">
            {project && <span className="h-3 w-3 shrink-0 rounded-[3px]" style={{ backgroundColor: project.color }} aria-hidden />}
            <span className="truncate">{project ? project.name : 'Tasks'}</span>
          </h1>
          <p className="page-subtitle">{subtitle}</p>
        </div>
        <label className="flex w-full items-center gap-2 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2 text-sm text-[var(--color-muted)] focus-within:border-[var(--color-accent)] focus-within:ring-2 focus-within:ring-[var(--color-accent-soft)] sm:w-auto sm:min-w-[300px]">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
            <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="1.8" />
            <path d="M20 20l-3.5-3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <input
            ref={searchRef}
            className="min-w-0 flex-1 bg-transparent text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)]"
            placeholder="Search tasks or type an ID…"
            aria-label="Search tasks"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQuery('');
                (e.target as HTMLInputElement).blur();
              }
              if (e.key === 'Enter') {
                const hit = hub.findTaskByKey(query);
                if (hit) openTask(hit.id);
              }
            }}
          />
          {query && (
            <button type="button" className="text-xs hover:text-[var(--color-ink)]" aria-label="Clear search" onClick={() => setQuery('')}>
              ✕
            </button>
          )}
        </label>
      </div>

      <QuickAdd
        ref={quickAddRef}
        defaults={{
          project_id: projectId || null,
          ...(view === 'my_day' && layout === 'list' ? { due_date: today } : {}),
        }}
        placeholder={view === 'my_day' && layout === 'list' ? 'Add to today… e.g. Sprint review 14:00-15:00 @project' : undefined}
      />

      {layout === 'list' ? (
        <div className="mb-4 flex flex-wrap items-center gap-x-1 gap-y-2 border-b border-[var(--color-border)]">
          <div className="-mb-px flex max-w-full gap-1 overflow-x-auto" role="tablist" aria-label="Task views">
            {VIEWS.map((v) => {
              const on = view === v.key || (v.key === 'all' && view === 'in_progress');
              return (
                <button
                  key={v.key}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  className={`shrink-0 border-b-2 px-3 py-2.5 text-sm transition ${
                    on
                      ? 'border-[var(--color-accent)] font-semibold text-[var(--color-accent)]'
                      : 'border-transparent font-medium text-[var(--color-chip-text)] hover:text-[var(--color-ink)]'
                  }`}
                  onClick={() => setView(v.key)}
                >
                  {v.label} <span className="font-medium tabular-nums text-[var(--color-muted)]">{tabCounts[v.key]}</span>
                </button>
              );
            })}
          </div>
          <span className="flex-1" />
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <ViewToggle value="list" options={['list', 'board']} onChange={setLayout} />
            {!projectScope && (
            <ProjectSelect variant="toolbar" allowAll value={projectId} onChange={(v) => setParam({ project: v || null })} />
          )}
            {view !== 'completed' && (
              <SelectDropdown
                aria-label="Sort"
                variant="toolbar"
                prefix="Sort"
                value={sort}
                onChange={(v) => setSort(v as SortKey)}
                options={[
                  { value: 'smart', label: 'Due' },
                  { value: 'priority', label: 'Priority' },
                  { value: 'updated', label: 'Updated' },
                ]}
              />
            )}
            {filtersButton}
          </div>
        </div>
      ) : (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <ViewToggle value="board" options={['list', 'board']} onChange={setLayout} />
          <SelectDropdown
            aria-label="Group board by"
            variant="toolbar"
            prefix="Group"
            value={boardGroup}
            onChange={(v) => setBoardGroup(v as BoardGroup)}
            options={[
              { value: 'status', label: 'Status' },
              { value: 'project', label: 'Project' },
            ]}
          />
          {!projectScope && (
            <ProjectSelect variant="toolbar" allowAll value={projectId} onChange={(v) => setParam({ project: v || null })} />
          )}
          {filtersButton}
          <span className="flex-1" />
          <span className="hidden text-xs text-[var(--color-muted)] md:inline">Drag a card to change its status</span>
        </div>
      )}

      {showFilters && (
        <div className="filter-bar mb-4">
          <SelectDropdown
            aria-label="Category"
            className="sm:w-52"
            value={categoryId}
            onChange={setCategoryId}
            options={[
              { value: '', label: 'All categories' },
              ...categories.map((c) => ({ value: c.id, label: c.name, color: c.color })),
            ]}
          />
          <SelectDropdown
            aria-label="Priority"
            className="sm:w-44"
            value={priority}
            onChange={setPriority}
            options={[{ value: '', label: 'All priorities' }, ...PRIORITIES.map((p) => ({ value: p, label: formatPriority(p) }))]}
          />
          {layout === 'list' && view !== 'completed' && (
            <MultiSelectDropdown
              aria-label="Status"
              values={statuses}
              onChange={setStatuses}
              placeholder="All statuses"
              options={TASK_STATUSES.filter((s) => s !== 'done' && s !== 'cancelled').map((s) => ({
                value: s,
                label: formatTaskStatus(s),
              }))}
            />
          )}
          <SelectDropdown
            aria-label={view === 'completed' ? 'Completed date' : 'Scheduled date'}
            className="sm:w-48"
            value={datePreset}
            onChange={(v) => setDatePreset(v as DatePreset)}
            options={DATE_PRESETS.map((p) => ({
              value: p.value,
              label: p.value === 'any' ? p.label : `${view === 'completed' ? 'Completed' : 'Scheduled'}: ${p.label}`,
            }))}
          />
          {datePreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input
                type="date"
                aria-label="From date"
                className="input w-auto"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(e) => setDateFrom(e.target.value)}
              />
              <span className="text-[var(--color-muted)]">to</span>
              <input
                type="date"
                aria-label="To date"
                className="input w-auto"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </div>
          )}
          {dateRange && (
            <span className="text-xs text-[var(--color-muted)]">
              {view === 'completed' ? 'Completed' : 'Scheduled'} {formatRangeLabel(dateRange)}
              {view !== 'completed' && ' · undated tasks hidden'}
            </span>
          )}
          {filterCount > 0 && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => {
                setCategoryId('');
                setPriority('');
                setStatuses([]);
                setDatePreset('any');
                setDateFrom('');
                setDateTo('');
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}


      {selected.size > 0 && (
        <div className="sticky top-2 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--color-accent)] bg-[var(--color-panel)] px-3 py-2 shadow-md max-lg:top-16">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <button type="button" className="btn-secondary btn-sm" onClick={() => void bulk({ status: 'done' }, 'Completed')}>
            ✓ Complete
          </button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => void bulk({ due_date: today, start_date: null }, 'Moved to today')}>
            Today
          </button>
          <SelectDropdown
            aria-label="Set priority"
            variant="toolbar"
            value=""
            onChange={(v) => v && void bulk({ priority: v as Priority }, `Priority ${formatPriority(v)}`)}
            options={[{ value: '', label: 'Priority…' }, ...PRIORITIES.map((p) => ({ value: p, label: formatPriority(p) }))]}
          />
          <SelectDropdown
            aria-label="Move to project"
            variant="toolbar"
            value=""
            onChange={(v) => v && void bulk({ project_id: v === 'none' ? null : v }, 'Project set')}
            options={[
              { value: '', label: 'Project…' },
              { value: 'none', label: 'No project' },
              ...hub.listProjects().map((p) => ({ value: p.id, label: p.name, color: p.color })),
            ]}
          />
          <button type="button" className="btn-ghost btn-sm text-[var(--color-danger)]" onClick={() => void bulkDelete()}>
            Delete…
          </button>
          <button type="button" className="btn-ghost btn-sm ml-auto" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}

      {layout === 'board' ? (
        <TaskBoard
          tasks={boardTasks}
          group={boardGroup}
          onOpen={openTask}
          extras={extrasById}
          onShowCompleted={() => {
            setLayout('list');
            setView('completed');
          }}
        />
      ) : view === 'completed' ? (
        <section className="panel mb-4 overflow-hidden">{renderCompleted()}</section>
      ) : (
        renderOpen()
      )}

      {openTaskId && <TaskDrawer taskId={openTaskId} onClose={closeTask} />}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="panel mb-4 px-5 py-10 text-center text-sm text-[var(--color-muted)]">{text}</div>;
}
