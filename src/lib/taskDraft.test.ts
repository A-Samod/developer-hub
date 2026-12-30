import { describe, expect, it } from 'vitest';
import { adoptServer, buildPatch, createSerialQueue, draftOf, savedOf } from '@/lib/taskDraft';
import type { Task } from '@/types/models';

function task(over: Partial<Task> = {}): Task {
  return {
    id: 't1',
    title: 'Fix parser',
    description: 'A',
    waiting_on: null,
    estimate_minutes: null,
    start_date: null,
    due_date: null,
    start_time: null,
    end_time: null,
    ...over,
  } as Task;
}

describe('buildPatch', () => {
  it('is empty when nothing changed', () => {
    const t = task();
    expect(buildPatch(draftOf(t, 8), savedOf(t), 8)).toEqual({});
  });

  it('sends only the changed fields', () => {
    const t = task();
    const d = { ...draftOf(t, 8), description: 'AB', title: '  New title ' };
    expect(buildPatch(d, savedOf(t), 8)).toEqual({ title: 'New title', description: 'AB' });
  });

  it('compares against what the server has, so reverting to older text is still sent', () => {
    // server now has "AB" (saved earlier); the user deletes back to "A"
    const saved = savedOf(task({ description: 'AB' }));
    const d = draftOf(task({ description: 'A' }), 8);
    expect(buildPatch(d, saved, 8)).toEqual({ description: 'A' });
  });

  it('ignores an unreadable effort and an empty title', () => {
    const t = task();
    const d = { ...draftOf(t, 8), effort: '2x', title: '   ' };
    expect(buildPatch(d, savedOf(t), 8)).toEqual({});
  });
});

describe('adoptServer — a finished save never overwrites typing', () => {
  it('keeps text typed while the save was running', () => {
    // saved "abc"; user typed "abcd" while that save was in flight
    const before = savedOf(task({ description: 'ab' }));
    const typed = { ...draftOf(task({ description: 'ab' }), 8), description: 'abcd' };
    const serverAfterSave = savedOf(task({ description: 'abc' }));
    const out = adoptServer(typed, before, serverAfterSave, 8);
    expect(out.draft.description).toBe('abcd'); // not reset to "abc"
    expect(out.saved.description).toBe('abc');
    // and the next save still sends the extra character
    expect(buildPatch(out.draft, out.saved, 8)).toEqual({ description: 'abcd' });
  });

  it('keeps a trailing space the title save trimmed away', () => {
    const before = savedOf(task({ title: 'foo' }));
    const typed = { ...draftOf(task({ title: 'foo' }), 8), title: 'foo ' };
    const out = adoptServer(typed, before, savedOf(task({ title: 'foo' })), 8);
    expect(out.draft.title).toBe('foo ');
  });

  it('follows a change made elsewhere to a field you have not touched', () => {
    const before = savedOf(task());
    const d = draftOf(task(), 8);
    const server = savedOf(task({ due_date: '2026-12-20', estimate_minutes: 120 }));
    const out = adoptServer(d, before, server, 8);
    expect(out.draft.schedule.due_date).toBe('2026-12-20');
    expect(out.draft.effort).toBe('2h');
  });

  it('does not touch the description when only the schedule changed elsewhere', () => {
    const before = savedOf(task());
    const typed = { ...draftOf(task(), 8), description: 'A and more' };
    const server = savedOf(task({ due_date: '2026-12-20' }));
    const out = adoptServer(typed, before, server, 8);
    expect(out.draft.description).toBe('A and more');
    expect(out.draft.schedule.due_date).toBe('2026-12-20');
  });

  it('returns the same draft object when nothing changed', () => {
    const t = task();
    const d = draftOf(t, 8);
    expect(adoptServer(d, savedOf(t), savedOf(t), 8).draft).toBe(d);
  });
});

describe('createSerialQueue', () => {
  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('runs jobs one at a time, in order, even when an earlier one is slower', async () => {
    const enqueue = createSerialQueue();
    const log: string[] = [];
    let running = 0;
    let maxRunning = 0;
    const job = (name: string, ms: number) => async () => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      log.push(`start ${name}`);
      await delay(ms);
      log.push(`end ${name}`);
      running -= 1;
    };
    await Promise.all([enqueue(job('a', 30)), enqueue(job('b', 1)), enqueue(job('c', 1))]);
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
    expect(maxRunning).toBe(1);
  });

  it('keeps going after a job fails', async () => {
    const enqueue = createSerialQueue();
    const failed = enqueue(async () => {
      throw new Error('boom');
    });
    await expect(failed).rejects.toThrow('boom');
    await expect(enqueue(async () => 'ok')).resolves.toBe('ok');
  });

  it('reads the latest text when a queued job finally runs', async () => {
    const enqueue = createSerialQueue();
    let text = 'abc';
    const sent: string[] = [];
    const first = enqueue(async () => {
      sent.push(text);
      await delay(20);
    });
    await delay(5); // first save is now running (in flight)
    text = 'abcd'; // typed while the first save is in flight
    const second = enqueue(async () => {
      sent.push(text); // read at run time, not at queue time
    });
    await Promise.all([first, second]);
    expect(sent).toEqual(['abc', 'abcd']);
  });
});
