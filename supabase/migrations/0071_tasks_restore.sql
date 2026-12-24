-- Tasks: deleted tasks, groups, columns, labels and files can be put back for 30 days by the people who run the board.
-- Also: who can delete a task, again. Besides those in 0070, people on a task delete its subtasks, anyone who can suggest tasks
-- deletes ideas, and the person who made a task deletes it even when others added subtasks (the page warns first).
-- Run after 0070. Safe to run twice. If 0066 to 0070 is ever run again, run this one again after it.

-- What was deleted, whole: {"tsk_tasks": [row, ...], "tsk_comments": [...], ...}. `info` is what the list shows. `files` are still in storage.
create table if not exists public.tsk_trash (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.tsk_boards(id) on delete cascade,
  kind text not null check (kind in ('task','group','column','label','file')),
  name text not null,
  info jsonb not null default '{}',
  data jsonb not null,
  files text[] not null default '{}',
  deleted_by uuid references public.profiles(id) on delete set null,
  deleted_at timestamptz not null default now()
);
create index if not exists tsk_trash_board on public.tsk_trash (board_id, deleted_at desc);
alter table public.tsk_trash enable row level security;  -- no policies: the browser goes through the functions below
drop trigger if exists tsk_trash_ping on public.tsk_trash;
create trigger tsk_trash_ping after insert or update or delete on public.tsk_trash for each statement execute function public.tsk_ping();

create or replace function public.tsk_can_delete(t public.tsk_tasks)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tsk_sees(t.board_id) and (public.tsk_runs(t) or public.tsk_can('delete_tasks') or t.created_by is not distinct from auth.uid()
    or (public.tsk_kind(t.status_id) = 'idea' and public.tsk_can('propose')));
$$;

-- Puts saved rows back the way they'd be if they had never left: a link to something deleted since is emptied or drops the row,
-- whichever deleting it would have done. Not for the browser: it writes to any table it's given.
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
    if c.del = 'c' then keep := keep || format(' and exists (select 1 from %s x where x.%I = r.%I)', c.ref, c.refcol, c.attname); end if;
  end loop;
  execute format('insert into %s (%s) overriding system value select %s from jsonb_populate_recordset(null::%s, $1) r where %s on conflict do nothing', tbl, substr(cols, 3), substr(vals, 3), tbl, keep) using p_rows;
end $$;

-- A name nothing else on the board has: "Intake", then "Intake (2)".
create or replace function public.tsk_free_name(tbl regclass, b uuid, nm text, most int)
returns text language plpgsql stable security definer set search_path = public as $$
declare n int := 1; x text := nm; hit boolean;
begin
  loop
    execute format('select exists (select 1 from %s where board_id = $1 and lower(trim(name)) = lower(trim($2)))', tbl) into hit using b, x;
    if not hit then return x; end if;
    n := n + 1;
    x := left(nm, most - 5) || ' (' || n || ')';
  end loop;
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

create or replace function public.tsk_detach(p_file uuid)
returns text language plpgsql security definer set search_path = public as $$
declare a public.tsk_attachments; t public.tsk_tasks;
begin
  select * into a from public.tsk_attachments where id = p_file;
  if not found then return null; end if;
  t := public.tsk_get(a.task_id);
  if a.added_by is distinct from auth.uid() and not (public.tsk_manages(t.board_id) or public.tsk_leads(t.group_id)) then raise exception 'You can only remove files you added.'; end if;
  insert into public.tsk_trash (board_id, kind, name, info, data, files, deleted_by)
  values (t.board_id, 'file', a.name, jsonb_build_object('n', t.number, 'task', t.title), jsonb_build_object('tsk_attachments', jsonb_build_array(to_jsonb(a))), array[a.path], auth.uid());
  delete from public.tsk_attachments where id = p_file;
  perform public.tsk_log(t.id, 'Removed ' || a.name);
  return null;  -- the file stays until it's erased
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
      'tasks', (select jsonb_object_agg(id, rank) from public.tsk_tasks where group_id = p_group)), auth.uid());
  e := public.tsk_end_rank(g.board_id, null, null);
  update public.tsk_tasks set rank = rank + e where group_id = p_group and parent_id is null;
  delete from public.tsk_groups where id = p_group;
end $$;

