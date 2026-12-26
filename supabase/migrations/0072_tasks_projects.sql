-- Tasks: a project can link groups and single tasks from any number of other boards. Nothing is copied: a linked task lives on
-- its own board, is run by that board's people, and shows on the project too.
-- Run after 0071. Safe to run twice. If 0066 to 0071 is ever run again, run this one again after it.

create table if not exists public.tsk_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.tsk_boards(id) on delete cascade,
  group_id uuid references public.tsk_groups(id) on delete cascade,
  task_id uuid references public.tsk_tasks(id) on delete cascade,
  added_by uuid references public.profiles(id) on delete set null,
  added_at timestamptz not null default now(),
  check (num_nonnulls(group_id, task_id) = 1),
  unique (project_id, group_id),
  unique (project_id, task_id)
);
create index if not exists tsk_links_group on public.tsk_links (group_id);
create index if not exists tsk_links_task on public.tsk_links (task_id);
alter table public.tsk_links enable row level security;  -- no policies: the browser goes through the functions below
drop trigger if exists tsk_links_ping on public.tsk_links;
create trigger tsk_links_ping after insert or update or delete on public.tsk_links for each statement execute function public.tsk_ping();

-- Every task a project shows from other boards: those in linked groups, and linked tasks with their subtasks. Only what this person may see.
create or replace function public.tsk_linked(p_project uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  with recursive down as (
    select t.id, t.board_id from public.tsk_tasks t join public.tsk_links l on l.project_id = p_project and (l.group_id = t.group_id or l.task_id = t.id)
    union select x.id, x.board_id from public.tsk_tasks x join down on x.parent_id = down.id)
  select id from down where board_id <> p_project and board_id in (select b.id from public.tsk_boards b where public.tsk_sees(b.id));
$$;

-- The people who run the project can link anything they can see to it. The people who run a board can link its groups and tasks to any project.
create or replace function public.tsk_link(p_project uuid, p_group uuid default null, p_task uuid default null, p_on boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare p public.tsk_boards; b uuid; nm text;
begin
  select * into p from public.tsk_boards where id = p_project;
  if p.id is null or not public.tsk_sees(p.id) then raise exception 'That project is gone, or you can''t see it.'; end if;
  if num_nonnulls(p_group, p_task) <> 1 then raise exception 'Pick a group or a task.'; end if;
  b := case when p_group is not null then (select board_id from public.tsk_groups where id = p_group) else (select board_id from public.tsk_tasks where id = p_task) end;
  if b is null or not public.tsk_sees(b) then raise exception 'That was removed, or you can''t see it. Reload the page.'; end if;
  if not public.tsk_manages(p.id) and not public.tsk_manages(b) then raise exception 'Only the people who run the project or that board can do that.'; end if;
  if not p_on then
    delete from public.tsk_links where project_id = p.id and (group_id = p_group or task_id = p_task);
    if found and p_task is not null then perform public.tsk_log(p_task, 'Unlinked it from ' || p.name); end if;
    return;
  end if;
  if p.kind <> 'project' then raise exception 'Only projects can link to other boards.'; end if;
  if p.archived_at is not null then raise exception 'That project is archived.'; end if;
  if b = p.id then raise exception 'That''s already on this project.'; end if;
  if p_task is not null and p_task in (select public.tsk_linked(p.id)) then return; end if;
  if (select count(*) from public.tsk_links where project_id = p.id) >= 200 then raise exception 'Two hundred links is the most a project can have.'; end if;
  insert into public.tsk_links (project_id, group_id, task_id, added_by) values (p.id, p_group, p_task, auth.uid()) on conflict do nothing;
  if p_task is not null then
    perform public.tsk_log(p_task, 'Linked it to ' || p.name);
    -- Subtasks linked by themselves come with it now.
    delete from public.tsk_links where project_id = p.id and task_id <> p_task and task_id in (select public.tsk_tree(p_task));
  else
    delete from public.tsk_links l using public.tsk_tasks t where l.project_id = p.id and l.task_id = t.id and t.group_id = p_group;
  end if;
end $$;

create or replace function public.tsk_put_rows(tbl regclass, p_rows jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare c record; cols text := ''; vals text := ''; keep text := 'true';
begin
  if p_rows is null or p_rows in ('null', '[]') then return; end if;
  for c in select a.attname, k.confrelid::regclass as ref, f.attname as refcol, k.confdeltype as del
             from pg_attribute a
             left join pg_constraint k on k.conrelid = a.attrelid and k.contype = 'f' and k.conkey = array[a.attnum] and k.confrelid <> a.attrelid and k.confdeltype in ('n','c')
             left join pg_attribute f on f.attrelid = k.confrelid and f.attnum = k.confkey[1]
            where a.attrelid = tbl and a.attnum > 0 and not a.attisdropped and p_rows->0 ? a.attname loop
    cols := cols || format(', %I', c.attname);
    vals := vals || case when c.del = 'n' then format(', (select x.%I from %s x where x.%I = r.%I)', c.refcol, c.ref, c.refcol, c.attname) else format(', r.%I', c.attname) end;
    if c.del = 'c' then keep := keep || format(' and (r.%I is null or exists (select 1 from %s x where x.%I = r.%I))', c.attname, c.ref, c.refcol, c.attname); end if;
  end loop;
  execute format('insert into %s (%s) overriding system value select %s from jsonb_populate_recordset(null::%s, $1) r where %s on conflict do nothing', tbl, substr(cols, 3), substr(vals, 3), tbl, keep) using p_rows;
end $$;

create or replace function public.tsk_cards(ids uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'n', t.number, 'board', t.board_id, 'status', t.status_id, 'title', t.title, 'priority', t.priority, 'size', t.size,
    'start', t.start_on, 'due', t.due_on, 'pos', t.position, 'status_at', t.status_at, 'closed_at', t.closed_at, 'created_by', t.created_by,
    'group', t.group_id, 'parent', t.parent_id, 'rank', t.rank, 'runs', (t.parent_id is not null and public.tsk_on(t.parent_id)) or public.tsk_leads(t.group_id), 'lead', public.tsk_leads(t.group_id), 'del', public.tsk_can_delete(t),
    'up', (select jsonb_build_object('n', p.number, 'title', p.title) from public.tsk_tasks p where p.id = t.parent_id),
    'gname', (select jsonb_build_object('name', g.name, 'color', g.color) from public.tsk_groups g where g.id = t.group_id),
    -- every subtask under it, both levels
    'subs', (select count(*) from public.tsk_tasks x left join public.tsk_tasks p on p.id = x.parent_id where t.id in (x.parent_id, p.parent_id)),
    'subs_done', (select count(*) from public.tsk_tasks x left join public.tsk_tasks p on p.id = x.parent_id where t.id in (x.parent_id, p.parent_id) and x.closed_at is not null),
    -- who else added subtasks to it, for the warning before deleting
    'subs_by', coalesce((select jsonb_agg(distinct x.created_by) from public.tsk_tasks x left join public.tsk_tasks p on p.id = x.parent_id where t.id in (x.parent_id, p.parent_id) and x.created_by <> auth.uid()), '[]'),
    -- projects it's linked to by itself, not through its group
    'projects', coalesce((select jsonb_agg(l.project_id) from public.tsk_links l where l.task_id = t.id), '[]'),
    'was', t.was ->> 'status', 'extra', t.extra,
    'who', coalesce((select jsonb_agg(a.member_id order by a.is_lead desc, a.added_at) from public.tsk_assignees a where a.task_id = t.id), '[]'),
    'labels', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'color', l.color) order by l.name)
                          from public.tsk_task_labels tl join public.tsk_labels l on l.id = tl.label_id where tl.task_id = t.id), '[]'),
    'done', (select count(*) from public.tsk_checklist c where c.task_id = t.id and c.done_at is not null),
    'steps', (select count(*) from public.tsk_checklist c where c.task_id = t.id),
    'comments', (select count(*) from public.tsk_comments c where c.task_id = t.id),
    'files', (select count(*) from public.tsk_attachments c where c.task_id = t.id),
    'blockers', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'label', b.label, 'at', b.created_at,
                            'n', (select bt.number from public.tsk_tasks bt where bt.id = b.blocker_task_id)) order by b.created_at)
                            from public.tsk_blockers b where b.task_id = t.id and b.resolved_at is null), '[]'),
    'help', case when t.help_at is not null then jsonb_build_object('at', t.help_at, 'by', t.help_by, 'note', t.help_note, 'taker', t.help_taken_by) end
  ) order by t.position, t.number), '[]')
  from public.tsk_tasks t where t.id = any (ids);
