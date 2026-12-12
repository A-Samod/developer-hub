import type { Project } from '@/types/models';

export default function ProjectChip({ project }: { project: Pick<Project, 'name' | 'color'> }) {
  return (
    <span className="inline-flex max-w-[12rem] items-center gap-1.5 rounded-md border border-[var(--color-border)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-ink)]">
      <span
        className="h-2 w-2 shrink-0 rounded-[3px]"
        style={{ backgroundColor: project.color }}
        aria-hidden
      />
      <span className="truncate">{project.name}</span>
    </span>
  );
}
