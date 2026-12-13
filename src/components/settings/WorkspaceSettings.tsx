'use client';

import { useEffect, useState } from 'react';
import ColorSwatchPicker from '@/components/ui/ColorSwatchPicker';
import { confirmToast } from '@/lib/confirm';
import { useHub } from '@/lib/hub/HubProvider';
import { updatePreferences } from '@/lib/preferences';
import { toastError, toastSuccess } from '@/lib/toast';
import { usePreferences } from '@/lib/usePreferences';
import type { Project, Workspace } from '@/types/models';

const sectionTitle =
  'text-sm font-semibold uppercase tracking-wide text-[var(--color-muted)]';

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function WorkspaceRow({ ws }: { ws: Workspace }) {
  const hub = useHub();
  const [name, setName] = useState(ws.name);
  const [prefix, setPrefix] = useState(ws.task_prefix);
  const [color, setColor] = useState(ws.color);
  const dirty = name !== ws.name || prefix !== ws.task_prefix || color !== ws.color;

  useEffect(() => {
    setName(ws.name);
    setPrefix(ws.task_prefix);
    setColor(ws.color);
  }, [ws.name, ws.task_prefix, ws.color]);

  async function save() {
    if (!name.trim()) return toastError('Name is required');
    if (!/^[A-Z][A-Z0-9]{0,5}$/.test(prefix.toUpperCase())) {
      return toastError('Prefix: 1–6 letters/digits, starting with a letter');
    }
    try {
      await hub.updateWorkspace(ws.id, { name: name.trim(), task_prefix: prefix, color });
      toastSuccess('Workspace saved');
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not save workspace');
    }
  }

  return (
    <li className="grid gap-3 px-4 py-3 md:grid-cols-[1fr_8rem_auto_auto] md:items-center">
      <input className="input" aria-label="Workspace name" value={name} onChange={(e) => setName(e.target.value)} />
      <input
        className="input font-mono uppercase"
        aria-label="Task ID prefix"
        value={prefix}
        maxLength={6}
        onChange={(e) => setPrefix(e.target.value.toUpperCase())}
      />
      <ColorSwatchPicker value={color} onChange={setColor} size="sm" />
      <button type="button" className="btn-primary" disabled={!dirty} onClick={() => void save()}>
        Save
      </button>
    </li>
  );
}

type ReorderProps = {
  index: number;
  count: number;
  onMove: (to: number) => void;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnter: () => void;
  onDragEnd: () => void;
};

