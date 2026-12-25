-- Tasks: dependencies. A task can wait for other tasks to finish before it starts, on any board, without being marked Blocked.
-- Run after 0073. Safe to run twice. If 0066 to 0073 is ever run again, run this one again after it.
-- They're kept in tsk_blockers (kind 'task'), so an unfinished one stops the task from starting whatever its status is.

-- ============================================================
-- 1. What happens when tasks change status
-- ============================================================
-- How a task is named in alerts and history that others read. On a board only mentors and Leads see, it's just the number.
create or replace function public.tsk_ref(t public.tsk_tasks)
returns text language sql stable security definer set search_path = public as $$
  select 'TSK-' || t.number || case when (select staff_only from public.tsk_boards where id = t.board_id) then '' else ' ' || t.title end;
$$;

-- What it was waiting on is out of the way: a blocked task goes back to where it was, and its people hear about it.
create or replace function public.tsk_release(t uuid, why text)
returns void language plpgsql security definer set search_path = public as $$
declare x public.tsk_tasks; back uuid; m uuid; k text;
begin
  select * into x from public.tsk_tasks where id = t;
  if not found or x.closed_at is not null or exists (select 1 from public.tsk_blockers where task_id = t and resolved_at is null) then return; end if;
  k := public.tsk_kind(x.status_id);
  if k = 'blocked' then
    back := x.blocked_from;
    if back is null or public.tsk_kind(back) in ('blocked','done') then back := coalesce(public.tsk_first('active'), public.tsk_first('ready')); end if;
    update public.tsk_tasks set status_id = back where id = t;
  end if;
  perform public.tsk_log(t, case when k in ('idea','ready') then 'Can start: ' else 'Unblocked: ' end || why);
  for m in select member_id from public.tsk_assignees where task_id = t loop
    perform public.tsk_alert(m, 'unblocked', t, case when k in ('idea','ready') then 'You can start: ' else 'Unblocked: ' end || x.title, why);
  end loop;
end $$;

create or replace function public.tsk_task_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare b record;
begin
  -- Moved out of Blocked by hand: whatever it was waiting on no longer counts. Tasks it waits for still do, until it's done.
  if new.status_id is distinct from old.status_id and public.tsk_kind(new.status_id) <> 'blocked' then
    update public.tsk_blockers set resolved_at = now() where task_id = new.id and resolved_at is null and (kind <> 'task' or new.closed_at is not null);
  end if;
  if new.closed_at is not null and old.closed_at is null then
    for b in update public.tsk_blockers set resolved_at = now() where blocker_task_id = new.id and resolved_at is null returning task_id loop
      perform public.tsk_release(b.task_id, public.tsk_ref(new) || ' is done.');
    end loop;
  end if;
  -- Reopened: tasks that were let go by it and haven't started wait for it again. (tsk_untick does the ones that were Blocked.)
  if new.closed_at is null and old.closed_at is not null then
    update public.tsk_blockers k set resolved_at = null from public.tsk_tasks d
     where k.blocker_task_id = new.id and k.resolved_at = old.closed_at and d.id = k.task_id and public.tsk_kind(d.status_id) in ('idea','ready') and d.status_at <> old.closed_at;
    -- And what this one was still waiting for when it was ticked off.
    update public.tsk_blockers k set resolved_at = null from public.tsk_tasks o
     where k.task_id = new.id and k.kind = 'task' and k.resolved_at = old.closed_at and o.id = k.blocker_task_id and o.closed_at is null;
  end if;
  if new.repeat is not null and (new.closed_at is null) <> (old.closed_at is null) then perform public.tsk_repeat_now(new); end if;
  return null;
end $$;

