export type TasksDefaultView =
  | 'my_day'
  | 'upcoming'
  | 'in_progress'
  | 'completed'
  | 'archived'
  | 'all'
  | 'by_category';

export interface DashboardBlocks {
  quickAdd: boolean;
  pinned: boolean;
  today: boolean;
  overdue: boolean;
  recentNotes: boolean;
}

export type ViewMode = 'list' | 'board' | 'grid';

export interface AppPreferences {
  tasksDefaultView: TasksDefaultView;
  dashboardBlocks: DashboardBlocks;
  /** Hours in a workday — converts "~1d" effort to minutes. */
  workdayHours: number;
  /** Remembered layout per page + workspace, e.g. "tasks:<workspaceId>" → "board". */
  viewModes: Record<string, ViewMode>;
}

export const PREFS_KEY = 'developer-hub.prefs';

export const DEFAULT_PREFERENCES: AppPreferences = {
  tasksDefaultView: 'my_day',
  dashboardBlocks: {
    quickAdd: false,
    pinned: true,
    today: true,
    overdue: true,
    recentNotes: true,
  },
  workdayHours: 8,
  viewModes: {},
};

const VIEW_KEYS: TasksDefaultView[] = [
  'my_day',
  'upcoming',
  'in_progress',
  'completed',
  'archived',
  'all',
  'by_category',
];

function normalize(raw: unknown): AppPreferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFERENCES };
  const obj = raw as Partial<AppPreferences>;
  const view = VIEW_KEYS.includes(obj.tasksDefaultView as TasksDefaultView)
    ? (obj.tasksDefaultView as TasksDefaultView)
    : DEFAULT_PREFERENCES.tasksDefaultView;
  const blocks = (obj.dashboardBlocks ?? {}) as Partial<DashboardBlocks>;
  return {
    tasksDefaultView: view,
    dashboardBlocks: {
      quickAdd: blocks.quickAdd ?? false,
      pinned: blocks.pinned ?? true,
      today: blocks.today ?? true,
      overdue: blocks.overdue ?? true,
      recentNotes: blocks.recentNotes ?? true,
    },
    workdayHours:
      typeof obj.workdayHours === 'number' && obj.workdayHours >= 1 && obj.workdayHours <= 24
        ? obj.workdayHours
        : DEFAULT_PREFERENCES.workdayHours,
    viewModes:
      obj.viewModes && typeof obj.viewModes === 'object'
        ? Object.fromEntries(
            Object.entries(obj.viewModes).filter(([, v]) => v === 'list' || v === 'board' || v === 'grid'),
          )
        : {},
  };
}

export function getPreferences(): AppPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFERENCES };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    return normalize(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function setPreferences(prefs: AppPreferences): void {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  window.dispatchEvent(new CustomEvent('developer-hub:prefs', { detail: prefs }));
}

export function updatePreferences(patch: Partial<AppPreferences>): AppPreferences {
  const next = normalize({ ...getPreferences(), ...patch });
  setPreferences(next);
  return next;
}

export function subscribePreferences(listener: (prefs: AppPreferences) => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === PREFS_KEY) listener(getPreferences());
  };
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<AppPreferences>).detail;
    listener(detail ? normalize(detail) : getPreferences());
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener('developer-hub:prefs', onCustom);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('developer-hub:prefs', onCustom);
  };
}

export function getViewMode(key: string, fallback: ViewMode): ViewMode {
  return getPreferences().viewModes[key] ?? fallback;
}

export function setViewMode(key: string, mode: ViewMode): void {
  const prefs = getPreferences();
  updatePreferences({ viewModes: { ...prefs.viewModes, [key]: mode } });
}