$$;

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
                 'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'color', g.color, 'projects', coalesce((select jsonb_agg(l.project_id) from public.tsk_links l where l.group_id = g.id), '[]'), 'leads', coalesce((select jsonb_agg(m.member_id) from public.tsk_group_members m where m.group_id = g.id), '[]')) order by g.sort, g.created_at) from public.tsk_groups g where g.board_id = b.id), '[]'),
                 'columns', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'kind', x.kind, 'options', x.options) order by x.sort, x.created_at) from public.tsk_columns x where x.board_id = b.id), '[]'),
                 'review', b.review_required and public.tsk_first('review') is not null, 'review_setting', b.review_required, 'staff_only', b.staff_only, 'archived', b.archived_at is not null, 'manages', public.tsk_manages(b.id),
                 'managers', coalesce((select jsonb_agg(m.member_id) from public.tsk_board_members m where m.board_id = b.id), '[]'),
                 'links', case when b.kind = 'project' then (select coalesce(jsonb_agg(jsonb_build_object('board', o.id, 'group', l.group_id, 'task', l.task_id) order by l.added_at), '[]') from public.tsk_links l
                              left join public.tsk_groups g on g.id = l.group_id left join public.tsk_tasks k on k.id = l.task_id join public.tsk_boards o on o.id = coalesce(g.board_id, k.board_id) where l.project_id = b.id and o.id <> b.id and public.tsk_sees(o.id)) end,
                 -- a project's own tasks and the linked ones together; ideas count only as open
                 'sum', case when b.kind = 'project' then (select jsonb_build_object('open', count(*) filter (where t.closed_at is null), 'blocked', count(*) filter (where s.kind = 'blocked'), 'late', count(*) filter (where t.closed_at is null and t.due_on < public.tsk_today()),
                              'help', count(*) filter (where t.closed_at is null and t.help_at is not null), 'done', count(*) filter (where t.closed_at is not null), 'total', count(*) filter (where s.kind <> 'idea'))
                              from public.tsk_tasks t join public.tsk_statuses s on s.id = t.status_id where t.board_id = b.id or t.id in (select public.tsk_linked(b.id))) end,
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

