-- Phase 3 — private file attachments on tasks and notes (Supabase Storage).
-- Object path: {user_id}/{workspace_id}/{uuid}-{file name}

insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;

drop policy if exists attachments_objects_select on storage.objects;
create policy attachments_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists attachments_objects_insert on storage.objects;
create policy attachments_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists attachments_objects_delete on storage.objects;
create policy attachments_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

create table if not exists public.attachments (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  owner_type   text not null check (owner_type in ('task', 'note')),
  owner_id     uuid not null,
  storage_path text not null unique,
  file_name    text not null,
  mime_type    text,
  size_bytes   bigint not null check (size_bytes >= 0 and size_bytes <= 26214400),
  created_at   timestamptz not null default now()
);
create index if not exists attachments_owner_idx on public.attachments (owner_type, owner_id);

alter table public.attachments enable row level security;
drop policy if exists attachments_own on public.attachments;
create policy attachments_own on public.attachments
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (storage_path like (select auth.uid())::text || '/%')
  );

-- Remove attachment rows when their task/note is deleted. Storage objects are removed by
-- the client before deleting the owner; rows left by older clients are cleaned here.
create or replace function public.cleanup_attachments()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from public.attachments
  where owner_id = old.id
    and owner_type = (case when tg_table_name = 'tasks' then 'task' else 'note' end);
  return old;
end;
$$;

drop trigger if exists tasks_cleanup_attachments on public.tasks;
create trigger tasks_cleanup_attachments after delete on public.tasks
for each row execute function public.cleanup_attachments();

drop trigger if exists notes_cleanup_attachments on public.notes;
create trigger notes_cleanup_attachments after delete on public.notes
for each row execute function public.cleanup_attachments();
