import { Suspense } from 'react';
import TasksPage from '@/components/tasks/TasksPage';

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-[var(--color-muted)]">Loading tasks…</p>}>
      <TasksPage />
    </Suspense>
  );
}
