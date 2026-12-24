-- Tasks: groups inside a board, and subtasks up to two levels deep.
-- Run after 0066. Safe to run twice. If 0066 is ever run again, run this one again after it.
--
-- A group is a section of a board (Intake, Drivetrain...). Its progress and status are worked out from its tasks.
-- A subtask is a normal task with a parent: it has its own status, people and dates, and sits in its parent's group.

create table if not exists public.tsk_groups (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.tsk_boards(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  color text not null default '#0891b2' check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists tsk_groups_board on public.tsk_groups (board_id, sort);
alter table public.tsk_groups enable row level security;  -- no policies: the browser goes through the functions below

alter table public.tsk_tasks add column if not exists group_id uuid references public.tsk_groups(id) on delete set null;
alter table public.tsk_tasks add column if not exists parent_id uuid references public.tsk_tasks(id) on delete cascade;
do $$
begin
  -- `rank` is the order inside a group or under a parent (`position` is the order in a status column).
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tsk_tasks' and column_name = 'rank') then
    alter table public.tsk_tasks add column rank double precision not null default 0;
    alter table public.tsk_tasks disable trigger user;  -- so this doesn't count as editing every task
    update public.tsk_tasks set rank = number * 1024.0;
    alter table public.tsk_tasks enable trigger user;
  end if;
end $$;
create index if not exists tsk_tasks_group on public.tsk_tasks (group_id);
create index if not exists tsk_tasks_parent on public.tsk_tasks (parent_id);

drop trigger if exists tsk_groups_ping on public.tsk_groups;
create trigger tsk_groups_ping after insert or update or delete on public.tsk_groups for each statement execute function public.tsk_ping();

-- ============================================================
-- Who runs what
-- ============================================================
-- On the task, or on a task above it.
create or replace function public.tsk_on(t uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  with recursive up as (select id, parent_id from public.tsk_tasks where id = t
                        union all select x.id, x.parent_id from public.tsk_tasks x join up on x.id = up.parent_id)
  select exists (select 1 from up join public.tsk_assignees a on a.task_id = up.id where a.member_id = uid);
$$;

-- The task and everything under it.
create or replace function public.tsk_tree(t uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  with recursive down as (select id from public.tsk_tasks where id = t
                          union all select x.id from public.tsk_tasks x join down on x.parent_id = down.id)
  select id from down;
$$;

-- Tasks above it: 0 for a main task, 1 for a subtask, 2 for a subtask's subtask.
create or replace function public.tsk_depth(t uuid)
returns int language sql stable security definer set search_path = public as $$
  with recursive up as (select id, parent_id from public.tsk_tasks where id = t
                        union all select x.id, x.parent_id from public.tsk_tasks x join up on x.id = up.parent_id)
  select count(*)::int - 1 from up;
$$;

-- People on a task run its subtasks: they can add, assign, change, finish and delete them.
create or replace function public.tsk_runs(t public.tsk_tasks)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tsk_manages(t.board_id) or (t.parent_id is not null and public.tsk_on(t.parent_id));
$$;

create or replace function public.tsk_works(t uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tsk_tasks x where x.id = t and public.tsk_sees(x.board_id, uid)
                  and (x.created_by = uid or public.tsk_on(t, uid) or public.tsk_manages(x.board_id, uid)));
$$;

create or replace function public.tsk_can_edit(t public.tsk_tasks)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tsk_runs(t) or (t.created_by = auth.uid() and public.tsk_kind(t.status_id) = 'idea');
$$;

create or replace function public.tsk_end_rank(b uuid, g uuid, up uuid)
returns double precision language sql stable security definer set search_path = public as $$
  select coalesce(max(rank), 0) + 1024 from public.tsk_tasks where board_id = b and parent_id is not distinct from up and (up is not null or group_id is not distinct from g);
$$;

-- ============================================================
-- Reading
-- ============================================================
create or replace function public.tsk_cards(ids uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'n', t.number, 'board', t.board_id, 'status', t.status_id, 'title', t.title, 'priority', t.priority, 'size', t.size,
    'start', t.start_on, 'due', t.due_on, 'pos', t.position, 'status_at', t.status_at, 'closed_at', t.closed_at, 'created_by', t.created_by,
    'group', t.group_id, 'parent', t.parent_id, 'rank', t.rank, 'runs', t.parent_id is not null and public.tsk_on(t.parent_id),
    'up', (select jsonb_build_object('n', p.number, 'title', p.title) from public.tsk_tasks p where p.id = t.parent_id),
    'gname', (select jsonb_build_object('name', g.name, 'color', g.color) from public.tsk_groups g where g.id = t.group_id),
    'subs', (select count(*) from public.tsk_tasks x where x.parent_id = t.id),
    'subs_done', (select count(*) from public.tsk_tasks x where x.parent_id = t.id and x.closed_at is not null),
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
    'staff', public.tsk_is_staff(me),
    'subteams', (select subteams from public.profiles where id = me),
    'perms', to_jsonb(public.tsk_my_perms()),
    'season', public.tsk_season(),
    'statuses', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color, 'kind', kind) order by sort, name) from public.tsk_statuses),
    'boards', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'slug', b.slug, 'name', b.name, 'kind', b.kind, 'subteam', b.subteam, 'season', b.season,
                 'color', b.color,
                 'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'color', g.color) order by g.sort, g.created_at) from public.tsk_groups g where g.board_id = b.id), '[]'),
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
    'settings', (select to_jsonb(s) - 'id' - 'updated_at' from public.tsk_settings s),
    'counts', public.tsk_counts(me));
end $$;

create or replace function public.tsk_board(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b public.tsk_boards; ids uuid[];
begin
  select * into b from public.tsk_boards where slug = p_slug;
  if not found or not public.tsk_sees(b.id) then return null; end if;
  -- Open tasks, ones finished in the last 30 days, and finished subtasks of anything still open.
  ids := array(select t.id from public.tsk_tasks t left join public.tsk_tasks p on p.id = t.parent_id left join public.tsk_tasks q on q.id = p.parent_id
                where t.board_id = b.id and (t.closed_at is null or b.archived_at is not null or t.closed_at > now() - interval '30 days'
                      or (p.id is not null and p.closed_at is null) or (q.id is not null and q.closed_at is null)));
  return jsonb_build_object('id', b.id,
    'labels', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color) order by name), '[]') from public.tsk_labels where board_id = b.id),
    'closed', (select count(*) from public.tsk_tasks where board_id = b.id and closed_at is not null),
    -- finished tasks that aren't in `cards`, by group ('' = no group), so progress counts them
    'older', (select coalesce(jsonb_object_agg(g, n), '{}') from (select coalesce(group_id::text, '') g, count(*) n from public.tsk_tasks
                where board_id = b.id and not id = any (ids) group by 1) o),
    'cards', public.tsk_cards(ids));
