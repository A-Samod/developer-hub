'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createClient } from '@/lib/supabase/client';
import { nowIso } from '@/lib/dates';
import { parseGitLink, slugify } from '@/lib/gitLinks';
import { fetchAllPages, findImportMatch } from '@/lib/importMatch';
import { nextOccurrence } from '@/lib/recurrence';
import { sortCategories } from '@/lib/sortCategories';
import { parseTaskDescription } from '@/lib/taskSubtasks';
import { toastInfo } from '@/lib/toast';
import type {
  Attachment,
  Category,
  CategoryEntityType,
  HubState,
  Note,
  NoteSnippet,
  Project,
  SearchResult,
  Snippet,
  Task,
  TaskLink,
  TaskResource,
  TaskStatus,
  Workspace,
} from '@/types/models';

const WORKSPACE_KEY = 'developer-hub.workspace';
export const ATTACHMENT_BUCKET = 'attachments';
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

type Editable<T> = Partial<Omit<T, 'id' | 'user_id' | 'created_at'>>;

export type NoteInput = Editable<Note> & { title: string };
export type SnippetInput = Editable<Snippet> & { title: string };
export type TaskInput = Editable<Omit<Task, 'number' | 'updated_at'>> & { title: string };
export type ProjectInput = { name: string; color?: string; repo_url?: string | null };

export type ImportDuplicateStrategy = 'skip' | 'replace' | 'keep_both';

type HubContextValue = {
  /** Current workspace's data (categories and workspaces are shared). */
  state: HubState;
  /** Everything across workspaces (export, cross-workspace counts). */
  allState: HubState;
  loading: boolean;
  error: string | null;
  userId: string | null;
  refresh: () => Promise<void>;

  workspaces: Workspace[];
  workspace: Workspace | null;
  workspaceId: string | null;
  switchWorkspace: (id: string) => void;
  createWorkspace: (input: { name: string; task_prefix: string; color?: string }) => Promise<Workspace>;
  updateWorkspace: (
    id: string,
    patch: Partial<Pick<Workspace, 'name' | 'task_prefix' | 'color'>>,
  ) => Promise<Workspace | null>;
  taskKey: (task: Pick<Task, 'workspace_id' | 'number'>) => string;
  findTaskByKey: (key: string) => Task | undefined;

  listProjects: (opts?: { includeArchived?: boolean }) => Project[];
  getProject: (id: string | null | undefined) => Project | undefined;
  createProject: (input: ProjectInput) => Promise<Project>;
  updateProject: (
    id: string,
    patch: Partial<Pick<Project, 'name' | 'color' | 'repo_url' | 'archived_at' | 'position'>>,
  ) => Promise<Project | null>;
  deleteProject: (id: string) => Promise<boolean>;
  /** Save the order projects show in (sidebar, pickers) for this workspace. */
  reorderProjects: (orderedIds: string[]) => Promise<void>;

  listCategories: (entityType?: CategoryEntityType) => Category[];
  getCategory: (id: string | null | undefined) => Category | undefined;
  createCategory: (input: {
    name: string;
    entity_type: CategoryEntityType;
    color: string;
  }) => Promise<Category>;
  updateCategory: (
    id: string,
    patch: Partial<Pick<Category, 'name' | 'color' | 'position'>>,
  ) => Promise<Category | null>;
  reorderCategories: (entityType: CategoryEntityType, orderedIds: string[]) => Promise<void>;
  deleteCategory: (id: string) => Promise<boolean>;

  getNote: (id: string) => Note | undefined;
  createNote: (input: NoteInput) => Promise<Note>;
  updateNote: (id: string, patch: Editable<Note>) => Promise<Note | null>;
  deleteNote: (id: string) => Promise<boolean>;

  getSnippet: (id: string) => Snippet | undefined;
  createSnippet: (input: SnippetInput) => Promise<Snippet>;
  updateSnippet: (id: string, patch: Editable<Snippet>) => Promise<Snippet | null>;
  deleteSnippet: (id: string) => Promise<boolean>;
  duplicateSnippet: (id: string) => Promise<Snippet | null>;

  getTask: (id: string) => Task | undefined;
  createTask: (input: TaskInput) => Promise<Task>;
  updateTask: (id: string, patch: Editable<Task>) => Promise<Task | null>;
  deleteTask: (id: string) => Promise<boolean>;
  listTaskResources: (taskId: string) => TaskResource[];
  setTaskResources: (
    taskId: string,
    resources: Array<{ resource_type: 'note' | 'snippet'; resource_id: string }>,
  ) => Promise<void>;

  /** Snippet ids linked to a note / note ids linked to a snippet. */
  linkedSnippetIds: (noteId: string) => string[];
  linkedNoteIds: (snippetId: string) => string[];
  linkNoteSnippet: (noteId: string, snippetId: string) => Promise<void>;
  unlinkNoteSnippet: (noteId: string, snippetId: string) => Promise<void>;

  listTaskLinks: (taskId: string) => TaskLink[];
  addTaskLink: (taskId: string, url: string) => Promise<TaskLink>;
  removeTaskLink: (id: string) => Promise<void>;

  listAttachments: (ownerType: Attachment['owner_type'], ownerId: string) => Attachment[];
  uploadAttachment: (
    ownerType: Attachment['owner_type'],
    ownerId: string,
    file: File,
  ) => Promise<Attachment>;
  deleteAttachment: (id: string) => Promise<void>;
  attachmentUrl: (attachment: Attachment, download?: boolean) => Promise<string>;

  search: (query: string, opts?: { allWorkspaces?: boolean }) => Promise<SearchResult[]>;
  exportJson: () => string;
  exportTasksJson: (tasks?: Task[]) => string;
  exportTasksCsv: (tasks?: Task[]) => string;
  importJson: (
    payload: unknown,
    options: { onDuplicate: ImportDuplicateStrategy },
  ) => Promise<{ created: number; skipped: number; replaced: number; errors: string[] }>;
  seedCategoriesIfEmpty: () => Promise<void>;
};

