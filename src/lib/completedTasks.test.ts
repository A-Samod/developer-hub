import { describe, expect, it } from 'vitest';
import { groupTasksByCompletedDay, sortByCompletedAtDesc } from './completedTasks';
import type { Task } from '@/types/models';

function task(id: string, completed_at: string): Task {
  return { id, completed_at, updated_at: completed_at } as Task;
}

describe('completed tasks', () => {
  it('sorts newest first', () => {
    const sorted = sortByCompletedAtDesc([
      task('old', '2026-12-01T05:00:00Z'),
      task('new', '2026-12-10T05:00:00Z'),
    ]);
    expect(sorted.map((t) => t.id)).toEqual(['new', 'old']);
  });
  it('groups by Sri Lanka calendar day', () => {
    // 20:00Z on the 9th is 01:30 on the 10th in Colombo
    const groups = groupTasksByCompletedDay([
      task('a', '2026-12-09T20:00:00Z'),
      task('b', '2026-12-10T03:00:00Z'),
      task('c', '2026-12-09T10:00:00Z'),
    ]);
    expect(groups.map((g) => [g.key, g.tasks.length])).toEqual([
      ['2026-12-10', 2],
      ['2026-12-09', 1],
    ]);
  });
});