end $$;

-- Every finished task in a group (null: tasks in no group), for "show older".
create or replace function public.tsk_group_done(p_board uuid, p_group uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_sees(p_board) then public.tsk_cards(array(
    select id from public.tsk_tasks where board_id = p_board and group_id is not distinct from p_group and closed_at is not null)) end;
$$;

create or replace function public.tsk_my_tasks()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not public.tsk_can('view') then return null; end if;
  return jsonb_build_object(
    'cards', public.tsk_cards(array(select t.id from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id
               where public.tsk_mine(t.id, me) and public.tsk_sees(b.id) and b.archived_at is null
                 and (t.closed_at is null or t.closed_at > now() - interval '14 days'))),
    'review', public.tsk_cards(array(select t.id from public.tsk_tasks t join public.tsk_statuses s on s.id = t.status_id join public.tsk_boards b on b.id = t.board_id
               where s.kind = 'review' and b.archived_at is null and me in (select public.tsk_board_people(b.id)) and not public.tsk_mine(t.id, me))),
    'next', case when not public.tsk_can('self_assign') then '[]'::jsonb else public.tsk_cards(array(
               select t.id from public.tsk_tasks t join public.tsk_statuses s on s.id = t.status_id join public.tsk_boards b on b.id = t.board_id
                where s.kind = 'ready' and t.parent_id is null and b.archived_at is null and public.tsk_sees(b.id)
                  and b.subteam = any ((select subteams from public.profiles where id = me)::text[])
                  and not exists (select 1 from public.tsk_assignees a where a.task_id = t.id)
                order by array_position(array['urgent','high','normal','low'], t.priority), t.due_on nulls last, t.position limit 3)) end,
    'season_done', (select count(*) from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id
                     where t.closed_at is not null and b.season = public.tsk_season() and public.tsk_mine(t.id, me)));
end $$;

create or replace function public.tsk_task(p_number int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t public.tsk_tasks;
begin
  select * into t from public.tsk_tasks where number = p_number;
  if not found or not public.tsk_sees(t.board_id) then return null; end if;
  return (public.tsk_cards(array[t.id]) -> 0) || jsonb_build_object(
    'body', t.body, 'created_at', t.created_at, 'closed_by', t.closed_by,
    'works', public.tsk_works(t.id), 'depth', public.tsk_depth(t.id),
    'subtasks', public.tsk_cards(array(select x from public.tsk_tree(t.id) x where x <> t.id)),
    'board_labels', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color) order by name), '[]') from public.tsk_labels where board_id = t.board_id),
    'checklist', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'text', text, 'done', done_at is not null, 'by', done_by) order by sort, id), '[]') from public.tsk_checklist where task_id = t.id),
    'blocks', (select coalesce(jsonb_agg(jsonb_build_object('n', x.number, 'title', x.title, 'who', (select member_id from public.tsk_assignees where task_id = x.id and is_lead limit 1)) order by x.number), '[]')
                 from public.tsk_blockers b join public.tsk_tasks x on x.id = b.task_id where b.blocker_task_id = t.id and b.resolved_at is null and public.tsk_sees(x.board_id)),
    'thread', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'by', author_id, 'body', body, 'at', created_at, 'edited', edited_at is not null) order by created_at), '[]') from public.tsk_comments where task_id = t.id),
    'attachments', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'path', path, 'name', name, 'mime', mime, 'size', size, 'by', added_by) order by created_at), '[]') from public.tsk_attachments where task_id = t.id),
    'activity', (select coalesce(jsonb_agg(jsonb_build_object('at', at, 'by', actor_id, 'what', what) order by at desc, id desc), '[]')
                   from (select * from public.tsk_activity where task_id = t.id order by at desc, id desc limit 60) a));