function ProjectRow({
  project,
  onDelete,
  reorder,
}: {
  project: Project;
  onDelete: () => void;
  reorder: ReorderProps;
}) {
  const hub = useHub();
  const [name, setName] = useState(project.name);
  const [repo, setRepo] = useState(project.repo_url ?? '');
  const [color, setColor] = useState(project.color);
  const dirty = name !== project.name || repo !== (project.repo_url ?? '') || color !== project.color;
  const taskCount = hub.state.tasks.filter((t) => t.project_id === project.id).length;

  async function save() {
    if (!name.trim()) return toastError('Name is required');
    try {
      await hub.updateProject(project.id, { name: name.trim(), repo_url: repo.trim() || null, color });
      toastSuccess('Project saved');
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not save project');
    }
  }

  async function toggleArchive() {
    await hub.updateProject(project.id, {
      archived_at: project.archived_at ? null : new Date().toISOString(),
    });
    toastSuccess(project.archived_at ? 'Project restored' : 'Project archived');
  }

  return (
    <li
      className={`grid gap-3 px-4 py-3 md:grid-cols-[auto_1fr_1.4fr_auto_auto] md:items-center ${project.archived_at ? 'opacity-60' : ''} ${
        reorder.dragging ? 'bg-[var(--color-accent-soft)]' : ''
      }`}
      onDragEnter={reorder.onDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => e.preventDefault()}
    >
      <div className="flex items-center gap-0.5">
        <span
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            reorder.onDragStart();
          }}
          onDragEnd={reorder.onDragEnd}
          className="cursor-grab px-1 text-[var(--color-muted)] active:cursor-grabbing"
          title="Drag to reorder"
          aria-hidden
        >
          ⋮⋮
        </span>
        <div className="flex flex-col">
          <button
            type="button"
            className="h-4 px-1 text-[10px] leading-none text-[var(--color-muted)] hover:text-[var(--color-ink)] disabled:opacity-30"
            aria-label={`Move ${project.name} up`}
            disabled={reorder.index === 0}
            onClick={() => reorder.onMove(reorder.index - 1)}
          >
            ▲
          </button>
          <button
            type="button"
            className="h-4 px-1 text-[10px] leading-none text-[var(--color-muted)] hover:text-[var(--color-ink)] disabled:opacity-30"
            aria-label={`Move ${project.name} down`}
            disabled={reorder.index === reorder.count - 1}
            onClick={() => reorder.onMove(reorder.index + 1)}
          >
            ▼
          </button>
        </div>
      </div>
      <div>
        <input className="input" aria-label="Project name" value={name} onChange={(e) => setName(e.target.value)} />
        <p className="mt-1 text-xs text-[var(--color-muted)]">
          {taskCount} task{taskCount === 1 ? '' : 's'}
          {project.archived_at ? ' · archived' : ''}
        </p>
      </div>
      <input
        className="input"
        aria-label="Default repository URL"
        placeholder="Repo URL (optional)"
        value={repo}
        onChange={(e) => setRepo(e.target.value)}
      />
      <ColorSwatchPicker value={color} onChange={setColor} size="sm" />
      <div className="flex gap-2">
        <button type="button" className="btn-primary" disabled={!dirty} onClick={() => void save()}>
          Save
        </button>
        <button type="button" className="btn-secondary" onClick={() => void toggleArchive()}>
          {project.archived_at ? 'Restore' : 'Archive'}
        </button>
        <button type="button" className="btn-secondary text-[var(--color-danger)]" onClick={onDelete}>
          Delete
        </button>
      </div>
    </li>
  );
}

