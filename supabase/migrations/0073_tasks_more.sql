-- Tasks: templates and kickoff tasks, repeating tasks, the shop TV, parts and training on tasks, event checklists,
-- Grants & Sponsors steps in My tasks, burndown, export, season report, and GitHub commits.
-- Run after 0072. Safe to run twice. If 0066 to 0072 is ever run again, run this one again after it.

-- ============================================================
-- 1. Tables (no policies: the browser goes through the functions below)
-- ============================================================
alter table public.tsk_tasks add column if not exists event_id uuid references public.evt_events(id) on delete set null;
-- {"every": "day" | "week" | "month", "n": 2}. Finishing the task makes the next one, whose id goes in repeated_as.
alter table public.tsk_tasks add column if not exists repeat jsonb;
alter table public.tsk_tasks add column if not exists repeated_as uuid;
create index if not exists tsk_tasks_event on public.tsk_tasks (event_id) where event_id is not null;

create table if not exists public.tsk_templates (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('task','season')),
  board_id uuid references public.tsk_boards(id) on delete cascade,   -- null = the whole team can use it
  name text not null check (length(trim(name)) between 1 and 80),
  payload jsonb not null,   -- task: one task (tsk_pack). season: {"tasks": [task + "board" (a sub-team) + "group"]}; "due" is days after the start
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Training someone should have before doing a task. The app warns; it doesn't stop anyone.
create table if not exists public.tsk_needs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tsk_tasks(id) on delete cascade,
  module_id uuid references public.trn_modules(id) on delete cascade,
  badge_id uuid references public.trn_badges(id) on delete cascade,
  check (num_nonnulls(module_id, badge_id) = 1),
  unique (task_id, module_id),
  unique (task_id, badge_id)
);

create table if not exists public.tsk_parts (
  task_id uuid not null references public.tsk_tasks(id) on delete cascade,
  part_id uuid not null references public.inv_parts(id) on delete cascade,
  qty numeric(12,2) not null default 1 check (qty > 0),
  primary key (task_id, part_id)
);
create index if not exists tsk_parts_part on public.tsk_parts (part_id);

create table if not exists public.tsk_commits (
  task_id uuid not null references public.tsk_tasks(id) on delete cascade,
  sha text not null,
  url text not null,
  repo text not null,
  author text not null default '',
  message text not null default '',
  at timestamptz not null default now(),
  primary key (task_id, sha)
);

