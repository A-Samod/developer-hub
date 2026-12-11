-- Phase 2 — scheduling (all optional), recurrence, waiting on, subtasks column, git links.

-- ---------- scheduling ----------
alter table public.tasks add column if not exists start_date date;  -- null = single-day / due-only
alter table public.tasks add column if not exists start_time time;  -- null = all-day; belongs to start day
alter table public.tasks add column if not exists end_time   time;  -- belongs to due day

alter table public.tasks drop constraint if exists tasks_date_range_check;
alter table public.tasks add constraint tasks_date_range_check
  check (start_date is null or due_date is null or start_date <= due_date);

alter table public.tasks drop constraint if exists tasks_time_check;
alter table public.tasks add constraint tasks_time_check
  check (end_time is null or start_time is not null);

-- On a single day the end must be after the start.
alter table public.tasks drop constraint if exists tasks_same_day_time_check;
alter table public.tasks add constraint tasks_same_day_time_check
  check (
    end_time is null
    or due_date is null
    or coalesce(start_date, due_date) <> due_date
    or end_time > start_time
  );

create index if not exists tasks_user_schedule_idx
  on public.tasks (user_id, workspace_id, due_date, start_date);

-- ---------- recurrence / waiting on ----------
alter table public.tasks add column if not exists recurrence jsonb;  -- {"freq":"weekly","interval":1}
alter table public.tasks add column if not exists recurrence_parent_id uuid references public.tasks (id) on delete set null;
alter table public.tasks add column if not exists waiting_on text;

alter table public.tasks drop constraint if exists tasks_recurrence_check;
alter table public.tasks add constraint tasks_recurrence_check
  check (recurrence is null or recurrence->>'freq' in ('daily', 'weekdays', 'weekly', 'monthly'));

-- ---------- subtasks: move out of the description HTML comment ----------
alter table public.tasks add column if not exists subtasks jsonb not null default '[]'::jsonb;

do $$
declare
  r record;
  parsed jsonb;
begin
  for r in
    select id, description from public.tasks where description like '%<!--dh-subtasks:%'
  loop
    begin
      parsed := substring(r.description from '<!--dh-subtasks:(.*?)-->')::jsonb;
      if jsonb_typeof(parsed) = 'array' then
        update public.tasks
          set subtasks = parsed,
              description = regexp_replace(r.description, '\s*<!--dh-subtasks:.*?-->\s*$', '')
          where id = r.id;
      end if;
    exception when others then
      -- leave malformed rows untouched; the client still parses the old format
      null;
    end;
  end loop;
end $$;

-- ---------- git / external links ----------
do $$ begin
  create type public.link_kind as enum ('pull_request', 'branch', 'commit', 'issue', 'url');
exception when duplicate_object then null;
end $$;
do $$ begin
  create type public.link_provider as enum ('github', 'gitlab', 'bitbucket', 'azure_devops', 'other');
exception when duplicate_object then null;
end $$;

create table if not exists public.task_links (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  task_id           uuid not null references public.tasks (id) on delete cascade,
  url               text not null,
  kind              public.link_kind not null default 'url',
  provider          public.link_provider not null default 'other',
  repo              text,
  ref               text,
  title             text,
  status            text,
  status_checked_at timestamptz,
  created_at        timestamptz not null default now(),
  unique (task_id, url)
);
create index if not exists task_links_task_idx on public.task_links (task_id);

alter table public.task_links enable row level security;
drop policy if exists task_links_own on public.task_links;
create policy task_links_own on public.task_links
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.tasks t where t.id = task_id and t.user_id = (select auth.uid()))
  );
