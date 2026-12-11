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
import { fetchAllPages, findImportMatch } from '@/lib/importMatch';
import { sortCategories } from '@/lib/sortCategories';
import type {
  Category,
  CategoryEntityType,
  HubState,
  Note,
  SearchResult,
  Snippet,
  Task,
  TaskResource,
  TaskStatus,
} from '@/types/models';

type HubContextValue = {
  state: HubState;
  loading: boolean;
  error: string | null;
  userId: string | null;
  refresh: () => Promise<void>;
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
  reorderCategories: (
    entityType: CategoryEntityType,
    orderedIds: string[],
  ) => Promise<void>;
  deleteCategory: (id: string) => Promise<boolean>;
  getNote: (id: string) => Note | undefined;
  createNote: (
    input: Omit<Note, 'id' | 'user_id' | 'created_at' | 'updated_at'>,
  ) => Promise<Note>;
  updateNote: (
    id: string,
    patch: Partial<Omit<Note, 'id' | 'user_id' | 'created_at'>>,
  ) => Promise<Note | null>;
  deleteNote: (id: string) => Promise<boolean>;
  getSnippet: (id: string) => Snippet | undefined;
  createSnippet: (
    input: Omit<Snippet, 'id' | 'user_id' | 'created_at' | 'updated_at'>,
  ) => Promise<Snippet>;
  updateSnippet: (
    id: string,
    patch: Partial<Omit<Snippet, 'id' | 'user_id' | 'created_at'>>,
  ) => Promise<Snippet | null>;
  deleteSnippet: (id: string) => Promise<boolean>;
  duplicateSnippet: (id: string) => Promise<Snippet | null>;
  getTask: (id: string) => Task | undefined;
  createTask: (
    input: Omit<Task, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'completed_at'> & {
      completed_at?: string | null;
    },
  ) => Promise<Task>;
  updateTask: (
    id: string,
    patch: Partial<Omit<Task, 'id' | 'user_id' | 'created_at'>>,
  ) => Promise<Task | null>;
  deleteTask: (id: string) => Promise<boolean>;
  listTaskResources: (taskId: string) => TaskResource[];
  setTaskResources: (
    taskId: string,
    resources: Array<{ resource_type: 'note' | 'snippet'; resource_id: string }>,
  ) => Promise<void>;
  search: (query: string) => Promise<SearchResult[]>;
  exportJson: () => string;
  exportTasksJson: (tasks?: Task[]) => string;
  exportTasksCsv: (tasks?: Task[]) => string;
  importJson: (
    payload: unknown,
    options: { onDuplicate: 'skip' | 'replace' | 'keep_both' },
  ) => Promise<{ created: number; skipped: number; replaced: number; errors: string[] }>;
  seedCategoriesIfEmpty: () => Promise<void>;
};

export type ImportDuplicateStrategy = 'skip' | 'replace' | 'keep_both';

const emptyState: HubState = {
  categories: [],
  notes: [],
  snippets: [],
  tasks: [],
  task_resources: [],
};

const HubContext = createContext<HubContextValue | null>(null);

function requireUserId(userId: string | null): string {
  if (!userId) throw new Error('Not authenticated');
  return userId;
}