create or replace function public.tsk_board(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b public.tsk_boards; ids uuid[]; far uuid[]; near uuid[];
begin
  select * into b from public.tsk_boards where slug = p_slug;
  if not found or not public.tsk_sees(b.id) then return null; end if;
  -- Open tasks, ones finished in the last 30 days, and finished subtasks of anything still open.
  ids := array(select t.id from public.tsk_tasks t left join public.tsk_tasks p on p.id = t.parent_id left join public.tsk_tasks q on q.id = p.parent_id
                where t.board_id = b.id and (t.closed_at is null or b.archived_at is not null or t.closed_at > now() - interval '30 days'
                      or (p.id is not null and p.closed_at is null) or (q.id is not null and q.closed_at is null)));
  if b.kind = 'project' then
    far := array(select public.tsk_linked(b.id));
    near := array(select t.id from public.tsk_tasks t left join public.tsk_tasks p on p.id = t.parent_id left join public.tsk_tasks q on q.id = p.parent_id
                   where t.id = any (far) and (t.closed_at is null or b.archived_at is not null or t.closed_at > now() - interval '30 days'
                         or (p.id is not null and p.closed_at is null) or (q.id is not null and q.closed_at is null)));
  end if;
  return jsonb_build_object('id', b.id,
    'labels', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color) order by name), '[]') from public.tsk_labels where board_id = b.id),
    'closed', (select count(*) from public.tsk_tasks where board_id = b.id and closed_at is not null),
    -- finished tasks that aren't in `cards`, by group ('' = no group), so progress counts them
    'older', (select coalesce(jsonb_object_agg(g, n), '{}') from (select coalesce(group_id::text, '') g, count(*) n from public.tsk_tasks
                where board_id = b.id and not id = any (ids) group by 1) o),
    'cards', public.tsk_cards(ids),
    -- the same for what's linked from other boards; `linked_older` is by group, or by board for tasks linked by themselves
    'linked', public.tsk_cards(coalesce(near, '{}')),
    'linked_older', (select coalesce(jsonb_object_agg(g, n), '{}') from (select coalesce((select t.group_id from public.tsk_links l where l.project_id = b.id and l.group_id = t.group_id), t.board_id)::text g, count(*) n
                       from public.tsk_tasks t where t.id = any (far) and not t.id = any (near) group by 1) o));
