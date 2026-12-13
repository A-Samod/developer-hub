import { Suspense } from 'react';
import ProjectPage from '@/components/projects/ProjectPage';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<p className="text-sm text-[var(--color-muted)]">Loading project…</p>}>
      <ProjectPage projectId={id} />
    </Suspense>
  );
}