create or replace function public.tsk_delete_column(p_column uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b uuid; col public.tsk_columns;
begin
  select * into col from public.tsk_columns where id = p_column;
  b := col.board_id;
  if b is null then return; end if;
  perform public.tsk_need_board(b);
  insert into public.tsk_trash (board_id, kind, name, info, data, deleted_by) values (b, 'column', col.name,
    jsonb_build_object('tasks', (select count(*) from public.tsk_tasks where extra ? p_column::text)),
    jsonb_build_object('tsk_columns', jsonb_build_array(to_jsonb(col)), 'values', (select jsonb_object_agg(id, extra -> p_column::text) from public.tsk_tasks where extra ? p_column::text)), auth.uid());
  update public.tsk_tasks set extra = extra - p_column::text where extra ? p_column::text;
  delete from public.tsk_columns where id = p_column;
end $$;

create or replace function public.tsk_save_label(p_label uuid, p_name text default null, p_color text default null)
returns void language plpgsql security definer set search_path = public as $$
declare l public.tsk_labels;
begin
  select * into l from public.tsk_labels where id = p_label;
  if not found then return; end if;
  perform public.tsk_need_board(l.board_id);
  if p_name is null then
    insert into public.tsk_trash (board_id, kind, name, info, data, deleted_by) values (l.board_id, 'label', l.name,
      jsonb_build_object('tasks', (select count(*) from public.tsk_task_labels where label_id = p_label)),
      jsonb_build_object('tsk_labels', jsonb_build_array(to_jsonb(l)), 'tsk_task_labels', (select jsonb_agg(to_jsonb(r)) from public.tsk_task_labels r where r.label_id = p_label)), auth.uid());
    delete from public.tsk_labels where id = p_label;
    return;
  end if;
  if trim(p_name) = '' then raise exception 'Give the label a name.'; end if;
  if exists (select 1 from public.tsk_labels where board_id = l.board_id and id <> l.id and lower(trim(name)) = lower(trim(p_name))) then raise exception 'That label already exists.'; end if;
  update public.tsk_labels set name = left(trim(p_name), 30), color = coalesce(p_color, color) where id = p_label;
end $$;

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
  paths := array(select a.path from public.tsk_attachments a join public.tsk_tasks t on t.id = a.task_id where t.board_id = any (p_boards))
        || array(select unnest(q.files) from public.tsk_trash q where q.board_id = any (p_boards));
  -- Tasks on other boards that were waiting on one of these can go on.
  for x in select k.id, k.task_id, t.number, t.title from public.tsk_blockers k join public.tsk_tasks t on t.id = k.blocker_task_id join public.tsk_tasks w on w.id = k.task_id
            where k.resolved_at is null and t.board_id = any (p_boards) and w.board_id <> all (p_boards) loop
    update public.tsk_blockers set resolved_at = now() where id = x.id;
    perform public.tsk_release(x.task_id, 'TSK-' || x.number || ' ' || x.title || ' was deleted.');
  end loop;
  delete from public.tsk_boards where id = any (p_boards);
  return paths;
end $$;

create or replace function public.tsk_trash_list(p_board uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.tsk_need_board(p_board);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'name', x.name, 'n', x.info->'n', 'subs', x.info->'subs', 'tasks', x.info->'tasks', 'task', x.info->'task', 'made', x.info->'made',
                            'by', x.deleted_by, 'at', x.deleted_at, 'files', cardinality(x.files)) order by x.deleted_at desc) from public.tsk_trash x where x.board_id = p_board), '[]');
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
    perform public.tsk_put_rows('public.' || k, d->k) from unnest(array['tsk_assignees','tsk_task_labels','tsk_checklist','tsk_blockers','tsk_comments','tsk_attachments','tsk_activity']) k;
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

-- Both return the files' paths, for the website to delete.
create or replace function public.tsk_trash_erase(p_ids uuid[])
returns text[] language plpgsql security definer set search_path = public as $$
declare gone text[];
begin
  if not public.tsk_is_lead() then raise exception 'Only Leads can erase this for good.'; end if;
  gone := array(select unnest(files) from public.tsk_trash where id = any (p_ids));
  delete from public.tsk_trash where id = any (p_ids);
  return gone;
end $$;
create or replace function public.tsk_trash_expire()
returns text[] language plpgsql security definer set search_path = public as $$
declare gone text[]; old uuid[] := array(select id from public.tsk_trash where deleted_at < now() - interval '30 days');
begin
  gone := array(select unnest(files) from public.tsk_trash where id = any (old));
  delete from public.tsk_trash where id = any (old);
  return gone;
end $$;

update public.tsk_perms set description = 'Delete any task on boards they can see. Without it, people still delete ideas, tasks they made, subtasks of tasks they''re on, and anything on boards or groups they run' where key = 'delete_tasks';

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname in ('tsk_trash_list','tsk_restore','tsk_trash_erase') as open from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('tsk_can_delete','tsk_put_rows','tsk_free_name','tsk_trash_list','tsk_restore','tsk_trash_erase','tsk_trash_expire') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.open then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