create or replace function public.tsk_move(p_task uuid, p_status uuid, p_before uuid default null, p_blocker jsonb default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  t public.tsk_tasks := public.tsk_get(p_task);
  b public.tsk_boards; s public.tsk_statuses; was text; mgr boolean; mine boolean; wait int; pos double precision; above double precision; m uuid;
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
    if s.kind in ('active','review','done') and was in ('idea','ready','blocked') then
      select o.number into wait from public.tsk_blockers k join public.tsk_tasks o on o.id = k.blocker_task_id where k.task_id = p_task and k.kind = 'task' and k.resolved_at is null order by k.created_at limit 1;
      if wait is not null then raise exception 'TSK-% can''t start until TSK-% is done. If that changed, take it off under Dependencies.', t.number, wait; end if;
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
      for m in select public.tsk_task_people(b.id, t.group_id) loop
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

-- ============================================================
-- 2. Linking two tasks
-- ============================================================
create or replace function public.tsk_put_blocker(t public.tsk_tasks, b jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare o public.tsk_tasks; r public.pur_requests; lbl text; k text := b->>'kind';
begin
  if k = 'task' then
    select * into o from public.tsk_tasks where number = (b->>'task')::int;
    if not found or not public.tsk_sees(o.board_id) then raise exception 'Pick the task it''s waiting on.'; end if;
    if o.closed_at is not null then raise exception 'TSK-% is already done.', o.number; end if;
    -- a waits on b waits on a would never clear. A task can't finish before its subtasks either, so those count too.
    if exists (with recursive up(id) as (select o.id union
                 select n.id from up cross join lateral (
                   select k2.blocker_task_id as id from public.tsk_blockers k2 where k2.task_id = up.id and k2.resolved_at is null and k2.blocker_task_id is not null
                   union all select c.id from public.tsk_tasks c where c.parent_id = up.id and c.closed_at is null) n)
               select 1 from up where id = t.id) then
      raise exception 'TSK-% can''t finish until TSK-% does, so it can''t be the other way around too.', o.number, t.number;
    end if;
    lbl := o.title;
  elsif k = 'purchase' then
    select * into r from public.pur_requests where id = (b->>'purchase')::uuid;
    if not found or not public.pur_can_see(r.id) then raise exception 'Pick the order it''s waiting on.'; end if;
    if r.received_at is not null or r.status not in ('submitted','approved','ordered') then raise exception 'That order isn''t on its way, or it already arrived.'; end if;
    lbl := 'P-' || lpad(r.num::text, 4, '0') || ' ' || r.title;
  else
    k := 'text';
    lbl := left(trim(coalesce(b->>'text', '')), 300);
    if lbl = '' then raise exception 'Say what it''s waiting on.'; end if;
  end if;
  if exists (select 1 from public.tsk_blockers where task_id = t.id and resolved_at is null and kind = k
              and ((k = 'task' and blocker_task_id = o.id) or (k = 'purchase' and purchase_id = r.id) or (k = 'text' and label = lbl))) then return; end if;
  insert into public.tsk_blockers (task_id, kind, blocker_task_id, purchase_id, label, created_by) values (t.id, k, o.id, r.id, lbl, auth.uid());
  perform public.tsk_log(t.id, case when k = 'task' then 'Waits for ' else 'Blocked by ' end || case when k = 'task' then public.tsk_ref(o) else lbl end);
end $$;

-- People on a task, or whoever runs it when nobody is.
create or replace function public.tsk_dep_people(t public.tsk_tasks)
returns setof uuid language sql stable security definer set search_path = public as $$
  select member_id from public.tsk_assignees where task_id = t.id
  union select public.tsk_task_people(t.board_id, t.group_id) where not exists (select 1 from public.tsk_assignees where task_id = t.id);
$$;

-- p_way 'after': p_task waits for the others. 'before': the others wait for p_task.
-- p_new makes one more task to link, as in tsk_create(): on a board you don't run it goes in as an idea for its people to accept.
create or replace function public.tsk_depend(p_task uuid, p_way text, p_others uuid[] default '{}', p_new jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.tsk_tasks := public.tsk_get(p_task); o public.tsk_tasks; w public.tsk_tasks; n public.tsk_tasks; made jsonb; ids uuid[] := coalesce(p_others, '{}'); x uuid; m uuid;
begin
  if p_way is null or p_way not in ('after','before') then raise exception 'Say which task goes first.'; end if;
  if p_new is not null then
    made := public.tsk_create(p_new);
    ids := ids || (made->>'id')::uuid;
  end if;
  if cardinality(ids) = 0 then raise exception 'Pick a task.'; end if;
  if cardinality(ids) > 30 then raise exception 'Thirty at a time is the most.'; end if;
  foreach x in array ids loop
    o := public.tsk_get(x);
    if o.id = a.id then raise exception 'A task can''t wait for itself.'; end if;
    if not public.tsk_works(a.id) and not public.tsk_works(o.id) then raise exception 'Only the people on one of the two tasks can link them.'; end if;
    if p_way = 'after' then w := a; n := o; else w := o; n := a; end if;
    if w.closed_at is not null then raise exception 'TSK-% is already done, so it can''t wait for anything.', w.number; end if;
    continue when exists (select 1 from public.tsk_blockers where task_id = w.id and blocker_task_id = n.id and resolved_at is null);
    perform public.tsk_put_blocker(w, jsonb_build_object('kind', 'task', 'task', n.number));
    perform public.tsk_log(n.id, 'TSK-' || w.number || ' waits for this');
    -- Someone else's task got linked: tell them. A task they can't see isn't named.
    if not public.tsk_works(w.id) then
      for m in select public.tsk_dep_people(w) loop
        perform public.tsk_alert(m, 'comment', w.id, 'Now waiting on another task: ' || w.title,
          public.tsk_name(auth.uid()) || ' says it can''t start until ' || case when public.tsk_sees(n.board_id, m) then 'TSK-' || n.number || ' ' || n.title else 'another task' end || ' is done.');
      end loop;
    end if;
    if not public.tsk_works(n.id) then
      for m in select public.tsk_dep_people(n) loop
        perform public.tsk_alert(m, 'comment', n.id, 'Another task is waiting for: ' || n.title,
          public.tsk_name(auth.uid()) || ' says ' || case when public.tsk_sees(w.board_id, m) then 'TSK-' || w.number || ' ' || w.title else 'another task' end || ' can''t start until this is done.');
      end loop;
    end if;
  end loop;
  return jsonb_build_object('n', made->'n', 'idea', made->'idea', 'alerts', public.tsk_waiting());
end $$;

create or replace function public.tsk_undepend(p_dep uuid)
returns int language plpgsql security definer set search_path = public as $$
declare k public.tsk_blockers; n int;
begin
  select * into k from public.tsk_blockers where id = p_dep and kind = 'task' for update;
  if not found then return public.tsk_waiting(); end if;
  if not public.tsk_works(k.task_id) and not coalesce(public.tsk_works(k.blocker_task_id), false) then raise exception 'Only the people on one of the two tasks can unlink them.'; end if;
  select number into n from public.tsk_tasks where id = k.blocker_task_id;
  delete from public.tsk_blockers where id = p_dep;
  perform public.tsk_log(k.task_id, 'No longer waits for TSK-' || coalesce(n::text, '?'));
  if k.resolved_at is null then perform public.tsk_release(k.task_id, 'It no longer waits for TSK-' || coalesce(n::text, '?') || '.'); end if;
  return public.tsk_waiting();
end $$;

create or replace function public.tsk_unblock(p_blocker uuid)
returns int language plpgsql security definer set search_path = public as $$
declare b public.tsk_blockers; t public.tsk_tasks;
begin
  select * into b from public.tsk_blockers where id = p_blocker;
  if not found then return 0; end if;
  t := public.tsk_get(b.task_id);
  if not public.tsk_on(t.id) and not (public.tsk_manages(t.board_id) or public.tsk_leads(t.group_id)) then raise exception 'Only the people on this task can do that.'; end if;
  if b.kind = 'task' then return public.tsk_undepend(p_blocker); end if;
  update public.tsk_blockers set resolved_at = now() where id = p_blocker and resolved_at is null;
  if found then perform public.tsk_release(t.id, b.label || ' is sorted.'); end if;
  return public.tsk_waiting();
end $$;

-- ============================================================
-- 3. Showing them
-- ============================================================
-- What a blocker says. The name of a task on a board the person can't see stays out of it.
create or replace function public.tsk_blocker_label(k public.tsk_blockers)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select case when public.tsk_sees(o.board_id) then o.title else 'a task you can''t see' end from public.tsk_tasks o where k.kind = 'task' and o.id = k.blocker_task_id), k.label);
$$;

-- One end of a link, for the task's page.
create or replace function public.tsk_dep_json(k public.tsk_blockers, o public.tsk_tasks)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_sees(o.board_id)
    then jsonb_build_object('id', k.id, 'n', o.number, 'title', o.title, 'board', o.board_id, 'status', o.status_id, 'start', o.start_on, 'due', o.due_on, 'done', o.closed_at is not null,
           'who', coalesce((select jsonb_agg(a.member_id order by a.is_lead desc, a.added_at) from public.tsk_assignees a where a.task_id = o.id), '[]'),
           'edits', public.tsk_works(k.task_id) or public.tsk_works(k.blocker_task_id))
    else jsonb_build_object('id', k.id, 'n', null, 'title', 'A task on a board you can''t see', 'done', o.closed_at is not null, 'who', '[]'::jsonb, 'edits', public.tsk_works(k.task_id)) end;
$$;

create or replace function public.tsk_cards(ids uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'n', t.number, 'board', t.board_id, 'status', t.status_id, 'title', t.title, 'priority', t.priority, 'size', t.size,
    'start', t.start_on, 'due', t.due_on, 'pos', t.position, 'status_at', t.status_at, 'closed_at', t.closed_at, 'created_by', t.created_by,
    'group', t.group_id, 'parent', t.parent_id, 'rank', t.rank, 'runs', (t.parent_id is not null and public.tsk_on(t.parent_id)) or public.tsk_leads(t.group_id) or public.tsk_hosts(t.event_id), 'lead', public.tsk_leads(t.group_id) or public.tsk_hosts(t.event_id), 'del', public.tsk_can_delete(t),
    'up', (select jsonb_build_object('n', p.number, 'title', p.title) from public.tsk_tasks p where p.id = t.parent_id),
    'gname', (select jsonb_build_object('name', g.name, 'color', g.color) from public.tsk_groups g where g.id = t.group_id),
    -- every subtask under it, both levels
    'subs', (select count(*) from public.tsk_tasks x left join public.tsk_tasks p on p.id = x.parent_id where t.id in (x.parent_id, p.parent_id)),
    'subs_done', (select count(*) from public.tsk_tasks x left join public.tsk_tasks p on p.id = x.parent_id where t.id in (x.parent_id, p.parent_id) and x.closed_at is not null),
    -- who else added subtasks to it, for the warning before deleting
    'subs_by', coalesce((select jsonb_agg(distinct x.created_by) from public.tsk_tasks x left join public.tsk_tasks p on p.id = x.parent_id where t.id in (x.parent_id, p.parent_id) and x.created_by <> auth.uid()), '[]'),
    -- projects it's linked to by itself, not through its group
    'projects', coalesce((select jsonb_agg(l.project_id) from public.tsk_links l where l.task_id = t.id), '[]'),
    'was', t.was ->> 'status', 'extra', t.extra, 'repeat', t.repeat,
    -- training someone should have first
    'needs', coalesce((select jsonb_agg(public.tsk_need_json(x) order by x.id) from public.tsk_needs x where x.task_id = t.id), '[]'),
    'who', coalesce((select jsonb_agg(a.member_id order by a.is_lead desc, a.added_at) from public.tsk_assignees a where a.task_id = t.id), '[]'),
    'labels', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'color', l.color) order by l.name)
                          from public.tsk_task_labels tl join public.tsk_labels l on l.id = tl.label_id where tl.task_id = t.id), '[]'),
    'done', (select count(*) from public.tsk_checklist c where c.task_id = t.id and c.done_at is not null),
    'steps', (select count(*) from public.tsk_checklist c where c.task_id = t.id),
    'comments', (select count(*) from public.tsk_comments c where c.task_id = t.id),
    'files', (select count(*) from public.tsk_attachments c where c.task_id = t.id),
    'blockers', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'label', public.tsk_blocker_label(b), 'at', b.created_at,
                            'n', (select bt.number from public.tsk_tasks bt where bt.id = b.blocker_task_id and public.tsk_sees(bt.board_id))) order by b.created_at)
                            from public.tsk_blockers b where b.task_id = t.id and b.resolved_at is null), '[]'),
    'help', case when t.help_at is not null then jsonb_build_object('at', t.help_at, 'by', t.help_by, 'note', t.help_note, 'taker', t.help_taken_by) end
  ) order by t.position, t.number), '[]')
  from public.tsk_tasks t where t.id = any (ids);
