import { describe, expect, it } from 'vitest';
import { resolveDateRange, scheduledInRange } from '@/lib/dateRange';
import type { Task } from '@/types/models';

const today = '2026-12-12'; // Saturday

describe('resolveDateRange', () => {
  it('returns null for any / empty custom', () => {
    expect(resolveDateRange('any', today)).toBeNull();
    expect(resolveDateRange('custom', today, '', '')).toBeNull();
  });
  it('computes week (Mon–Sun) and months', () => {
    expect(resolveDateRange('this_week', today)).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(resolveDateRange('this_month', today)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(resolveDateRange('last_month', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(resolveDateRange('last_7', today)).toEqual({ from: '2026-12-06', to: '2026-12-12' });
  });
  it('orders a reversed custom range', () => {
    expect(resolveDateRange('custom', today, '2026-12-10', '2026-12-01')).toEqual({ from: '2026-12-01', to: '2026-12-10' });
  });
});

describe('scheduledInRange', () => {
  const t = (start_date: string | null, due_date: string | null) => ({ start_date, due_date }) as Task;
  const range = { from: '2026-12-07', to: '2026-12-13' };
  it('matches overlapping spans and skips undated', () => {
    expect(scheduledInRange(t('2026-12-01', '2026-12-08'), range)).toBe(true);
    expect(scheduledInRange(t(null, '2026-12-20'), range)).toBe(false);
    expect(scheduledInRange(t(null, null), range)).toBe(false);
  });
});