end $$;

create or replace function public.tsk_delete(p_task uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); ids uuid[]; b record; x record;
begin
  if not public.tsk_can_delete(t) then raise exception 'You can delete ideas, tasks you made and subtasks of tasks you''re on. Ask someone who runs the board to delete this one.'; end if;
  ids := array(select public.tsk_tree(p_task));
  insert into public.tsk_trash (board_id, kind, name, info, data, files, deleted_by) values (t.board_id, 'task', t.title,
    jsonb_build_object('n', t.number, 'subs', cardinality(ids) - 1, 'made', t.created_by),
    jsonb_build_object(
      'tsk_tasks', (select jsonb_agg(to_jsonb(r) || jsonb_build_object('kind', public.tsk_kind(r.status_id))) from public.tsk_tasks r where r.id = any (ids)),
      'tsk_assignees', (select jsonb_agg(to_jsonb(r)) from public.tsk_assignees r where r.task_id = any (ids)),
      'tsk_task_labels', (select jsonb_agg(to_jsonb(r)) from public.tsk_task_labels r where r.task_id = any (ids)),
      'tsk_checklist', (select jsonb_agg(to_jsonb(r)) from public.tsk_checklist r where r.task_id = any (ids)),
      'tsk_blockers', (select jsonb_agg(to_jsonb(r)) from public.tsk_blockers r where r.task_id = any (ids)),
      'tsk_links', (select jsonb_agg(to_jsonb(r)) from public.tsk_links r where r.task_id = any (ids)),
      'tsk_comments', (select jsonb_agg(to_jsonb(r)) from public.tsk_comments r where r.task_id = any (ids)),
      'tsk_attachments', (select jsonb_agg(to_jsonb(r)) from public.tsk_attachments r where r.task_id = any (ids)),
      'tsk_activity', (select jsonb_agg(to_jsonb(r)) from public.tsk_activity r where r.task_id = any (ids))),
    array(select path from public.tsk_attachments where task_id = any (ids)), auth.uid());
  for x in select id, number, title from public.tsk_tasks where id = any (ids) loop
    for b in update public.tsk_blockers set resolved_at = now() where blocker_task_id = x.id and resolved_at is null returning task_id loop
      perform public.tsk_release(b.task_id, 'TSK-' || x.number || ' ' || x.title || ' was deleted.');
    end loop;
  end loop;
  delete from public.tsk_tasks where id = p_task;
  if t.parent_id is not null then perform public.tsk_log(t.parent_id, 'Deleted the subtask “' || t.title || '”'); end if;
  return '{}';  -- its files stay until it's erased