$$;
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
    'missing', public.tsk_missing(t.id),
    'parts', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'ipn', p.ipn, 'name', p.name, 'qty', x.qty, 'unit', p.unit, 'free', case when public.inv_can('open_app') then p.available end) order by p.name), '[]')
                from public.tsk_parts x join public.inv_parts p on p.id = x.part_id where x.task_id = t.id),
    'event', (select jsonb_build_object('id', e.id, 'title', e.title, 'at', e.starts_at) from public.evt_events e where e.id = t.event_id and public.evt_visible(e.id)),
    'commits', (select coalesce(jsonb_agg(jsonb_build_object('sha', sha, 'url', url, 'repo', repo, 'author', author, 'message', message, 'at', at) order by at desc), '[]') from public.tsk_commits where task_id = t.id),
    'blocks', (select coalesce(jsonb_agg(jsonb_build_object('n', x.number, 'title', x.title, 'who', (select member_id from public.tsk_assignees where task_id = x.id and is_lead limit 1)) order by x.number), '[]')
                 from public.tsk_blockers b join public.tsk_tasks x on x.id = b.task_id where b.blocker_task_id = t.id and b.resolved_at is null and public.tsk_sees(x.board_id)),
    -- tasks to finish before this one starts, and tasks that wait for this one
    'after', (select coalesce(jsonb_agg(public.tsk_dep_json(k, o) order by o.closed_at is not null, o.due_on nulls last, o.number), '[]') from public.tsk_blockers k join public.tsk_tasks o on o.id = k.blocker_task_id
               where k.task_id = t.id and (k.resolved_at is null or o.closed_at is not null)),
    'before', (select coalesce(jsonb_agg(public.tsk_dep_json(k, o) order by o.closed_at is not null, o.due_on nulls last, o.number), '[]') from public.tsk_blockers k join public.tsk_tasks o on o.id = k.task_id
                where k.blocker_task_id = t.id and (k.resolved_at is null or t.closed_at is not null) and public.tsk_sees(o.board_id)),
    'thread', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'by', author_id, 'body', body, 'at', created_at, 'edited', edited_at is not null) order by created_at), '[]') from public.tsk_comments where task_id = t.id),
    'attachments', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'path', path, 'name', name, 'mime', mime, 'size', size, 'by', added_by) order by created_at), '[]') from public.tsk_attachments where task_id = t.id),
    'activity', (select coalesce(jsonb_agg(jsonb_build_object('at', at, 'by', actor_id, 'what', what) order by at desc, id desc), '[]')
                   from (select * from public.tsk_activity where task_id = t.id order by at desc, id desc limit 60) a));
