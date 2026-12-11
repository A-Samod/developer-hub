import { describe, expect, it } from 'vitest';
import { parseQuickAdd, type QuickAddContext } from './quickAdd';

// 2026-12-12 is a Saturday
const ctx: QuickAddContext = {
  today: '2026-12-12',
  workdayHours: 8,
  projects: [
    { id: 'p1', name: 'Advantis' },
    { id: 'p2', name: 'Internal tools' },
  ],
  categories: [
    { id: 'c1', name: 'Bug' },
    { id: 'c2', name: 'BA' },
  ],
  workspaces: [
    { id: 'w1', name: 'Office', slug: 'office', task_prefix: 'OFF' },
    { id: 'w2', name: 'Personal', slug: 'personal', task_prefix: 'ME' },
  ],
};

describe('parseQuickAdd', () => {
  it('parses the full example from the plan', () => {
    const r = parseQuickAdd('Fix invoice parser totals @advantis #bug !high mon-tue ~6h', ctx);
    expect(r.title).toBe('Fix invoice parser totals');
    expect(r.projectId).toBe('p1');
    expect(r.categoryId).toBe('c1');
    expect(r.priority).toBe('high');
    expect(r.startDate).toBe('2026-12-14');
    expect(r.dueDate).toBe('2026-12-15');
    expect(r.estimateMinutes).toBe(360);
  });

  it('keeps plain titles untouched', () => {
    const r = parseQuickAdd("Review today's PR for monitoring", ctx);
    expect(r.title).toBe("Review today's PR for monitoring");
    expect(r.dueDate).toBeUndefined();
  });

  it('parses a meeting time range and defaults the date to today', () => {
    const r = parseQuickAdd('Sprint review 14:00-15:00', ctx);
    expect(r.title).toBe('Sprint review');
    expect(r.dueDate).toBe('2026-12-12');
    expect(r.startTime).toBe('14:00');
    expect(r.endTime).toBe('15:00');
  });

  it('parses am/pm ranges and single times', () => {
    expect(parseQuickAdd('Call 10-11am', ctx)).toMatchObject({ startTime: '10:00', endTime: '11:00' });
    expect(parseQuickAdd('Call 2 people at 3pm fri', ctx)).toMatchObject({
      title: 'Call 2 people',
      startTime: '15:00',
      dueDate: '2026-12-18',
    });
  });

  it('parses day-month ranges and single dates', () => {
    expect(parseQuickAdd('Release 14-16 dec', ctx)).toMatchObject({
      startDate: '2026-12-14',
      dueDate: '2026-12-16',
    });
    expect(parseQuickAdd('Renew 3 jan', ctx).dueDate).toBe('2027-01-03');
    expect(parseQuickAdd('Pay tomorrow', ctx).dueDate).toBe('2026-12-13');
    expect(parseQuickAdd('Plan next week', ctx).dueDate).toBe('2026-12-14');
    expect(parseQuickAdd('Check in 3 days', ctx).dueDate).toBe('2026-12-15');
  });

  it('parses "for 2d" spans', () => {
    expect(parseQuickAdd('Migration mon for 2d', ctx)).toMatchObject({
      startDate: '2026-12-14',
      dueDate: '2026-12-15',
    });
  });

  it('parses effort in days using workday hours', () => {
    expect(parseQuickAdd('Big thing ~1d', ctx).estimateMinutes).toBe(480);
    expect(parseQuickAdd('Small ~45m', ctx).estimateMinutes).toBe(45);
  });

  it('parses recurrence and workspace override', () => {
    const r = parseQuickAdd('Daily standup every weekday 09:30-09:45 ^personal', ctx);
    expect(r.title).toBe('Daily standup');
    expect(r.recurrence).toEqual({ freq: 'weekdays', interval: 1 });
    expect(r.workspaceId).toBe('w2');
    expect(r.dueDate).toBe('2026-12-12');
    expect(parseQuickAdd('Sync every mon', ctx).dueDate).toBe('2026-12-14');
  });

  it('leaves unknown @/# tokens in the title', () => {
    const r = parseQuickAdd('Email @nobody about #unknown', ctx);
    expect(r.title).toBe('Email @nobody about #unknown');
  });

  it('supports numeric priorities', () => {
    expect(parseQuickAdd('Fix !1', ctx).priority).toBe('urgent');
  });
});