end $$;

-- ============================================================
-- Changing tasks
-- ============================================================
-- As 0066, plus group?: uuid and parent?: uuid (a subtask goes in its parent's board and group).
create or replace function public.tsk_create(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b uuid := (p->>'board')::uuid; g uuid := (nullif(p->>'group', ''))::uuid; up public.tsk_tasks; mgr boolean; s uuid; t public.tsk_tasks; m uuid; first boolean := true;
begin
  if nullif(p->>'parent', '') is not null then
    up := public.tsk_get((p->>'parent')::uuid);
    b := up.board_id; g := up.group_id;
  end if;
  if not public.tsk_sees(b) then raise exception 'Pick a board.'; end if;
  if exists (select 1 from public.tsk_boards where id = b and archived_at is not null) then raise exception 'That board is archived.'; end if;
  mgr := public.tsk_manages(b);
  if up.id is not null then
    if not mgr and not public.tsk_on(up.id) then raise exception 'Only the people on this task can add subtasks.'; end if;
    if up.closed_at is not null then raise exception 'TSK-% is finished. Reopen it to add subtasks.', up.number; end if;
    if public.tsk_depth(up.id) >= 2 then raise exception 'Subtasks can only go two levels deep.'; end if;
    mgr := true;
  elsif g is not null and not exists (select 1 from public.tsk_groups where id = g and board_id = b) then
    raise exception 'That group was removed. Reload the page.';
  end if;
  if mgr then
    s := coalesce((p->>'status')::uuid, public.tsk_first('ready'));
    if up.id is not null and public.tsk_kind(s) = 'done' then raise exception 'Add it first, then tick it off.'; end if;
    if public.tsk_kind(s) = 'blocked' then raise exception 'Add it first, then say what it''s waiting on.'; end if;
  else
    if not public.tsk_can('propose') then raise exception 'You can''t add tasks to this board.'; end if;
    s := public.tsk_first('idea');
    if s is null then raise exception 'Your team doesn''t take ideas right now. Ask someone who runs this board to add it.'; end if;
  end if;
  if coalesce(trim(p->>'title'), '') = '' then raise exception 'Give the task a title.'; end if;
  insert into public.tsk_tasks (board_id, status_id, title, body, priority, size, start_on, due_on, position, created_by, group_id, parent_id, rank)
  values (b, s, left(trim(p->>'title'), 160), coalesce(p->>'body', ''), coalesce(p->>'priority', 'normal'), nullif(p->>'size', ''),
          (nullif(p->>'start', ''))::date, (nullif(p->>'due', ''))::date, public.tsk_end_pos(b, s), auth.uid(), g, up.id, public.tsk_end_rank(b, g, up.id)) returning * into t;
  perform public.tsk_log(t.id, case when mgr then 'Added the task' else 'Suggested the task' end);
  if up.id is not null then perform public.tsk_log(up.id, 'Added the subtask “' || t.title || '”'); end if;
  perform public.tsk_put_labels(t.id, b, array(select jsonb_array_elements_text(coalesce(p->'labels', '[]'))), mgr);
  if mgr then
    for m in select distinct x::uuid from jsonb_array_elements_text(coalesce(p->'who', '[]')) x loop
      continue when not public.tsk_sees(b, m);
      insert into public.tsk_assignees (task_id, member_id, is_lead) values (t.id, m, first) on conflict do nothing;
      first := false;
      perform public.tsk_tell_assigned(t, m);
    end loop;
  else
    for m in select public.tsk_board_people(b) loop
      perform public.tsk_alert(m, 'idea', t.id, 'New idea: ' || t.title, 'From ' || public.tsk_name(auth.uid()));
    end loop;
  end if;
  return jsonb_build_object('n', t.number, 'id', t.id, 'alerts', public.tsk_waiting(), 'idea', not mgr);
end $$;

-- As 0066, plus group (the group on the new board, when the board changes).
create or replace function public.tsk_update(p_task uuid, p jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); nb uuid; names text[]; g uuid; x uuid;
begin
  if not public.tsk_can_edit(t) then raise exception 'Only the people who run this board can change that.'; end if;
  if p ? 'title' and coalesce(trim(p->>'title'), '') = '' then raise exception 'Give the task a title.'; end if;
  update public.tsk_tasks set
    title = case when p ? 'title' then left(trim(p->>'title'), 160) else title end,
    body = case when p ? 'body' then coalesce(p->>'body', '') else body end,
    priority = case when p ? 'priority' then p->>'priority' else priority end,
    size = case when p ? 'size' then nullif(p->>'size', '') else size end,
    start_on = case when p ? 'start' then (nullif(p->>'start', ''))::date else start_on end,
    due_on = case when p ? 'due' then (nullif(p->>'due', ''))::date else due_on end
  where id = p_task;
  if p ? 'due' and (nullif(p->>'due', ''))::date is distinct from t.due_on then
    perform public.tsk_log(p_task, case when nullif(p->>'due', '') is null then 'Removed the due date' else 'Set the due date to ' || to_char((p->>'due')::date, 'FMMon FMDD') end);
  end if;
  if p ? 'title' and trim(p->>'title') <> t.title then perform public.tsk_log(p_task, 'Renamed it from “' || t.title || '”'); end if;
  if p ? 'body' and p->>'body' is distinct from t.body then perform public.tsk_log(p_task, 'Edited the description'); end if;
  if p ? 'priority' and p->>'priority' <> t.priority then perform public.tsk_log(p_task, 'Set the priority to ' || (p->>'priority')); end if;
  if p ? 'labels' then
    delete from public.tsk_task_labels where task_id = p_task;
    perform public.tsk_put_labels(p_task, t.board_id, array(select jsonb_array_elements_text(p->'labels')), public.tsk_manages(t.board_id));
  end if;
  if p ? 'board' and (p->>'board')::uuid <> t.board_id then
    nb := (p->>'board')::uuid;
    perform public.tsk_need_board(t.board_id);
    perform public.tsk_need_board(nb);
    if exists (select 1 from public.tsk_boards where id = nb and archived_at is not null) then raise exception 'That board is archived.'; end if;
    g := (nullif(p->>'group', ''))::uuid;
    if g is not null and not exists (select 1 from public.tsk_groups where id = g and board_id = nb) then g := null; end if;
    -- Its subtasks come along. A subtask moved on its own becomes a main task there.
    for x in select public.tsk_tree(p_task) loop
      names := array(select l.name from public.tsk_task_labels tl join public.tsk_labels l on l.id = tl.label_id where tl.task_id = x);
      delete from public.tsk_task_labels where task_id = x;
      update public.tsk_tasks set board_id = nb, group_id = g, position = public.tsk_end_pos(nb, status_id),
        parent_id = case when id = p_task then null else parent_id end, rank = case when id = p_task then public.tsk_end_rank(nb, g, null) else rank end where id = x;
      delete from public.tsk_assignees a where a.task_id = x and not public.tsk_sees(nb, a.member_id);
      perform public.tsk_put_labels(x, nb, names, true);
    end loop;
    perform public.tsk_log(p_task, 'Moved it to the ' || (select name from public.tsk_boards where id = nb) || ' board');
  end if;
  return public.tsk_waiting();
end $$;

-- Put a task in a group (null: none) or under another task, above p_before or at the end.
create or replace function public.tsk_place(p_task uuid, p_group uuid default null, p_parent uuid default null, p_before uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); up public.tsk_tasks; g uuid := p_group; pos double precision; above double precision; tall int;
begin
  if p_parent is not null then
    up := public.tsk_get(p_parent);
    if up.board_id <> t.board_id then raise exception 'That task is on another board.'; end if;
    if not public.tsk_manages(t.board_id) and not (public.tsk_runs(t) and public.tsk_on(up.id)) then raise exception 'Only the people who run this board can do that.'; end if;
    if exists (select 1 from public.tsk_tree(t.id) x where x = up.id) then raise exception 'A task can''t go inside itself.'; end if;
    select max(public.tsk_depth(x)) - public.tsk_depth(t.id) into tall from public.tsk_tree(t.id) x;
    if public.tsk_depth(up.id) + 1 + tall > 2 then raise exception 'Subtasks can only go two levels deep.'; end if;
    if up.closed_at is not null and t.closed_at is null then raise exception 'TSK-% is finished. Reopen it first.', up.number; end if;
    g := up.group_id;
  else
    perform public.tsk_need_board(t.board_id);
    if g is not null and not exists (select 1 from public.tsk_groups where id = g and board_id = t.board_id) then raise exception 'That group was removed. Reload the page.'; end if;
  end if;
  select rank into pos from public.tsk_tasks where id = p_before and id <> t.id and board_id = t.board_id and parent_id is not distinct from p_parent and (p_parent is not null or group_id is not distinct from g);
  if pos is null then
    pos := public.tsk_end_rank(t.board_id, g, p_parent);
  else
    select max(rank) into above from public.tsk_tasks where board_id = t.board_id and parent_id is not distinct from p_parent and (p_parent is not null or group_id is not distinct from g) and rank < pos and id <> t.id;
    if above is not null and pos - above < 0.0001 then  -- out of room after many drops: space them out again
      update public.tsk_tasks x set rank = r.n * 1024 from (select id, row_number() over (order by rank, number) n from public.tsk_tasks
        where board_id = t.board_id and parent_id is not distinct from p_parent and (p_parent is not null or group_id is not distinct from g) and id <> t.id) r where x.id = r.id;
      select rank into pos from public.tsk_tasks where id = p_before;
      above := pos - 1024;
    end if;
    pos := (coalesce(above, pos - 2048) + pos) / 2;
  end if;
  update public.tsk_tasks set parent_id = p_parent, rank = pos where id = t.id;
  if g is distinct from t.group_id then
    update public.tsk_tasks set group_id = g where id in (select public.tsk_tree(t.id));
    perform public.tsk_log(t.id, case when g is null then 'Took it out of its group' else 'Moved it to ' || (select name from public.tsk_groups where id = g) end);
  end if;
  if p_parent is distinct from t.parent_id then
    perform public.tsk_log(t.id, case when p_parent is null then 'Made it a main task' else 'Made it a subtask of TSK-' || up.number || ' ' || up.title end);
  end if;
  return public.tsk_waiting();
end $$;

create or replace function public.tsk_move(p_task uuid, p_status uuid, p_before uuid default null, p_blocker jsonb default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  t public.tsk_tasks := public.tsk_get(p_task);
  b public.tsk_boards; s public.tsk_statuses; was text; mgr boolean; mine boolean; pos double precision; above double precision; m uuid;
begin
  select * into b from public.tsk_boards where id = t.board_id;
  -- With no status left that means "waiting for a check", there's nothing to send work to, so nobody has to.
  b.review_required := b.review_required and public.tsk_first('review') is not null;
  select * into s from public.tsk_statuses where id = p_status;
  if s.id is null then raise exception 'That status was removed. Reload the page.'; end if;
  was := public.tsk_kind(t.status_id);
  mgr := public.tsk_runs(t);
  mine := public.tsk_on(p_task);
  if not mgr and not mine then raise exception 'Only the people on this task can move it.'; end if;
  if p_status <> t.status_id then
    if s.kind = 'done' and was <> 'done' and exists (select 1 from public.tsk_tasks where parent_id = p_task and closed_at is null) then
      raise exception 'TSK-% still has open subtasks. Finish them first.', t.number;
    end if;
    if s.kind <> 'done' and was = 'done' and exists (select 1 from public.tsk_tasks where id = t.parent_id and closed_at is not null) then
      raise exception 'The task above it is finished. Reopen that one first.';
    end if;
    -- The main task gets the check, not each of its subtasks.
    b.review_required := b.review_required and t.parent_id is null;
    if s.kind = 'done' and was <> 'done' and b.review_required then
      if not mgr then raise exception 'This board checks finished work. Send it for review instead.'; end if;
      if mine and not public.tsk_is_staff() then raise exception 'Someone else who runs this board has to check your own task.'; end if;
    end if;
    if not mgr and (was = 'idea' or s.kind = 'idea') then raise exception 'Only the people who run this board can accept ideas.'; end if;
    if not mgr and was = 'done' and b.review_required then raise exception 'Ask someone who runs this board to reopen it.'; end if;
    if s.kind = 'blocked' then
      if p_blocker is not null then perform public.tsk_put_blocker(t, p_blocker);
      elsif not exists (select 1 from public.tsk_blockers where task_id = p_task and resolved_at is null) then raise exception 'Say what it''s waiting on.'; end if;
    end if;
  end if;
  if p_before is not null then
    select position into pos from public.tsk_tasks where id = p_before and board_id = b.id and status_id = p_status and id <> p_task;
  end if;
  if pos is not null then
    select max(position) into above from public.tsk_tasks where board_id = b.id and status_id = p_status and position < pos and id <> p_task;
    if above is not null and pos - above < 0.0001 then  -- out of room after many drops: space the column out again
      update public.tsk_tasks x set position = r.n * 1024 from (select id, row_number() over (order by position, number) n from public.tsk_tasks
        where board_id = b.id and status_id = p_status and id <> p_task) r where x.id = r.id;
      select position into pos from public.tsk_tasks where id = p_before;
      above := pos - 1024;
    end if;
    pos := (coalesce(above, pos - 2048) + pos) / 2;
  else
    pos := public.tsk_end_pos(b.id, p_status);
  end if;
  update public.tsk_tasks set status_id = p_status, position = pos where id = p_task;
  if p_status <> t.status_id then
    perform public.tsk_log(p_task, 'Moved it from ' || (select name from public.tsk_statuses where id = t.status_id) || ' to ' || s.name);
    if s.kind = 'review' then
      for m in select public.tsk_board_people(b.id) loop
        if not public.tsk_mine(p_task, m) then perform public.tsk_alert(m, 'review', p_task, 'Ready to check: ' || t.title, 'From ' || public.tsk_name(auth.uid()) || ' · ' || b.name); end if;
      end loop;
    elsif was = 'review' and s.kind in ('ready','active') then
      for m in select member_id from public.tsk_assignees where task_id = p_task loop
        perform public.tsk_alert(m, 'review', p_task, 'Sent back: ' || t.title, public.tsk_name(auth.uid()) || ' moved it to ' || s.name || '. Check the comments.');
      end loop;
    end if;
  end if;
  return public.tsk_waiting();
end $$;

create or replace function public.tsk_block(p_task uuid, p_blocker jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); s uuid := public.tsk_first('blocked');
begin
  if public.tsk_kind(t.status_id) <> 'blocked' then
    if s is null then raise exception 'Your team has no Blocked status. A Lead can add one under Statuses.'; end if;
    return public.tsk_move(p_task, s, null, p_blocker);
  end if;
  if not public.tsk_on(p_task) and not public.tsk_manages(t.board_id) then raise exception 'Only the people on this task can do that.'; end if;
  perform public.tsk_put_blocker(t, p_blocker);
  return public.tsk_waiting();
end $$;

create or replace function public.tsk_unblock(p_blocker uuid)
returns int language plpgsql security definer set search_path = public as $$
declare b public.tsk_blockers; t public.tsk_tasks;
begin
  select * into b from public.tsk_blockers where id = p_blocker;
  if not found then return 0; end if;
  t := public.tsk_get(b.task_id);
  if not public.tsk_on(t.id) and not public.tsk_manages(t.board_id) then raise exception 'Only the people on this task can do that.'; end if;
  update public.tsk_blockers set resolved_at = now() where id = p_blocker and resolved_at is null;
  if found then perform public.tsk_release(t.id, b.label || ' is sorted.'); end if;
  return public.tsk_waiting();
end $$;

create or replace function public.tsk_assign(p_task uuid, p_member uuid, p_on boolean, p_lead boolean default null)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); me uuid := auth.uid(); mgr boolean := public.tsk_runs(t); has boolean := public.tsk_mine(p_task, p_member);
begin
  if t.closed_at is not null and not mgr then raise exception 'This task is done.'; end if;
  if p_on and not has then
    if not mgr then
      if p_member <> me or not public.tsk_can('self_assign') then raise exception 'Only the people who run this board can assign other people.'; end if;
      if public.tsk_kind(t.status_id) <> 'ready' then raise exception 'You can take tasks that are ready to start.'; end if;
      if exists (select 1 from public.tsk_assignees where task_id = p_task) then raise exception 'Someone already took this one.'; end if;
    end if;
    if not public.tsk_sees(t.board_id, p_member) then raise exception '% can''t see this board.', public.tsk_name(p_member); end if;
    insert into public.tsk_assignees (task_id, member_id, is_lead)
    values (p_task, p_member, not exists (select 1 from public.tsk_assignees where task_id = p_task));
    perform public.tsk_log(p_task, case when p_member = me then 'Took the task' else 'Assigned ' || public.tsk_name(p_member) end);
    perform public.tsk_tell_assigned(t, p_member);
  elsif not p_on and has then
    if not mgr and p_member <> me then raise exception 'Only the people who run this board can take others off a task.'; end if;
    delete from public.tsk_assignees where task_id = p_task and member_id = p_member;
    if not exists (select 1 from public.tsk_assignees where task_id = p_task and is_lead) then
      update public.tsk_assignees set is_lead = true where task_id = p_task
        and member_id = (select member_id from public.tsk_assignees where task_id = p_task order by added_at limit 1);
    end if;
    perform public.tsk_log(p_task, case when p_member = me then 'Stepped off the task' else 'Took ' || public.tsk_name(p_member) || ' off the task' end);
  end if;
  if p_lead and mgr and public.tsk_mine(p_task, p_member) then
    update public.tsk_assignees set is_lead = (member_id = p_member) where task_id = p_task;
  end if;
  return public.tsk_waiting();
end $$;

-- Its subtasks go too. Returns the paths of all their files, for the website to delete.
create or replace function public.tsk_delete(p_task uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); paths text[]; b record; x record;
begin
  if not public.tsk_can_edit(t) then raise exception 'Only the people who run this board can delete tasks.'; end if;
  paths := array(select path from public.tsk_attachments where task_id in (select public.tsk_tree(p_task)));
  for x in select id, number, title from public.tsk_tasks where id in (select public.tsk_tree(p_task)) loop
    for b in update public.tsk_blockers set resolved_at = now() where blocker_task_id = x.id and resolved_at is null returning task_id loop
      perform public.tsk_release(b.task_id, 'TSK-' || x.number || ' ' || x.title || ' was deleted.');
    end loop;
  end loop;
  delete from public.tsk_tasks where id = p_task;
  return paths;
end $$;

-- ============================================================
-- Groups
-- ============================================================
-- p: {id?, board, name, color?}
create or replace function public.tsk_save_group(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare i uuid := (nullif(p->>'id', ''))::uuid; b uuid := (nullif(p->>'board', ''))::uuid; nm text := left(trim(coalesce(p->>'name', '')), 60);
begin
  if i is not null then
    select board_id into b from public.tsk_groups where id = i;
    if b is null then raise exception 'That group was removed. Reload the page.'; end if;
  end if;
  perform public.tsk_need_board(b);
  if nm = '' then raise exception 'Give the group a name.'; end if;
  if exists (select 1 from public.tsk_groups where board_id = b and lower(trim(name)) = lower(nm) and id is distinct from i) then raise exception 'This board already has a group called %.', nm; end if;
  if i is null then
    if (select count(*) from public.tsk_groups where board_id = b) >= 40 then raise exception 'Forty groups is the most a board can have.'; end if;
    insert into public.tsk_groups (board_id, name, color, sort, created_by)
    values (b, nm, coalesce(p->>'color', '#0891b2'), (select coalesce(max(sort), 0) + 10 from public.tsk_groups where board_id = b), auth.uid()) returning id into i;
  else
    update public.tsk_groups set name = nm, color = coalesce(p->>'color', color) where id = i;
  end if;
  return i;
end $$;

create or replace function public.tsk_order_groups(p_board uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.tsk_need_board(p_board);
  update public.tsk_groups g set sort = o.n * 10 from unnest(p_ids) with ordinality as o(id, n) where g.id = o.id and g.board_id = p_board;
end $$;

-- Its tasks stay on the board, in no group.
create or replace function public.tsk_delete_group(p_group uuid)
returns void language plpgsql security definer set search_path = public as $$
declare g public.tsk_groups; e double precision;
begin
  select * into g from public.tsk_groups where id = p_group;
  if g.id is null then return; end if;
  perform public.tsk_need_board(g.board_id);
  e := public.tsk_end_rank(g.board_id, null, null);
  update public.tsk_tasks set rank = rank + e where group_id = p_group and parent_id is null;
  delete from public.tsk_groups where id = p_group;
end $$;

-- ============================================================
-- Who may call what
-- ============================================================
do $$
declare f record;
  open_fns text[] := array['tsk_group_done','tsk_place','tsk_save_group','tsk_order_groups','tsk_delete_group'];
  closed_fns text[] := array['tsk_on','tsk_tree','tsk_depth','tsk_runs','tsk_end_rank'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any (open_fns || closed_fns) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (open_fns) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