end $$;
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
                  and not exists (select 1 from public.tsk_blockers k where k.task_id = t.id and k.resolved_at is null)
                order by array_position(array['urgent','high','normal','low'], t.priority), t.due_on nulls last, t.position limit 3)) end,
    'funding', public.tsk_funding(),
    'season_done', (select count(*) from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id
                     where t.closed_at is not null and b.season = public.tsk_season() and public.tsk_mine(t.id, me)));
end $$;
create or replace function public.tsk_tv(p_board uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with recursive far as (
    select t.id from public.tsk_tasks t join public.tsk_links l on l.project_id = p_board and (l.group_id = t.group_id or l.task_id = t.id) join public.tsk_boards o on o.id = t.board_id and not o.staff_only
    union select x.id from public.tsk_tasks x join far on x.parent_id = far.id),
  mine as (select t.*, s.kind, s.sort as ssort from public.tsk_tasks t join public.tsk_statuses s on s.id = t.status_id where s.kind <> 'idea' and (t.board_id = p_board or t.id in (select id from far)))
  select jsonb_build_object('id', b.id, 'name', b.name, 'color', b.color, 'done', (select count(*) from mine where closed_at is not null), 'total', (select count(*) from mine),
    'late', (select count(*) from mine where closed_at is null and due_on < public.tsk_today()),
    'recent', (select count(*) from mine where closed_at > now() - interval '7 days'),
    'cards', (select coalesce(jsonb_agg(jsonb_build_object('n', t.number, 'title', t.title, 'status', t.status_id, 'priority', t.priority, 'due', t.due_on, 'help', t.help_at is not null,
        'part', (select title from public.tsk_tasks p where p.id = t.parent_id),
        'who', coalesce((select jsonb_agg(public.att_short_name(pr) order by a.is_lead desc, a.added_at) from public.tsk_assignees a join public.profiles pr on pr.id = a.member_id where a.task_id = t.id), '[]'),
        'waiting', (select coalesce((select case when ob.staff_only then 'another task' else o.title end from public.tsk_tasks o join public.tsk_boards ob on ob.id = o.board_id where o.id = k.blocker_task_id), k.label) from public.tsk_blockers k where k.task_id = t.id and k.resolved_at is null order by k.created_at limit 1))
        order by (t.help_at is not null) desc, t.due_on nulls last, array_position(array['urgent','high','normal','low'], t.priority), t.number), '[]')
        from mine t where t.closed_at is null))
  from public.tsk_boards b where b.id = p_board;
$$;
create or replace function public.tsk_export(p_board uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tsk_manages(p_board) and not (public.tsk_sees(p_board) and public.tsk_is_staff()) then raise exception 'Only the people who run this board can download it.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('n', t.number, 'title', t.title, 'board', b.name, 'group', g.name, 'part_of', p.number, 'status', s.name, 'priority', t.priority, 'size', t.size,
      'who', (select string_agg(public.tsk_name(a.member_id), ', ' order by a.is_lead desc, a.added_at) from public.tsk_assignees a where a.task_id = t.id),
      'labels', (select string_agg(l.name, ', ' order by l.name) from public.tsk_task_labels tl join public.tsk_labels l on l.id = tl.label_id where tl.task_id = t.id),
      'start', t.start_on, 'due', t.due_on, 'added', (t.created_at at time zone 'America/Chicago')::date, 'finished', (t.closed_at at time zone 'America/Chicago')::date,
      'waiting', (select string_agg(public.tsk_blocker_label(k), '; ') from public.tsk_blockers k where k.task_id = t.id and k.resolved_at is null), 'body', t.body, 'extra', t.extra) order by b.id <> p_board, g.sort nulls last, t.number), '[]')
    from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id join public.tsk_statuses s on s.id = t.status_id left join public.tsk_groups g on g.id = t.group_id left join public.tsk_tasks p on p.id = t.parent_id
   where t.board_id = p_board or (t.id in (select public.tsk_linked(p_board)) and exists (select 1 from public.tsk_boards where id = p_board and kind = 'project')));
