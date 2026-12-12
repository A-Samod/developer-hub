import { describe, expect, it } from 'vitest';
import { fetchAllPages, findImportMatch } from './importMatch';

const rows = [
  { id: 'a', title: 'Deploy notes', ws: 'w1' },
  { id: 'b', title: 'Deploy notes', ws: 'w2' },
  { id: 'c', title: 'Other', ws: 'w1' },
];

describe('findImportMatch', () => {
  it('prefers id over title', () => {
    expect(findImportMatch(rows, { id: 'c', title: 'Deploy notes' })?.id).toBe('c');
  });
  it('falls back to case-insensitive title', () => {
    expect(findImportMatch(rows, { id: 'zzz', title: ' deploy NOTES ' })?.id).toBe('a');
  });
  it('respects scope for title matches', () => {
    expect(findImportMatch(rows, { title: 'Deploy notes' }, (r) => r.ws === 'w2')?.id).toBe('b');
  });
  it('returns undefined when nothing matches', () => {
    expect(findImportMatch(rows, { title: 'Nope' })).toBeUndefined();
  });
});

describe('fetchAllPages', () => {
  it('reads past the page size', async () => {
    const all = Array.from({ length: 2500 }, (_, i) => i);
    const result = await fetchAllPages(async (from, to) => ({
      data: all.slice(from, to + 1),
      error: null,
    }));
    expect(result).toHaveLength(2500);
  });
  it('throws page errors', async () => {
    await expect(
      fetchAllPages(async () => ({ data: null, error: new Error('boom') })),
    ).rejects.toThrow('boom');
  });
});
