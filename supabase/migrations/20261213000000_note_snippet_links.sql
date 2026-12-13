-- Links between notes and snippets (many-to-many), e.g. a runbook note and the
-- commands it uses. Rows are removed automatically when either side is deleted.

create table if not exists public.note_snippets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  note_id     uuid not null references public.notes (id) on delete cascade,
  snippet_id  uuid not null references public.snippets (id) on delete cascade,
  created_at  timestamptz not null default now(),
  unique (note_id, snippet_id)
);

create index if not exists note_snippets_note_idx on public.note_snippets (note_id);
create index if not exists note_snippets_snippet_idx on public.note_snippets (snippet_id);

alter table public.note_snippets enable row level security;

-- Own rows only, and both ends must be the user's own note and snippet.
drop policy if exists note_snippets_own on public.note_snippets;
create policy note_snippets_own on public.note_snippets
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.notes n where n.id = note_id and n.user_id = (select auth.uid()))
    and exists (select 1 from public.snippets s where s.id = snippet_id and s.user_id = (select auth.uid()))
  );
