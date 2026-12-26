-- Tasks: Leads can delete boards for good. A record of each stays until the team admin erases it.
-- Also: how long delete buttons have to be held. Run after 0068. Safe to run twice.
-- If 0066, 0067 or 0068 is ever run again, run this one again after it.

alter table public.tsk_settings add column if not exists hold_ms int not null default 2000 check (hold_ms between 500 and 10000);
-- The season whose sub-team boards were already made, so one that's deleted stays deleted.
alter table public.tsk_settings add column if not exists boards_made_for text;

create or replace function public.tsk_is_lead()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and status = 'active' and role = 'lead');
$$;
create or replace function public.tsk_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and status = 'active' and role = 'lead' and coalesce(is_team_admin, false));
$$;

-- One row per deleted board. Names are copied, so it still reads right when people leave.
create table if not exists public.tsk_deleted_boards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null,
  season text not null,
  subteam text,
  made_at timestamptz not null,
  made_by text,
  deleted_at timestamptz not null default now(),
  deleted_by text,
  tasks jsonb not null default '[]'   -- [{n, title, status, done, who: [name], group, sub}]
);
alter table public.tsk_deleted_boards enable row level security;  -- no policies: the browser goes through the functions below

create or replace function public.tsk_ensure_boards()
returns void language plpgsql security definer set search_path = public as $$
declare s text := public.tsk_season(); r record;
begin
  if (select boards_made_for from public.tsk_settings) = s then return; end if;
  update public.tsk_settings set boards_made_for = s where id;  -- Supabase refuses an update with no where
  for r in select * from (values ('Mechanical','#b45309'), ('Electrical','#7c3aed'), ('Programming','#1d4ed8'), ('Business','#15803d'), ('Competition','#be185d')) as v(n, c) loop
    insert into public.tsk_boards (slug, name, kind, subteam, season, color, review_required)
    values (lower(r.n) || '-' || s, r.n, 'subteam', r.n, s, r.c, (select review_subteam from public.tsk_settings))
    on conflict do nothing;
  end loop;
  update public.tsk_boards b set archived_at = now()
   where b.kind = 'subteam' and b.season < s and b.archived_at is null
     and not exists (select 1 from public.tsk_tasks t where t.board_id = b.id and t.closed_at is null);
end $$;

create or replace function public.tsk_boot()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not public.tsk_can('view') then return null; end if;
  perform public.tsk_ensure_boards();
  return jsonb_build_object(
    'me', me,
    'student', (select role = 'student' from public.profiles where id = me),
    'staff', public.tsk_is_staff(me), 'lead', public.tsk_is_lead(), 'admin', public.tsk_is_admin(),
    'subteams', (select subteams from public.profiles where id = me),
    'perms', to_jsonb(public.tsk_my_perms()),
    'season', public.tsk_season(),
    'statuses', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color, 'kind', kind) order by sort, name) from public.tsk_statuses),
    'boards', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'slug', b.slug, 'name', b.name, 'kind', b.kind, 'subteam', b.subteam, 'season', b.season,
                 'color', b.color,
                 'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'color', g.color) order by g.sort, g.created_at) from public.tsk_groups g where g.board_id = b.id), '[]'),
                 'columns', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'kind', x.kind, 'options', x.options) order by x.sort, x.created_at) from public.tsk_columns x where x.board_id = b.id), '[]'),
                 'review', b.review_required and public.tsk_first('review') is not null, 'review_setting', b.review_required, 'staff_only', b.staff_only, 'archived', b.archived_at is not null, 'manages', public.tsk_manages(b.id),
                 'managers', coalesce((select jsonb_agg(m.member_id) from public.tsk_board_members m where m.board_id = b.id), '[]'),
                 'open', n.open, 'blocked', n.blocked, 'late', n.late, 'help', n.help) order by b.season desc, b.kind desc, b.created_at, b.name), '[]')
                 from public.tsk_boards b, lateral (
                   select count(*) as open, count(*) filter (where s.kind = 'blocked') as blocked, count(*) filter (where t.due_on < public.tsk_today()) as late,
                          count(*) filter (where t.help_at is not null) as help
                     from public.tsk_tasks t join public.tsk_statuses s on s.id = t.status_id where t.board_id = b.id and t.closed_at is null) n
                where public.tsk_sees(b.id)),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', public.att_display_name(p), 'username', p.username, 'role', p.role, 'subteams', p.subteams)
                 order by public.att_display_name(p)), '[]') from public.profiles p
                where p.status = 'active' and p.role <> 'parent' and not coalesce(p.is_alumni, false) and public.tsk_can('view', p.id)),
    'settings', (select to_jsonb(s) - 'id' - 'updated_at' - 'boards_made_for' from public.tsk_settings s),
    'counts', public.tsk_counts(me));
