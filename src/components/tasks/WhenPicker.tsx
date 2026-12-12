'use client';

import { addDays, todayDate, tomorrowDate } from '@/lib/dates';
import {
  durationLabel,
  fromMinutes,
  shortTime,
  spanLabel,
  toMinutes,
  validateSchedule,
  weekdayIndex,
  workdaysInSpan,
} from '@/lib/schedule';

export type Schedule = {
  start_date: string | null;
  due_date: string | null;
  start_time: string | null;
  end_time: string | null;
};

const chip =
  'rounded-full border px-2.5 py-1 text-xs font-medium transition border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-chip-text)] hover:text-[var(--color-ink)]';
const chipOn =
  'rounded-full border px-2.5 py-1 text-xs font-medium transition border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]';
const dateInput =
  'rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-[7px] text-sm font-medium text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]';

function nextMonday(from: string): string {
  const wd = weekdayIndex(from);
  return addDays(from, ((8 - wd) % 7) || 7);
}

/**
 * "When" field: optional start → due dates and optional time.
 * Nothing is required; no time = all day.
 */
export default function WhenPicker({
  value,
  onChange,
}: {
  value: Schedule;
  onChange: (next: Schedule) => void;
}) {
  const today = todayDate();
  const hasTime = Boolean(value.start_time);
  const multi = Boolean(value.start_date && value.due_date && value.start_date !== value.due_date);
  const error = validateSchedule(value);

  const set = (patch: Partial<Schedule>) => {
    const next = { ...value, ...patch };
    // a lone start date is just a due date
    if (next.start_date && !next.due_date) {
      next.due_date = next.start_date;
      next.start_date = null;
    }
    if (next.start_date && next.start_date === next.due_date) next.start_date = null;
    if (!next.start_time) next.end_time = null;
    onChange(next);
  };

  const single = (d: string | null) =>
    set({ start_date: null, due_date: d, ...(d ? {} : { start_time: null, end_time: null }) });

  const quick = [
    { label: 'Today', on: () => single(today), active: !multi && value.due_date === today },
    { label: 'Tomorrow', on: () => single(tomorrowDate()), active: !multi && value.due_date === tomorrowDate() },
    { label: 'Next week', on: () => single(nextMonday(today)), active: !multi && value.due_date === nextMonday(today) },
    {
      label: '+1 day',
      on: () => {
        if (!value.due_date) return single(tomorrowDate());
        set({
          due_date: addDays(value.due_date, 1),
          start_date: value.start_date ? addDays(value.start_date, 1) : null,
        });
      },
      active: false,
    },
    { label: 'No date', on: () => single(null), active: !value.due_date && !value.start_date },
  ];

  const durations = [15, 30, 60, 120];
  const currentDuration =
    value.start_time && value.end_time && !multi ? toMinutes(value.end_time) - toMinutes(value.start_time) : null;

  const summary = (() => {
    if (!value.due_date) return 'Anytime — no date';
    const parts = [spanLabel(value as never)];
    if (multi) {
      const wd = workdaysInSpan(value.start_date!, value.due_date);
      parts.push(`${durationLabel(value as never)} · ${wd} workday${wd === 1 ? '' : 's'}`);
    }
    if (value.start_time) {
      parts.push(
        value.end_time
          ? `${shortTime(value.start_time)}–${shortTime(value.end_time)}${multi ? '' : ` (${durationLabel(value as never)})`}`
          : `at ${shortTime(value.start_time)}`,
      );
    } else {
      parts.push('all day');
    }
    return parts.join(' · ');
  })();

  const overdue = Boolean(value.due_date && value.due_date < today);
  const wdCount = multi ? workdaysInSpan(value.start_date!, value.due_date!) : 0;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          aria-label="Start date (optional)"
          title="Start date (optional)"
          className={`${dateInput} ${value.start_date ? '' : 'text-[var(--color-muted)]'}`}
          value={value.start_date ?? ''}
          max={value.due_date ?? undefined}
          onChange={(e) => {
            const d = e.target.value || null;
            if (!d) return set({ start_date: null });
            set({ start_date: d, due_date: value.due_date && value.due_date >= d ? value.due_date : d });
          }}
        />
        <span className="text-[var(--color-muted)]" aria-hidden>
          →
        </span>
        <input
          type="date"
          aria-label="Due date"
          title="Due date"
          className={`${dateInput} ${overdue ? '!border-[#f3dede] !bg-[#fef7f7] !text-[var(--color-danger)] dark:!border-[var(--color-danger)]/40 dark:!bg-[var(--color-danger-soft)]' : ''}`}
          value={value.due_date ?? ''}
          min={value.start_date ?? undefined}
          onChange={(e) => set({ due_date: e.target.value || null })}
        />
        {multi && (
          <span className="rounded-full bg-[var(--color-chip)] px-2 py-0.5 text-xs text-[var(--color-muted)]">
            {wdCount} workday{wdCount === 1 ? '' : 's'}
          </span>
        )}
        <span className="flex-1" />
        {!hasTime && (
          <button
            type="button"
            className="btn-dashed"
            disabled={!value.due_date}
            title={value.due_date ? 'For meetings and calls — otherwise all day' : 'Pick a date first'}
            onClick={() => set({ start_time: '09:00', end_time: '10:00' })}
          >
            + Add time
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {quick.map((q) => (
          <button key={q.label} type="button" className={q.active ? chipOn : chip} onClick={q.on}>
            {q.label}
          </button>
        ))}
      </div>

      {hasTime && (
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label" htmlFor="when-from">
              From{multi ? ' (start day)' : ''}
            </label>
            <input
              id="when-from"
              type="time"
              step={300}
              className="input w-32"
              value={shortTime(value.start_time)}
              onChange={(e) => {
                const t = e.target.value || null;
                if (!t) return set({ start_time: null });
                // keep the same duration when moving the start
                const dur = currentDuration && currentDuration > 0 ? currentDuration : null;
                set({ start_time: t, end_time: dur && !multi ? fromMinutes(toMinutes(t) + dur) : value.end_time });
              }}
            />
          </div>
          <div>
            <label className="label" htmlFor="when-to">
              To{multi ? ' (due day)' : ''} <span className="font-normal text-[var(--color-muted)]">(optional)</span>
            </label>
            <input
              id="when-to"
              type="time"
              step={300}
              className="input w-32"
              value={shortTime(value.end_time)}
              onChange={(e) => set({ end_time: e.target.value || null })}
            />
          </div>
          <button type="button" className="btn-ghost btn-sm mb-0.5" onClick={() => set({ start_time: null, end_time: null })}>
            Remove time
          </button>
          {!multi && (
            <div className="flex flex-wrap gap-1.5 pb-1">
              {durations.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={currentDuration === m ? chipOn : chip}
                  onClick={() =>
                    value.start_time && set({ end_time: fromMinutes(toMinutes(value.start_time) + m) })
                  }
                >
                  {m < 60 ? `${m}m` : `${m / 60}h`}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <p className={`text-xs ${error ? 'text-[var(--color-danger)]' : 'text-[var(--color-muted)]'}`}>
        {error ?? summary}
      </p>
    </div>
  );
}
