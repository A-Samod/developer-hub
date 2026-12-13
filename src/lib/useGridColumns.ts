'use client';

import { useCallback, useEffect, useState } from 'react';

export type GridColumns = 2 | 3 | 4 | 5;

const KEY = (page: string) => `developer-hub:grid-columns:${page}`;

/** Remembered column count for a page's grid (per browser). Default 3. */
export function useGridColumns(page: string): [GridColumns, (n: GridColumns) => void] {
  const [cols, setCols] = useState<GridColumns>(3);
  useEffect(() => {
    const raw = Number(window.localStorage.getItem(KEY(page)));
    if (raw === 2 || raw === 3 || raw === 4 || raw === 5) setCols(raw);
  }, [page]);
  const set = useCallback(
    (n: GridColumns) => {
      setCols(n);
      window.localStorage.setItem(KEY(page), String(n));
    },
    [page],
  );
  return [cols, set];
}

/**
 * Tailwind classes per column count. They use container queries (the parent
 * needs `@container`), so columns follow the space the grid really has —
 * sidebar, zoom and an open side panel included — not the window width.
 * Each step only applies once cards would still be ~200px+ wide.
 */
export const GRID_CLASS: Record<GridColumns, string> = {
  2: 'grid gap-3 grid-cols-1 @[520px]:grid-cols-2',
  3: 'grid gap-3 grid-cols-1 @[520px]:grid-cols-2 @[820px]:grid-cols-3',
  4: 'grid gap-3 grid-cols-1 @[520px]:grid-cols-2 @[820px]:grid-cols-3 @[1000px]:grid-cols-4',
  5: 'grid gap-3 grid-cols-1 @[520px]:grid-cols-2 @[820px]:grid-cols-3 @[1000px]:grid-cols-4 @[1080px]:grid-cols-5',
};