-- A shop TV. Paired with a 6-digit code like an Attendance kiosk; the screen then holds a token and can only read its boards.
create table if not exists public.tsk_screens (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  boards uuid[] not null default '{}',
  seconds int not null default 30 check (seconds between 10 and 600),   -- how long each board stays up
  pair_code text,
  pair_expires timestamptz,
  token_hash text,
  last_seen_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['tsk_templates','tsk_needs','tsk_parts','tsk_commits','tsk_screens'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists %I on public.%I', t || '_ping', t);
    if t <> 'tsk_screens' then
      execute format('create trigger %I after insert or update or delete on public.%I for each statement execute function public.tsk_ping()', t || '_ping', t);
    end if;
  end loop;
end $$;

-- ============================================================
-- 2. Events: whoever organizes an event runs the tasks on its checklist
-- ============================================================
create or replace function public.tsk_hosts(e uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select e is not null and public.evt_manages(e, uid);
$$;
create or replace function public.tsk_runs(t public.tsk_tasks)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tsk_manages(t.board_id) or public.tsk_leads(t.group_id) or public.tsk_hosts(t.event_id) or (t.parent_id is not null and public.tsk_on(t.parent_id));
$$;
create or replace function public.tsk_works(t uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tsk_tasks x where x.id = t and public.tsk_sees(x.board_id, uid)
                  and (x.created_by = uid or public.tsk_on(t, uid) or public.tsk_manages(x.board_id, uid) or public.tsk_leads(x.group_id, uid) or public.tsk_hosts(x.event_id, uid)));
$$;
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
    if not mgr and not public.tsk_on(up.id) and not public.tsk_runs(up) then raise exception 'Only the people on this task can add subtasks.'; end if;
    if up.closed_at is not null then raise exception 'TSK-% is finished. Reopen it to add subtasks.', up.number; end if;
    if public.tsk_depth(up.id) >= 2 then raise exception 'Subtasks can only go two levels deep.'; end if;
    mgr := true;
  elsif g is not null and not exists (select 1 from public.tsk_groups where id = g and board_id = b) then
    raise exception 'That group was removed. Reload the page.';
  end if;
  mgr := mgr or public.tsk_leads(g);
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
    for m in select public.tsk_task_people(b, g) loop
      perform public.tsk_alert(m, 'idea', t.id, 'New idea: ' || t.title, 'From ' || public.tsk_name(auth.uid()));
    end loop;
  end if;
  return jsonb_build_object('n', t.number, 'id', t.id, 'alerts', public.tsk_waiting(), 'idea', not mgr);
end $$;

-- ============================================================
-- 3. Training
-- ============================================================
create or replace function public.tsk_need_json(x public.tsk_needs)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when x.module_id is not null then (select jsonb_build_object('module', m.id, 'name', m.title, 'slug', m.slug) from public.trn_modules m where m.id = x.module_id)
              else (select jsonb_build_object('badge', b.id, 'name', b.name) from public.trn_badges b where b.id = x.badge_id) end;
$$;

-- Who doesn't have what a task needs yet: {"<member>": ["Lathe sign-off"]}. People who run the task see everyone, others only themself.
create or replace function public.tsk_missing(p_task uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t public.tsk_tasks; allp boolean;
begin
  select * into t from public.tsk_tasks where id = p_task;
  if t.id is null or not public.tsk_sees(t.board_id) or not exists (select 1 from public.tsk_needs where task_id = p_task) then return '{}'; end if;
  allp := public.tsk_runs(t);
  return (select coalesce(jsonb_object_agg(id, names), '{}') from (
    select p.id, jsonb_agg(public.tsk_need_json(x) ->> 'name' order by x.id) as names
      from public.profiles p cross join public.tsk_needs x
     where x.task_id = p_task and p.status = 'active' and p.role <> 'parent' and (allp or p.id = auth.uid())
       and case when x.module_id is not null
             then not exists (select 1 from public.trn_progress g where g.member_id = p.id and g.module_id = x.module_id and g.status = 'completed')
             else not exists (select 1 from public.trn_member_badges g where g.member_id = p.id and g.badge_id = x.badge_id and (g.expires_at is null or g.expires_at > now())) end
     group by p.id) q);
end $$;

create or replace function public.tsk_training()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_can('view') then jsonb_build_object(
    'badges', (select coalesce(jsonb_agg(jsonb_build_object('badge', id, 'name', name) order by name), '[]') from public.trn_badges),
    'modules', (select coalesce(jsonb_agg(jsonb_build_object('module', id, 'name', title) order by title), '[]') from public.trn_modules where status = 'published')) end;
$$;

create or replace function public.tsk_set_needs(p_task uuid, p_needs jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task);
begin
  if not public.tsk_runs(t) then raise exception 'Only the people who run this board can change that.'; end if;
  if jsonb_array_length(p_needs) > 10 then raise exception 'Ten is the most a task can ask for.'; end if;
  delete from public.tsk_needs where task_id = p_task;
  insert into public.tsk_needs (task_id, module_id, badge_id)
  select p_task, (e->>'module')::uuid, (e->>'badge')::uuid from jsonb_array_elements(p_needs) e on conflict do nothing;
  perform public.tsk_log(p_task, coalesce('Needs training: ' || (select string_agg(public.tsk_need_json(x) ->> 'name', ', ') from public.tsk_needs x where x.task_id = p_task), 'Took off the training it needed'));
end $$;

-- ============================================================
-- 4. Parts from Inventory
-- ============================================================
create or replace function public.tsk_find_parts(p_q text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_can('view') and public.inv_can('open_app') then (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
    select id, code, ipn, name, unit, available as free from public.inv_parts
     where archived_at is null and length(trim(p_q)) > 0
       and (position(lower(trim(p_q)) in lower(name)) > 0 or position(lower(trim(p_q)) in lower(coalesce(ipn, ''))) > 0 or position(lower(trim(p_q)) in lower(code)) > 0 or position(lower(trim(p_q)) in lower(coalesce(part_no, ''))) > 0)
     order by (lower(trim(p_q)) in (lower(ipn), lower(code))) desc nulls last, name limit 20) q) end;
$$;

create or replace function public.tsk_set_part(p_task uuid, p_part uuid, p_qty numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); nm text;
begin
  if not public.tsk_works(p_task) then raise exception 'Only the people on this task can change its parts.'; end if;
  select coalesce(ipn, code) || ' ' || name into nm from public.inv_parts where id = p_part;
  if p_qty is null then
    delete from public.tsk_parts where task_id = p_task and part_id = p_part;
    if found then perform public.tsk_log(p_task, 'Took off the part ' || nm); end if;
    return;
  end if;
  if nm is null or not public.inv_can('open_app') then raise exception 'You can''t use Inventory parts.'; end if;
  if p_qty <= 0 or p_qty > 100000 then raise exception 'How many does it need?'; end if;
  if (select count(*) from public.tsk_parts where task_id = p_task and part_id <> p_part) >= 50 then raise exception 'Fifty parts is the most a task can have.'; end if;
  insert into public.tsk_parts (task_id, part_id, qty) values (p_task, p_part, p_qty) on conflict (task_id, part_id) do update set qty = excluded.qty;
  perform public.tsk_log(p_task, 'Needs ' || p_qty::real || ' × ' || nm);
end $$;

-- For the part's page in Inventory: open tasks that use it.
create or replace function public.tsk_for_part(p_part uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('n', t.number, 'title', t.title, 'qty', x.qty, 'board', b.name, 'color', b.color, 'status', s.name, 'due', t.due_on) order by t.due_on nulls last, t.number), '[]')
    from public.tsk_parts x join public.tsk_tasks t on t.id = x.task_id join public.tsk_boards b on b.id = t.board_id join public.tsk_statuses s on s.id = t.status_id
   where x.part_id = p_part and t.closed_at is null and b.archived_at is null and public.tsk_sees(b.id);
$$;

-- ============================================================
-- 5. Copying a task: what templates and repeats are made of
-- ============================================================
-- A task as JSON, with its subtasks. Dates are days after p_base; people only come along when asked.
create or replace function public.tsk_pack(p_task uuid, p_base date, p_people boolean)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object('title', t.title, 'body', nullif(t.body, ''), 'priority', nullif(t.priority, 'normal'), 'size', t.size, 'due', t.due_on - p_base,
    'extra', nullif(t.extra, '{}'),
    'labels', (select jsonb_agg(l.name order by l.name) from public.tsk_task_labels tl join public.tsk_labels l on l.id = tl.label_id where tl.task_id = t.id),
    'steps', (select jsonb_agg(c.text order by c.sort, c.id) from public.tsk_checklist c where c.task_id = t.id),
    'needs', (select jsonb_agg(public.tsk_need_json(x) - 'name' - 'slug') from public.tsk_needs x where x.task_id = t.id),
    'parts', (select jsonb_agg(jsonb_build_object('part', x.part_id, 'qty', x.qty)) from public.tsk_parts x where x.task_id = t.id),
    'who', case when p_people then (select jsonb_agg(a.member_id order by a.is_lead desc, a.added_at) from public.tsk_assignees a where a.task_id = t.id) end,
    'subs', (select jsonb_agg(public.tsk_pack(s.id, p_base, p_people) order by s.rank, s.number) from public.tsk_tasks s where s.parent_id = t.id)))
  from public.tsk_tasks t where t.id = p_task;
$$;

-- Makes the task that JSON describes. Callers check who may.
create or replace function public.tsk_unpack(p jsonb, b uuid, g uuid, up uuid, p_base date, deep int default 0)
returns uuid language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks; m uuid; first boolean := true; s uuid := public.tsk_first('ready'); x jsonb; ex jsonb;
begin
  if coalesce(trim(p->>'title'), '') = '' then raise exception 'Every task needs a title.'; end if;
  -- Columns that only the other board had stay behind.
  select coalesce(jsonb_object_agg(key, value), '{}') into ex from jsonb_each(case when jsonb_typeof(p->'extra') = 'object' then p->'extra' else '{}' end)
   where (key = 'notes' and jsonb_typeof(value) = 'string')
      or (key = 'links' and jsonb_typeof(value) = 'array' and not exists (select 1 from jsonb_array_elements(value) l where coalesce(l->>'url', '') !~* '^https?://'))
      or key in (select id::text from public.tsk_columns where board_id = b);
  insert into public.tsk_tasks (board_id, status_id, title, body, priority, size, due_on, position, created_by, group_id, parent_id, rank, extra)
  values (b, s, left(trim(p->>'title'), 160), left(coalesce(p->>'body', ''), 8000), case when p->>'priority' in ('low','high','urgent') then p->>'priority' else 'normal' end,
          case when p->>'size' in ('S','M','L','XL') then p->>'size' end, p_base + (p->>'due')::int, public.tsk_end_pos(b, s), auth.uid(), g, up, public.tsk_end_rank(b, g, up), ex) returning * into t;
  perform public.tsk_put_labels(t.id, b, array(select jsonb_array_elements_text(coalesce(p->'labels', '[]'))), true);
  insert into public.tsk_checklist (task_id, text, sort) select t.id, left(trim(e.v), 300), (e.i * 10)::int from jsonb_array_elements_text(coalesce(p->'steps', '[]')) with ordinality e(v, i) where trim(e.v) <> '';
  insert into public.tsk_needs (task_id, module_id, badge_id) select t.id, m2.id, b2.id from jsonb_array_elements(coalesce(p->'needs', '[]')) e
    left join public.trn_modules m2 on m2.id = (e->>'module')::uuid left join public.trn_badges b2 on b2.id = (e->>'badge')::uuid where num_nonnulls(m2.id, b2.id) = 1 on conflict do nothing;
  insert into public.tsk_parts (task_id, part_id, qty) select t.id, i.id, (e->>'qty')::numeric from jsonb_array_elements(coalesce(p->'parts', '[]')) e join public.inv_parts i on i.id = (e->>'part')::uuid where i.archived_at is null on conflict do nothing;
  for m in select v::uuid from jsonb_array_elements_text(coalesce(p->'who', '[]')) v loop
    continue when not public.tsk_sees(b, m);
    insert into public.tsk_assignees (task_id, member_id, is_lead) values (t.id, m, first) on conflict do nothing;
    first := false;
    if up is null then perform public.tsk_tell_assigned(t, m); end if;
  end loop;
  if deep < 2 then
    for x in select e from jsonb_array_elements(coalesce(p->'subs', '[]')) e loop perform public.tsk_unpack(x, b, g, t.id, p_base, deep + 1); end loop;
  end if;
  return t.id;
end $$;

-- ============================================================
-- 6. Repeating tasks
-- ============================================================
create or replace function public.tsk_repeat_now(t public.tsk_tasks)
returns void language plpgsql security definer set search_path = public as $$
declare base date := coalesce(t.due_on, public.tsk_today()); nx date; k int := 0; step interval; j jsonb; c uuid;
begin
  if t.closed_at is null then
    -- Ticked by mistake: the next one goes away again, unless someone already did something with it.
    delete from public.tsk_tasks c1 where c1.id = t.repeated_as and c1.closed_at is null and public.tsk_kind(c1.status_id) = 'ready'
       and (select count(*) from public.tsk_activity a where a.task_id = c1.id) <= 1 and not exists (select 1 from public.tsk_comments x where x.task_id = c1.id)
       and not exists (select 1 from public.tsk_attachments x where x.task_id = c1.id) and not exists (select 1 from public.tsk_checklist x where x.task_id = c1.id and x.done_at is not null)
       and not exists (select 1 from public.tsk_tasks x where x.parent_id = c1.id and x.closed_at is not null);
    if found then update public.tsk_tasks set repeated_as = null where id = t.id; end if;
    return;
  end if;
  if exists (select 1 from public.tsk_tasks where id = t.repeated_as) or t.parent_id is not null
     or exists (select 1 from public.tsk_boards where id = t.board_id and archived_at is not null) then return; end if;
  step := (coalesce((t.repeat->>'n')::int, 1) || ' ' || (t.repeat->>'every'))::interval;
  -- The next date after today, counted from the first one so the 31st doesn't drift.
  loop k := k + 1; nx := (base + step * k)::date; exit when nx > public.tsk_today() or k > 2000; end loop;
  j := public.tsk_pack(t.id, base, true) || '{"due": 0}';
  c := public.tsk_unpack(j, t.board_id, t.group_id, null, nx);
  update public.tsk_tasks set repeat = t.repeat, event_id = null where id = c;
  insert into public.tsk_links (project_id, task_id, added_by) select project_id, c, added_by from public.tsk_links where task_id = t.id on conflict do nothing;
  perform public.tsk_log(c, 'Added again because TSK-' || t.number || ' was finished');
  update public.tsk_tasks set repeated_as = c where id = t.id;
end $$;
create or replace function public.tsk_task_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare b record;
begin
  -- Moved out of Blocked by hand: whatever it was waiting on no longer counts.
  if new.status_id is distinct from old.status_id and public.tsk_kind(new.status_id) <> 'blocked' then
    update public.tsk_blockers set resolved_at = now() where task_id = new.id and resolved_at is null;
  end if;
  if new.closed_at is not null and old.closed_at is null then
    for b in update public.tsk_blockers set resolved_at = now() where blocker_task_id = new.id and resolved_at is null returning task_id loop
      perform public.tsk_release(b.task_id, 'TSK-' || new.number || ' ' || new.title || ' is done.');
    end loop;
  end if;
  if new.repeat is not null and (new.closed_at is null) <> (old.closed_at is null) then perform public.tsk_repeat_now(new); end if;
  return null;
end $$;

create or replace function public.tsk_set_repeat(p_task uuid, p_repeat jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); k int := (p_repeat->>'n')::int; e text := p_repeat->>'every';
begin
  if not public.tsk_runs(t) then raise exception 'Only the people who run this board can change that.'; end if;
  if p_repeat is null then
    update public.tsk_tasks set repeat = null where id = p_task;
    perform public.tsk_log(p_task, 'Stopped it repeating');
    return;
  end if;
  if t.parent_id is not null then raise exception 'Only a main task can repeat. Its subtasks come along.'; end if;
  if e is null or e not in ('day','week','month') or k is null or k not between 1 and 52 then raise exception 'Pick how often it repeats.'; end if;
  update public.tsk_tasks set repeat = jsonb_build_object('every', e, 'n', k) where id = p_task;
  perform public.tsk_log(p_task, 'Set it to repeat every ' || case when k = 1 then e else k || ' ' || e || 's' end);
end $$;

-- ============================================================
-- 7. Templates
-- ============================================================
create or replace function public.tsk_tpl_edits(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case when b is null then public.tsk_can('boards') else public.tsk_manages(b) end;
$$;

create or replace function public.tsk_template_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_can('view') then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'board', x.board_id, 'name', x.name, 'payload', x.payload, 'edits', public.tsk_tpl_edits(x.board_id)) order by x.kind, lower(x.name)), '[]')
    from public.tsk_templates x where x.board_id is null or public.tsk_sees(x.board_id)) end;
