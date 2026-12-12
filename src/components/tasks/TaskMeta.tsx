'use client';

import { recurrenceLabel } from '@/lib/recurrence';
import { effortLabel, isMultiDay, spanLabel } from '@/lib/schedule';
import type { Category, Project, Task, TaskLink } from '@/types/models';

/** Readable text colour from a swatch: mixes toward ink, so it works in light and dark. */
export function toneText(color: string): string {
  return `color-mix(in srgb, ${color} 72%, var(--color-ink))`;
}
export function toneBg(color: string): string {
  return `color-mix(in srgb, ${color} 14%, var(--color-panel))`;
}

export type TaskExtras = {
  links: TaskLink[];
  fileCount: number;
  resourceCount: number;
};

function prLabel(l: TaskLink): string {
  const num = l.ref?.match(/\d+/)?.[0];
  const state = l.status ? ` · ${l.status}` : '';
  return `PR${num ? ` #${num}` : ''}${state}`;
}

export function GitChips({ links, max = 2 }: { links: TaskLink[]; max?: number }) {
  const branch = links.find((l) => l.kind === 'branch');
  const prs = links.filter((l) => l.kind === 'pull_request');
  const chips = [];
  if (branch?.ref) {
    chips.push(
      <span
        key="branch"
        className="max-w-full truncate rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-[7px] py-px font-mono text-[var(--color-chip-text)]"
        title={branch.ref}
      >
        ⎇ {branch.ref}
      </span>,
    );
  }
  for (const pr of prs.slice(0, Math.max(0, max - chips.length))) {
    const open = pr.status === 'open';
    chips.push(
      <span
        key={pr.id}
        className={`rounded-md px-[7px] py-px ${
          open
            ? 'bg-[var(--color-success-soft)] text-[var(--color-success)]'
            : 'bg-[var(--color-chip)] text-[var(--color-chip-text)]'
        }`}
      >
        {prLabel(pr)}
      </span>,
    );
  }
  return <>{chips}</>;
}

/** The grey meta line under a task title (mockup style). */
export default function TaskMeta({
  task,
  category,
  project,
  extras,
  workdayHours = 8,
}: {
  task: Task;
  category?: Category;
  project?: Project;
  extras: TaskExtras;
  workdayHours?: number;
}) {
  const done = task.status === 'done';
  const effort = effortLabel(task.estimate_minutes, workdayHours);
  const subDone = task.subtasks.filter((s) => s.done).length;
  const otherLinks = extras.links.filter((l) => l.kind !== 'branch' && l.kind !== 'pull_request').length;

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--color-muted)]">
      {project && <span style={{ color: toneText(project.color) }}>■ {project.name}</span>}
      {category && <span style={{ color: toneText(category.color) }}>● {category.name}</span>}
      {!done && task.priority === 'high' && <span className="text-[#9a4a00] dark:text-[var(--color-warning)]">High</span>}
      {!done && task.priority === 'urgent' && <span className="font-medium text-[var(--color-danger)]">Urgent</span>}
      {!done && task.status === 'blocked' && (
        <span className="rounded-full bg-[var(--color-danger-soft)] px-[7px] py-px text-[var(--color-danger)]">On hold</span>
      )}
      {!done && task.status === 'in_progress' && (
        <span className="rounded-full bg-[var(--color-accent-soft)] px-[7px] py-px text-[var(--color-accent)]">In progress</span>
      )}
      {task.waiting_on && !done && <span>waiting on: {task.waiting_on}</span>}
      {task.recurrence && <span>↻ {recurrenceLabel(task.recurrence)}</span>}
      {isMultiDay(task) && <span className="text-[var(--color-chip-text)]">▭ {spanLabel(task)}</span>}
      {effort && <span>Effort {effort}</span>}
      {task.subtasks.length > 0 && (
        <span className="tabular-nums">
          Subtasks {subDone}/{task.subtasks.length}
        </span>
      )}
      {extras.fileCount > 0 && (
        <span>
          {extras.fileCount} file{extras.fileCount === 1 ? '' : 's'}
        </span>
      )}
      {extras.resourceCount > 0 && (
        <span>
          {extras.resourceCount} linked item{extras.resourceCount === 1 ? '' : 's'}
        </span>
      )}
      {otherLinks > 0 && (
        <span>
          {otherLinks} link{otherLinks === 1 ? '' : 's'}
        </span>
      )}
      <GitChips links={extras.links} />
    </div>
  );
}
