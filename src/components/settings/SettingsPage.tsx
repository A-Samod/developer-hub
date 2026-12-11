'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import ThemeToggle from '@/components/layout/ThemeToggle';
import WorkspaceSettings from '@/components/settings/WorkspaceSettings';
import ColorSwatchPicker from '@/components/ui/ColorSwatchPicker';
import ConfirmBanner from '@/components/ui/ConfirmBanner';
import RowOverflowMenu from '@/components/ui/RowOverflowMenu';
import { DEFAULT_CATEGORY_COLOR } from '@/lib/categoryColors';
import { todayDate } from '@/lib/dates';
import { useHub } from '@/lib/hub/HubProvider';
import { createClient } from '@/lib/supabase/client';
import { toastError, toastSuccess } from '@/lib/toast';
import type { CategoryEntityType } from '@/types/models';

const entityTypes: CategoryEntityType[] = ['task', 'note', 'snippet'];
const entityLabels: Record<CategoryEntityType, string> = {
  note: 'Notes',
  snippet: 'Snippets',
  task: 'Tasks',
};

function parseEntityType(value: string | null): CategoryEntityType | null {
  if (value === 'note' || value === 'snippet' || value === 'task') return value;
  return null;
}

export default function SettingsPage() {
  const hub = useHub();
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileRef = useRef<HTMLInputElement>(null);
  const [entityType, setEntityType] = useState<CategoryEntityType>(
    () => parseEntityType(searchParams.get('type')) ?? 'task',
  );
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(DEFAULT_CATEGORY_COLOR);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState<string>(DEFAULT_CATEGORY_COLOR);
  const [confirmSeed, setConfirmSeed] = useState(false);
  const [deleteCategory, setDeleteCategory] = useState<{
    id: string;
    name: string;
    count: number;
  } | null>(null);
  const [email, setEmail] = useState('');
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [importStrategy, setImportStrategy] = useState<'skip' | 'replace' | 'keep_both'>('skip');
  const [importing, setImporting] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? '');
    });
  }, []);

  useEffect(() => {
    const next = parseEntityType(searchParams.get('type'));
    if (next) setEntityType(next);
  }, [searchParams]);

  const categoriesForType = useMemo(
    () => hub.listCategories(entityType),
    [hub, hub.state.categories, entityType],
  );

  function itemCountForCategory(id: string, type: CategoryEntityType) {
    if (type === 'note') return hub.allState.notes.filter((n) => n.category_id === id).length;
    if (type === 'snippet') return hub.allState.snippets.filter((n) => n.category_id === id).length;
    return hub.allState.tasks.filter((n) => n.category_id === id).length;
  }

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await hub.createCategory({ name: name.trim(), entity_type: entityType, color });
    setName('');
    toastSuccess('Category added');
  }

  async function saveEdit(id: string) {
    if (!editName.trim()) return;
    await hub.updateCategory(id, { name: editName.trim(), color: editColor });
    setEditingId(null);
    toastSuccess('Category updated');
  }

  async function moveCategory(id: string, direction: -1 | 1) {
    const ids = categoriesForType.map((c) => c.id);
    const index = ids.indexOf(id);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= ids.length) return;
    const ordered = [...ids];
    const [item] = ordered.splice(index, 1);
    ordered.splice(next, 0, item);
    try {
      await hub.reorderCategories(entityType, ordered);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not reorder');
    }
  }

  async function dropOnCategory(targetId: string) {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      return;
    }
    const ids = categoriesForType.map((c) => c.id);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) {
      setDragId(null);
      return;
    }
    const ordered = [...ids];
    const [item] = ordered.splice(from, 1);
    ordered.splice(to, 0, item);
    setDragId(null);
    try {
      await hub.reorderCategories(entityType, ordered);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not reorder');
    }
  }

  function downloadExport() {
    const blob = new Blob([hub.exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `developer-hub-export-${todayDate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toastSuccess('Export downloaded');
  }

  async function onImportFile(file: File) {
    setImporting(true);
    try {
      const text = await file.text();
      const payload = JSON.parse(text) as unknown;
      const result = await hub.importJson(payload, { onDuplicate: importStrategy });
      toastSuccess(
        `Import done: ${result.created} created, ${result.replaced} replaced, ${result.skipped} skipped`,
      );
      if (result.errors.length) {
        console.error('Import errors', result.errors);
        toastError(
          `${result.errors.length} item(s) failed: ${result.errors.slice(0, 2).join('; ')}${
            result.errors.length > 2 ? ' …(see console)' : ''
          }`,
        );
      }
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function seedDefaultsConfirmed() {
    try {
      await hub.seedCategoriesIfEmpty();
      toastSuccess('Default categories added (existing ones kept)');
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not add default categories');
    } finally {
      setConfirmSeed(false);
    }
  }

  async function removeCategoryConfirmed() {
    if (!deleteCategory) return;
    await hub.deleteCategory(deleteCategory.id);
    setDeleteCategory(null);
    setEditingId(null);
    toastSuccess('Category removed');
  }

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    setConfirmSignOut(false);
    router.push('/login');
    router.refresh();
  }

  if (hub.loading) {
    return <p className="text-sm text-[var(--color-muted)]">Loading settings…</p>;
  }

  return (
    <div className="mx-auto max-w-[1100px]">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-[var(--color-muted)]">
          Workspaces, projects, categories, appearance, data and account.
        </p>
      </div>

      {confirmSeed && (
        <ConfirmBanner
          title="Add default categories?"
          message="Adds any missing starter categories. Existing ones are never duplicated."
          confirmLabel="Add"
          onConfirm={() => void seedDefaultsConfirmed()}
          onCancel={() => setConfirmSeed(false)}
        />
      )}

      {deleteCategory && (
        <ConfirmBanner
          danger
          title={`Remove “${deleteCategory.name}”?`}
          message={
            deleteCategory.count > 0
              ? `Used by ${deleteCategory.count} item${deleteCategory.count === 1 ? '' : 's'}. Items keep their content; the category link is cleared.`
              : 'No items use this category. This cannot be undone from here.'
          }
          confirmLabel="Remove category"
          onConfirm={() => void removeCategoryConfirmed()}
          onCancel={() => setDeleteCategory(null)}
        />
      )}

      {confirmSignOut && (
        <ConfirmBanner
          title="Sign out?"
          message="You'll need to sign in again to access Developer Hub."
          confirmLabel="Sign out"
          onConfirm={() => void signOut()}
          onCancel={() => setConfirmSignOut(false)}
        />
      )}

      <WorkspaceSettings />

      <section className="mb-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-muted)]">
            Categories
          </h2>
          <span className="text-sm text-[var(--color-muted)]">
            {categoriesForType.length} categor{categoriesForType.length === 1 ? 'y' : 'ies'}
          </span>
        </div>

        <div className="mb-3 inline-flex rounded-xl border border-[var(--color-border)] bg-[var(--color-chip)] p-1">
          {entityTypes.map((t) => (
            <button
              key={t}
              type="button"
              className={`min-h-9 rounded-lg px-4 py-1.5 text-sm font-medium transition ${
                entityType === t
                  ? 'bg-[var(--color-accent)] text-white shadow-sm'
                  : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
              }`}
              onClick={() => {
                setEntityType(t);
                router.replace(`/settings?type=${t}`, { scroll: false });
              }}
            >
              {entityLabels[t]}
            </button>
          ))}
        </div>

        <form onSubmit={addCategory} className="panel mb-4 flex flex-col gap-3 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <input
              className="input max-w-xs flex-1"
              placeholder={`New ${entityType} category`}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <ColorSwatchPicker value={color} onChange={setColor} />
            <button type="submit" className="btn-primary">
              Add
            </button>
          </div>
          <p className="text-xs text-[var(--color-muted)]">
            Palette avoids status colors (overdue red, due-today amber, in-progress blue) so
            categories stay distinct from urgency.
          </p>
        </form>

        <p className="mb-2 text-xs text-[var(--color-muted)]">
          Drag to reorder · Alt + ↑ / ↓ on the handle to move with the keyboard
        </p>

        <ul className="panel divide-y divide-[var(--color-border)]">
          {categoriesForType.length === 0 ? (
            <li className="px-4 py-6 text-sm text-[var(--color-muted)]">No categories yet.</li>
          ) : (
            categoriesForType.map((cat) => {
              const count = itemCountForCategory(cat.id, entityType);
              return (
                <li
                  key={cat.id}
                  className={`flex items-center gap-3 px-4 py-3 text-sm ${
                    dragId === cat.id ? 'opacity-60' : ''
                  }`}
                  onDragOver={(e) => {
                    if (!dragId || editingId) return;
                    e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    void dropOnCategory(cat.id);
                  }}
                >
                  {editingId === cat.id ? (
                    <>
                      <ColorSwatchPicker value={editColor} onChange={setEditColor} size="sm" />
                      <input
                        className="input min-w-0 flex-1"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn-primary shrink-0"
                        onClick={() => void saveEdit(cat.id)}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="btn-secondary shrink-0"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        draggable
                        className="inline-flex h-8 w-8 shrink-0 cursor-grab items-center justify-center rounded-lg border border-[var(--color-border)] text-[var(--color-muted)] active:cursor-grabbing hover:bg-[var(--color-chip)] hover:text-[var(--color-ink)]"
                        aria-label={`Reorder ${cat.name}. Hold Alt and press arrow up or down to move.`}
                        title="Drag to reorder · Alt + ↑/↓"
                        onDragStart={(e) => {
                          setDragId(cat.id);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', cat.id);
                        }}
                        onDragEnd={() => setDragId(null)}
                        onKeyDown={(e) => {
                          if (!e.altKey) return;
                          if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            void moveCategory(cat.id, -1);
                          } else if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            void moveCategory(cat.id, 1);
                          }
                        }}
                      >
                        <span className="text-xs leading-none tracking-tighter" aria-hidden>
                          ⋮⋮
                        </span>
                      </button>
                      <span
                        className="h-8 w-8 shrink-0 rounded-lg"
                        style={{ backgroundColor: cat.color }}
                        aria-hidden
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{cat.name}</div>
                        <div className="text-xs text-[var(--color-muted)]">
                          {count} item{count === 1 ? '' : 's'}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary shrink-0"
                        onClick={() => {
                          setEditingId(cat.id);
                          setEditName(cat.name);
                          setEditColor(cat.color);
                        }}
                      >
                        Edit
                      </button>
                      <RowOverflowMenu
                        items={[
                          {
                            label: 'Remove…',
                            danger: true,
                            onClick: () =>
                              setDeleteCategory({ id: cat.id, name: cat.name, count }),
                          },
                        ]}
                      />
                    </>
                  )}
                </li>
              );
            })
          )}
        </ul>
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-[var(--color-muted)]">
          Appearance
        </h2>
        <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <div className="text-sm font-medium">Theme</div>
            <p className="text-sm text-[var(--color-muted)]">Saved in this browser</p>
          </div>
          <ThemeToggle />
        </div>
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-[var(--color-muted)]">
          Data
        </h2>
        <ul className="panel divide-y divide-[var(--color-border)]">
          <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-medium">Export JSON</div>
              <p className="text-sm text-[var(--color-muted)]">
                Download all notes, snippets, tasks and categories as a backup.
              </p>
            </div>
            <button type="button" className="btn-secondary shrink-0" onClick={downloadExport}>
              Export
            </button>
          </li>
          <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">Import JSON</div>
              <p className="text-sm text-[var(--color-muted)]">
                Restore from a backup. Existing items are kept; you choose how to handle duplicates.
              </p>
              <select
                className="input mt-2 max-w-xs"
                value={importStrategy}
                onChange={(e) =>
                  setImportStrategy(e.target.value as 'skip' | 'replace' | 'keep_both')
                }
                aria-label="Duplicate strategy"
              >
                <option value="skip">Duplicates: skip</option>
                <option value="replace">Duplicates: replace</option>
                <option value="keep_both">Duplicates: keep both</option>
              </select>
            </div>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onImportFile(file);
                }}
              />
              <button
                type="button"
                className="btn-secondary shrink-0"
                disabled={importing}
                onClick={() => fileRef.current?.click()}
              >
                {importing ? 'Importing…' : 'Import'}
              </button>
            </div>
          </li>
          <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-medium">Add default categories</div>
              <p className="text-sm text-[var(--color-muted)]">
                Adds any missing starter categories. Existing ones are never duplicated.
              </p>
            </div>
            <button
              type="button"
              className="btn-secondary shrink-0"
              onClick={() => setConfirmSeed(true)}
            >
              Add
            </button>
          </li>
        </ul>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-[var(--color-muted)]">
          Account
        </h2>
        <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="truncate text-sm">{email || '—'}</div>
          <button
            type="button"
            className="btn-secondary shrink-0"
            onClick={() => setConfirmSignOut(true)}
          >
            Sign out
          </button>
        </div>
      </section>
    </div>
  );
}