end $$;
create or replace function public.tsk_delete(p_task uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); ids uuid[]; b record; x public.tsk_tasks;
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
      'tsk_needs', (select jsonb_agg(to_jsonb(r)) from public.tsk_needs r where r.task_id = any (ids)),
      'tsk_parts', (select jsonb_agg(to_jsonb(r)) from public.tsk_parts r where r.task_id = any (ids)),
      'tsk_commits', (select jsonb_agg(to_jsonb(r)) from public.tsk_commits r where r.task_id = any (ids)),
      'tsk_comments', (select jsonb_agg(to_jsonb(r)) from public.tsk_comments r where r.task_id = any (ids)),
      'tsk_attachments', (select jsonb_agg(to_jsonb(r)) from public.tsk_attachments r where r.task_id = any (ids)),
      'tsk_activity', (select jsonb_agg(to_jsonb(r)) from public.tsk_activity r where r.task_id = any (ids))),
    array(select path from public.tsk_attachments where task_id = any (ids)), auth.uid());
  for x in select * from public.tsk_tasks where id = any (ids) loop
    for b in update public.tsk_blockers set resolved_at = now() where blocker_task_id = x.id and resolved_at is null returning task_id loop
      perform public.tsk_release(b.task_id, public.tsk_ref(x) || ' was deleted.');
    end loop;
  end loop;
  delete from public.tsk_tasks where id = p_task;
  if t.parent_id is not null then perform public.tsk_log(t.parent_id, 'Deleted the subtask “' || t.title || '”'); end if;
  return '{}';  -- its files stay until it's erased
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
  for x in select k.id, k.task_id, public.tsk_ref(t) as ref from public.tsk_blockers k join public.tsk_tasks t on t.id = k.blocker_task_id join public.tsk_tasks w on w.id = k.task_id
            where k.resolved_at is null and t.board_id = any (p_boards) and w.board_id <> all (p_boards) loop
    update public.tsk_blockers set resolved_at = now() where id = x.id;
    perform public.tsk_release(x.task_id, x.ref || ' was deleted.');
  end loop;
  delete from public.tsk_boards where id = any (p_boards);
  return paths;
end $$;

-- ============================================================
-- 4. Who may call what
-- ============================================================
do $$
declare f record;
  members text[] := array['tsk_depend','tsk_undepend'];
  inside text[] := array['tsk_ref','tsk_dep_people','tsk_blocker_label','tsk_dep_json'];
begin
  for f in select p.oid::regprocedure as sig, p.proname::text as nm from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname::text = any (members || inside) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.nm = any (members) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