$$;

-- With no payload it's a rename.
create or replace function public.tsk_save_template(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare x public.tsk_templates; i uuid := (nullif(p->>'id', ''))::uuid; b uuid := (nullif(p->>'board', ''))::uuid; e jsonb; k text := p->>'kind'; body jsonb := p->'payload';
begin
  if i is not null then
    select * into x from public.tsk_templates where id = i for update;
    if x.id is null then raise exception 'That template was deleted.'; end if;
    if not public.tsk_tpl_edits(x.board_id) then raise exception 'You can''t change this template.'; end if;
    k := x.kind;
  end if;
  if not public.tsk_tpl_edits(b) then raise exception 'Only people who can set up boards can save a template for the whole team.'; end if;
  if k = 'season' and b is not null then raise exception 'A season template is for the whole team.'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Give the template a name.'; end if;
  if body is null and i is null then raise exception 'There''s nothing in it yet.'; end if;
  if length(body::text) > 200000 then raise exception 'That template is too big.'; end if;
  for e in select v from jsonb_array_elements(case when k = 'season' then body->'tasks' when body is not null then jsonb_build_array(body) else '[]' end) v loop
    if coalesce(trim(e->>'title'), '') = '' then raise exception 'Every task needs a title.'; end if;
  end loop;
  if i is null then
    insert into public.tsk_templates (kind, board_id, name, payload, created_by) values (k, b, left(trim(p->>'name'), 80), body, auth.uid()) returning id into i;
  else
    update public.tsk_templates set board_id = b, name = left(trim(p->>'name'), 80), payload = coalesce(body, payload), updated_at = now() where id = i;
  end if;
  return i;
end $$;

create or replace function public.tsk_delete_template(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare x public.tsk_templates;
begin
  select * into x from public.tsk_templates where id = p_id;
  if x.id is null then return; end if;
  if not public.tsk_tpl_edits(x.board_id) then raise exception 'You can''t delete this template.'; end if;
  delete from public.tsk_templates where id = p_id;
end $$;

create or replace function public.tsk_template_from(p_task uuid, p_name text, p_team boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task);
begin
  return public.tsk_save_template(jsonb_build_object('kind', 'task', 'board', case when not p_team then t.board_id end, 'name', p_name,
    'payload', public.tsk_pack(p_task, coalesce(t.due_on, public.tsk_today()), false) - 'due'));
end $$;

create or replace function public.tsk_use_template(p_template uuid, p_board uuid, p_group uuid default null, p_title text default null, p_due date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.tsk_templates; c uuid; j jsonb;
begin
  select * into x from public.tsk_templates where id = p_template and kind = 'task' and (board_id is null or public.tsk_sees(board_id));
  if x.id is null then raise exception 'That template was deleted.'; end if;
  if not public.tsk_manages(p_board) and not public.tsk_leads(p_group) then raise exception 'Only the people who run this board can add from a template.'; end if;
  if exists (select 1 from public.tsk_boards where id = p_board and archived_at is not null) then raise exception 'That board is archived.'; end if;
  if p_group is not null and not exists (select 1 from public.tsk_groups where id = p_group and board_id = p_board) then raise exception 'That group was removed. Reload the page.'; end if;
  j := x.payload || jsonb_build_object('title', coalesce(nullif(trim(p_title), ''), x.payload->>'title'), 'due', case when p_due is not null then 0 end);
  c := public.tsk_unpack(j, p_board, p_group, null, coalesce(p_due, public.tsk_today()));
  perform public.tsk_log(c, 'Added from the template ' || x.name);
  return jsonb_build_object('id', c, 'n', (select number from public.tsk_tasks where id = c));
end $$;

-- Saves a sub-team board's main tasks into a season template: a new one, or one that already has other sub-teams in it.
create or replace function public.tsk_season_from_board(p_board uuid, p_start date, p_name text default null, p_into uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare b public.tsk_boards; items jsonb; x public.tsk_templates;
begin
  select * into b from public.tsk_boards where id = p_board;
  if b.id is null or not public.tsk_sees(b.id) then raise exception 'That board is gone.'; end if;
  if b.kind <> 'subteam' then raise exception 'Only sub-team boards can go in a season template.'; end if;
  if not public.tsk_can('boards') then raise exception 'You can''t set up boards.'; end if;
  select coalesce(jsonb_agg(public.tsk_pack(t.id, p_start, false) || jsonb_strip_nulls(jsonb_build_object('board', b.subteam, 'group', g.name)) order by g.sort nulls last, t.rank, t.number), '[]') into items
    from public.tsk_tasks t left join public.tsk_groups g on g.id = t.group_id where t.board_id = b.id and t.parent_id is null and public.tsk_kind(t.status_id) <> 'idea';
  if items = '[]' then raise exception 'There are no tasks on this board yet.'; end if;
  if p_into is not null then
    select * into x from public.tsk_templates where id = p_into and kind = 'season';
    if x.id is null then raise exception 'That template was deleted.'; end if;
    items := (select coalesce(jsonb_agg(e), '[]') from jsonb_array_elements(x.payload->'tasks') e where e->>'board' is distinct from b.subteam) || items;
  end if;
  return public.tsk_save_template(jsonb_build_object('id', p_into, 'kind', 'season', 'name', coalesce(x.name, p_name), 'payload', jsonb_build_object('tasks', items)));
end $$;

-- Puts a season template's tasks on this season's sub-team boards. p_only picks some of them by position, from 0.
-- One that's already on its board (same title) is skipped, so running it twice doesn't double everything.
create or replace function public.tsk_use_season(p_template uuid, p_start date, p_only int[] default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.tsk_templates; e record; b uuid; g uuid; c uuid; made int := 0; had int := 0; lost text[] := '{}';
begin
  if not public.tsk_can('boards') then raise exception 'You can''t set up boards.'; end if;
  if p_start is null then raise exception 'Pick the start date.'; end if;
  select * into x from public.tsk_templates where id = p_template and kind = 'season';
  if x.id is null then raise exception 'That template was deleted.'; end if;
  perform public.tsk_ensure_boards();
  for e in select v, i from jsonb_array_elements(x.payload->'tasks') with ordinality q(v, i) where p_only is null or (i - 1)::int = any (p_only) loop
    select id into b from public.tsk_boards where kind = 'subteam' and subteam = e.v->>'board' and season = public.tsk_season() and archived_at is null;
    if b is null or not public.tsk_manages(b) then
      if not coalesce(e.v->>'board', 'No sub-team') = any (lost) then lost := lost || coalesce(e.v->>'board', 'No sub-team'); end if;
      continue;
    end if;
    if exists (select 1 from public.tsk_tasks where board_id = b and parent_id is null and lower(title) = lower(left(trim(e.v->>'title'), 160))) then had := had + 1; continue; end if;
    g := null;
    if nullif(trim(e.v->>'group'), '') is not null then
      select id into g from public.tsk_groups where board_id = b and lower(name) = lower(trim(e.v->>'group')) limit 1;
      if g is null then
        insert into public.tsk_groups (board_id, name, color, sort, created_by)
        values (b, left(trim(e.v->>'group'), 60), (select color from public.tsk_boards where id = b), coalesce((select max(sort) from public.tsk_groups where board_id = b), 0) + 10, auth.uid()) returning id into g;
      end if;
    end if;
    c := public.tsk_unpack(e.v, b, g, null, p_start);
    perform public.tsk_log(c, 'Added from the season template ' || x.name);
    made := made + 1;
  end loop;
  return jsonb_build_object('made', made, 'had', had, 'lost', to_jsonb(lost));
end $$;

-- Two to start from. Only when there are none, so deleting them sticks as long as one template is left.
do $$
begin
  if not exists (select 1 from public.tsk_templates) then
    insert into public.tsk_templates (kind, name, payload) values
    ('task', 'Machine a part', '{"title": "Machine a part", "steps": ["Drawing checked", "CAM done", "Cut", "Deburr", "Inspect"]}'),
    ('season', 'Kickoff tasks', '{"tasks": [
      {"board": "Competition", "group": "Kickoff", "title": "Read the game manual and list every way to score", "due": 1, "priority": "high"},
      {"board": "Competition", "group": "Kickoff", "title": "Agree on a strategy and what the robot must do", "due": 3, "priority": "high"},
      {"board": "Mechanical", "group": "Kickoff", "title": "Sketch and compare mechanism ideas", "due": 4},
      {"board": "Mechanical", "group": "Kickoff", "title": "Build practice field pieces", "due": 7},
      {"board": "Mechanical", "group": "Kickoff", "title": "Pick a drivetrain and order what it needs", "due": 7},
      {"board": "Electrical", "group": "Kickoff", "title": "Test and label every battery", "due": 7},
      {"board": "Electrical", "group": "Kickoff", "title": "List control system parts we have and need", "due": 7},
      {"board": "Programming", "group": "Kickoff", "title": "Update laptops and libraries for the new season", "due": 3},
      {"board": "Programming", "group": "Kickoff", "title": "Start this season''s robot code project", "due": 5},
      {"board": "Business", "group": "Kickoff", "title": "Check event registration and payment dates", "due": 3},
      {"board": "Business", "group": "Kickoff", "title": "List awards to enter and their deadlines", "due": 7}]}');
  end if;
end $$;

-- ============================================================
-- 8. A checklist on a team event
-- ============================================================
-- Shown on the event's page to anyone who can see the event. Mentor-only boards stay hidden from everyone else.
create or replace function public.tsk_event(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); host boolean := public.tsk_hosts(p_event);
begin
  if not public.evt_visible(p_event) then return null; end if;
  return jsonb_build_object(
    'manages', host and public.tsk_can('view'),
    'boards', case when host then (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by (b.subteam = 'Competition') desc nulls last, b.kind desc, b.name), '[]')
                from public.tsk_boards b where b.archived_at is null and not b.staff_only and public.tsk_sees(b.id)) else '[]' end,
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'n', t.number, 'title', t.title, 'done', t.closed_at is not null, 'review', s.kind = 'review', 'due', t.due_on, 'opens', public.tsk_sees(b.id),
                'who', coalesce((select jsonb_agg(public.tsk_name(a.member_id) order by a.is_lead desc, a.added_at) from public.tsk_assignees a where a.task_id = t.id), '[]'),
                'mine', public.tsk_mine(t.id, me), 'ticks', public.tsk_sees(b.id) and (public.tsk_runs(t) or public.tsk_on(t.id)),
                'free', s.kind = 'ready' and public.tsk_sees(b.id) and public.tsk_can('self_assign') and not exists (select 1 from public.tsk_assignees a where a.task_id = t.id)) order by t.number), '[]')
                from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id join public.tsk_statuses s on s.id = t.status_id
               where t.event_id = p_event and s.kind <> 'idea' and (not b.staff_only or public.tsk_sees(b.id))));
