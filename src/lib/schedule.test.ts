import { describe, expect, it } from 'vitest';
import { nextOccurrence } from './recurrence';
import {
  dayOfSpan,
  effortLabel,
  isInMyDay,
  isTaskOverdue,
  spanLabel,
  timeLabel,
  validateSchedule,
  workdaysInSpan,
} from './schedule';
import { branchName, parseGitLink } from './gitLinks';
import type { Task } from '@/types/models';

const base = { status: 'todo', start_date: null, due_date: null, start_time: null, end_time: null } as const;
const today = '2026-12-14';

describe('schedule rules', () => {
  it('a task in the middle of its span is in My day but not overdue', () => {
    const t = { ...base, start_date: '2026-12-11', due_date: '2026-12-16' };
    expect(isInMyDay(t, today)).toBe(true);
    expect(isTaskOverdue(t, today)).toBe(false);
    expect(dayOfSpan(t, today)).toEqual({ n: 4, total: 6 });
  });
  it('past due date is overdue; done tasks are not', () => {
    expect(isTaskOverdue({ ...base, due_date: '2026-12-13' }, today)).toBe(true);
    expect(isTaskOverdue({ ...base, due_date: '2026-12-13', status: 'done' }, today)).toBe(false);
  });
  it('labels', () => {
    expect(timeLabel({ ...base, start_time: '14:00:00', end_time: '15:00:00' })).toBe('14:00–15:00');
    expect(timeLabel({ ...base, start_time: '15:00' })).toBe('at 15:00');
    expect(spanLabel({ ...base, start_date: '2026-12-11', due_date: '2026-12-14' })).toBe('Fri 11 → Mon 14 Dec');
    expect(effortLabel(480)).toBe('~1d');
    expect(effortLabel(360)).toBe('~6h');
    expect(effortLabel(45)).toBe('~45m');
  });
  it('validates', () => {
    expect(validateSchedule({ start_date: '2026-12-15', due_date: '2026-12-14', start_time: null, end_time: null })).toMatch(/Start/);
    expect(validateSchedule({ start_date: null, due_date: today, start_time: null, end_time: '10:00' })).toMatch(/start time/);
    expect(validateSchedule({ start_date: null, due_date: today, start_time: '11:00', end_time: '10:00' })).toMatch(/after/);
    expect(validateSchedule({ start_date: '2026-12-14', due_date: '2026-12-15', start_time: '14:00', end_time: '12:00' })).toBeNull();
  });
  it('counts workdays', () => {
    expect(workdaysInSpan('2026-12-11', '2026-12-14')).toBe(2);
  });
});

describe('recurrence', () => {
  it('moves weekday tasks past the weekend and keeps the span length', () => {
    const t = { ...base, due_date: '2026-12-11', start_date: '2026-12-10', recurrence: { freq: 'weekdays' }, subtasks: [{ id: 'a', title: 'x', done: true }] } as unknown as Task;
    expect(nextOccurrence(t, '2026-12-11')).toEqual({
      due_date: '2026-12-14',
      start_date: '2026-12-13',
      subtasks: [{ id: 'a', title: 'x', done: false }],
    });
  });
  it('skips past dates when completed late', () => {
    const t = { ...base, due_date: '2026-12-01', recurrence: { freq: 'weekly', interval: 1 }, subtasks: [] } as unknown as Task;
    expect(nextOccurrence(t, '2026-12-14')?.due_date).toBe('2026-12-15');
  });
  it('clamps monthly to month end', () => {
    const t = { ...base, due_date: '2027-01-31', recurrence: { freq: 'monthly' }, subtasks: [] } as unknown as Task;
    expect(nextOccurrence(t, '2027-01-31')?.due_date).toBe('2027-02-28');
  });
});

describe('git links', () => {
  it('parses GitHub PRs, branches and commits', () => {
    expect(parseGitLink('https://github.com/workhub/api/pull/128')).toMatchObject({ kind: 'pull_request', repo: 'workhub/api', ref: '128', title: 'PR #128' });
    expect(parseGitLink('https://github.com/workhub/api/tree/feature/OFF-42-x')).toMatchObject({ kind: 'branch', ref: 'feature/OFF-42-x' });
    expect(parseGitLink('https://github.com/a/b/commit/a1b2c3d4e5')).toMatchObject({ kind: 'commit', title: 'a1b2c3d' });
  });
  it('parses GitLab, Bitbucket and Azure DevOps', () => {
    expect(parseGitLink('https://gitlab.com/g/sub/repo/-/merge_requests/7')).toMatchObject({ provider: 'gitlab', repo: 'g/sub/repo', kind: 'pull_request' });
    expect(parseGitLink('https://bitbucket.org/ws/repo/pull-requests/3')).toMatchObject({ provider: 'bitbucket', kind: 'pull_request' });
    expect(parseGitLink('https://dev.azure.com/org/proj/_git/repo/pullrequest/55')).toMatchObject({ provider: 'azure_devops', ref: '55' });
  });
  it('rejects non-URLs and builds branch names', () => {
    expect(parseGitLink('not a url')).toBeNull();
    expect(branchName('OFF-42', 'Fix invoice parser totals!')).toBe('feature/OFF-42-fix-invoice-parser-totals');
  });
});

import { parseEffort } from './schedule';
describe('parseEffort', () => {
  it('reads units', () => {
    expect(parseEffort('~6h')).toBe(360);
    expect(parseEffort('1.5d')).toBe(720);
    expect(parseEffort('1h30m')).toBe(90);
    expect(parseEffort('45')).toBe(45);
    expect(parseEffort('')).toBeNull();
    expect(parseEffort('soon')).toBeNaN();
    expect(parseEffort('1d', 6)).toBe(360);
  });
});
