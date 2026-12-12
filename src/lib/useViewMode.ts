'use client';

import { useCallback } from 'react';
import { useHub } from '@/lib/hub/HubProvider';
import { setViewMode, type ViewMode } from '@/lib/preferences';
import { usePreferences } from '@/lib/usePreferences';

/** Layout remembered per page + workspace (on this device). */
export function useViewMode(page: string, fallback: ViewMode): [ViewMode, (m: ViewMode) => void] {
  const hub = useHub();
  const prefs = usePreferences();
  const key = `${page}:${hub.workspaceId ?? 'none'}`;
  const mode = prefs.viewModes[key] ?? fallback;
  const set = useCallback((m: ViewMode) => setViewMode(key, m), [key]);
  return [mode, set];
}
