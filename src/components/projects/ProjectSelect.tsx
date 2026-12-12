'use client';

import { useMemo } from 'react';
import SelectDropdown from '@/components/ui/SelectDropdown';
import { useHub } from '@/lib/hub/HubProvider';

type Props = {
  value: string;
  onChange: (projectId: string) => void;
  placeholder?: string;
  className?: string;
  allowAll?: boolean;
  variant?: 'field' | 'toolbar';
};

/** Project picker for the current workspace. Empty value = no project. */
export default function ProjectSelect({
  value,
  onChange,
  placeholder = 'No project',
  className,
  allowAll = false,
  variant = 'field',
}: Props) {
  const hub = useHub();
  const projects = useMemo(() => hub.listProjects(), [hub]);
  const current = value ? hub.getProject(value) : undefined;
  const options = [
    { value: '', label: allowAll ? (variant === 'toolbar' ? 'All' : 'All projects') : placeholder },
    ...projects.map((p) => ({ value: p.id, label: p.name, color: p.color })),
    // keep an archived project visible if it's the current value
    ...(current && current.archived_at
      ? [{ value: current.id, label: `${current.name} (archived)`, color: current.color }]
      : []),
  ];
  return (
    <SelectDropdown
      aria-label="Project"
      value={value}
      onChange={onChange}
      options={options}
      className={className}
      variant={variant}
      prefix="Project"
    />
  );
}