export function HubProvider({ children }: { children: ReactNode }) {
  const supabase = useMemo(() => createClient(), []);
  const [state, setState] = useState<HubState>(emptyState);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) {
      setUserId(null);
      setState(emptyState);
      return;
    }
    setUserId(user.id);

    // PostgREST caps responses at 1000 rows — read every table in pages.
    const [categories, notes, snippets, tasks, task_resources] = await Promise.all([
      fetchAllPages((from, to) =>
        supabase.from('categories').select('*').order('position').order('name').order('id').range(from, to),
      ),
      fetchAllPages((from, to) =>
        supabase.from('notes').select('*').order('updated_at', { ascending: false }).order('id').range(from, to),
      ),
      fetchAllPages((from, to) =>
        supabase.from('snippets').select('*').order('updated_at', { ascending: false }).order('id').range(from, to),
      ),
      fetchAllPages((from, to) =>
        supabase.from('tasks').select('*').order('updated_at', { ascending: false }).order('id').range(from, to),
      ),
      fetchAllPages((from, to) =>
        supabase.from('task_resources').select('*').order('id').range(from, to),
      ),
    ]);

    setState({
      categories: sortCategories(categories as Category[]),
      notes: notes as Note[],
      snippets: snippets as Snippet[],
      tasks: tasks as Task[],
      task_resources: task_resources as TaskResource[],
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

  const seedCategoriesIfEmpty = useCallback(async () => {
    const { error: seedError } = await supabase.rpc('seed_default_categories');
    if (seedError) throw seedError;
    await refresh();
  }, [supabase, refresh]);

  const value = useMemo<HubContextValue>(() => {
    return {
      state,
      loading,
      error,
      userId,
      refresh,
      seedCategoriesIfEmpty,

      listCategories(entityType?: CategoryEntityType) {
        const items = entityType
          ? state.categories.filter((c) => c.entity_type === entityType)
          : state.categories;
        return sortCategories(items);
      },
      getCategory(id) {
        if (!id) return undefined;
        return state.categories.find((c) => c.id === id);
      },
      async createCategory(input) {
        const uid = requireUserId(userId);
        const siblings = state.categories.filter((c) => c.entity_type === input.entity_type);
        const position =
          siblings.reduce((max, c) => Math.max(max, c.position ?? 0), -1) + 1;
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
        setState((s) => ({
          ...s,
          categories: sortCategories([...s.categories, category]),
        }));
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
        setState((s) => ({
          ...s,
          categories: sortCategories(
            s.categories.map((c) => (c.id === id ? category : c)),
          ),
        }));
        return category;
      },
      async reorderCategories(entityType, orderedIds) {
        const uid = requireUserId(userId);
        const updates = orderedIds.map((id, position) => ({ id, position }));
        setState((s) => {
          const next = s.categories.map((c) => {
            if (c.entity_type !== entityType) return c;
            const idx = orderedIds.indexOf(c.id);
            if (idx === -1) return c;
            return { ...c, position: idx };
          });
          return { ...s, categories: sortCategories(next) };
        });
        const results = await Promise.all(
          updates.map(({ id, position }) =>
            supabase
              .from('categories')
              .update({ position })
              .eq('id', id)
              .eq('user_id', uid),
          ),
        );
        const failed = results.find((r) => r.error);
        if (failed?.error) throw failed.error;
      },
      async deleteCategory(id) {
        const { error: err } = await supabase.from('categories').delete().eq('id', id);
        if (err) throw err;
        // DB sets category_id null via ON DELETE SET NULL — mirror that locally.
        setState((s) => ({
          ...s,
          categories: s.categories.filter((c) => c.id !== id),
          notes: s.notes.map((n) =>
            n.category_id === id ? { ...n, category_id: null } : n,
          ),
          snippets: s.snippets.map((n) =>
            n.category_id === id ? { ...n, category_id: null } : n,
          ),
          tasks: s.tasks.map((n) =>
            n.category_id === id ? { ...n, category_id: null } : n,
          ),
        }));
        return true;
      },

      getNote(id) {
        return state.notes.find((n) => n.id === id);
      },
      async createNote(input) {
        const uid = requireUserId(userId);
        const { data, error: err } = await supabase
          .from('notes')
          .insert({
            user_id: uid,
            title: input.title,
            content_md: input.content_md,
            category_id: input.category_id,
            tags: input.tags,
            is_favorite: input.is_favorite,
          })
          .select()
          .single();
        if (err) throw err;
        const note = data as Note;
        setState((s) => ({ ...s, notes: [note, ...s.notes] }));
        return note;
      },
      async updateNote(id, patch) {
        const { data, error: err } = await supabase
          .from('notes')
          .update({ ...patch, updated_at: nowIso() })
          .eq('id', id)
          .select()
          .maybeSingle();
        if (err) throw err;
        if (!data) return null;
        const note = data as Note;
        setState((s) => ({
          ...s,
          notes: s.notes.map((n) => (n.id === id ? note : n)),
        }));
        return note;
      },
      async deleteNote(id) {
        const { error: err } = await supabase.from('notes').delete().eq('id', id);
        if (err) throw err;
        setState((s) => ({
          ...s,
          notes: s.notes.filter((n) => n.id !== id),
          task_resources: s.task_resources.filter(
            (r) => !(r.resource_type === 'note' && r.resource_id === id),
          ),
        }));
        return true;
      },

      getSnippet(id) {
        return state.snippets.find((n) => n.id === id);
      },
      async createSnippet(input) {
        const uid = requireUserId(userId);
        const { data, error: err } = await supabase
          .from('snippets')
          .insert({
            user_id: uid,
            title: input.title,
            description: input.description,
            language: input.language,
            code: input.code,
            category_id: input.category_id,
            tags: input.tags,
            is_favorite: input.is_favorite,
          })
          .select()
          .single();
        if (err) throw err;
        const snippet = data as Snippet;
        setState((s) => ({ ...s, snippets: [snippet, ...s.snippets] }));
        return snippet;
      },
      async updateSnippet(id, patch) {
        const { data, error: err } = await supabase
          .from('snippets')
          .update({ ...patch, updated_at: nowIso() })
          .eq('id', id)
          .select()
          .maybeSingle();
        if (err) throw err;
        if (!data) return null;
        const snippet = data as Snippet;
        setState((s) => ({
          ...s,
          snippets: s.snippets.map((n) => (n.id === id ? snippet : n)),
        }));
        return snippet;
      },
      async deleteSnippet(id) {
        const { error: err } = await supabase.from('snippets').delete().eq('id', id);
        if (err) throw err;
        setState((s) => ({
          ...s,
          snippets: s.snippets.filter((n) => n.id !== id),
          task_resources: s.task_resources.filter(
            (r) => !(r.resource_type === 'snippet' && r.resource_id === id),
          ),
        }));
        return true;
      },
      async duplicateSnippet(id) {
        const existing = state.snippets.find((n) => n.id === id);
        if (!existing) return null;
        const uid = requireUserId(userId);
        const { data, error: err } = await supabase
          .from('snippets')
          .insert({
            user_id: uid,
            title: `${existing.title} (copy)`,
            description: existing.description,
            language: existing.language,
            code: existing.code,
            category_id: existing.category_id,
            tags: [...existing.tags],
            is_favorite: false,
          })
          .select()
          .single();
        if (err) throw err;
        const snippet = data as Snippet;
        setState((s) => ({ ...s, snippets: [snippet, ...s.snippets] }));
        return snippet;
      },

      getTask(id) {
        return state.tasks.find((t) => t.id === id);
      },
      async createTask(input) {
        const uid = requireUserId(userId);
        const status = input.status;
        const { data, error: err } = await supabase
          .from('tasks')
          .insert({
            user_id: uid,
            title: input.title,
            description: input.description,
            category_id: input.category_id,
            status,
            priority: input.priority,
            due_date: input.due_date,
            estimate_minutes: input.estimate_minutes ?? null,
            archived_at: input.archived_at ?? null,
            is_favorite: input.is_favorite ?? false,
            completed_at: status === 'done' ? nowIso() : (input.completed_at ?? null),
          })
          .select()
          .single();
        if (err) throw err;
        const task = data as Task;
        setState((s) => ({ ...s, tasks: [task, ...s.tasks] }));
        return task;
      },
      async updateTask(id, patch) {
        const prev = state.tasks.find((t) => t.id === id);
        if (!prev) return null;
        const nextStatus = (patch.status ?? prev.status) as TaskStatus;
        let completed_at =
          patch.completed_at !== undefined ? patch.completed_at : prev.completed_at;
        if (nextStatus === 'done' && prev.status !== 'done') {
          // Auto-stamp only when caller didn't choose a completion time.
          if (patch.completed_at === undefined) completed_at = nowIso();
        } else if (nextStatus !== 'done') {
          completed_at = null;
        }
        const { data, error: err } = await supabase
          .from('tasks')
          .update({ ...patch, completed_at, updated_at: nowIso() })
          .eq('id', id)
          .select()
          .maybeSingle();
        if (err) throw err;
        if (!data) return null;
        const task = data as Task;
        setState((s) => ({
          ...s,
          tasks: s.tasks.map((t) => (t.id === id ? task : t)),
        }));
        return task;
      },
      async deleteTask(id) {
        const { error: err } = await supabase.from('tasks').delete().eq('id', id);
        if (err) throw err;
        setState((s) => ({
          ...s,
          tasks: s.tasks.filter((t) => t.id !== id),
          task_resources: s.task_resources.filter((r) => r.task_id !== id),
        }));
        return true;
      },
      listTaskResources(taskId) {
        return state.task_resources.filter((r) => r.task_id === taskId);
      },
      async setTaskResources(taskId, resources) {
        // Atomic replace (one transaction) — see migration 20261212000000_data_safety.
        const { data, error: rpcErr } = await supabase.rpc('set_task_resources', {
          p_task_id: taskId,
          p_resources: resources,
        });
        if (rpcErr) throw rpcErr;
        setState((s) => ({
          ...s,
          task_resources: [
            ...s.task_resources.filter((r) => r.task_id !== taskId),
            ...((data ?? []) as TaskResource[]),
          ],
        }));
      },

      async search(query) {
        const q = query.trim();
        if (!q) return [];
        const { data, error: err } = await supabase.rpc('search_developer_hub', {
          query_text: q,
        });
        if (err) throw err;
        return (data ?? []).map((row) => {
          const type = row.type as SearchResult['type'];
          const href =
            type === 'note'
              ? `/notes/${row.id}`
              : type === 'snippet'
                ? `/snippets/${row.id}`
                : `/tasks/${row.id}`;
          return {
            id: row.id,
            type,
            title: row.title,
            excerpt: row.excerpt ?? '',
            category_name: row.category_name,
            tags: row.tags,
            updated_at: row.updated_at,
            href,
          } satisfies SearchResult;
        });
      },

      exportJson() {
        return JSON.stringify(state, null, 2);
      },

      async importJson(payload, options) {
        const result = { created: 0, skipped: 0, replaced: 0, errors: [] as string[] };
        if (!payload || typeof payload !== 'object') {
          result.errors.push('Invalid JSON: expected an object');
          return result;
        }
        const data = payload as Partial<HubState>;
        const uid = requireUserId(userId);
        const catIdMap = new Map<string, string>();
        // old note/snippet/task id -> id in this database (for task_resources)
        const idMap = new Map<string, string>();

        const categories = Array.isArray(data.categories) ? data.categories : [];
        for (const raw of categories) {
          if (!raw || typeof raw !== 'object') continue;
          const cat = raw as Category;
          if (!cat.name || !cat.entity_type) {
            result.errors.push('Skipped category with missing name or type');
            continue;
          }
          const existing =
            state.categories.find((c) => c.id === cat.id) ??
            state.categories.find(
              (c) =>
                c.entity_type === cat.entity_type &&
                c.name.toLowerCase() === cat.name.toLowerCase(),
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
              // skip / keep_both: reuse the existing category for links
              result.skipped += 1;
            }
            continue;
          }
          const position =
            typeof cat.position === 'number'
              ? cat.position
              : state.categories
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

        const notes = Array.isArray(data.notes) ? data.notes : [];
        for (const raw of notes) {
          if (!raw || typeof raw !== 'object') continue;
          const note = raw as Note;
          if (!note.title) continue;
          const existing = findImportMatch(state.notes, note);
          const fields = {
            content_md: note.content_md ?? '',
            category_id: resolveCat(note.category_id),
            tags: note.tags ?? [],
            is_favorite: !!note.is_favorite,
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
          const title = existing ? `${note.title} (import)` : note.title;
          const { data: created, error: err } = await supabase
            .from('notes')
            .insert({ user_id: uid, title, ...fields })
            .select('id')
            .single();
          if (err || !created) result.errors.push(`Note “${note.title}”: ${err?.message ?? 'failed'}`);
          else {
            idMap.set(note.id, created.id);
            result.created += 1;
          }
        }

        const snippets = Array.isArray(data.snippets) ? data.snippets : [];
        for (const raw of snippets) {
          if (!raw || typeof raw !== 'object') continue;
          const snippet = raw as Snippet;
          if (!snippet.title) continue;
          const existing = findImportMatch(state.snippets, snippet);
          const fields = {
            description: snippet.description ?? '',
            language: snippet.language || 'text',
            code: snippet.code ?? '',
            category_id: resolveCat(snippet.category_id),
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
          const title = existing ? `${snippet.title} (import)` : snippet.title;
          const { data: created, error: err } = await supabase
            .from('snippets')
            .insert({ user_id: uid, title, ...fields })
            .select('id')
            .single();
          if (err || !created)
            result.errors.push(`Snippet “${snippet.title}”: ${err?.message ?? 'failed'}`);
          else {
            idMap.set(snippet.id, created.id);
            result.created += 1;
          }
        }

        const tasks = Array.isArray(data.tasks) ? data.tasks : [];
        const importedTaskIds = new Map<string, string>();
        for (const raw of tasks) {
          if (!raw || typeof raw !== 'object') continue;
          const task = raw as Task;
          if (!task.title) continue;
          const existing = findImportMatch(state.tasks, task);
          const status = (task.status || 'todo') as TaskStatus;
          const fields = {
            description: task.description ?? '',
            category_id: resolveCat(task.category_id),
            status,
            priority: task.priority || 'medium',
            due_date: task.due_date ?? null,
            estimate_minutes: task.estimate_minutes ?? null,
            archived_at: task.archived_at ?? null,
            is_favorite: !!task.is_favorite,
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
          const title = existing ? `${task.title} (import)` : task.title;
          const { data: created, error: err } = await supabase
            .from('tasks')
            .insert({ user_id: uid, title, ...fields })
            .select('id')
            .single();
          if (err || !created) result.errors.push(`Task “${task.title}”: ${err?.message ?? 'failed'}`);
          else {
            importedTaskIds.set(task.id, created.id);
            result.created += 1;
          }
        }

        // Re-link related notes/snippets for tasks that were created or replaced.
        const resources = Array.isArray(data.task_resources) ? data.task_resources : [];
        const byTask = new Map<string, Array<{ resource_type: 'note' | 'snippet'; resource_id: string }>>();
        for (const raw of resources) {
          if (!raw || typeof raw !== 'object') continue;
          const r = raw as TaskResource;
          const taskId = importedTaskIds.get(r.task_id);
          const resourceId = idMap.get(r.resource_id);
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

        await refresh();
        return result;
      },

      exportTasksJson(tasks) {
        const list = tasks ?? state.tasks;
        return JSON.stringify(list, null, 2);
      },

      exportTasksCsv(tasks) {
        const list = tasks ?? state.tasks;
        const escape = (v: string | number | boolean | null | undefined) => {
          const s = v == null ? '' : String(v);
          if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
          return s;
        };
        const header = [
          'id',
          'title',
          'description',
          'category_id',
          'status',
          'priority',
          'due_date',
          'estimate_minutes',
          'is_favorite',
          'archived_at',
          'completed_at',
          'created_at',
          'updated_at',
        ];
        const rows = list.map((t) =>
          [
            t.id,
            t.title,
            t.description,
            t.category_id,
            t.status,
            t.priority,
            t.due_date,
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
  }, [state, loading, error, userId, refresh, seedCategoriesIfEmpty, supabase]);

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
