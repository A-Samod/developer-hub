import type {
  Attachment,
  Category,
  CategoryEntityType,
  Note,
  NoteSnippet,
  Priority,
  Project,
  ResourceType,
  Snippet,
  Task,
  TaskLink,
  TaskResource,
  TaskStatus,
  Workspace,
} from '@/types/models';

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

/**
 * Hand-maintained Supabase types. Row = what select returns; Insert = Row with
 * server-defaulted columns optional; Update = any subset.
 */
// Mapped types turn interfaces into plain object types, which supabase-js needs
// (interfaces don't satisfy Record<string, unknown>).
type Flat<T> = { [K in keyof T]: T[K] };
type Table<Row, Defaulted extends keyof Row> = {
  Row: Flat<Row>;
  Insert: Flat<Omit<Row, Defaulted> & Partial<Pick<Row, Defaulted>>>;
  Update: Flat<Partial<Row>>;
  Relationships: [];
};

type Base = 'id' | 'created_at';

export type Database = {
  public: {
    Tables: {
      workspaces: Table<Workspace, Base | 'position' | 'next_task_number' | 'color' | 'task_prefix'>;
      projects: Table<Project, Base | 'position' | 'color' | 'repo_url' | 'archived_at'>;
      categories: Table<Category, Base | 'color' | 'position'>;
      notes: Table<
        Note,
        | Base
        | 'updated_at'
        | 'content_md'
        | 'category_id'
        | 'tags'
        | 'is_favorite'
        | 'workspace_id'
        | 'project_id'
        | 'is_sensitive'
      >;
      snippets: Table<
        Snippet,
        | Base
        | 'updated_at'
        | 'description'
        | 'language'
        | 'code'
        | 'category_id'
        | 'tags'
        | 'is_favorite'
        | 'workspace_id'
        | 'project_id'
      >;
      tasks: Table<
        Task,
        | Base
        | 'updated_at'
        | 'description'
        | 'category_id'
        | 'status'
        | 'priority'
        | 'due_date'
        | 'estimate_minutes'
        | 'archived_at'
        | 'is_favorite'
        | 'completed_at'
        | 'workspace_id'
        | 'project_id'
        | 'number'
        | 'start_date'
        | 'start_time'
        | 'end_time'
        | 'recurrence'
        | 'recurrence_parent_id'
        | 'waiting_on'
        | 'subtasks'
      >;
      task_resources: Table<TaskResource & { created_at: string }, Base>;
      task_links: Table<
        TaskLink,
        Base | 'kind' | 'provider' | 'repo' | 'ref' | 'title' | 'status' | 'status_checked_at'
      >;
      attachments: Table<Attachment, Base | 'mime_type'>;
      note_snippets: Table<NoteSnippet, Base | 'user_id'>;
    };
    Views: Record<string, never>;
    Functions: {
      search_developer_hub: {
        Args: { query_text: string };
        Returns: {
          id: string;
          type: string;
          title: string;
          excerpt: string;
          category_name: string | null;
          tags: string[] | null;
          updated_at: string;
        }[];
      };
      seed_default_categories: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      set_task_resources: {
        Args: { p_task_id: string; p_resources: Json };
        Returns: (TaskResource & { created_at: string })[];
      };
      ensure_default_workspaces: {
        Args: { p_user_id?: string };
        Returns: string;
      };
    };
    Enums: {
      priority_level: Priority;
      task_status: TaskStatus;
      category_entity_type: CategoryEntityType;
      resource_type: ResourceType;
    };
    CompositeTypes: Record<string, never>;
  };
};
