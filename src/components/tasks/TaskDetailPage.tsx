'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import TaskEditor from '@/components/tasks/TaskEditor';
import { useHub } from '@/lib/hub/HubProvider';

/** Full-page task view (deep links). The list opens the same editor in a drawer. */
export default function TaskDetailPage({ taskId }: { taskId: string }) {
  const hub = useHub();
  const router = useRouter();
  const task = hub.getTask(taskId);

  if (hub.loading) {
    return <p className="text-sm text-[var(--color-muted)]">Loading…</p>;
  }

  if (!task) {
    return (
      <div className="panel px-5 py-8">
        <p className="font-medium">Task not found</p>
        <Link href="/tasks" className="btn-secondary mt-4 inline-flex">
          Back to tasks
        </Link>
      </div>
    );
  }

  const ws = hub.workspaces.find((w) => w.id === task.workspace_id);
  const otherWorkspace = ws && ws.id !== hub.workspaceId;

  return (
    <div className="mx-auto max-w-[900px]">
      <div className="mb-4 flex items-center gap-2">
        <Link href="/tasks" className="btn-secondary">
          ← Tasks
        </Link>
        {otherWorkspace && (
          <button type="button" className="btn-secondary text-xs" onClick={() => hub.switchWorkspace(ws.id)}>
            This task is in {ws.name} — switch
          </button>
        )}
      </div>
      <div className="panel p-4 sm:p-6">
        <TaskEditor key={task.id} task={task} onDeleted={() => router.push('/tasks')} />
      </div>
    </div>
  );
}
