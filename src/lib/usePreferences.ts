'use client';

import { useEffect, useState } from 'react';
import {
  DEFAULT_PREFERENCES,
  getPreferences,
  subscribePreferences,
  type AppPreferences,
} from '@/lib/preferences';

/** Live preferences (localStorage), updated across tabs and components. */
export function usePreferences(): AppPreferences {
  const [prefs, setPrefs] = useState<AppPreferences>(DEFAULT_PREFERENCES);
  useEffect(() => {
    setPrefs(getPreferences());
    return subscribePreferences(setPrefs);
  }, []);
  return prefs;
}
