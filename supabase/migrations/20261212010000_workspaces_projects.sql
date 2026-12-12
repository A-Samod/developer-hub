-- Phase 1 — workspaces (Office / Personal), projects, short task numbers, sensitive notes.
-- Categories stay shared across workspaces on purpose (one taxonomy, less setup).

-- ---------- workspaces ----------
create table if not exists public.workspaces (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  name             text not null,
  slug             text not null,
  task_prefix      text not null default 'TSK',
  color            text not null default '#1f6feb',
  position         int  not null default 0,
  next_task_number int  not null default 1,
  created_at       timestamptz not null default now(),
  unique (user_id, slug),
  unique (user_id, task_prefix),
  constraint workspaces_prefix_check check (task_prefix ~ '^[A-Z][A-Z0-9]{0,5}$')
);

alter table public.workspaces enable row level security;
drop policy if exists workspaces_own on public.workspaces;
create policy workspaces_own on public.workspaces
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Create Office + Personal for a user if they have none. Returns the first workspace id.
create or replace function public.ensure_default_workspaces(p_user_id uuid default auth.uid())
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  first_id uuid;
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;
  select id into first_id from public.workspaces
    where user_id = p_user_id order by position, created_at limit 1;
  if first_id is not null then
    return first_id;
  end if;
  insert into public.workspaces (user_id, name, slug, task_prefix, color, position)
  values (p_user_id, 'Office', 'office', 'OFF', '#1f6feb', 0),
         (p_user_id, 'Personal', 'personal', 'ME', '#8b5cf6', 1)
  on conflict do nothing;
  select id into first_id from public.workspaces
    where user_id = p_user_id order by position, created_at limit 1;
  return first_id;
end;
$$;
grant execute on function public.ensure_default_workspaces(uuid) to authenticated;

-- Backfill workspaces for every existing user that owns data.
do $$
declare
  u uuid;
begin
  for u in
    select user_id from public.tasks
    union select user_id from public.notes
    union select user_id from public.snippets
    union select user_id from public.categories
  loop
    perform public.ensure_default_workspaces(u);
  end loop;
end $$;

-- ---------- workspace_id on content ----------
alter table public.notes    add column if not exists workspace_id uuid references public.workspaces (id) on delete cascade;
alter table public.snippets add column if not exists workspace_id uuid references public.workspaces (id) on delete cascade;
alter table public.tasks    add column if not exists workspace_id uuid references public.workspaces (id) on delete cascade;

update public.notes t set workspace_id = w.id
  from public.workspaces w where t.workspace_id is null and w.user_id = t.user_id and w.slug = 'office';
update public.snippets t set workspace_id = w.id
  from public.workspaces w where t.workspace_id is null and w.user_id = t.user_id and w.slug = 'office';
update public.tasks t set workspace_id = w.id
  from public.workspaces w where t.workspace_id is null and w.user_id = t.user_id and w.slug = 'office';

alter table public.notes    alter column workspace_id set not null;
alter table public.snippets alter column workspace_id set not null;
alter table public.tasks    alter column workspace_id set not null;

create index if not exists notes_ws_updated_idx    on public.notes (user_id, workspace_id, updated_at desc);
create index if not exists snippets_ws_updated_idx on public.snippets (user_id, workspace_id, updated_at desc);
create index if not exists tasks_ws_updated_idx    on public.tasks (user_id, workspace_id, updated_at desc);

-- Rows inserted without a workspace (old clients, imports) land in the first workspace.
-- Trigger names start with "a_" so they run before the task-number trigger.
create or replace function public.set_default_workspace()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.workspace_id is null then
    new.workspace_id := public.ensure_default_workspaces(new.user_id);
  end if;
  return new;
end;
$$;

drop trigger if exists a_notes_default_workspace on public.notes;
create trigger a_notes_default_workspace before insert on public.notes
for each row execute function public.set_default_workspace();
drop trigger if exists a_snippets_default_workspace on public.snippets;
create trigger a_snippets_default_workspace before insert on public.snippets
for each row execute function public.set_default_workspace();
drop trigger if exists a_tasks_default_workspace on public.tasks;
create trigger a_tasks_default_workspace before insert on public.tasks
for each row execute function public.set_default_workspace();

-- BEFORE INSERT triggers run before NOT NULL checks, so omitting workspace_id is safe.

-- ---------- short task numbers (OFF-42) ----------
alter table public.tasks add column if not exists number int;

with numbered as (
  select id, row_number() over (partition by workspace_id order by created_at, id) as n
  from public.tasks
)
update public.tasks t set number = numbered.n from numbered
where numbered.id = t.id and t.number is null;

update public.workspaces w set next_task_number = coalesce(
  (select max(number) + 1 from public.tasks t where t.workspace_id = w.id), 1);

alter table public.tasks alter column number set not null;
create unique index if not exists tasks_workspace_number_idx on public.tasks (workspace_id, number);

create or replace function public.assign_task_number()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.workspace_id is distinct from old.workspace_id then
    update public.workspaces
      set next_task_number = next_task_number + 1
      where id = new.workspace_id and user_id = new.user_id
      returning next_task_number - 1 into new.number;
    if new.number is null then
      raise exception 'Workspace not found';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists b_tasks_assign_number on public.tasks;
create trigger b_tasks_assign_number before insert or update of workspace_id on public.tasks
for each row execute function public.assign_task_number();

-- ---------- projects ----------
create table if not exists public.projects (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name         text not null,
  color        text not null default '#64748b',
  repo_url     text,
  archived_at  timestamptz,
  position     int not null default 0,
  created_at   timestamptz not null default now(),
  unique (workspace_id, name)
);

alter table public.projects enable row level security;
drop policy if exists projects_own on public.projects;
create policy projects_own on public.projects
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.tasks    add column if not exists project_id uuid references public.projects (id) on delete set null;
alter table public.notes    add column if not exists project_id uuid references public.projects (id) on delete set null;
alter table public.snippets add column if not exists project_id uuid references public.projects (id) on delete set null;

create index if not exists tasks_project_idx    on public.tasks (project_id);
create index if not exists notes_project_idx    on public.notes (project_id);
create index if not exists snippets_project_idx on public.snippets (project_id);

-- ---------- sensitive notes ----------
alter table public.notes add column if not exists is_sensitive boolean not null default false;
