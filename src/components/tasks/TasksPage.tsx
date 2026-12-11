'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ProjectSelect from '@/components/projects/ProjectSelect';
import QuickAdd from '@/components/tasks/QuickAdd';
import TaskBoard, { type BoardGroup } from '@/components/tasks/TaskBoard';
import TaskDrawer from '@/components/tasks/TaskDrawer';
import TaskRow from '@/components/tasks/TaskRow';
import ConfirmBanner from '@/components/ui/ConfirmBanner';
import LoadMoreButton from '@/components/ui/LoadMoreButton';
import MultiSelectDropdown from '@/components/ui/MultiSelectDropdown';
import SelectDropdown from '@/components/ui/SelectDropdown';
import ViewToggle from '@/components/ui/ViewToggle';
import {
  groupTasksByCompletedDay,
  matchesCompletedBucket,
  sortByCompletedAtDesc,
  type CompletedBucket,
} from '@/lib/completedTasks';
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

const VIEWS: { key: ViewKey; label: string }[] = [
  { key: 'my_day', label: 'My day' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'waiting', label: 'Waiting' },
  { key: 'all', label: 'All open' },
  { key: 'completed', label: 'Completed' },
];

function isViewKey(v: string | null): v is ViewKey {
  return !!v && VIEWS.some((x) => x.key === v);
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

export default function TasksPage() {
  const hub = useHub();
  const prefs = usePreferences();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const today = todayDate();

  const urlView = params.get('view');
  const projectId = params.get('project') ?? '';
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
  const [completedBucket, setCompletedBucket] = useState<CompletedBucket>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lastSelected, setLastSelected] = useState<string | null>(null);
  const [focusIdx, setFocusIdx] = useState(-1);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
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
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const setView = (v: ViewKey) => {
    setViewState(v);
    setParam({ view: v });
  };
  const openTask = useCallback((id: string) => setParam({ task: id }), [setParam]);
  const closeTask = useCallback(() => setParam({ task: null }), [setParam]);

  const project = hub.getProject(projectId);
  const categories = useMemo(() => hub.listCategories('task'), [hub]);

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
  }, [base, view, statuses, sort, today]);

  const completedTasks = useMemo(
    () => sortByCompletedAtDesc(base.filter((t) => t.status === 'done' && matchesCompletedBucket(t, completedBucket, ''))),
    [base, completedBucket],
  );
  const showCompletedList = view === 'completed' || (view === 'all' && showCompleted);
  const completedPaging = useLoadMore(
    completedTasks,
    `${hub.workspaceId}|${view}|${query}|${projectId}|${categoryId}|${completedBucket}`,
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

  const linkCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of hub.state.task_links) m.set(l.task_id, (m.get(l.task_id) ?? 0) + 1);
    return m;
  }, [hub.state.task_links]);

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

  async function confirmDelete() {
    if (!deleteId) return;
    const snapshot = hub.getTask(deleteId);
    await hub.deleteTask(deleteId);
    setDeleteId(null);
    if (!snapshot) return;
    toastUndo('Task deleted', async () => {
      const { id: _id, user_id: _u, created_at: _c, updated_at: _up, number: _n, ...rest } = snapshot;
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
    try {
      for (const t of list) await hub.deleteTask(t.id);
      toastSuccess(`Deleted ${list.length} task${list.length === 1 ? '' : 's'}`);
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Delete failed');
    } finally {
      setSelected(new Set());
      setConfirmBulkDelete(false);
    }
  }

  // ----- keyboard: n new, / search, j/k move, x select, e/Enter open, c complete -----
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (openTaskId || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (document.querySelector('[role="listbox"],[role="menu"]')) return;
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
          linkCount={linkCounts.get(task.id) ?? 0}
          workdayHours={prefs.workdayHours}
          onToggleDone={(d) => void toggleDone(task, d)}
          onDuplicate={() => void duplicate(task)}
          onDelete={() => setDeleteId(task.id)}
          onToggleMyDay={task.status === 'done' ? undefined : () => void toggleMyDay(task)}
          onOpen={() => openTask(task.id)}
          selected={selected.has(task.id)}
          onSelect={(on, shift) => select(task, on, shift)}
          focused={idx === focusIdx}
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

  function renderOpen() {
    if (view === 'upcoming') {
      const groups = new Map<string, Task[]>();
      for (const t of openTasks) {
        const day = taskSpan(t)?.start ?? '';
        groups.set(day, [...(groups.get(day) ?? []), t]);
      }
      if (!groups.size) return <Empty text="Nothing scheduled after today." />;
      return [...groups.entries()].map(([day, items]) => (
        <section key={day} className="mb-4">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-muted)]">
            {shortDay(day)} · {items.length}
          </h2>
          <ul className="panel divide-y divide-[var(--color-border)]">{renderRows(items)}</ul>
        </section>
      ));
    }
    if (!openTasks.length) {
      return (
        <Empty
          text={
            view === 'my_day'
              ? 'Nothing for today. Add a task above, or pull one in from Upcoming.'
              : 'No open tasks match.'
          }
        />
      );
    }
    if (view === 'my_day') {
      const timed = openTasks.filter((t) => t.start_time && !isTaskOverdue(t, today));
      const rest = openTasks.filter((t) => !timed.includes(t));
      return (
        <>
          {timed.length > 0 && (
            <section className="mb-4">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-muted)]">
                Scheduled · {timed.length}
              </h2>
              <ul className="panel divide-y divide-[var(--color-border)]">{renderRows(timed)}</ul>
            </section>
          )}
          {rest.length > 0 && (
            <section className="mb-4">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-muted)]">
                {timed.length ? 'Anytime today' : 'Today'} · {rest.length}
              </h2>
              <ul className="panel divide-y divide-[var(--color-border)]">{renderRows(rest)}</ul>
            </section>
          )}
        </>
      );
    }
    return <ul className="panel mb-4 divide-y divide-[var(--color-border)]">{renderRows(openTasks)}</ul>;
  }

  function renderCompleted() {
    if (!completedTasks.length) return <div className="px-4 py-6 text-sm text-[var(--color-muted)]">No completed tasks.</div>;
    return (
      <>
        {completedGroups.map((g) => (
          <div key={g.key}>
            <div className="border-t border-[var(--color-border)] bg-[var(--color-surface)]/60 px-4 py-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted)]">
                {g.label} · {g.tasks.length}
              </h3>
            </div>
            <ul className="divide-y divide-[var(--color-border)]">{renderRows(g.tasks)}</ul>
          </div>
        ))}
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
      </>
    );
  }

  if (hub.loading) return <p className="text-sm text-[var(--color-muted)]">Loading tasks…</p>;

  const overdueCount = base.filter((t) => isTaskOverdue(t, today)).length;
  const nextMeeting = base
    .filter((t) => isOpen(t) && t.start_time && t.due_date === today && (t.end_time ?? t.start_time ?? '').slice(0, 5) > nowTime())
    .sort(compareByTime)[0];
  const filterCount = Number(!!categoryId) + Number(!!priority) + Number(statuses.length > 0);

  return (
    <div>
      <div className="page-header">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            {project && <span className="h-3 w-3 rounded-[4px]" style={{ backgroundColor: project.color }} aria-hidden />}
            <span className="truncate">{project ? project.name : 'Tasks'}</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--color-muted)]">
            {hub.workspace?.name} · {base.filter(isOpen).length} open
            {overdueCount > 0 && <span className="text-[var(--color-danger)]"> · {overdueCount} overdue</span>}
            {nextMeeting && <> · next {nextMeeting.start_time?.slice(0, 5)} {nextMeeting.title}</>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {project && (
            <button type="button" className="btn-secondary" onClick={() => setParam({ project: null })}>
              All projects
            </button>
          )}
          <ViewToggle value={layout === 'grid' ? 'list' : layout} options={['list', 'board']} onChange={setLayout} />
        </div>
      </div>

      <QuickAdd
        ref={quickAddRef}
        defaults={{
          project_id: projectId || null,
          ...(view === 'my_day' && layout === 'list' ? { due_date: today } : {}),
        }}
        placeholder={
          view === 'my_day'
            ? 'Add to today… e.g. Sprint review 14:00-15:00 @project'
            : undefined
        }
      />

      {layout === 'list' && (
        <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              className={`shrink-0 ${view === v.key ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setView(v.key)}
            >
              {v.label}
              {v.key === 'my_day' && (
                <span className="ml-1.5 tabular-nums opacity-70">{base.filter((t) => isInMyDay(t, today)).length}</span>
              )}
            </button>
          ))}
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative sm:min-w-[14rem] sm:flex-1">
          <input
            ref={searchRef}
            className={`input w-full ${query ? 'pr-10' : ''}`}
            placeholder="Search tasks or type an ID…  ( / )"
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
            <button
              type="button"
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-sm text-[var(--color-muted)] hover:bg-[var(--color-surface)]"
              aria-label="Clear search"
              onClick={() => setQuery('')}
            >
              ✕
            </button>
          )}
        </div>
        <button
          type="button"
          className={showFilters || filterCount ? 'btn-primary' : 'btn-secondary'}
          onClick={() => setShowFilters((v) => !v)}
        >
          Filters{filterCount ? ` · ${filterCount}` : ''}
        </button>
        {layout === 'board' ? (
          <SelectDropdown
            aria-label="Group board by"
            value={boardGroup}
            onChange={(v) => setBoardGroup(v as BoardGroup)}
            options={[
              { value: 'status', label: 'Group: Status' },
              { value: 'project', label: 'Group: Project' },
            ]}
          />
        ) : (
          view !== 'completed' && (
            <SelectDropdown
              aria-label="Sort"
              value={sort}
              onChange={(v) => setSort(v as SortKey)}
              options={[
                { value: 'smart', label: 'Sort: Smart' },
                { value: 'priority', label: 'Sort: Priority' },
                { value: 'updated', label: 'Sort: Updated' },
              ]}
            />
          )
        )}
      </div>

      {showFilters && (
        <div className="filter-bar mb-4">
          {!projectId && <ProjectSelect value="" onChange={(v) => setParam({ project: v || null })} allowAll />}
          <SelectDropdown
            aria-label="Category"
            value={categoryId}
            onChange={setCategoryId}
            options={[
              { value: '', label: 'All categories' },
              ...categories.map((c) => ({ value: c.id, label: c.name, color: c.color })),
            ]}
          />
          <SelectDropdown
            aria-label="Priority"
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
          {view === 'completed' && (
            <SelectDropdown
              aria-label="Completed when"
              value={completedBucket}
              onChange={(v) => setCompletedBucket(v as CompletedBucket)}
              options={[
                { value: 'all', label: 'Any time' },
                { value: 'today', label: 'Today' },
                { value: 'yesterday', label: 'Yesterday' },
                { value: 'week', label: 'This week' },
              ]}
            />
          )}
          {filterCount > 0 && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setCategoryId('');
                setPriority('');
                setStatuses([]);
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      {deleteId && (
        <ConfirmBanner
          danger
          title="Delete this task?"
          message="This permanently removes the task. You can Undo from the toast for a short time."
          confirmLabel="Delete task"
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleteId(null)}
        />
      )}

      {selected.size > 0 && (
        <div className="sticky top-14 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--color-accent)] bg-[var(--color-panel)] px-3 py-2 shadow-md lg:top-16">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <button type="button" className="btn-secondary min-h-8 px-3 py-1 text-xs" onClick={() => void bulk({ status: 'done' }, 'Completed')}>
            ✓ Complete
          </button>
          <button type="button" className="btn-secondary min-h-8 px-3 py-1 text-xs" onClick={() => void bulk({ due_date: today, start_date: null }, 'Moved to today')}>
            Today
          </button>
          <SelectDropdown
            aria-label="Set priority"
            value=""
            onChange={(v) => v && void bulk({ priority: v as Priority }, `Priority ${formatPriority(v)}`)}
            options={[{ value: '', label: 'Priority…' }, ...PRIORITIES.map((p) => ({ value: p, label: formatPriority(p) }))]}
          />
          <SelectDropdown
            aria-label="Move to project"
            value=""
            onChange={(v) => v && void bulk({ project_id: v === 'none' ? null : v }, 'Project set')}
            options={[
              { value: '', label: 'Project…' },
              { value: 'none', label: 'No project' },
              ...hub.listProjects().map((p) => ({ value: p.id, label: p.name, color: p.color })),
            ]}
          />
          <button type="button" className="btn-secondary min-h-8 px-3 py-1 text-xs text-[var(--color-danger)]" onClick={() => setConfirmBulkDelete(true)}>
            Delete…
          </button>
          <button type="button" className="ml-auto text-xs text-[var(--color-muted)] hover:text-[var(--color-ink)]" onClick={() => setSelected(new Set())}>
            Clear (Esc)
          </button>
        </div>
      )}
      {confirmBulkDelete && (
        <ConfirmBanner
          danger
          title={`Delete ${selected.size} tasks?`}
          message="They are removed permanently. This cannot be undone."
          confirmLabel="Delete tasks"
          onConfirm={() => void bulkDelete()}
          onCancel={() => setConfirmBulkDelete(false)}
        />
      )}

      {layout === 'board' ? (
        <TaskBoard tasks={base} group={boardGroup} onOpen={openTask} />
      ) : (
        <>
          {view !== 'completed' && renderOpen()}

          {view === 'all' && (
            <div className="panel overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted)]">
                  Completed · {completedTasks.length}
                </h2>
                <button
                  type="button"
                  className="btn-secondary min-h-8 px-3 py-1.5 text-xs"
                  onClick={() => setShowCompleted((v) => !v)}
                >
                  {showCompleted ? 'Hide' : 'Show'}
                </button>
              </div>
              {showCompleted && renderCompleted()}
            </div>
          )}

          {view === 'completed' && (
            <div className="panel overflow-hidden">
              <div className="px-4 py-3">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted)]">
                  Completed · {completedTasks.length}
                </h2>
                <p className="mt-1 text-xs text-[var(--color-muted)]">Newest first · grouped by completion day</p>
              </div>
              {renderCompleted()}
            </div>
          )}

          <p className="mt-4 hidden text-xs text-[var(--color-muted)] lg:block">
            Keys: <kbd>n</kbd> new · <kbd>/</kbd> search · <kbd>j</kbd>/<kbd>k</kbd> move · <kbd>x</kbd> select ·{' '}
            <kbd>e</kbd> open · <kbd>c</kbd> complete · <kbd>⌘K</kbd> commands
          </p>
        </>
      )}

      {openTaskId && <TaskDrawer taskId={openTaskId} onClose={closeTask} />}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="panel mb-4 px-5 py-10 text-center text-sm text-[var(--color-muted)]">{text}</div>;
}