end $$;

create or replace function public.tsk_delete_group(p_group uuid)
returns void language plpgsql security definer set search_path = public as $$
declare g public.tsk_groups; e double precision;
begin
  select * into g from public.tsk_groups where id = p_group;
  if g.id is null then return; end if;
  perform public.tsk_need_board(g.board_id);
  insert into public.tsk_trash (board_id, kind, name, info, data, deleted_by) values (g.board_id, 'group', g.name,
    jsonb_build_object('tasks', (select count(*) from public.tsk_tasks where group_id = p_group)),
    jsonb_build_object('tsk_groups', jsonb_build_array(to_jsonb(g)), 'tsk_group_members', (select jsonb_agg(to_jsonb(r)) from public.tsk_group_members r where r.group_id = p_group),
      'tsk_links', (select jsonb_agg(to_jsonb(r)) from public.tsk_links r where r.group_id = p_group),
      'tasks', (select jsonb_object_agg(id, rank) from public.tsk_tasks where group_id = p_group)), auth.uid());
  e := public.tsk_end_rank(g.board_id, null, null);
  update public.tsk_tasks set rank = rank + e where group_id = p_group and parent_id is null;
  delete from public.tsk_groups where id = p_group;
end $$;

create or replace function public.tsk_restore(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.tsk_trash; d jsonb; r jsonb; rows jsonb := '[]'; top public.tsk_tasks; up public.tsk_tasks; deep int; g uuid; s uuid; ids uuid[]; b record; nm text;
begin
  select * into x from public.tsk_trash where id = p_id for update;
  if x.id is null then raise exception 'That was already put back or erased.'; end if;
  perform public.tsk_need_board(x.board_id);
  if exists (select 1 from public.tsk_boards where id = x.board_id and archived_at is not null) then raise exception 'That board is archived. Bring it back first.'; end if;
  d := x.data; nm := x.name;

  if x.kind = 'task' then
    ids := array(select (e->>'id')::uuid from jsonb_array_elements(d->'tsk_tasks') e);
    select (jsonb_populate_record(null::public.tsk_tasks, e)).* into top from jsonb_array_elements(d->'tsk_tasks') e where not (e->>'parent_id')::uuid = any (ids) or e->>'parent_id' is null;
    -- Back under the task it was part of, if that's still there with room for it. Otherwise it's a main task.
    with recursive down as (select top.id as id, 0 as n union all select (e->>'id')::uuid, down.n + 1 from jsonb_array_elements(d->'tsk_tasks') e join down on (e->>'parent_id')::uuid = down.id) select max(n) into deep from down;
    select * into up from public.tsk_tasks where id = top.parent_id and board_id = x.board_id;
    if up.id is not null and (public.tsk_depth(up.id) + 1 + deep > 2 or (up.closed_at is not null and top.closed_at is null)) then up := null; end if;
    g := case when up.id is not null then up.group_id else (select id from public.tsk_groups where id = top.group_id and board_id = x.board_id) end;
    for r in select e from jsonb_array_elements(d->'tsk_tasks') e loop
      s := (select id from public.tsk_statuses where id = (r->>'status_id')::uuid);
      -- Its status was deleted since, or now means something else.
      if s is null or (public.tsk_kind(s) = 'done') <> (r->>'closed_at' is not null) or (public.tsk_kind(s) = 'blocked' and r->>'kind' <> 'blocked') then
        s := coalesce(public.tsk_first(r->>'kind'), public.tsk_first('ready'));
      end if;
      rows := rows || (r - 'kind' || jsonb_build_object('status_id', s, 'group_id', g, 'parent_id', case when (r->>'id')::uuid = top.id then to_jsonb(up.id) else r->'parent_id' end));
    end loop;
    perform public.tsk_put_rows('public.tsk_tasks', rows);
    update public.tsk_tasks t set status_at = (e->>'status_at')::timestamptz from jsonb_array_elements(d->'tsk_tasks') e where t.id = (e->>'id')::uuid and t.status_id = (e->>'status_id')::uuid;
    perform public.tsk_put_rows('public.' || k, d->k) from unnest(array['tsk_assignees','tsk_task_labels','tsk_checklist','tsk_blockers','tsk_comments','tsk_attachments','tsk_links','tsk_activity']) k;
    -- What it was waiting on got finished, deleted or delivered in the meantime.
    for b in update public.tsk_blockers k set resolved_at = now() where k.task_id = any (ids) and k.resolved_at is null
               and ((k.kind = 'task' and not exists (select 1 from public.tsk_tasks t where t.id = k.blocker_task_id and t.closed_at is null))
                 or exists (select 1 from public.pur_requests q where q.id = k.purchase_id and (q.received_at is not null or q.status = 'received' or (q.status in ('reimbursed','gifted') and not coalesce(q.check_in, false)))))
             returning k.task_id, k.label loop
      perform public.tsk_release(b.task_id, b.label || ' is sorted.');
    end loop;
    perform public.tsk_log(top.id, 'Restored the task');
    if up.id is not null then perform public.tsk_log(up.id, 'Restored the subtask “' || top.title || '”'); end if;

  elsif x.kind = 'group' then
    nm := public.tsk_free_name('public.tsk_groups', x.board_id, x.name, 60);
    perform public.tsk_put_rows('public.tsk_groups', jsonb_build_array(d->'tsk_groups'->0 || jsonb_build_object('name', nm)));
    perform public.tsk_put_rows('public.tsk_group_members', d->'tsk_group_members');
    perform public.tsk_put_rows('public.tsk_links', d->'tsk_links');
    -- Its tasks go back in, except those that were put somewhere else since.
    update public.tsk_tasks t set group_id = (d->'tsk_groups'->0->>'id')::uuid, rank = v.value::double precision
      from jsonb_each_text(coalesce(nullif(d->'tasks', 'null'), '{}')) v where t.id = v.key::uuid and t.board_id = x.board_id and t.group_id is null;
    -- A subtask is always in the group of the task above it.
    for i in 1..2 loop
      update public.tsk_tasks t set group_id = p.group_id from public.tsk_tasks p where p.id = t.parent_id and t.board_id = x.board_id and t.group_id is distinct from p.group_id;
    end loop;

  elsif x.kind = 'column' then
    nm := public.tsk_free_name('public.tsk_columns', x.board_id, x.name, 40);
    perform public.tsk_put_rows('public.tsk_columns', jsonb_build_array(d->'tsk_columns'->0 || jsonb_build_object('name', nm)));
    update public.tsk_tasks t set extra = t.extra || jsonb_build_object(d->'tsk_columns'->0->>'id', v.value)
      from jsonb_each(coalesce(nullif(d->'values', 'null'), '{}')) v where t.id = v.key::uuid and t.board_id = x.board_id;

  elsif x.kind = 'label' then
    nm := public.tsk_free_name('public.tsk_labels', x.board_id, x.name, 30);
    perform public.tsk_put_rows('public.tsk_labels', jsonb_build_array(d->'tsk_labels'->0 || jsonb_build_object('name', nm)));
    perform public.tsk_put_rows('public.tsk_task_labels', d->'tsk_task_labels');

  else
    top := (select t from public.tsk_tasks t where t.id = (d->'tsk_attachments'->0->>'task_id')::uuid);
    if top.id is null then raise exception 'This file was on TSK-%, which was deleted too. Restore that task first.', x.info->>'n'; end if;
    perform public.tsk_put_rows('public.tsk_attachments', d->'tsk_attachments');
    perform public.tsk_log(top.id, 'Restored ' || x.name);
  end if;
  delete from public.tsk_trash where id = p_id;
  return jsonb_build_object('name', nm, 'alerts', public.tsk_waiting());
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname = 'tsk_link' as open from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('tsk_link','tsk_linked') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.open then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
