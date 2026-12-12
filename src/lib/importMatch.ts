/**
 * Find the existing record an imported record should be merged with.
 * Match by id first (lossless round-trip of our own export), then by
 * case-insensitive title within the same scope (e.g. workspace).
 */
export function findImportMatch<T extends { id: string; title: string }>(
  existing: T[],
  incoming: { id?: string | null; title: string },
  sameScope: (item: T) => boolean = () => true,
): T | undefined {
  if (incoming.id) {
    const byId = existing.find((e) => e.id === incoming.id);
    if (byId) return byId;
  }
  const title = incoming.title.trim().toLowerCase();
  return existing.find((e) => sameScope(e) && e.title.trim().toLowerCase() === title);
}

/** Read every row of a PostgREST query in pages (default page size 1000). */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  pageSize = 1000,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}