end $$;

create or replace function public.tsk_save_settings(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tsk_can('settings') then raise exception 'You can''t change the settings.'; end if;
  if (p->>'hold_ms')::int is distinct from (select hold_ms from public.tsk_settings) and p ? 'hold_ms' and not public.tsk_is_admin() then
    raise exception 'Only the team admin can change how long to hold.';
  end if;
  update public.tsk_settings set hold_ms = least(10000, greatest(500, coalesce((p->>'hold_ms')::int, hold_ms))), review_subteam = coalesce((p->>'review_subteam')::boolean, review_subteam), review_project = coalesce((p->>'review_project')::boolean, review_project),
    late_days = least(30, greatest(1, coalesce((p->>'late_days')::int, late_days))), due_hour = least(22, greatest(6, coalesce((p->>'due_hour')::int, due_hour))), updated_at = now()
   where id;  -- Supabase refuses an update with no where
end $$;

-- Everything on the boards goes: tasks, subtasks, comments, files. Returns the files' paths, for the website to delete.
-- p_history false leaves no record; only the team admin can do that.
create or replace function public.tsk_delete_boards(p_boards uuid[], p_history boolean default true)
returns text[] language plpgsql security definer set search_path = public as $$
declare paths text[]; x record; b record;
begin
  if not public.tsk_is_lead() then raise exception 'Only Leads can delete a board.'; end if;
  if not coalesce(p_history, true) and not public.tsk_is_admin() then raise exception 'Only the team admin can delete a board without keeping a record.'; end if;
  if coalesce(p_history, true) then
    insert into public.tsk_deleted_boards (name, color, season, subteam, made_at, made_by, deleted_by, tasks)
    select o.name, o.color, o.season, o.subteam, o.created_at,
           (select public.att_display_name(p) from public.profiles p where p.id = o.created_by), (select public.att_display_name(p) from public.profiles p where p.id = auth.uid()),
           coalesce((select jsonb_agg(jsonb_build_object('n', t.number, 'title', t.title, 'status', s.name, 'done', t.closed_at is not null, 'group', g.name, 'sub', t.parent_id is not null,
                       'who', coalesce((select jsonb_agg(public.att_display_name(p) order by public.att_display_name(p)) from public.tsk_assignees a join public.profiles p on p.id = a.member_id where a.task_id = t.id), '[]')) order by t.number)
                       from public.tsk_tasks t join public.tsk_statuses s on s.id = t.status_id left join public.tsk_groups g on g.id = t.group_id where t.board_id = o.id), '[]')
      from public.tsk_boards o where o.id = any (p_boards);
  end if;
  paths := array(select a.path from public.tsk_attachments a join public.tsk_tasks t on t.id = a.task_id where t.board_id = any (p_boards));
  -- Tasks on other boards that were waiting on one of these can go on.
  for x in select k.id, k.task_id, t.number, t.title from public.tsk_blockers k join public.tsk_tasks t on t.id = k.blocker_task_id join public.tsk_tasks w on w.id = k.task_id
            where k.resolved_at is null and t.board_id = any (p_boards) and w.board_id <> all (p_boards) loop
    update public.tsk_blockers set resolved_at = now() where id = x.id;
    perform public.tsk_release(x.task_id, 'TSK-' || x.number || ' ' || x.title || ' was deleted.');
  end loop;
  delete from public.tsk_boards where id = any (p_boards);
  return paths;
end $$;

create or replace function public.tsk_board_history()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_is_lead() then coalesce((select jsonb_agg(to_jsonb(d) order by d.deleted_at desc) from public.tsk_deleted_boards d), '[]') end;
$$;

create or replace function public.tsk_erase_history(p_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tsk_is_admin() then raise exception 'Only the team admin can erase this.'; end if;
  delete from public.tsk_deleted_boards where id = any (p_ids);
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('tsk_is_lead','tsk_is_admin','tsk_delete_boards','tsk_board_history','tsk_erase_history') loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
  end loop;
end $$;
notify pgrst, 'reload schema';
