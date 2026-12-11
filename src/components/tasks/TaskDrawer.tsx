'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import TaskEditor from '@/components/tasks/TaskEditor';
import { useHub } from '@/lib/hub/HubProvider';

/** Right-hand drawer (full screen on phones) with the autosaving task editor. */
export default function TaskDrawer({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const hub = useHub();
  const task = hub.getTask(taskId);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        const el = document.activeElement as HTMLElement | null;
        // Esc in a field just leaves the field first
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
          el.blur();
          return;
        }
        onClose();
      }
    }
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Task">
      <button type="button" className="absolute inset-0 bg-black/30" aria-label="Close task" onClick={onClose} />
      <div className="relative flex h-full w-full flex-col bg-[var(--color-panel)] shadow-2xl sm:w-[640px] sm:border-l sm:border-[var(--color-border)]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-2.5">
          <button type="button" className="btn-secondary min-h-8 px-3 py-1 text-xs" onClick={onClose}>
            ✕ Close
          </button>
          <span className="hidden text-xs text-[var(--color-muted)] sm:inline">Changes save automatically · Esc to close</span>
          {task && (
            <Link href={`/tasks/${task.id}`} className="text-xs font-medium text-[var(--color-accent)] hover:underline">
              Open full page ↗
            </Link>
          )}
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {task ? (
            <TaskEditor task={task} variant="drawer" onDeleted={onClose} />
          ) : (
            <p className="text-sm text-[var(--color-muted)]">This task no longer exists.</p>
          )}
        </div>
      </div>
    </div>
  );
}
