-- Phase 0 — data safety
-- 1) Replace a task's related notes/snippets in one transaction.
-- 2) Remove task_resources rows that point at deleted notes/snippets (now and in future).

create or replace function public.set_task_resources(p_task_id uuid, p_resources jsonb)
returns setof public.task_resources
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.tasks t where t.id = p_task_id and t.user_id = auth.uid()
  ) then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;

  delete from public.task_resources where task_id = p_task_id;

  return query
  insert into public.task_resources (task_id, resource_type, resource_id)
  select distinct p_task_id, (r->>'resource_type')::public.resource_type, (r->>'resource_id')::uuid
  from jsonb_array_elements(coalesce(p_resources, '[]'::jsonb)) as r
  returning *;
end;
$$;

grant execute on function public.set_task_resources(uuid, jsonb) to authenticated;

create or replace function public.cleanup_task_resources()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from public.task_resources
  where resource_id = old.id
    and resource_type = (case when tg_table_name = 'notes' then 'note' else 'snippet' end)::public.resource_type;
  return old;
end;
$$;

drop trigger if exists notes_cleanup_task_resources on public.notes;
create trigger notes_cleanup_task_resources after delete on public.notes
for each row execute function public.cleanup_task_resources();

drop trigger if exists snippets_cleanup_task_resources on public.snippets;
create trigger snippets_cleanup_task_resources after delete on public.snippets
for each row execute function public.cleanup_task_resources();

-- One-off: remove rows that are already orphaned.
delete from public.task_resources r
where (r.resource_type = 'note' and not exists (select 1 from public.notes n where n.id = r.resource_id))
   or (r.resource_type = 'snippet' and not exists (select 1 from public.snippets s where s.id = r.resource_id));

create index if not exists task_resources_resource_idx on public.task_resources (resource_type, resource_id);
