export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in_progress' | 'blocked' | 'done' | 'cancelled';
export type CategoryEntityType = 'note' | 'snippet' | 'task';
export type ResourceType = 'note' | 'snippet';
export type LinkKind = 'pull_request' | 'branch' | 'commit' | 'issue' | 'url';
export type LinkProvider = 'github' | 'gitlab' | 'bitbucket' | 'azure_devops' | 'other';
export type RecurrenceFreq = 'daily' | 'weekdays' | 'weekly' | 'monthly';

export interface Recurrence {
  freq: RecurrenceFreq;
  /** every N units (default 1) */
  interval?: number;
}

export interface TaskSubtaskItem {
  id: string;
  title: string;
  done: boolean;
}

export interface Workspace {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  task_prefix: string;
  color: string;
  position: number;
  next_task_number: number;
  created_at: string;
}

export interface Project {
  id: string;
  user_id: string;
  workspace_id: string;
  name: string;
  color: string;
  repo_url: string | null;
  archived_at: string | null;
  position: number;
  created_at: string;
}

export interface TaskLink {
  id: string;
  user_id: string;
  task_id: string;
  url: string;
  kind: LinkKind;
  provider: LinkProvider;
  repo: string | null;
  ref: string | null;
  title: string | null;
  status: string | null;
  status_checked_at: string | null;
  created_at: string;
}

export interface Attachment {
  id: string;
  user_id: string;
  workspace_id: string;
  owner_type: 'task' | 'note';
  owner_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number;
  created_at: string;
}

export interface Category {
  id: string;
  user_id: string;
  name: string;
  entity_type: CategoryEntityType;
  color: string;
  position: number;
  created_at: string;
}

export interface Note {
  id: string;
  user_id: string;
  title: string;
  content_md: string;
  category_id: string | null;
  tags: string[];
  is_favorite: boolean;
  is_sensitive: boolean;
  workspace_id: string;
  project_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Snippet {
  id: string;
  user_id: string;
  title: string;
  description: string;
  language: string;
  code: string;
  category_id: string | null;
  tags: string[];
  is_favorite: boolean;
  workspace_id: string;
  project_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category_id: string | null;
  status: TaskStatus;
  priority: Priority;
  due_date: string | null;
  estimate_minutes: number | null;
  archived_at: string | null;
  is_favorite: boolean;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  workspace_id: string;
  project_id: string | null;
  /** Short per-workspace number, shown as PREFIX-number (OFF-42). */
  number: number;
  /** Optional first day of a multi-day task (YYYY-MM-DD). */
  start_date: string | null;
  /** Optional HH:MM[:SS] on the start day; null = all-day. */
  start_time: string | null;
  /** Optional HH:MM[:SS] on the due day; requires start_time. */
  end_time: string | null;
  recurrence: Recurrence | null;
  recurrence_parent_id: string | null;
  waiting_on: string | null;
  subtasks: TaskSubtaskItem[];
}

/** A note ↔ snippet link (many-to-many). */
export interface NoteSnippet {
  id: string;
  user_id: string;
  note_id: string;
  snippet_id: string;
  created_at: string;
}

export interface TaskResource {
  id: string;
  task_id: string;
  resource_type: ResourceType;
  resource_id: string;
}

export interface SearchResult {
  id: string;
  type: 'note' | 'snippet' | 'task';
  title: string;
  excerpt: string;
  category_name?: string | null;
  tags?: string[] | null;
  updated_at: string;
  href: string;
  workspace_id?: string | null;
}

export interface HubState {
  workspaces: Workspace[];
  projects: Project[];
  task_links: TaskLink[];
  attachments: Attachment[];
  categories: Category[];
  notes: Note[];
  snippets: Snippet[];
  tasks: Task[];
  task_resources: TaskResource[];
  note_snippets: NoteSnippet[];
}

export const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'urgent'];
export const TASK_STATUSES: TaskStatus[] = [
  'todo',
  'in_progress',
  'blocked',
  'done',
  'cancelled',
];

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'Todo',
  in_progress: 'In progress',
  blocked: 'On hold',
  done: 'Done',
  cancelled: 'Cancelled',
};

export function formatPriority(priority: string): string {
  if (priority in PRIORITY_LABELS) {
    return PRIORITY_LABELS[priority as Priority];
  }
  if (!priority) return priority;
  return priority.charAt(0).toUpperCase() + priority.slice(1);
}

export function formatTaskStatus(status: string): string {
  if (status in TASK_STATUS_LABELS) {
    return TASK_STATUS_LABELS[status as TaskStatus];
  }
  if (!status) return status;
  const spaced = status.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export const SNIPPET_LANGUAGES = [
  'javascript',
  'typescript',
  'sql',
  'shell',
  'graphql',
  'terraform',
  'python',
  'json',
] as const;

export type SnippetLanguage = (typeof SNIPPET_LANGUAGES)[number];

export const SNIPPET_LANGUAGE_LABELS: Record<SnippetLanguage, string> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  sql: 'SQL',
  shell: 'Shell',
  graphql: 'GraphQL',
  terraform: 'Terraform',
  python: 'Python',
  json: 'JSON',
};

export function formatSnippetLanguage(language: string): string {
  if (language in SNIPPET_LANGUAGE_LABELS) {
    return SNIPPET_LANGUAGE_LABELS[language as SnippetLanguage];
  }
  if (!language) return language;
  return language.charAt(0).toUpperCase() + language.slice(1);
}