const emptyState: HubState = {
  workspaces: [],
  projects: [],
  categories: [],
  notes: [],
  snippets: [],
  tasks: [],
  task_resources: [],
  note_snippets: [],
  task_links: [],
  attachments: [],
};

const HubContext = createContext<HubContextValue | null>(null);

function requireUserId(userId: string | null): string {
  if (!userId) throw new Error('Not authenticated');
  return userId;
}

function requireWorkspace(workspaceId: string | null): string {
  if (!workspaceId) throw new Error('No workspace selected');
  return workspaceId;
}

/** Older rows keep subtasks in the description; read them into the column shape. */
function normalizeTask(raw: Task): Task {
  const subtasks = Array.isArray(raw.subtasks) ? raw.subtasks : [];
  if (subtasks.length === 0 && raw.description?.includes('<!--dh-subtasks:')) {
    const parsed = parseTaskDescription(raw.description);
    return { ...raw, description: parsed.body, subtasks: parsed.subtasks, recurrence: raw.recurrence ?? null };
  }
  return { ...raw, subtasks, recurrence: raw.recurrence ?? null };
}

function sortProjects(items: Project[]): Project[] {
  return [...items].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
}

function safeFileName(name: string): string {
  return name.replace(/[^\w.\-]+/g, '_').slice(-120) || 'file';
}

