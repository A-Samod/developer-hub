'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import TaskEditor from '@/components/tasks/TaskEditor';
import { useHub } from '@/lib/hub/HubProvider';

const iconBtn =
  'inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-[var(--color-border)] px-2 text-xs text-[var(--color-chip-text)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]';

/**
 * Task panel with the autosaving editor. On large screens it sits beside the
 * list (the list stays usable); on smaller screens it covers the page.
 */
export default function TaskDrawer({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const hub = useHub();
  const task = hub.getTask(taskId);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (document.querySelector('[role="listbox"],[role="menu"]')) return;
      const el = document.activeElement as HTMLElement | null;
      // Esc in a field just leaves the field first
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
        el.blur();
        return;
      }
      onClose();
    }
    window.addEventListener('keydown', onKey);
    const mq = window.matchMedia('(min-width: 1024px)');
    const prev = document.body.style.overflow;
    if (!mq.matches) document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const actions = (
    <>
      {task && (
        <Link href={`/tasks/${task.id}`} className={iconBtn} aria-label="Open as full page" title="Open as full page">
          ⤢
        </Link>
      )}
      <button type="button" className={`${iconBtn} text-[13px]`} aria-label="Close" title="Close" onClick={onClose}>
        ×
      </button>
    </>
  );

  return (
    <>
      <button type="button" className="fixed inset-0 z-40 bg-black/30 lg:hidden" aria-label="Close task" onClick={onClose} />
      <aside
        aria-label={task ? `Task ${hub.taskKey(task)}` : 'Task'}
        className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-[var(--color-border)] bg-[var(--color-panel)] shadow-[-16px_0_40px_rgba(21,26,35,.08)] sm:w-[540px] lg:w-[min(540px,45vw)]"
      >
        <div className="flex-1 overflow-y-auto">
          {task ? (
            <TaskEditor key={task.id} task={task} variant="drawer" onDeleted={onClose} headerActions={actions} />
          ) : (
            <div className="p-5">
              <div className="mb-3 flex justify-end">{actions}</div>
              <p className="text-sm text-[var(--color-muted)]">This task no longer exists.</p>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