end $$;

create or replace function public.tsk_event_add(p_event uuid, p_title text, p_board uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid; d date;
begin
  if not public.tsk_hosts(p_event) then raise exception 'Only the event''s organizers can add to its checklist.'; end if;
  if not public.tsk_sees(p_board) or exists (select 1 from public.tsk_boards where id = p_board and archived_at is not null) then raise exception 'Pick a board.'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'What needs doing?'; end if;
  select (starts_at at time zone 'America/Chicago')::date into d from public.evt_events where id = p_event;
  c := public.tsk_unpack(jsonb_build_object('title', p_title, 'due', 0), p_board, null, null, d);
  update public.tsk_tasks set event_id = p_event where id = c;
  perform public.tsk_log(c, 'Added it to the checklist for ' || (select title from public.evt_events where id = p_event));
  return jsonb_build_object('n', (select number from public.tsk_tasks where id = c));
end $$;

-- Puts a task on an event's checklist, or takes it off with null.
create or replace function public.tsk_event_link(p_task uuid, p_event uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task);
begin
  if not public.tsk_runs(t) then raise exception 'Only the people who run this board can change that.'; end if;
  if p_event is not null and not public.evt_visible(p_event) then raise exception 'That event is gone.'; end if;
  update public.tsk_tasks set event_id = p_event where id = p_task;
  perform public.tsk_log(p_task, case when p_event is null then 'Took it off the event checklist' else 'Put it on the checklist for ' || (select title from public.evt_events where id = p_event) end);
end $$;

create or replace function public.tsk_event_options()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_can('view') then (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'at', e.starts_at) order by e.starts_at), '[]')
    from public.evt_events e where e.ends_at > now() - interval '1 day' and e.status in ('draft','open','closed') and public.evt_visible(e.id)) end;