export default function WorkspaceSettings() {
  const hub = useHub();
  const prefs = usePreferences();
  const [newName, setNewName] = useState('');
  const [newRepo, setNewRepo] = useState('');
  const [newColor, setNewColor] = useState('#0ea5e9');
  const projects = hub.listProjects({ includeArchived: true });
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOrder, setDragOrder] = useState<string[] | null>(null);
  const orderedProjects = dragOrder
    ? dragOrder.map((id) => projects.find((p) => p.id === id)).filter((p): p is Project => !!p)
    : projects;

  async function saveOrder(ids: string[]) {
    try {
      await hub.reorderProjects(ids);
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not save the order');
    }
  }

  function move(from: number, to: number) {
    const ids = projects.map((p) => p.id);
    const [id] = ids.splice(from, 1);
    ids.splice(to, 0, id);
    void saveOrder(ids);
  }
  const storageBytes = hub.allState.attachments.reduce((sum, a) => sum + a.size_bytes, 0);

  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id === 'projects' || id === 'workspaces') {
      document.getElementById(id)?.scrollIntoView({ block: 'start' });
    }
  }, []);

  async function addProject() {
    if (!newName.trim()) return;
    try {
      await hub.createProject({ name: newName, repo_url: newRepo, color: newColor });
      setNewName('');
      setNewRepo('');
      toastSuccess('Project added');
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not add project');
    }
  }

  async function confirmDelete(deleting: Project) {
    const ok = await confirmToast({
      danger: true,
      title: `Delete “${deleting.name}”?`,
      message: 'Tasks, notes and snippets stay — they just lose this project. Archive instead to hide it.',
      confirmLabel: 'Delete project',
    });
    if (!ok) return;
    try {
      await hub.deleteProject(deleting.id);
      toastSuccess('Project deleted — items kept without a project');
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not delete project');
    }
  }

  return (
    <>
      <section className="mb-8 scroll-mt-20" id="workspaces">
        <h2 className={`mb-1 ${sectionTitle}`}>Workspaces</h2>
        <p className="mb-3 text-sm text-[var(--color-muted)]">
          Keep office and personal work apart. Switch or add one from the sidebar. The prefix is
          used in task IDs (e.g. {hub.workspace?.task_prefix ?? 'OFF'}-42).
        </p>
        <ul className="panel divide-y divide-[var(--color-border)]">
          {hub.workspaces.map((ws) => (
            <WorkspaceRow key={ws.id} ws={ws} />
          ))}
        </ul>
      </section>

      <section className="mb-8 scroll-mt-20" id="projects">
        <h2 className={`mb-1 ${sectionTitle}`}>Projects · {hub.workspace?.name}</h2>
        <p className="mb-3 text-sm text-[var(--color-muted)]">
          Clients or products inside this workspace. Tasks, notes and snippets can belong to one. Drag ⋮⋮ (or use ▲ ▼) to set the order shown in the sidebar.
        </p>
        <div className="panel mb-3 grid gap-3 p-4 md:grid-cols-[1fr_1.4fr_auto_auto] md:items-center">
          <input
            className="input"
            placeholder="New project name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void addProject()}
          />
          <input
            className="input"
            placeholder="Repo URL (optional)"
            value={newRepo}
            onChange={(e) => setNewRepo(e.target.value)}
          />
          <ColorSwatchPicker value={newColor} onChange={setNewColor} size="sm" />
          <button type="button" className="btn-primary" onClick={() => void addProject()}>
            Add project
          </button>
        </div>
        {projects.length > 0 && (
          <ul className="panel divide-y divide-[var(--color-border)]">
            {orderedProjects.map((p, index) => (
              <ProjectRow
                key={p.id}
                project={p}
                onDelete={() => void confirmDelete(p)}
                reorder={{
                  index,
                  count: orderedProjects.length,
                  onMove: (to) => move(index, to),
                  dragging: dragId === p.id,
                  onDragStart: () => {
                    setDragId(p.id);
                    setDragOrder(projects.map((x) => x.id));
                  },
                  onDragEnter: () => {
                    if (!dragId || dragId === p.id) return;
                    setDragOrder((order) => {
                      if (!order) return order;
                      const next = order.filter((id) => id !== dragId);
                      next.splice(next.indexOf(p.id) + (order.indexOf(dragId) < order.indexOf(p.id) ? 1 : 0), 0, dragId);
                      return next;
                    });
                  },
                  onDragEnd: () => {
                    const order = dragOrder;
                    setDragId(null);
                    setDragOrder(null);
                    if (order && order.join() !== projects.map((x) => x.id).join()) void saveOrder(order);
                  },
                }}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="mb-8">
        <h2 className={`mb-3 ${sectionTitle}`}>Scheduling & files</h2>
        <div className="panel grid gap-4 p-4 md:grid-cols-2">
          <div>
            <label className="label" htmlFor="workday-hours">
              Workday hours
            </label>
            <input
              id="workday-hours"
              type="number"
              min={1}
              max={24}
              className="input max-w-[8rem]"
              value={prefs.workdayHours}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (n >= 1 && n <= 24) updatePreferences({ workdayHours: n });
              }}
            />
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              Effort “~1d” = {prefs.workdayHours} h. Saved on this device.
            </p>
          </div>
          <div>
            <div className="label">Attachment storage</div>
            <p className="text-sm">
              {formatBytes(storageBytes)} in {hub.allState.attachments.length} file
              {hub.allState.attachments.length === 1 ? '' : 's'}
            </p>
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              Private Supabase Storage bucket · 25 MB per file. Free plan includes 1 GB.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
