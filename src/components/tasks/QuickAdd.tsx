'use client';

import { forwardRef, useMemo, useState, useId } from 'react';
import { todayDate } from '@/lib/dates';
import { useHub } from '@/lib/hub/HubProvider';
import { parseQuickAdd, type QuickAddToken } from '@/lib/quickAdd';
import { recurrenceLabel } from '@/lib/recurrence';
import { effortLabel, shortDay, shortTime } from '@/lib/schedule';
import { toastError, toastSuccess } from '@/lib/toast';
import { usePreferences } from '@/lib/usePreferences';
import { formatPriority, type Task } from '@/types/models';

const TOKEN_LABEL: Record<QuickAddToken['type'], string> = {
  project: 'Project',
  category: 'Category',
  priority: 'Priority',
  date: 'When',
  time: 'Time',
  effort: 'Effort',
  recurrence: 'Repeats',
  workspace: 'Workspace',
};

/**
 * One-line task entry with live parsing:
 * "Fix parser @advantis #bug !high mon-tue 14:00-15:00 ~6h every weekday"
 */
const QuickAdd = forwardRef<
  HTMLInputElement,
  {
    onCreated?: (task: Task) => void;
    defaults?: Partial<Task>;
    placeholder?: string;
    /** 'inline': slim dashed row (Home's Today planned card). */
    variant?: 'full' | 'inline';
  }
