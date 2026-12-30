import type { Schedule } from '@/components/tasks/WhenPicker';
import { effortLabel, parseEffort, validateSchedule } from '@/lib/schedule';
import type { Task } from '@/types/models';

/**
 * Pure helpers behind the task editor's autosave. The editor keeps two copies:
 *   draft — what is in the text boxes right now
 *   saved — what the server is known to have
 * Saves are the difference between them; server updates only change a field
 * the user has not touched, so a finished save can never overwrite typing.
 */

export type TextDraft = {
  title: string;
  description: string;
  waiting_on: string;
  effort: string;
  schedule: Schedule;
};

export type Saved = {
  title: string;
  description: string;
  waiting_on: string | null;
  estimate_minutes: number | null;
  schedule: Schedule;
};

export function scheduleOf(task: Task): Schedule {
  return {
    start_date: task.start_date,
    due_date: task.due_date,
    start_time: task.start_time ? task.start_time.slice(0, 5) : null,
    end_time: task.end_time ? task.end_time.slice(0, 5) : null,
  };
}

export function sameSchedule(a: Schedule, b: Schedule) {
  return (
    a.start_date === b.start_date &&
    a.due_date === b.due_date &&
    a.start_time === b.start_time &&
    a.end_time === b.end_time
  );
}

export function savedOf(task: Task): Saved {
  return {
    title: task.title,
    description: task.description,
    waiting_on: task.waiting_on ?? null,
    estimate_minutes: task.estimate_minutes ?? null,
    schedule: scheduleOf(task),
  };
}

export function draftOf(task: Task, workdayHours: number): TextDraft {
  return {
    title: task.title,
    description: task.description,
    waiting_on: task.waiting_on ?? '',
    effort: effortLabel(task.estimate_minutes, workdayHours).replace(/^~/, ''),
    schedule: scheduleOf(task),
  };
}

/** Effort text → minutes. NaN = unreadable (not saved until fixed). */
function effortMinutes(text: string, workdayHours: number): number | null {
  return parseEffort(text, workdayHours);
}

/** The fields that would be sent right now. Empty object = nothing to save. */
export function buildPatch(draft: TextDraft, saved: Saved, workdayHours: number): Partial<Task> {
  const patch: Partial<Task> = {};
  const title = draft.title.trim();
  if (title && title !== saved.title) patch.title = title;
  if (draft.description !== saved.description) patch.description = draft.description;
  const waiting = draft.waiting_on.trim() || null;
  if (waiting !== saved.waiting_on) patch.waiting_on = waiting;
  const effort = effortMinutes(draft.effort, workdayHours);
  if (!Number.isNaN(effort) && effort !== saved.estimate_minutes) patch.estimate_minutes = effort;
  if (!validateSchedule(draft.schedule) && !sameSchedule(draft.schedule, saved.schedule)) {
    Object.assign(patch, draft.schedule);
  }
  return patch;
}

/**
 * Apply what the server now says. A field only follows the server when the
 * server changed it (differs from `saved`) AND the user has not edited it
 * (draft still matches `saved`). Edited fields keep the user's text.
 * Returns the new draft (same object if nothing changed) and the new baseline.
 */
export function adoptServer(
  draft: TextDraft,
  saved: Saved,
  server: Saved,
  workdayHours: number,
): { draft: TextDraft; saved: Saved } {
  let next = draft;
  const set = (patch: Partial<TextDraft>) => {
    next = { ...next, ...patch };
  };

  if (server.title !== saved.title && draft.title.trim() === saved.title) set({ title: server.title });
  if (server.description !== saved.description && draft.description === saved.description) {
    set({ description: server.description });
  }
  if (server.waiting_on !== saved.waiting_on && (draft.waiting_on.trim() || null) === saved.waiting_on) {
    set({ waiting_on: server.waiting_on ?? '' });
  }
  if (
    server.estimate_minutes !== saved.estimate_minutes &&
    effortMinutes(draft.effort, workdayHours) === saved.estimate_minutes
  ) {
    set({ effort: effortLabel(server.estimate_minutes, workdayHours).replace(/^~/, '') });
  }
  if (!sameSchedule(server.schedule, saved.schedule) && sameSchedule(draft.schedule, saved.schedule)) {
    set({ schedule: server.schedule });
  }
  return { draft: next, saved: server };
}

/**
 * Runs async jobs strictly one after another, in the order queued, so an older
 * save can never finish after (and overwrite) a newer one.
 */
export function createSerialQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = tail.then(job, job);
    tail = result.catch(() => undefined);
    return result;
  };
}