$$;

-- Ticking on the event's page: done, or sent for a check when that board wants one. Unticking puts it back.
create or replace function public.tsk_event_tick(p_task uuid, p_on boolean)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); chk boolean; s uuid;
begin
  if not p_on then perform public.tsk_untick(p_task); return public.tsk_waiting(); end if;
  chk := (select review_required from public.tsk_boards where id = t.board_id) and public.tsk_first('review') is not null and t.parent_id is null
         and (not public.tsk_runs(t) or (public.tsk_on(t.id) and not public.tsk_is_staff()));
  s := public.tsk_first(case when chk then 'review' else 'done' end);
  return public.tsk_move(p_task, s);
end $$;

-- ============================================================
-- 9. Grants & Sponsors steps in My tasks
-- ============================================================
create or replace function public.tsk_funding()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'item', i.id, 'title', i.title, 'label', k.label, 'due', k.due_on) order by k.due_on nulls last, i.title, k.sort), '[]')
    from public.funding_tasks k join public.funding_items i on i.id = k.item_id join public.funding_statuses s on s.key = i.status
   where k.assignee_id = auth.uid() and k.done_at is null and i.archived_at is null and s.grp <> 'closed' and public.funding_can_view_item(i.id);
$$;
create or replace function public.tsk_funding_done(p_id uuid, p_on boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.funding_tasks set done_at = case when p_on then now() end, done_by = case when p_on then auth.uid() end
   where id = p_id and assignee_id = auth.uid() and public.funding_can_view_item(item_id);
  if not found then raise exception 'That step isn''t yours any more.'; end if;
end $$;

-- ============================================================
-- 10. The shop TV
-- ============================================================
-- One board as a screen shows it. Callers check who may see it. A project's linked tasks count, but never ones from mentor-only boards.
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
        'waiting', (select k.label from public.tsk_blockers k where k.task_id = t.id and k.resolved_at is null order by k.created_at limit 1))
        order by (t.help_at is not null) desc, t.due_on nulls last, array_position(array['urgent','high','normal','low'], t.priority), t.number), '[]')
        from mine t where t.closed_at is null))
  from public.tsk_boards b where b.id = p_board;