>(function QuickAdd({ onCreated, defaults, placeholder, variant = 'full' }, ref) {
  const inline = variant === 'inline';
  const inputId = useId();
  const hub = useHub();
  const prefs = usePreferences();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const parsed = useMemo(
    () =>
      parseQuickAdd(text, {
        today: todayDate(),
        workdayHours: prefs.workdayHours,
        projects: hub.listProjects(),
        categories: hub.listCategories('task'),
        workspaces: hub.workspaces,
      }),
    [text, hub, prefs.workdayHours],
  );

  const chips: { label: string; value: string }[] = [];
  if (parsed.workspaceId) chips.push({ label: 'Workspace', value: hub.workspaces.find((w) => w.id === parsed.workspaceId)?.name ?? '' });
  if (parsed.projectId) chips.push({ label: 'Project', value: hub.getProject(parsed.projectId)?.name ?? '' });
  if (parsed.categoryId) chips.push({ label: 'Category', value: hub.getCategory(parsed.categoryId)?.name ?? '' });
  if (parsed.priority) chips.push({ label: 'Priority', value: formatPriority(parsed.priority) });
  if (parsed.dueDate)
    chips.push({
      label: 'When',
      value: parsed.startDate ? `${shortDay(parsed.startDate)} → ${shortDay(parsed.dueDate)}` : shortDay(parsed.dueDate),
    });
  if (parsed.startTime)
    chips.push({ label: 'Time', value: parsed.endTime ? `${shortTime(parsed.startTime)}–${shortTime(parsed.endTime)}` : `at ${parsed.startTime}` });
  if (parsed.estimateMinutes) chips.push({ label: 'Effort', value: effortLabel(parsed.estimateMinutes, prefs.workdayHours) });
  if (parsed.recurrence) chips.push({ label: 'Repeats', value: recurrenceLabel(parsed.recurrence) });

  async function submit() {
    if (!parsed.title || busy) return;
    setBusy(true);
    try {
      const task = await hub.createTask({
        ...defaults,
        title: parsed.title,
        workspace_id: parsed.workspaceId ?? defaults?.workspace_id,
        project_id: parsed.projectId ?? defaults?.project_id ?? null,
        category_id: parsed.categoryId ?? defaults?.category_id ?? null,
        priority: parsed.priority ?? defaults?.priority ?? 'medium',
        start_date: parsed.startDate ?? defaults?.start_date ?? null,
        due_date: parsed.dueDate ?? defaults?.due_date ?? null,
        start_time: parsed.startTime ?? null,
        end_time: parsed.endTime ?? null,
        estimate_minutes: parsed.estimateMinutes ?? null,
        recurrence: parsed.recurrence ?? null,
      });
      setText('');
      const otherWs = parsed.workspaceId && parsed.workspaceId !== hub.workspaceId;
      toastSuccess(`${hub.taskKey(task)} created${otherWs ? ` in ${hub.workspaces.find((w) => w.id === task.workspace_id)?.name}` : ''}`);
      onCreated?.(task);
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not create task');
    } finally {
      setBusy(false);
    }
  }

  const CHIP_TONE: Record<string, string> = {
    Project: 'bg-[#e0f2fe] text-[#0369a1] dark:bg-[#0c2a3d] dark:text-[#7dd3fc]',
    Category: 'bg-[#fff1e6] text-[#c2410c] dark:bg-[#3a2212] dark:text-[#fdba74]',
    Priority: 'bg-[#fff4e5] text-[#9a4a00] dark:bg-[#3a2a12] dark:text-[#fcd34d]',
  };
  const targetWs = hub.workspaces.find((w) => w.id === (parsed.workspaceId ?? hub.workspaceId));
  const nextKey = targetWs ? `${targetWs.task_prefix}-${targetWs.next_task_number}` : '';

  return (
    <section
      aria-label="Quick add"
      className={
        inline
          ? 'rounded-[10px] border border-dashed border-[var(--color-border)] px-3 py-1 transition focus-within:border-solid focus-within:border-[var(--color-accent)] focus-within:shadow-[0_0_0_3px_var(--color-accent-soft)]'
          : 'mb-4 rounded-xl border-[1.5px] border-[var(--color-border)] bg-[var(--color-panel)] px-4 py-3 transition focus-within:border-[var(--color-accent)] focus-within:shadow-[0_0_0_4px_var(--color-accent-soft)]'
      }
    >
      <div className={inline ? 'sr-only' : 'flex items-center gap-2'}>
        <label htmlFor={inputId} className="section-label flex-1 !text-[var(--color-accent)]">
          Quick add
        </label>
        <button
          type="button"
          className="text-xs text-[var(--color-muted)] hover:text-[var(--color-ink)]"
          onClick={() => setShowHelp((v) => !v)}
          aria-expanded={showHelp}
        >
          {showHelp ? 'Hide syntax' : 'Syntax'}
        </button>
      </div>
      <div className="flex items-center gap-2">
        {inline && (
          <span className="font-semibold text-[var(--color-accent)]" aria-hidden>
            +
          </span>
        )}
        <input
          id={inputId}
          ref={ref}
          className={`min-w-0 flex-1 bg-transparent outline-none placeholder:font-normal placeholder:text-[var(--color-muted)] ${
            inline ? 'py-[6px] text-sm' : 'py-[7px] text-base font-medium'
          }`}
         
          placeholder={placeholder ?? 'Add a task… e.g. Fix parser @project #bug !high fri 14:00-15:00 ~2h'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void submit();
            }
            if (e.key === 'Escape') {
              setText('');
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
        <button
          type="button"
          className={`btn-primary btn-sm shrink-0 ${inline ? 'sm:hidden' : ''}`}
          disabled={!parsed.title || busy}
          onClick={() => void submit()}
        >
          {busy ? 'Adding…' : 'Add'}
          <span className="ml-1 hidden opacity-70 sm:inline" aria-hidden>
            ↵
          </span>
        </button>
      </div>
      {text.trim() && (
        <div className="flex flex-wrap items-center gap-2">
          {chips.map((c) => (
            <span
              key={c.label}
              className={`rounded-full px-[9px] py-[3px] text-xs font-medium ${
                CHIP_TONE[c.label] ?? 'bg-[var(--color-chip)] text-[var(--color-chip-text)]'
              }`}
            >
              {c.label} · {c.value}
            </span>
          ))}
          <span className="ml-auto hidden text-xs text-[var(--color-muted)] sm:inline">
            {parsed.title ? `Enter to add${nextKey ? ` as ${nextKey}` : ''}` : 'Type a title'}
          </span>
        </div>
      )}
      {showHelp && (
        <div className="mt-2 grid gap-x-6 gap-y-1 border-t border-[var(--color-border)] pt-2 text-xs text-[var(--color-muted)] sm:grid-cols-2">
          {[
            ['@project', '@advantis'],
            ['#category', '#bug'],
            ['!priority', '!high, !urgent, !1–!4'],
            ['date', 'today, tomorrow, fri, 13 dec, in 3 days, next week'],
            ['date range', 'mon-wed, 14-16 dec, for 2d'],
            ['time (optional)', 'at 3pm, 14:00-15:00, 10-11am'],
            ['effort', '~30m, ~2h, ~1d'],
            ['repeat', 'every day / weekday / week / mon / month'],
            ['workspace', '^personal'],
          ].map(([k, v]) => (
            <div key={k}>
              <span className="font-medium text-[var(--color-ink)]">{TOKEN_LABEL[k as QuickAddToken['type']] ?? k}</span> — {v}
            </div>
          ))}
        </div>
      )}
    </section>
  );
});

export default QuickAdd;