export function HubProvider({ children }: { children: ReactNode }) {
  const supabase = useMemo(() => createClient(), []);
  const [all, setAll] = useState<HubState>(emptyState);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) {
      setUserId(null);
      setAll(emptyState);
      return;
    }
    setUserId(user.id);

    const loadWorkspaces = () =>
      supabase.from('workspaces').select('*').order('position').order('created_at');
    let { data: workspaces, error: wsErr } = await loadWorkspaces();
    if (wsErr) throw wsErr;
    if (!workspaces?.length) {
      const { error: ensureErr } = await supabase.rpc('ensure_default_workspaces', {});
      if (ensureErr) throw ensureErr;
      ({ data: workspaces, error: wsErr } = await loadWorkspaces());
      if (wsErr) throw wsErr;
    }

    // PostgREST caps responses at 1000 rows — read every table in pages.
    const [projects, categories, notes, snippets, tasks, task_resources, task_links, attachments, note_snippets] =
      await Promise.all([
        fetchAllPages((f, t) => supabase.from('projects').select('*').order('id').range(f, t)),
        fetchAllPages((f, t) =>
          supabase.from('categories').select('*').order('position').order('name').order('id').range(f, t),
        ),
        fetchAllPages((f, t) =>
          supabase.from('notes').select('*').order('updated_at', { ascending: false }).order('id').range(f, t),
        ),
        fetchAllPages((f, t) =>
          supabase.from('snippets').select('*').order('updated_at', { ascending: false }).order('id').range(f, t),
        ),
        fetchAllPages((f, t) =>
          supabase.from('tasks').select('*').order('updated_at', { ascending: false }).order('id').range(f, t),
        ),
        fetchAllPages((f, t) => supabase.from('task_resources').select('*').order('id').range(f, t)),
        fetchAllPages((f, t) => supabase.from('task_links').select('*').order('created_at').order('id').range(f, t)),
        fetchAllPages((f, t) => supabase.from('attachments').select('*').order('created_at').order('id').range(f, t)),
        // Table added in 20261213000000_note_snippet_links — load empty if not migrated yet.
        fetchAllPages((f, t) => supabase.from('note_snippets').select('*').order('created_at').order('id').range(f, t)).catch(
          (e) => {
            console.warn('note_snippets not available (run the latest migration):', e);
            return [];
          },
        ),
      ]);

    const wsList = (workspaces ?? []) as Workspace[];
    setAll({
      workspaces: wsList,
      projects: sortProjects(projects as Project[]),
      categories: sortCategories(categories as Category[]),
      notes: notes as Note[],
      snippets: snippets as Snippet[],
      tasks: (tasks as Task[]).map(normalizeTask),
      task_resources: task_resources as TaskResource[],
      note_snippets: note_snippets as NoteSnippet[],
      task_links: task_links as TaskLink[],
      attachments: attachments as Attachment[],
    });
    setWorkspaceId((current) => {
      const saved =
        current ?? (typeof window !== 'undefined' ? localStorage.getItem(WORKSPACE_KEY) : null);
      return wsList.some((w) => w.id === saved) ? saved : (wsList[0]?.id ?? null);
    });
  }, [supabase]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await refresh();
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Failed to load data');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refresh]);

  const switchWorkspace = useCallback((id: string) => {
    setWorkspaceId(id);
    try {
      localStorage.setItem(WORKSPACE_KEY, id);
    } catch {
      /* private mode */
    }
  }, []);

  // ⌘1 / ⌘2 … switch workspace
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const n = Number(e.key);
      if (!Number.isInteger(n) || n < 1 || n > 9) return;
      const ws = all.workspaces[n - 1];
      if (!ws) return;
      e.preventDefault();
      switchWorkspace(ws.id);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [all.workspaces, switchWorkspace]);

  // Scoped view of the data for the current workspace.
  const state = useMemo<HubState>(() => {
    if (!workspaceId) return all;
    const tasks = all.tasks.filter((t) => t.workspace_id === workspaceId);
    const notes = all.notes.filter((n) => n.workspace_id === workspaceId);
    const taskIds = new Set(tasks.map((t) => t.id));
    const noteIds = new Set(notes.map((n) => n.id));
    return {
      workspaces: all.workspaces,
      categories: all.categories,
      projects: all.projects.filter((p) => p.workspace_id === workspaceId),
      notes,
      snippets: all.snippets.filter((s) => s.workspace_id === workspaceId),
      tasks,
      task_resources: all.task_resources.filter((r) => taskIds.has(r.task_id)),
      note_snippets: all.note_snippets.filter((l) => noteIds.has(l.note_id)),
      task_links: all.task_links.filter((l) => taskIds.has(l.task_id)),
      attachments: all.attachments.filter((a) =>
        a.owner_type === 'task' ? taskIds.has(a.owner_id) : noteIds.has(a.owner_id),
      ),
    };
  }, [all, workspaceId]);

  const seedCategoriesIfEmpty = useCallback(async () => {
    const { error: seedError } = await supabase.rpc('seed_default_categories');
    if (seedError) throw seedError;
    await refresh();
  }, [supabase, refresh]);

  const value = useMemo<HubContextValue>(() => {
    const workspace = all.workspaces.find((w) => w.id === workspaceId) ?? null;

    const taskKey: HubContextValue['taskKey'] = (task) => {
      const ws = all.workspaces.find((w) => w.id === task.workspace_id);
      return `${ws?.task_prefix ?? 'TSK'}-${task.number}`;
    };

    async function removeStorageFor(ownerType: Attachment['owner_type'], ownerId: string) {
      const files = all.attachments.filter((a) => a.owner_type === ownerType && a.owner_id === ownerId);
      if (!files.length) return;
      const { error: err } = await supabase.storage
        .from(ATTACHMENT_BUCKET)
        .remove(files.map((f) => f.storage_path));
      if (err) console.error('Could not remove attachment files', err);
    }

    async function insertTask(input: TaskInput, uid: string, wsId: string): Promise<Task> {
      const status = (input.status ?? 'todo') as TaskStatus;
      const { data, error: err } = await supabase
        .from('tasks')
        .insert({
          user_id: uid,
          workspace_id: input.workspace_id ?? wsId,
          project_id: input.project_id ?? null,
          title: input.title,
          description: input.description ?? '',
          category_id: input.category_id ?? null,
          status,
          priority: input.priority ?? 'medium',
          due_date: input.due_date ?? null,
          start_date: input.start_date ?? null,
          start_time: input.start_time ?? null,
          end_time: input.end_time ?? null,
          estimate_minutes: input.estimate_minutes ?? null,
          archived_at: input.archived_at ?? null,
          is_favorite: input.is_favorite ?? false,
          recurrence: input.recurrence ?? null,
          recurrence_parent_id: input.recurrence_parent_id ?? null,
          waiting_on: input.waiting_on ?? null,
          subtasks: input.subtasks ?? [],
          completed_at: status === 'done' ? (input.completed_at ?? nowIso()) : null,
        })
        .select()
        .single();
      if (err) throw err;
      const task = normalizeTask(data as Task);
      setAll((s) => ({ ...s, tasks: [task, ...s.tasks] }));
      return task;
    }

    async function insertSnippet(input: SnippetInput, uid: string, wsId: string): Promise<Snippet> {
      const { data, error: err } = await supabase
        .from('snippets')
        .insert({
          user_id: uid,
          workspace_id: input.workspace_id ?? wsId,
          project_id: input.project_id ?? null,
          title: input.title,
          description: input.description ?? '',
          language: input.language ?? 'text',
          code: input.code ?? '',
          category_id: input.category_id ?? null,
          tags: input.tags ?? [],
          is_favorite: input.is_favorite ?? false,
        })
        .select()
        .single();
      if (err) throw err;
      const snippet = data as Snippet;
      setAll((s) => ({ ...s, snippets: [snippet, ...s.snippets] }));
      return snippet;
    }

    return {
      state,
      allState: all,
      loading,
      error,
      userId,
      refresh,
      seedCategoriesIfEmpty,

      workspaces: all.workspaces,
      workspace,
      workspaceId,
      switchWorkspace,
      async createWorkspace(input) {
        const uid = requireUserId(userId);
        const name = input.name.trim();
        const prefix = input.task_prefix.toUpperCase().trim();
        if (!name) throw new Error('Name is required');
        if (!/^[A-Z][A-Z0-9]{0,5}$/.test(prefix)) {
          throw new Error('Prefix: 1–6 letters/digits, starting with a letter');
        }
        const base = slugify(name) || 'workspace';
        const taken = new Set(all.workspaces.map((w) => w.slug));
        let slug = base;
        for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
        const position = all.workspaces.reduce((max, w) => Math.max(max, w.position), -1) + 1;
        const { data, error: err } = await supabase
          .from('workspaces')
          .insert({ user_id: uid, name, slug, task_prefix: prefix, color: input.color ?? '#1f6feb', position })
          .select()
          .single();
        if (err) {
          if (err.code === '23505') throw new Error('That name or task prefix is already used');
          throw err;
        }
        const ws = data as Workspace;
        setAll((s) => ({ ...s, workspaces: [...s.workspaces, ws] }));
        return ws;
      },
      async updateWorkspace(id, patch) {
        const clean = { ...patch };
        if (clean.task_prefix) clean.task_prefix = clean.task_prefix.toUpperCase().trim();
        const { data, error: err } = await supabase
          .from('workspaces')
          .update(clean)
          .eq('id', id)
          .select()
          .maybeSingle();
        if (err) throw err;
        if (!data) return null;
        const ws = data as Workspace;
        setAll((s) => ({ ...s, workspaces: s.workspaces.map((w) => (w.id === id ? ws : w)) }));
        return ws;
      },
      taskKey,
      findTaskByKey(key) {
        const m = key.trim().toUpperCase().match(/^([A-Z][A-Z0-9]*)-(\d+)$/);
        if (!m) return undefined;
        const ws = all.workspaces.find((w) => w.task_prefix === m[1]);
        if (!ws) return undefined;
        return all.tasks.find((t) => t.workspace_id === ws.id && t.number === Number(m[2]));
      },

      listProjects(opts) {
        return opts?.includeArchived ? state.projects : state.projects.filter((p) => !p.archived_at);
      },
      getProject(id) {
        if (!id) return undefined;
        return all.projects.find((p) => p.id === id);
      },
      async createProject(input) {
        const uid = requireUserId(userId);
        const wsId = requireWorkspace(workspaceId);
        const position = state.projects.reduce((max, p) => Math.max(max, p.position), -1) + 1;
        const { data, error: err } = await supabase
          .from('projects')
          .insert({
            user_id: uid,
            workspace_id: wsId,
            name: input.name.trim(),
            color: input.color ?? '#64748b',
            repo_url: input.repo_url?.trim() || null,
            position,
          })
          .select()
          .single();
        if (err) {
          if (err.code === '23505') throw new Error('A project with that name already exists');
          throw err;
        }
        const project = data as Project;
        setAll((s) => ({ ...s, projects: sortProjects([...s.projects, project]) }));
        return project;
      },
      async updateProject(id, patch) {
        const { data, error: err } = await supabase
          .from('projects')
          .update(patch)
          .eq('id', id)
          .select()
          .maybeSingle();
        if (err) throw err;
        if (!data) return null;
        const project = data as Project;
        setAll((s) => ({
          ...s,
          projects: sortProjects(s.projects.map((p) => (p.id === id ? project : p))),
        }));
        return project;
      },
      async deleteProject(id) {
        const { error: err } = await supabase.from('projects').delete().eq('id', id);
        if (err) throw err;
        const clear = <T extends { project_id: string | null }>(items: T[]) =>
          items.map((i) => (i.project_id === id ? { ...i, project_id: null } : i));
        setAll((s) => ({
          ...s,
          projects: s.projects.filter((p) => p.id !== id),
          tasks: clear(s.tasks),
          notes: clear(s.notes),
          snippets: clear(s.snippets),
        }));
        return true;
      },

      listCategories(entityType) {
        const items = entityType
          ? all.categories.filter((c) => c.entity_type === entityType)
          : all.categories;
        return sortCategories(items);
      },
      getCategory(id) {
        if (!id) return undefined;
        return all.categories.find((c) => c.id === id);
      },
      async createCategory(input) {
        const uid = requireUserId(userId);
        const siblings = all.categories.filter((c) => c.entity_type === input.entity_type);
        const position = siblings.reduce((max, c) => Math.max(max, c.position ?? 0), -1) + 1;
        const { data, error: err } = await supabase
          .from('categories')
          .insert({
            user_id: uid,
            name: input.name.trim(),
            entity_type: input.entity_type,
            color: input.color,
            position,
          })
          .select()
          .single();
        if (err) throw err;
        const category = data as Category;
        setAll((s) => ({ ...s, categories: sortCategories([...s.categories, category]) }));
        return category;
      },
      async updateCategory(id, patch) {
        const { data, error: err } = await supabase
          .from('categories')
          .update(patch)
          .eq('id', id)
          .select()
          .maybeSingle();
        if (err) throw err;
        if (!data) return null;
        const category = data as Category;
        setAll((s) => ({
          ...s,
          categories: sortCategories(s.categories.map((c) => (c.id === id ? category : c))),
        }));
        return category;
      },
      async reorderProjects(orderedIds) {
        const uid = requireUserId(userId);
        setAll((s) => ({
          ...s,
          projects: sortProjects(
            s.projects.map((p) => {
              const idx = orderedIds.indexOf(p.id);
              return idx === -1 ? p : { ...p, position: idx };
            }),
          ),
        }));
        const results = await Promise.all(
          orderedIds.map((id, position) =>
            supabase.from('projects').update({ position }).eq('id', id).eq('user_id', uid),
          ),
        );
        const failed = results.find((r) => r.error);
        if (failed?.error) throw failed.error;
      },
      async reorderCategories(entityType, orderedIds) {
        const uid = requireUserId(userId);
        setAll((s) => {
          const next = s.categories.map((c) => {
            if (c.entity_type !== entityType) return c;
            const idx = orderedIds.indexOf(c.id);
            return idx === -1 ? c : { ...c, position: idx };
          });
          return { ...s, categories: sortCategories(next) };
        });
        const results = await Promise.all(
          orderedIds.map((id, position) =>
            supabase.from('categories').update({ position }).eq('id', id).eq('user_id', uid),
          ),
        );
        const failed = results.find((r) => r.error);
        if (failed?.error) throw failed.error;
      },
      async deleteCategory(id) {
        const { error: err } = await supabase.from('categories').delete().eq('id', id);
        if (err) throw err;
        const clear = <T extends { category_id: string | null }>(items: T[]) =>
          items.map((i) => (i.category_id === id ? { ...i, category_id: null } : i));
        setAll((s) => ({
          ...s,
          categories: s.categories.filter((c) => c.id !== id),
          notes: clear(s.notes),
          snippets: clear(s.snippets),
          tasks: clear(s.tasks),
        }));
        return true;
      },

      getNote(id) {
        return all.notes.find((n) => n.id === id);
      },
      async createNote(input) {
        const uid = requireUserId(userId);
        const wsId = requireWorkspace(workspaceId);
        const { data, error: err } = await supabase
          .from('notes')
          .insert({
            user_id: uid,
            workspace_id: input.workspace_id ?? wsId,
            project_id: input.project_id ?? null,
            title: input.title,
            content_md: input.content_md ?? '',
            category_id: input.category_id ?? null,
            tags: input.tags ?? [],
            is_favorite: input.is_favorite ?? false,
            is_sensitive: input.is_sensitive ?? false,
          })
          .select()
          .single();
        if (err) throw err;
        const note = data as Note;
        setAll((s) => ({ ...s, notes: [note, ...s.notes] }));
        return note;
      },
      async updateNote(id, patch) {
        const { data, error: err } = await supabase
          .from('notes')
          .update(patch)
          .eq('id', id)
          .select()
          .maybeSingle();
        if (err) throw err;
        if (!data) return null;
        const note = data as Note;
        setAll((s) => ({ ...s, notes: s.notes.map((n) => (n.id === id ? note : n)) }));
        return note;
      },
      async deleteNote(id) {
        await removeStorageFor('note', id);
        const { error: err } = await supabase.from('notes').delete().eq('id', id);
        if (err) throw err;
        setAll((s) => ({
          ...s,
          notes: s.notes.filter((n) => n.id !== id),
          task_resources: s.task_resources.filter(
            (r) => !(r.resource_type === 'note' && r.resource_id === id),
          ),
          attachments: s.attachments.filter((a) => !(a.owner_type === 'note' && a.owner_id === id)),
          note_snippets: s.note_snippets.filter((l) => l.note_id !== id),
        }));
        return true;
      },

      getSnippet(id) {
        return all.snippets.find((n) => n.id === id);
      },
      async createSnippet(input) {
        return insertSnippet(input, requireUserId(userId), requireWorkspace(workspaceId));
      },
      async updateSnippet(id, patch) {
        const { data, error: err } = await supabase
          .from('snippets')
          .update(patch)
          .eq('id', id)
          .select()
          .maybeSingle();
        if (err) throw err;
        if (!data) return null;
        const snippet = data as Snippet;
        setAll((s) => ({ ...s, snippets: s.snippets.map((n) => (n.id === id ? snippet : n)) }));
        return snippet;
      },
      async deleteSnippet(id) {
        const { error: err } = await supabase.from('snippets').delete().eq('id', id);
        if (err) throw err;
        setAll((s) => ({
          ...s,
          snippets: s.snippets.filter((n) => n.id !== id),
          task_resources: s.task_resources.filter(
            (r) => !(r.resource_type === 'snippet' && r.resource_id === id),
          ),
          note_snippets: s.note_snippets.filter((l) => l.snippet_id !== id),
        }));
        return true;
      },
      async duplicateSnippet(id) {
        const existing = all.snippets.find((n) => n.id === id);
        if (!existing) return null;
        return insertSnippet(
          {
            title: `${existing.title} (copy)`,
            description: existing.description,
            language: existing.language,
            code: existing.code,
            category_id: existing.category_id,
            project_id: existing.project_id,
            workspace_id: existing.workspace_id,
            tags: [...existing.tags],
            is_favorite: false,
          },
          requireUserId(userId),
          existing.workspace_id,
        );
      },

      getTask(id) {
        return all.tasks.find((t) => t.id === id);
      },
      async createTask(input) {
        return insertTask(input, requireUserId(userId), requireWorkspace(workspaceId));
      },
      async updateTask(id, patch) {
        const prev = all.tasks.find((t) => t.id === id);
        if (!prev) return null;
        const nextStatus = (patch.status ?? prev.status) as TaskStatus;
        let completed_at = patch.completed_at !== undefined ? patch.completed_at : prev.completed_at;
        const completing = nextStatus === 'done' && prev.status !== 'done';
        if (completing) {
          if (patch.completed_at === undefined) completed_at = nowIso();
        } else if (nextStatus !== 'done') {
          completed_at = null;
        }
        const clean: Editable<Task> = { ...patch, completed_at };
        // Projects belong to one workspace; moving a task clears its project.
        if (
          patch.workspace_id &&
          patch.workspace_id !== prev.workspace_id &&
          patch.project_id === undefined
        ) {
          clean.project_id = null;
        }
        const { data, error: err } = await supabase
          .from('tasks')
          .update(clean)
          .eq('id', id)
          .select()
          .maybeSingle();
        if (err) throw err;
        if (!data) return null;
        const task = normalizeTask(data as Task);
        setAll((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? task : t)) }));

        // Recurring: completing creates the next occurrence (once per step).
        if (completing && task.recurrence) {
          const already = all.tasks.some((t) => t.recurrence_parent_id === task.id);
          const next = nextOccurrence(task);
          if (next && !already) {
            const created = await insertTask(
              {
                title: task.title,
                description: task.description,
                category_id: task.category_id,
                project_id: task.project_id,
                workspace_id: task.workspace_id,
                priority: task.priority,
                estimate_minutes: task.estimate_minutes,
                start_time: task.start_time,
                end_time: task.end_time,
                recurrence: task.recurrence,
                recurrence_parent_id: task.id,
                ...next,
              },
              requireUserId(userId),
              task.workspace_id,
            );
            toastInfo(`Next “${created.title}” scheduled for ${created.due_date}`);
          }
        }
        return task;
      },
      async deleteTask(id) {
        await removeStorageFor('task', id);
        const { error: err } = await supabase.from('tasks').delete().eq('id', id);
        if (err) throw err;
        setAll((s) => ({
          ...s,
          tasks: s.tasks.filter((t) => t.id !== id),
          task_resources: s.task_resources.filter((r) => r.task_id !== id),
          task_links: s.task_links.filter((l) => l.task_id !== id),
          attachments: s.attachments.filter((a) => !(a.owner_type === 'task' && a.owner_id === id)),
        }));
        return true;
      },
      listTaskResources(taskId) {
        return all.task_resources.filter((r) => r.task_id === taskId);
      },
      async setTaskResources(taskId, resources) {
        // Atomic replace (one transaction) — see migration 20261212000000_data_safety.
        const { data, error: rpcErr } = await supabase.rpc('set_task_resources', {
          p_task_id: taskId,
          p_resources: resources,
        });
        if (rpcErr) throw rpcErr;
        setAll((s) => ({
          ...s,
          task_resources: [
            ...s.task_resources.filter((r) => r.task_id !== taskId),
            ...((data ?? []) as TaskResource[]),
          ],
        }));
      },

      linkedSnippetIds(noteId) {
        return all.note_snippets.filter((l) => l.note_id === noteId).map((l) => l.snippet_id);
      },
      linkedNoteIds(snippetId) {
        return all.note_snippets.filter((l) => l.snippet_id === snippetId).map((l) => l.note_id);
      },
      async linkNoteSnippet(noteId, snippetId) {
        const { data, error: err } = await supabase
          .from('note_snippets')
          .upsert({ note_id: noteId, snippet_id: snippetId }, { onConflict: 'note_id,snippet_id' })
          .select()
          .single();
        if (err) throw err;
        const row = data as NoteSnippet;
        setAll((s) => ({
          ...s,
          note_snippets: [
            ...s.note_snippets.filter((l) => !(l.note_id === noteId && l.snippet_id === snippetId)),
            row,
          ],
        }));
      },
      async unlinkNoteSnippet(noteId, snippetId) {
        const { error: err } = await supabase
          .from('note_snippets')
          .delete()
          .eq('note_id', noteId)
          .eq('snippet_id', snippetId);
        if (err) throw err;
        setAll((s) => ({
          ...s,
          note_snippets: s.note_snippets.filter((l) => !(l.note_id === noteId && l.snippet_id === snippetId)),
        }));
      },

      listTaskLinks(taskId) {
        return all.task_links.filter((l) => l.task_id === taskId);
      },
      async addTaskLink(taskId, url) {
        const uid = requireUserId(userId);
        const parsed = parseGitLink(url);
        if (!parsed) throw new Error('Enter a full http(s) URL');
        const { data, error: err } = await supabase
          .from('task_links')
          .insert({
            user_id: uid,
            task_id: taskId,
            url: parsed.url,
            kind: parsed.kind,
            provider: parsed.provider,
            repo: parsed.repo,
            ref: parsed.ref,
            title: parsed.title,
          })
          .select()
          .single();
        if (err) {
          if (err.code === '23505') throw new Error('That link is already on this task');
          throw err;
        }
        const link = data as TaskLink;
        setAll((s) => ({ ...s, task_links: [...s.task_links, link] }));
        return link;
      },
      async removeTaskLink(id) {
        const { error: err } = await supabase.from('task_links').delete().eq('id', id);
        if (err) throw err;
        setAll((s) => ({ ...s, task_links: s.task_links.filter((l) => l.id !== id) }));
      },

      listAttachments(ownerType, ownerId) {
        return all.attachments.filter((a) => a.owner_type === ownerType && a.owner_id === ownerId);
      },
      async uploadAttachment(ownerType, ownerId, file) {
        const uid = requireUserId(userId);
        if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(`${file.name} is larger than 25 MB`);
        const owner =
          ownerType === 'task'
            ? all.tasks.find((t) => t.id === ownerId)
            : all.notes.find((n) => n.id === ownerId);
        if (!owner) throw new Error('Save the item before adding files');
        const id = crypto.randomUUID();
        const path = `${uid}/${owner.workspace_id}/${id}-${safeFileName(file.name)}`;
        const { error: upErr } = await supabase.storage
          .from(ATTACHMENT_BUCKET)
          .upload(path, file, { contentType: file.type || undefined, upsert: false });
        if (upErr) throw upErr;
        const { data, error: err } = await supabase
          .from('attachments')
          .insert({
            id,
            user_id: uid,
            workspace_id: owner.workspace_id,
            owner_type: ownerType,
            owner_id: ownerId,
            storage_path: path,
            file_name: file.name,
            mime_type: file.type || null,
            size_bytes: file.size,
          })
          .select()
          .single();
        if (err) {
          await supabase.storage.from(ATTACHMENT_BUCKET).remove([path]);
          throw err;
        }
        const attachment = data as Attachment;
        setAll((s) => ({ ...s, attachments: [...s.attachments, attachment] }));
        return attachment;
      },
      async deleteAttachment(id) {
        const att = all.attachments.find((a) => a.id === id);
        if (!att) return;
        const { error: rmErr } = await supabase.storage
          .from(ATTACHMENT_BUCKET)
          .remove([att.storage_path]);
        if (rmErr) throw rmErr;
        const { error: err } = await supabase.from('attachments').delete().eq('id', id);
        if (err) throw err;
        setAll((s) => ({ ...s, attachments: s.attachments.filter((a) => a.id !== id) }));
      },
      async attachmentUrl(attachment, download = false) {
        const { data, error: err } = await supabase.storage
          .from(ATTACHMENT_BUCKET)
          .createSignedUrl(
            attachment.storage_path,
            60 * 60,
            download ? { download: attachment.file_name } : undefined,
          );
        if (err || !data) throw err ?? new Error('Could not open file');
        return data.signedUrl;
      },

      async search(query, opts) {
        const q = query.trim();
        if (!q) return [];
        const { data, error: err } = await supabase.rpc('search_developer_hub', { query_text: q });
        if (err) throw err;
        const wsOf = new Map<string, string>();
        for (const t of all.tasks) wsOf.set(t.id, t.workspace_id);
        for (const n of all.notes) wsOf.set(n.id, n.workspace_id);
        for (const s of all.snippets) wsOf.set(s.id, s.workspace_id);
        return (data ?? [])
          .map((row) => {
            const type = row.type as SearchResult['type'];
            const href =
              type === 'note'
                ? `/notes/${row.id}`
                : type === 'snippet'
                  ? `/snippets/${row.id}`
                  : `/tasks/${row.id}`;
            const note = type === 'note' ? all.notes.find((n) => n.id === row.id) : undefined;
            return {
              id: row.id,
              type,
              title: row.title,
              excerpt: note?.is_sensitive ? '•••• sensitive note' : (row.excerpt ?? ''),
              category_name: row.category_name,
              tags: row.tags,
              updated_at: row.updated_at,
              href,
              workspace_id: wsOf.get(row.id) ?? null,
            } satisfies SearchResult;
          })
          .filter((r) => opts?.allWorkspaces || !workspaceId || r.workspace_id === workspaceId);
      },

      exportJson() {
        return JSON.stringify({ version: 2, exported_at: nowIso(), ...all }, null, 2);
      },

      async importJson(payload, options) {
        const result = { created: 0, skipped: 0, replaced: 0, errors: [] as string[] };
        if (!payload || typeof payload !== 'object') {
          result.errors.push('Invalid JSON: expected an object');
          return result;
        }
        const data = payload as Partial<HubState>;
        const uid = requireUserId(userId);
        const currentWs = requireWorkspace(workspaceId);
        const catIdMap = new Map<string, string>();
        const wsIdMap = new Map<string, string>();
        const projectIdMap = new Map<string, string>();
        // old note/snippet id -> id in this database (for task_resources)
        const idMap = new Map<string, string>();

        // Workspaces map by id, slug or prefix; anything unknown goes to the current one.
        for (const raw of Array.isArray(data.workspaces) ? data.workspaces : []) {
          const w = raw as Workspace;
          const match = all.workspaces.find(
            (x) => x.id === w?.id || x.slug === w?.slug || x.task_prefix === w?.task_prefix,
          );
          if (match) wsIdMap.set(w.id, match.id);
        }
        const resolveWs = (old: string | null | undefined) =>
          (old && (wsIdMap.get(old) ?? (all.workspaces.some((w) => w.id === old) ? old : null))) ||
          currentWs;

        for (const raw of Array.isArray(data.projects) ? data.projects : []) {
          const p = raw as Project;
          if (!p?.name) continue;
          const wsId = resolveWs(p.workspace_id);
          const match =
            all.projects.find((x) => x.id === p.id) ??
            all.projects.find(
              (x) => x.workspace_id === wsId && x.name.toLowerCase() === p.name.toLowerCase(),
            );
          if (match) {
            projectIdMap.set(p.id, match.id);
            continue;
          }
          const { data: created, error: err } = await supabase
            .from('projects')
            .insert({
              user_id: uid,
              workspace_id: wsId,
              name: p.name,
              color: p.color || '#64748b',
              repo_url: p.repo_url ?? null,
            })
            .select('id')
            .single();
          if (err || !created) result.errors.push(`Project “${p.name}”: ${err?.message ?? 'failed'}`);
          else {
            projectIdMap.set(p.id, created.id);
            result.created += 1;
          }
        }
        const resolveProject = (old: string | null | undefined) =>
          old ? (projectIdMap.get(old) ?? null) : null;

        for (const raw of Array.isArray(data.categories) ? data.categories : []) {
          if (!raw || typeof raw !== 'object') continue;
          const cat = raw as Category;
          if (!cat.name || !cat.entity_type) {
            result.errors.push('Skipped category with missing name or type');
            continue;
          }
          const existing =
            all.categories.find((c) => c.id === cat.id) ??
            all.categories.find(
              (c) =>
                c.entity_type === cat.entity_type && c.name.toLowerCase() === cat.name.toLowerCase(),
            );
          if (existing) {
            catIdMap.set(cat.id, existing.id);
            if (options.onDuplicate === 'replace') {
              const { error: err } = await supabase
                .from('categories')
                .update({ color: cat.color || existing.color })
                .eq('id', existing.id);
              if (err) result.errors.push(`Category “${cat.name}”: ${err.message}`);
              else result.replaced += 1;
            } else {
              result.skipped += 1;
            }
            continue;
          }
          const position =
            typeof cat.position === 'number'
              ? cat.position
              : all.categories
                  .filter((c) => c.entity_type === cat.entity_type)
                  .reduce((max, c) => Math.max(max, c.position ?? 0), -1) + 1;
          const { data: created, error: err } = await supabase
            .from('categories')
            .insert({
              user_id: uid,
              name: cat.name,
              entity_type: cat.entity_type,
              color: cat.color || '#3498db',
              position,
            })
            .select()
            .single();
          if (err || !created) {
            result.errors.push(`Category “${cat.name}”: ${err?.message ?? 'failed'}`);
            continue;
          }
          catIdMap.set(cat.id, (created as Category).id);
          result.created += 1;
        }
        const resolveCat = (oldId: string | null | undefined) =>
          oldId ? (catIdMap.get(oldId) ?? null) : null;

        for (const raw of Array.isArray(data.notes) ? data.notes : []) {
          if (!raw || typeof raw !== 'object') continue;
          const note = raw as Note;
          if (!note.title) continue;
          const wsId = resolveWs(note.workspace_id);
          const existing = findImportMatch(all.notes, note, (n) => n.workspace_id === wsId);
          const fields = {
            content_md: note.content_md ?? '',
            category_id: resolveCat(note.category_id),
            project_id: resolveProject(note.project_id),
            tags: note.tags ?? [],
            is_favorite: !!note.is_favorite,
            is_sensitive: !!note.is_sensitive,
          };
          if (existing && options.onDuplicate === 'skip') {
            idMap.set(note.id, existing.id);
            result.skipped += 1;
            continue;
          }
          if (existing && options.onDuplicate === 'replace') {
            idMap.set(note.id, existing.id);
            const { error: err } = await supabase
              .from('notes')
              .update({ ...fields, title: note.title })
              .eq('id', existing.id);
            if (err) result.errors.push(`Note “${note.title}”: ${err.message}`);
            else result.replaced += 1;
            continue;
          }
          const { data: created, error: err } = await supabase
            .from('notes')
            .insert({
              user_id: uid,
              workspace_id: wsId,
              title: existing ? `${note.title} (import)` : note.title,
              ...fields,
            })
            .select('id')
            .single();
          if (err || !created) result.errors.push(`Note “${note.title}”: ${err?.message ?? 'failed'}`);
          else {
            idMap.set(note.id, created.id);
            result.created += 1;
          }
        }

        for (const raw of Array.isArray(data.snippets) ? data.snippets : []) {
          if (!raw || typeof raw !== 'object') continue;
          const snippet = raw as Snippet;
          if (!snippet.title) continue;
          const wsId = resolveWs(snippet.workspace_id);
          const existing = findImportMatch(all.snippets, snippet, (n) => n.workspace_id === wsId);
          const fields = {
            description: snippet.description ?? '',
            language: snippet.language || 'text',
            code: snippet.code ?? '',
            category_id: resolveCat(snippet.category_id),
            project_id: resolveProject(snippet.project_id),
            tags: snippet.tags ?? [],
            is_favorite: !!snippet.is_favorite,
          };
          if (existing && options.onDuplicate === 'skip') {
            idMap.set(snippet.id, existing.id);
            result.skipped += 1;
            continue;
          }
          if (existing && options.onDuplicate === 'replace') {
            idMap.set(snippet.id, existing.id);
            const { error: err } = await supabase
              .from('snippets')
              .update({ ...fields, title: snippet.title })
              .eq('id', existing.id);
            if (err) result.errors.push(`Snippet “${snippet.title}”: ${err.message}`);
            else result.replaced += 1;
            continue;
          }
          const { data: created, error: err } = await supabase
            .from('snippets')
            .insert({
              user_id: uid,
              workspace_id: wsId,
              title: existing ? `${snippet.title} (import)` : snippet.title,
              ...fields,
            })
            .select('id')
            .single();
          if (err || !created)
            result.errors.push(`Snippet “${snippet.title}”: ${err?.message ?? 'failed'}`);
          else {
            idMap.set(snippet.id, created.id);
            result.created += 1;
          }
        }

        const importedTaskIds = new Map<string, string>();
        for (const raw of Array.isArray(data.tasks) ? data.tasks : []) {
          if (!raw || typeof raw !== 'object') continue;
          const task = normalizeTask({ ...(raw as Task), subtasks: (raw as Task).subtasks ?? [] });
          if (!task.title) continue;
          const wsId = resolveWs(task.workspace_id);
          const existing = findImportMatch(all.tasks, task, (t) => t.workspace_id === wsId);
          const status = (task.status || 'todo') as TaskStatus;
          const fields = {
            description: task.description ?? '',
            category_id: resolveCat(task.category_id),
            project_id: resolveProject(task.project_id),
            status,
            priority: task.priority || 'medium',
            due_date: task.due_date ?? null,
            start_date: task.start_date ?? null,
            start_time: task.start_time ?? null,
            end_time: task.end_time ?? null,
            estimate_minutes: task.estimate_minutes ?? null,
            archived_at: task.archived_at ?? null,
            is_favorite: !!task.is_favorite,
            recurrence: task.recurrence ?? null,
            waiting_on: task.waiting_on ?? null,
            subtasks: task.subtasks ?? [],
            completed_at:
              status === 'done' ? (task.completed_at ?? task.updated_at ?? nowIso()) : null,
          };
          if (existing && options.onDuplicate === 'skip') {
            result.skipped += 1;
            continue;
          }
          if (existing && options.onDuplicate === 'replace') {
            importedTaskIds.set(task.id, existing.id);
            const { error: err } = await supabase
              .from('tasks')
              .update({ ...fields, title: task.title })
              .eq('id', existing.id);
            if (err) result.errors.push(`Task “${task.title}”: ${err.message}`);
            else result.replaced += 1;
            continue;
          }
          const { data: created, error: err } = await supabase
            .from('tasks')
            .insert({
              user_id: uid,
              workspace_id: wsId,
              title: existing ? `${task.title} (import)` : task.title,
              ...fields,
            })
            .select('id')
            .single();
          if (err || !created) result.errors.push(`Task “${task.title}”: ${err?.message ?? 'failed'}`);
          else {
            importedTaskIds.set(task.id, created.id);
            result.created += 1;
          }
        }

        // Re-link related notes/snippets for tasks that were created or replaced.
        const byTask = new Map<
          string,
          Array<{ resource_type: 'note' | 'snippet'; resource_id: string }>
        >();
        for (const raw of Array.isArray(data.task_resources) ? data.task_resources : []) {
          const r = raw as TaskResource;
          const taskId = importedTaskIds.get(r?.task_id);
          const resourceId = idMap.get(r?.resource_id);
          if (!taskId || !resourceId) continue;
          const list = byTask.get(taskId) ?? [];
          list.push({ resource_type: r.resource_type, resource_id: resourceId });
          byTask.set(taskId, list);
        }
        for (const [taskId, list] of byTask) {
          const { error: err } = await supabase.rpc('set_task_resources', {
            p_task_id: taskId,
            p_resources: list,
          });
          if (err) result.errors.push(`Task links: ${err.message}`);
        }

        // Note ↔ snippet links (both ends must have been imported or matched).
        for (const raw of Array.isArray(data.note_snippets) ? data.note_snippets : []) {
          const l = raw as NoteSnippet;
          const noteId = idMap.get(l?.note_id);
          const snippetId = idMap.get(l?.snippet_id);
          if (!noteId || !snippetId) continue;
          const { error: err } = await supabase
            .from('note_snippets')
            .upsert({ note_id: noteId, snippet_id: snippetId }, { onConflict: 'note_id,snippet_id', ignoreDuplicates: true });
          if (err) result.errors.push(`Note–snippet link: ${err.message}`);
        }

        // Git / external links
        for (const raw of Array.isArray(data.task_links) ? data.task_links : []) {
          const l = raw as TaskLink;
          const taskId = importedTaskIds.get(l?.task_id);
          if (!taskId || !l.url) continue;
          const parsed = parseGitLink(l.url);
          if (!parsed) continue;
          const { error: err } = await supabase.from('task_links').upsert(
            {
              user_id: uid,
              task_id: taskId,
              url: parsed.url,
              kind: parsed.kind,
              provider: parsed.provider,
              repo: parsed.repo,
              ref: parsed.ref,
              title: l.title ?? parsed.title,
            },
            { onConflict: 'task_id,url', ignoreDuplicates: true },
          );
          if (err) result.errors.push(`Link ${l.url}: ${err.message}`);
        }

        await refresh();
        return result;
      },

      exportTasksJson(tasks) {
        return JSON.stringify(tasks ?? state.tasks, null, 2);
      },

      exportTasksCsv(tasks) {
        const list = tasks ?? state.tasks;
        const escape = (v: string | number | boolean | null | undefined) => {
          const s = v == null ? '' : String(v);
          if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
          return s;
        };
        const header = [
          'key',
          'id',
          'title',
          'description',
          'project',
          'category_id',
          'status',
          'priority',
          'start_date',
          'due_date',
          'start_time',
          'end_time',
          'estimate_minutes',
          'is_favorite',
          'archived_at',
          'completed_at',
          'created_at',
          'updated_at',
        ];
        const rows = list.map((t) =>
          [
            taskKey(t),
            t.id,
            t.title,
            t.description,
            all.projects.find((p) => p.id === t.project_id)?.name ?? '',
            t.category_id,
            t.status,
            t.priority,
            t.start_date,
            t.due_date,
            t.start_time,
            t.end_time,
            t.estimate_minutes,
            t.is_favorite,
            t.archived_at,
            t.completed_at,
            t.created_at,
            t.updated_at,
          ]
            .map(escape)
            .join(','),
        );
        return [header.join(','), ...rows].join('\n');
      },
    };
  }, [
    state,
    all,
    loading,
    error,
    userId,
    refresh,
    seedCategoriesIfEmpty,
    supabase,
    workspaceId,
    switchWorkspace,
  ]);

  return <HubContext.Provider value={value}>{children}</HubContext.Provider>;
}

export function useHub(): HubContextValue {
  const ctx = useContext(HubContext);
  if (!ctx) throw new Error('useHub must be used within HubProvider');
  return ctx;
}

export function useHubState(): HubState {
  return useHub().state;
}