$$;
create or replace function public.tsk_tv_statuses()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color, 'kind', kind) order by sort, name) from public.tsk_statuses where kind not in ('idea','done');
$$;

-- For someone signed in (/tv?b=...).
create or replace function public.tsk_tv_board(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b uuid := (select id from public.tsk_boards where slug = p_slug);
begin
  if b is null or not public.tsk_sees(b) then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'seconds', 30, 'today', public.tsk_today(), 'statuses', public.tsk_tv_statuses(), 'boards', jsonb_build_array(public.tsk_tv(b)));
end $$;

create or replace function public.tsk_screen_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_can('boards') then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'boards', to_jsonb(boards), 'seconds', seconds, 'paired', token_hash is not null, 'seen', last_seen_at) order by created_at), '[]') from public.tsk_screens) end;
$$;
create or replace function public.tsk_save_screen(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare i uuid := (nullif(p->>'id', ''))::uuid; bs uuid[];
begin
  if not public.tsk_can('boards') then raise exception 'You can''t set up boards.'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Give the screen a name.'; end if;
  bs := array(select b.id from jsonb_array_elements_text(coalesce(p->'boards', '[]')) with ordinality e(v, o) join public.tsk_boards b on b.id = e.v::uuid where not b.staff_only and public.tsk_sees(b.id) order by e.o);
  if i is null then insert into public.tsk_screens (name, boards, seconds, created_by) values (left(trim(p->>'name'), 60), bs, least(600, greatest(10, coalesce((p->>'seconds')::int, 30))), auth.uid()) returning id into i;
  else update public.tsk_screens set name = left(trim(p->>'name'), 60), boards = bs, seconds = least(600, greatest(10, coalesce((p->>'seconds')::int, seconds))) where id = i; end if;
  return i;
end $$;
-- A new code disconnects whatever screen was using the old one.
create or replace function public.tsk_screen_code(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare code text;
begin
  if not public.tsk_can('boards') then raise exception 'You can''t set up boards.'; end if;
  loop
    code := lpad((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000)::text, 6, '0');
    exit when not exists (select 1 from public.tsk_screens where pair_code = code and pair_expires > now());
  end loop;
  update public.tsk_screens set pair_code = code, pair_expires = now() + interval '15 minutes', token_hash = null where id = p_id;
  if not found then raise exception 'That screen was removed.'; end if;
  return code;
end $$;
create or replace function public.tsk_delete_screen(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tsk_can('boards') then raise exception 'You can''t set up boards.'; end if;
  delete from public.tsk_screens where id = p_id;
end $$;
-- Not signed in: the screen trades its code for a token, then reads with that.
create or replace function public.tsk_screen_pair(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.tsk_screens; tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  select * into s from public.tsk_screens where pair_code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g') and pair_expires > now() for update;
  if s.id is null then return jsonb_build_object('ok', false, 'error', 'That code is wrong or has expired. Make a new one in Tasks, under Admin → Shop TV.'); end if;
  update public.tsk_screens set token_hash = encode(extensions.digest(convert_to(tok, 'UTF8'), 'sha256'), 'hex'), pair_code = null, pair_expires = null, last_seen_at = now() where id = s.id;
  return jsonb_build_object('ok', true, 'token', tok);
end $$;
create or replace function public.tsk_screen_state(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.tsk_screens;
begin
  select * into s from public.tsk_screens where token_hash = encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex');
  if s.id is null then return jsonb_build_object('ok', false); end if;
  if s.last_seen_at is null or s.last_seen_at < now() - interval '5 minutes' then update public.tsk_screens set last_seen_at = now() where id = s.id; end if;
  return jsonb_build_object('ok', true, 'name', s.name, 'seconds', s.seconds, 'today', public.tsk_today(), 'statuses', public.tsk_tv_statuses(),
    'boards', (select coalesce(jsonb_agg(public.tsk_tv(b.id) order by array_position(s.boards, b.id)), '[]') from public.tsk_boards b where b.id = any (s.boards) and b.archived_at is null and not b.staff_only));
end $$;

-- ============================================================
-- 11. Burndown, export, season report
-- ============================================================
-- Open and finished tasks at the end of each day, from the board's first task (120 days back at most).
create or replace function public.tsk_burndown(p_board uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tsk_sees(p_board) then return null; end if;
  return (with t as (
      select (k.created_at at time zone 'America/Chicago')::date as c, (k.closed_at at time zone 'America/Chicago')::date as d from public.tsk_tasks k join public.tsk_statuses s on s.id = k.status_id
       where s.kind <> 'idea' and (k.board_id = p_board or (k.id in (select public.tsk_linked(p_board)) and exists (select 1 from public.tsk_boards where id = p_board and kind = 'project')))),
    days as (select g::date as day from generate_series(greatest((select min(c) from t), public.tsk_today() - 120), public.tsk_today(), interval '1 day') g)
    select coalesce(jsonb_agg(jsonb_build_object('d', day, 'open', (select count(*) from t where c <= day and (d is null or d > day)), 'done', (select count(*) from t where d <= day)) order by day), '[]') from days);
end $$;

-- Every task on a board as rows, for a spreadsheet.
create or replace function public.tsk_export(p_board uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tsk_manages(p_board) and not (public.tsk_sees(p_board) and public.tsk_is_staff()) then raise exception 'Only the people who run this board can download it.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('n', t.number, 'title', t.title, 'board', b.name, 'group', g.name, 'part_of', p.number, 'status', s.name, 'priority', t.priority, 'size', t.size,
      'who', (select string_agg(public.tsk_name(a.member_id), ', ' order by a.is_lead desc, a.added_at) from public.tsk_assignees a where a.task_id = t.id),
      'labels', (select string_agg(l.name, ', ' order by l.name) from public.tsk_task_labels tl join public.tsk_labels l on l.id = tl.label_id where tl.task_id = t.id),
      'start', t.start_on, 'due', t.due_on, 'added', (t.created_at at time zone 'America/Chicago')::date, 'finished', (t.closed_at at time zone 'America/Chicago')::date,
      'waiting', (select string_agg(k.label, '; ') from public.tsk_blockers k where k.task_id = t.id and k.resolved_at is null), 'body', t.body, 'extra', t.extra) order by b.id <> p_board, g.sort nulls last, t.number), '[]')
    from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id join public.tsk_statuses s on s.id = t.status_id left join public.tsk_groups g on g.id = t.group_id left join public.tsk_tasks p on p.id = t.parent_id
   where t.board_id = p_board or (t.id in (select public.tsk_linked(p_board)) and exists (select 1 from public.tsk_boards where id = p_board and kind = 'project')));
end $$;

-- Who finished what in a season. Leads only.
create or replace function public.tsk_report(p_season text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s text := coalesce(p_season, public.tsk_season());
begin
  if not public.tsk_is_lead() then raise exception 'Only Leads can see this.'; end if;
  return jsonb_build_object('season', s,
    'seasons', (select coalesce(jsonb_agg(q.season order by q.season desc), '[]') from (select season from public.tsk_boards union select public.tsk_season()) q),
    'boards', (select coalesce(jsonb_agg(jsonb_build_object('name', b.name, 'color', b.color, 'done', n.done, 'open', n.open, 'late', n.late) order by b.kind desc, b.name), '[]') from public.tsk_boards b,
       lateral (select count(*) filter (where t.closed_at is not null) as done, count(*) filter (where t.closed_at is null and k.kind <> 'idea') as open,
                       count(*) filter (where (t.closed_at at time zone 'America/Chicago')::date > t.due_on) as late from public.tsk_tasks t join public.tsk_statuses k on k.id = t.status_id where t.board_id = b.id) n where b.season = s),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', q.member_id, 'name', public.tsk_name(q.member_id), 'done', q.done, 'due', q.due, 'ontime', q.ontime, 'open', q.open, 'tasks', q.tasks) order by q.done desc, public.tsk_name(q.member_id)), '[]') from (
       select a.member_id, count(*) filter (where t.closed_at is not null) as done, count(*) filter (where t.closed_at is not null and t.due_on is not null) as due,
              count(*) filter (where (t.closed_at at time zone 'America/Chicago')::date <= t.due_on) as ontime, count(*) filter (where t.closed_at is null) as open,
              coalesce(jsonb_agg(jsonb_build_object('n', t.number, 'title', t.title, 'board', b.name, 'on', (t.closed_at at time zone 'America/Chicago')::date) order by t.closed_at) filter (where t.closed_at is not null), '[]') as tasks
         from public.tsk_assignees a join public.tsk_tasks t on t.id = a.task_id join public.tsk_boards b on b.id = t.board_id where b.season = s group by a.member_id) q));
end $$;

-- ============================================================
-- 12. GitHub: the website's webhook calls this when a commit names a task
-- ============================================================
create or replace function public.tsk_commit(p_numbers int[], p_sha text, p_url text, p_repo text, p_author text, p_message text, p_at timestamptz)
returns int language plpgsql security definer set search_path = public as $$
declare t record; made int := 0;
begin
  for t in select id from public.tsk_tasks where number = any (p_numbers) loop
    insert into public.tsk_commits (task_id, sha, url, repo, author, message, at)
    values (t.id, left(p_sha, 40), p_url, left(p_repo, 100), left(coalesce(p_author, ''), 100), left(coalesce(p_message, ''), 300), coalesce(p_at, now())) on conflict do nothing;
    if found then
      made := made + 1;
      perform public.tsk_log(t.id, 'Commit ' || left(p_sha, 7) || ' in ' || left(p_repo, 100) || coalesce(' by ' || nullif(left(p_author, 100), ''), '') || ': ' || left(split_part(coalesce(p_message, ''), E'\n', 1), 150));
    end if;
  end loop;
  return made;
end $$;

-- ============================================================
-- 13. Functions from before, with the new pieces in them
-- ============================================================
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
                 -- every task counted, a project's linked ones too; ideas count only as open
                 'sum', (select jsonb_build_object('open', count(*) filter (where t.closed_at is null), 'blocked', count(*) filter (where s.kind = 'blocked'), 'late', count(*) filter (where t.closed_at is null and t.due_on < public.tsk_today()),
                              'help', count(*) filter (where t.closed_at is null and t.help_at is not null), 'done', count(*) filter (where t.closed_at is not null), 'total', count(*) filter (where s.kind <> 'idea'))
                              from public.tsk_tasks t join public.tsk_statuses s on s.id = t.status_id where t.board_id = b.id or (b.kind = 'project' and t.id in (select public.tsk_linked(b.id)))),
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
                order by array_position(array['urgent','high','normal','low'], t.priority), t.due_on nulls last, t.position limit 3)) end,
    'funding', public.tsk_funding(),
    'season_done', (select count(*) from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id
                     where t.closed_at is not null and b.season = public.tsk_season() and public.tsk_mine(t.id, me)));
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
      'tsk_needs', (select jsonb_agg(to_jsonb(r)) from public.tsk_needs r where r.task_id = any (ids)),
      'tsk_parts', (select jsonb_agg(to_jsonb(r)) from public.tsk_parts r where r.task_id = any (ids)),
      'tsk_commits', (select jsonb_agg(to_jsonb(r)) from public.tsk_commits r where r.task_id = any (ids)),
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
    perform public.tsk_put_rows('public.' || k, d->k) from unnest(array['tsk_assignees','tsk_task_labels','tsk_checklist','tsk_blockers','tsk_comments','tsk_attachments','tsk_links','tsk_needs','tsk_parts','tsk_commits','tsk_activity']) k;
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

-- ============================================================
-- 14. Who may call what
-- ============================================================
do $$
declare f record;
  -- members call these; each one checks the person itself
  members text[] := array['tsk_missing','tsk_training','tsk_set_needs','tsk_find_parts','tsk_set_part','tsk_for_part','tsk_set_repeat','tsk_template_list','tsk_save_template','tsk_delete_template','tsk_template_from',
    'tsk_use_template','tsk_season_from_board','tsk_use_season','tsk_event','tsk_event_add','tsk_event_link','tsk_event_options','tsk_event_tick','tsk_funding_done','tsk_tv_board','tsk_screen_list','tsk_save_screen',
    'tsk_screen_code','tsk_delete_screen','tsk_burndown','tsk_export','tsk_report'];
  screens text[] := array['tsk_screen_pair','tsk_screen_state'];   -- a TV isn't signed in
  inside text[] := array['tsk_hosts','tsk_need_json','tsk_pack','tsk_unpack','tsk_repeat_now','tsk_tpl_edits','tsk_funding','tsk_tv','tsk_tv_statuses','tsk_commit'];
begin
  for f in select p.oid::regprocedure as sig, p.proname::text as nm from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname::text = any (members || screens || inside) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.nm = any (members || screens) then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.nm = any (screens) then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
