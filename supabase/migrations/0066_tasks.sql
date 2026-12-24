-- Tasks app (portal /portal/tasks). See design_Docs/Tasks App Design.md and TASKS-SETUP.md.
-- Run after 0065_meeting_times.sql. Safe to run more than once.
--
-- Same shape as Inventory: the pages are thin shells and the browser calls the functions below
-- with the signed-in Supabase client, so moving a card or ticking a box costs no Vercel CPU.
-- The tables have RLS on and no direct policies (except the permission grid and settings), so
-- every read and write goes through a function that checks who's asking.

do $$
begin
  if to_regprocedure('public.evt_role_key(public.profiles)') is null or to_regclass('public.pur_requests') is null
     or to_regprocedure('public.claim_daily_job(text,integer)') is null or to_regclass('public.file_rules') is null then
    raise exception 'Run the migrations up to 0065 first.';
  end if;
end $$;

-- ============================================================
-- 1. Permissions (same shape as Team Events: Team Captains have their own column)
-- ============================================================
create table if not exists public.tsk_perms (
  key text primary key,
  label text not null,
  description text not null,
  grp text not null check (grp in ('seeing','working','running')),
  sort int not null default 0
);

insert into public.tsk_perms (key, label, description, grp, sort) values
  ('view',               'Open app',        'See Tasks in the app list, see boards and tasks, and comment. Without it, every other Tasks permission is off', 'seeing', 10),
  ('propose',            'Propose tasks',   'Add an idea to a board for someone who runs it to accept', 'working', 20),
  ('self_assign',        'Pick up tasks',   'Take an unassigned task that''s ready to start', 'working', 30),
  ('manage_subteam',     'Run own boards',  'Add, edit, assign and close tasks on their own sub-teams'' boards', 'working', 40),
  ('manage_all',         'Run every board', 'Add, edit, assign and close tasks on every board they can see', 'running', 50),
  ('boards',             'Set up boards',   'Add, edit and archive boards, and choose who runs them', 'running', 60),
  ('statuses',           'Edit statuses',   'Add, rename, recolor, reorder and delete the statuses every board uses', 'running', 70),
  ('settings',           'Settings',        'Review defaults and reminder settings', 'running', 80),
  ('manage_permissions', 'Permissions',     'Edit this permission grid and per-person overrides', 'running', 90)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

create table if not exists public.tsk_role_defaults (
  role_key text not null check (role_key in ('student','student_leader','team_captain','mentor','mentor_business','parent','lead','lead_finance','team_admin')),
  perm text not null references public.tsk_perms(key) on delete cascade,
  primary key (role_key, perm)
);

do $$
begin
  if not exists (select 1 from public.tsk_role_defaults) then
    insert into public.tsk_role_defaults (role_key, perm)
    select r, p from (values ('student'), ('student_leader'), ('team_captain'), ('mentor'), ('mentor_business')) as rr(r)
      cross join (values ('view'), ('propose'), ('self_assign')) as pp(p);
    insert into public.tsk_role_defaults (role_key, perm) values ('student_leader', 'manage_subteam');
    insert into public.tsk_role_defaults (role_key, perm)
    select r, p from (values ('team_captain'), ('mentor'), ('mentor_business')) as rr(r)
      cross join (values ('manage_subteam'), ('manage_all'), ('boards')) as pp(p);
    insert into public.tsk_role_defaults (role_key, perm)
    select r.k, pp.key from (values ('lead'), ('lead_finance'), ('team_admin')) as r(k) cross join public.tsk_perms pp;
  end if;
end $$;

create table if not exists public.tsk_perm_overrides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  perm text not null references public.tsk_perms(key) on delete cascade,
  allow boolean not null,
  note text,
  expires_on date,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, perm)
);

create or replace function public.tsk_has(want text, p public.profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select o.allow from public.tsk_perm_overrides o
      where o.user_id = p.id and o.perm = want and (o.expires_on is null or o.expires_on >= current_date)),
    exists (select 1 from public.tsk_role_defaults d where d.role_key = public.evt_role_key(p) and d.perm = want));
$$;

create or replace function public.tsk_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else public.tsk_has('view', p) and (want = 'view' or public.tsk_has(want, p))
    end from public.profiles p where p.id = uid), false);
$$;

create or replace function public.tsk_my_perms()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(key order by sort), '{}') from public.tsk_perms where public.tsk_can(key);
$$;

-- ============================================================
-- 2. Settings, statuses, boards, tasks
-- ============================================================
create table if not exists public.tsk_settings (
  id boolean primary key default true check (id),
  review_subteam boolean not null default true,   -- new sub-team boards: finished work gets checked
  review_project boolean not null default false,  -- same, for new project boards
  late_days int not null default 3 check (late_days between 1 and 30),   -- when a late task is also raised with the people running its board
  due_hour int not null default 16 check (due_hour between 6 and 22),    -- reminders go out after this hour, Central
  updated_at timestamptz not null default now()
);
insert into public.tsk_settings (id) values (true) on conflict do nothing;

-- Statuses are the team's own list. `kind` says how the app treats one, so the names can be anything:
-- idea = waiting to be accepted, ready = can be picked up, active = being worked on,
-- blocked = waiting on something named, review = waiting for a check, done = closed.
create table if not exists public.tsk_statuses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 30),
  color text not null default '#475569' check (color ~ '^#[0-9a-fA-F]{6}$'),
  kind text not null check (kind in ('idea','ready','active','blocked','review','done')),
  sort int not null default 0
);
create unique index if not exists tsk_statuses_name on public.tsk_statuses (lower(trim(name)));
do $$
begin
  if not exists (select 1 from public.tsk_statuses) then
    insert into public.tsk_statuses (name, color, kind, sort) values
      ('Ideas', '#7c3aed', 'idea', 10), ('Ready', '#475569', 'ready', 20), ('In progress', '#1d4ed8', 'active', 30),
      ('Blocked', '#b91c1c', 'blocked', 40), ('Review', '#b45309', 'review', 50), ('Done', '#15803d', 'done', 60);
  end if;
end $$;

create table if not exists public.tsk_boards (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null check (length(trim(name)) between 1 and 60),
  kind text not null default 'project' check (kind in ('subteam','project')),
  subteam text,
  season text not null,
  color text not null default '#0891b2' check (color ~ '^#[0-9a-fA-F]{6}$'),
  review_required boolean not null default false,
  staff_only boolean not null default false,
  archived_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists tsk_boards_subteam on public.tsk_boards (subteam, season) where kind = 'subteam';

-- People who run a board besides the sub-team's own leaders.
create table if not exists public.tsk_board_members (
  board_id uuid not null references public.tsk_boards(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  primary key (board_id, member_id)
);

create table if not exists public.tsk_tasks (
  id uuid primary key default gen_random_uuid(),
  number int generated always as identity unique,
  board_id uuid not null references public.tsk_boards(id) on delete cascade,
  status_id uuid not null references public.tsk_statuses(id),
  title text not null check (length(trim(title)) between 1 and 160),
  body text not null default '' check (length(body) <= 8000),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  size text check (size in ('S','M','L','XL')),
  start_on date,
  due_on date,
  position double precision not null default 0,
  status_at timestamptz not null default now(),
  blocked_from uuid references public.tsk_statuses(id) on delete set null,
  help_at timestamptz,
  help_by uuid references public.profiles(id) on delete set null,
  help_note text,
  help_taken_by uuid references public.profiles(id) on delete set null,
  help_taken_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.profiles(id) on delete set null
);
create index if not exists tsk_tasks_board on public.tsk_tasks (board_id, status_id, position);
create index if not exists tsk_tasks_due on public.tsk_tasks (due_on) where closed_at is null;

create table if not exists public.tsk_assignees (
  task_id uuid not null references public.tsk_tasks(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  is_lead boolean not null default false,
  added_at timestamptz not null default now(),
  primary key (task_id, member_id)
);
create index if not exists tsk_assignees_member on public.tsk_assignees (member_id);

create table if not exists public.tsk_labels (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.tsk_boards(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 30),
  color text not null default '#475569' check (color ~ '^#[0-9a-fA-F]{6}$')
);
create unique index if not exists tsk_labels_name on public.tsk_labels (board_id, lower(trim(name)));
create table if not exists public.tsk_task_labels (
  task_id uuid not null references public.tsk_tasks(id) on delete cascade,
  label_id uuid not null references public.tsk_labels(id) on delete cascade,
  primary key (task_id, label_id)
);

create table if not exists public.tsk_checklist (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tsk_tasks(id) on delete cascade,
  sort int not null default 0,
  text text not null check (length(trim(text)) between 1 and 300),
  done_at timestamptz,
  done_by uuid references public.profiles(id) on delete set null
);
create index if not exists tsk_checklist_task on public.tsk_checklist (task_id, sort);

-- `label` is a copy of what it's waiting on, so the reason survives if the order or task is deleted.
create table if not exists public.tsk_blockers (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tsk_tasks(id) on delete cascade,
  kind text not null check (kind in ('task','purchase','text')),
  blocker_task_id uuid references public.tsk_tasks(id) on delete set null,
  purchase_id uuid references public.pur_requests(id) on delete set null,
  label text not null check (length(trim(label)) between 1 and 300),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists tsk_blockers_task on public.tsk_blockers (task_id) where resolved_at is null;
create index if not exists tsk_blockers_by_task on public.tsk_blockers (blocker_task_id) where resolved_at is null;
create index if not exists tsk_blockers_by_purchase on public.tsk_blockers (purchase_id) where resolved_at is null;

create table if not exists public.tsk_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tsk_tasks(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index if not exists tsk_comments_task on public.tsk_comments (task_id, created_at);

create table if not exists public.tsk_attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tsk_tasks(id) on delete cascade,
  path text not null unique,
  name text not null,
  mime text,
  size bigint,
  added_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists tsk_attachments_task on public.tsk_attachments (task_id);

create table if not exists public.tsk_activity (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tsk_tasks(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now(),
  what text not null
);
create index if not exists tsk_activity_task on public.tsk_activity (task_id, at desc);

-- Alerts waiting to go out. The website sends them right after the change; the background job sends any left over.
create table if not exists public.tsk_alerts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  task_id uuid not null references public.tsk_tasks(id) on delete cascade,
  kind text not null check (kind in ('assigned','comment','help','unblocked','due','overdue','review','idea')),
  title text not null,
  message text not null default '',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists tsk_alerts_waiting on public.tsk_alerts (id) where sent_at is null;

alter table public.notification_prefs add column if not exists tsk_email boolean not null default true;
alter table public.notification_prefs add column if not exists tsk_push boolean not null default true;
alter table public.notification_prefs add column if not exists tsk_muted text[] not null default '{idea}';

-- ============================================================
-- 3. Who sees and runs what
-- ============================================================
create or replace function public.tsk_season()
returns text language sql stable security definer set search_path = public as $$
  select y || '-' || lpad(((y + 1) % 100)::text, 2, '0')
  from (select extract(year from d)::int - case when extract(month from d)::int >= m then 0 else 1 end as y
          from (select (now() at time zone 'America/Chicago')::date as d,
                       coalesce((select season_start_month from public.funding_settings limit 1), 8) as m) a) b;
$$;

create or replace function public.tsk_today()
returns date language sql stable as $$ select (now() at time zone 'America/Chicago')::date $$;

create or replace function public.tsk_is_staff(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = uid and status = 'active' and role in ('mentor','lead'));
$$;

create or replace function public.tsk_sees(b uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select public.tsk_can('view', uid) and exists (select 1 from public.tsk_boards x where x.id = b and (not x.staff_only or public.tsk_is_staff(uid)));
$$;

create or replace function public.tsk_manages(b uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select public.tsk_sees(b, uid) and (
    public.tsk_can('manage_all', uid)
    or exists (select 1 from public.tsk_board_members m where m.board_id = b and m.member_id = uid)
    or (public.tsk_can('manage_subteam', uid) and exists (
          select 1 from public.tsk_boards x join public.profiles p on p.id = uid where x.id = b and x.subteam = any (p.subteams))));
$$;

-- The people a board's requests go to: those picked for it, and its sub-team's own leaders and mentors.
-- If there's nobody like that, everyone who can run it.
create or replace function public.tsk_board_people(b uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  with run as (
    select p.id, (exists (select 1 from public.tsk_board_members m where m.board_id = b and m.member_id = p.id)
                  or x.subteam = any (p.subteams)) as own
      from public.profiles p, public.tsk_boards x
     where x.id = b and p.status = 'active' and p.role <> 'parent' and public.tsk_manages(b, p.id))
  select id from run where coalesce(own, false) or not exists (select 1 from run where own);
$$;

create or replace function public.tsk_mine(t uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tsk_assignees where task_id = t and member_id = uid);
$$;

-- Tick the checklist, add files, ask for help: people on the task, whoever suggested it, and the board's managers.
create or replace function public.tsk_works(t uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tsk_tasks x where x.id = t and public.tsk_sees(x.board_id, uid)
                  and (x.created_by = uid or public.tsk_mine(t, uid) or public.tsk_manages(x.board_id, uid)));
$$;

create or replace function public.tsk_sees_task(t uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tsk_tasks x where x.id = t and public.tsk_sees(x.board_id, uid));
$$;

create or replace function public.tsk_name(uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select public.att_display_name(p) from public.profiles p where p.id = uid), 'Someone');
$$;

create or replace function public.tsk_kind(s uuid)
returns text language sql stable security definer set search_path = public as $$ select kind from public.tsk_statuses where id = s $$;

-- The first status of a kind, or null if the team deleted them all.
create or replace function public.tsk_first(k text)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.tsk_statuses where kind = k order by sort, name limit 1;
$$;

create or replace function public.tsk_log(t uuid, w text)
returns void language sql security definer set search_path = public as $$
  insert into public.tsk_activity (task_id, actor_id, what) values (t, auth.uid(), w);
$$;

create or replace function public.tsk_alert(uid uuid, k text, t uuid, ttl text, msg text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if uid is null or uid = auth.uid() or not public.tsk_sees_task(t, uid) then return; end if;
  if k = any (coalesce((select tsk_muted from public.notification_prefs where user_id = uid), '{idea}')) then return; end if;
  if exists (select 1 from public.tsk_alerts where user_id = uid and kind = k and task_id = t and sent_at is null and title = ttl and message = coalesce(msg, '')) then return; end if;
  insert into public.tsk_alerts (user_id, kind, task_id, title, message) values (uid, k, t, ttl, coalesce(msg, ''));
end $$;

-- ============================================================
-- 4. What happens when a task changes status
-- ============================================================
create or replace function public.tsk_task_before()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text := public.tsk_kind(new.status_id);
begin
  new.updated_at := now();
  if tg_op = 'INSERT' or new.status_id is distinct from old.status_id then
    new.status_at := now();
    if tg_op = 'UPDATE' then
      if k = 'blocked' and coalesce(public.tsk_kind(old.status_id), '') <> 'blocked' then new.blocked_from := old.status_id; end if;
      if k <> 'blocked' then new.blocked_from := null; end if;
    end if;
  end if;
  if k = 'done' then
    if new.closed_at is null then new.closed_at := now(); new.closed_by := auth.uid(); end if;
    new.help_at := null; new.help_by := null; new.help_note := null; new.help_taken_by := null; new.help_taken_at := null;
  else
    new.closed_at := null; new.closed_by := null;
  end if;
  return new;
end $$;
drop trigger if exists tsk_task_before on public.tsk_tasks;
create trigger tsk_task_before before insert or update on public.tsk_tasks for each row execute function public.tsk_task_before();

-- Nothing left in the way: go back to where the task was before it was blocked.
create or replace function public.tsk_release(t uuid, why text)
returns void language plpgsql security definer set search_path = public as $$
declare x public.tsk_tasks; back uuid; m uuid;
begin
  select * into x from public.tsk_tasks where id = t;
  if not found or x.closed_at is not null or exists (select 1 from public.tsk_blockers where task_id = t and resolved_at is null) then return; end if;
  if public.tsk_kind(x.status_id) = 'blocked' then
    back := x.blocked_from;
    if back is null or public.tsk_kind(back) in ('blocked','done') then back := coalesce(public.tsk_first('active'), public.tsk_first('ready')); end if;
    update public.tsk_tasks set status_id = back where id = t;
  end if;
  perform public.tsk_log(t, 'Unblocked: ' || why);
  for m in select member_id from public.tsk_assignees where task_id = t loop
    perform public.tsk_alert(m, 'unblocked', t, 'Unblocked: ' || x.title, why);
  end loop;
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
  return null;
end $$;
drop trigger if exists tsk_task_after on public.tsk_tasks;
create trigger tsk_task_after after update on public.tsk_tasks for each row execute function public.tsk_task_after();

-- A Purchases request arrived, or won't be coming. Never gets in the way of Purchases itself.
create or replace function public.tsk_purchase_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare b record; m uuid; here boolean; was boolean; what text;
begin
  begin
    here := new.received_at is not null or new.status = 'received' or (new.status in ('reimbursed','gifted') and not coalesce(new.check_in, false));
    was  := old.received_at is not null or old.status = 'received' or (old.status in ('reimbursed','gifted') and not coalesce(old.check_in, false));
    what := 'P-' || lpad(new.num::text, 4, '0') || ' ' || new.title;
    if here and not was then
      for b in update public.tsk_blockers set resolved_at = now() where purchase_id = new.id and resolved_at is null returning task_id loop
        perform public.tsk_release(b.task_id, what || ' arrived.');
      end loop;
    elsif new.status in ('declined','cancelled') and old.status is distinct from new.status then
      for b in select k.task_id, t.title from public.tsk_blockers k join public.tsk_tasks t on t.id = k.task_id where k.purchase_id = new.id and k.resolved_at is null loop
        perform public.tsk_log(b.task_id, what || ' was ' || new.status || ', so this is still blocked');
        for m in select member_id from public.tsk_assignees where task_id = b.task_id loop
          perform public.tsk_alert(m, 'unblocked', b.task_id, 'Still blocked: ' || b.title, what || ' was ' || new.status || '. Find another way to get it.');
        end loop;
      end loop;
    end if;
  exception when others then raise warning 'tasks: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists tsk_purchase_after on public.pur_requests;
create trigger tsk_purchase_after after update on public.pur_requests for each row
  when (old.status is distinct from new.status or old.received_at is distinct from new.received_at)
  execute function public.tsk_purchase_after();

-- Ping open boards. Carries no data; they re-read what they may see.
create or replace function public.tsk_ping()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    perform realtime.send(jsonb_build_object('at', extract(epoch from now())), 'changed', 'tasks', false);
  exception when others then null;
  end;
  return null;
end $$;
do $$
declare t text;
begin
  foreach t in array array['tsk_tasks','tsk_assignees','tsk_checklist','tsk_comments','tsk_blockers','tsk_task_labels'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_ping', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each statement execute function public.tsk_ping()', t || '_ping', t);
  end loop;
end $$;

-- ============================================================
-- 5. Reading
-- ============================================================
-- Cards for a list of tasks. Callers check who may see them.
create or replace function public.tsk_cards(ids uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'n', t.number, 'board', t.board_id, 'status', t.status_id, 'title', t.title, 'priority', t.priority, 'size', t.size,
    'start', t.start_on, 'due', t.due_on, 'pos', t.position, 'status_at', t.status_at, 'closed_at', t.closed_at, 'created_by', t.created_by,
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

-- One board per sub-team per season, made the first time someone opens Tasks that season.
-- Last season's sub-team boards archive themselves once nothing on them is open.
create or replace function public.tsk_ensure_boards()
returns void language plpgsql security definer set search_path = public as $$
declare s text := public.tsk_season(); r record;
begin
  if (select count(*) from public.tsk_boards where kind = 'subteam' and season = s) >= 5 then return; end if;
  for r in select * from (values ('Mechanical','#b45309'), ('Electrical','#7c3aed'), ('Programming','#1d4ed8'), ('Business','#15803d'), ('Competition','#be185d')) as v(n, c) loop
    insert into public.tsk_boards (slug, name, kind, subteam, season, color, review_required)
    values (lower(r.n) || '-' || s, r.n, 'subteam', r.n, s, r.c, (select review_subteam from public.tsk_settings))
    on conflict do nothing;
  end loop;
  update public.tsk_boards b set archived_at = now()
   where b.kind = 'subteam' and b.season < s and b.archived_at is null
     and not exists (select 1 from public.tsk_tasks t where t.board_id = b.id and t.closed_at is null);
end $$;

create or replace function public.tsk_counts(uid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with open as (select t.*, public.tsk_kind(t.status_id) as kind from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id
                 where t.closed_at is null and b.archived_at is null and public.tsk_sees(t.board_id, uid)),
  runs as (select b.id from public.tsk_boards b where b.archived_at is null and uid in (select public.tsk_board_people(b.id))),
  mine as (select o.* from open o where public.tsk_mine(o.id, uid))
  select jsonb_build_object(
    'open', (select count(*) from mine),
    'overdue', (select count(*) from mine where due_on < public.tsk_today()),
    'review', (select count(*) from open where kind = 'review' and board_id in (select id from runs) and not public.tsk_mine(id, uid)),
    'help', (select count(*) from open where help_at is not null and help_taken_by is null and help_by is distinct from uid and board_id in (select id from runs)),
    'blocked', (select count(*) from open where kind = 'blocked' and (board_id in (select id from runs) or public.tsk_mine(id, uid))),
    'next', (select jsonb_build_object('n', number, 'title', title, 'due', due_on) from mine where kind in ('ready','active')
              order by due_on nulls last, array_position(array['urgent','high','normal','low'], priority), number limit 1));
$$;

create or replace function public.tsk_my_counts()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_can('view') then public.tsk_counts(auth.uid()) end;
$$;

-- Everything the app's pages share.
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
                 'color', b.color, 'review', b.review_required and public.tsk_first('review') is not null, 'review_setting', b.review_required, 'staff_only', b.staff_only, 'archived', b.archived_at is not null, 'manages', public.tsk_manages(b.id),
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
declare b public.tsk_boards;
begin
  select * into b from public.tsk_boards where slug = p_slug;
  if not found or not public.tsk_sees(b.id) then return null; end if;
  return jsonb_build_object('id', b.id,
    'labels', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color) order by name), '[]') from public.tsk_labels where board_id = b.id),
    'closed', (select count(*) from public.tsk_tasks where board_id = b.id and closed_at is not null),
    'cards', public.tsk_cards(array(select id from public.tsk_tasks where board_id = b.id
               and (closed_at is null or b.archived_at is not null or closed_at > now() - interval '30 days'))));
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
                where s.kind = 'ready' and b.archived_at is null and public.tsk_sees(b.id)
                  and b.subteam = any ((select subteams from public.profiles where id = me)::text[])
                  and not exists (select 1 from public.tsk_assignees a where a.task_id = t.id)
                order by array_position(array['urgent','high','normal','low'], t.priority), t.due_on nulls last, t.position limit 3)) end,
    'season_done', (select count(*) from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id
                     where t.closed_at is not null and b.season = public.tsk_season() and public.tsk_mine(t.id, me)));
end $$;

-- Everyone waiting for help, and everything blocked.
create or replace function public.tsk_stuck()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_can('view') then public.tsk_cards(array(
    select t.id from public.tsk_tasks t join public.tsk_statuses s on s.id = t.status_id join public.tsk_boards b on b.id = t.board_id
     where t.closed_at is null and b.archived_at is null and (s.kind = 'blocked' or t.help_at is not null) and public.tsk_sees(b.id))) end;
$$;

create or replace function public.tsk_search(p_q text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_can('view') then public.tsk_cards(array(
    select t.id from public.tsk_tasks t
     where public.tsk_sees(t.board_id) and length(trim(p_q)) > 0 and (
       t.number::text = regexp_replace(lower(trim(p_q)), '^tsk-?\s*', '')
       or position(lower(trim(p_q)) in lower(t.title)) > 0 or position(lower(trim(p_q)) in lower(t.body)) > 0
       or exists (select 1 from public.tsk_task_labels tl join public.tsk_labels l on l.id = tl.label_id where tl.task_id = t.id and lower(l.name) = lower(trim(p_q))))
     order by (t.closed_at is null) desc, t.updated_at desc limit 60)) end;
$$;

create or replace function public.tsk_task(p_number int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t public.tsk_tasks;
begin
  select * into t from public.tsk_tasks where number = p_number;
  if not found or not public.tsk_sees(t.board_id) then return null; end if;
  return (public.tsk_cards(array[t.id]) -> 0) || jsonb_build_object(
    'body', t.body, 'created_at', t.created_at, 'closed_by', t.closed_by,
    'works', public.tsk_works(t.id),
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
-- 6. Changing tasks. Each returns the number of alerts waiting, so the page knows whether to send them.
-- ============================================================
create or replace function public.tsk_waiting()
returns int language sql stable security definer set search_path = public as $$ select count(*)::int from public.tsk_alerts where sent_at is null $$;

create or replace function public.tsk_get(p uuid)
returns public.tsk_tasks language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks;
begin
  select * into t from public.tsk_tasks where id = p for update;
  if not found or not public.tsk_sees(t.board_id) then raise exception 'That task is gone, or you can''t see it.'; end if;
  return t;
end $$;

create or replace function public.tsk_need_board(b uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tsk_manages(b) then raise exception 'Only the people who run this board can do that.'; end if;
end $$;

create or replace function public.tsk_end_pos(b uuid, s uuid)
returns double precision language sql stable security definer set search_path = public as $$
  select coalesce(max(position), 0) + 1024 from public.tsk_tasks where board_id = b and status_id = s;
$$;

create or replace function public.tsk_tell_assigned(t public.tsk_tasks, m uuid)
returns void language sql security definer set search_path = public as $$
  select public.tsk_alert(m, 'assigned', t.id, 'New task for you: ' || t.title,
    concat_ws(' · ', 'From ' || public.tsk_name(auth.uid()), (select name from public.tsk_boards where id = t.board_id), 'due ' || to_char(t.due_on, 'FMMon FMDD')));
$$;

create or replace function public.tsk_put_labels(t uuid, b uuid, names text[], add boolean)
returns void language plpgsql security definer set search_path = public as $$
declare n text; l uuid; pal text[] := array['#0f766e','#b45309','#7c3aed','#1d4ed8','#be185d','#15803d','#9a3412','#475569'];
begin
  foreach n in array coalesce(names, '{}') loop
    n := left(trim(n), 30);
    continue when n = '';
    select id into l from public.tsk_labels where board_id = b and lower(trim(name)) = lower(n);
    if l is null and add then
      insert into public.tsk_labels (board_id, name, color)
      values (b, n, pal[1 + (select count(*) from public.tsk_labels where board_id = b)::int % 8]) returning id into l;
    end if;
    if l is not null then insert into public.tsk_task_labels values (t, l) on conflict do nothing; end if;
  end loop;
end $$;

-- p: {board, title, body?, status?, who?: [uuid], due?, start?, priority?, size?, labels?: [name]}
create or replace function public.tsk_create(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b uuid := (p->>'board')::uuid; mgr boolean; s uuid; t public.tsk_tasks; m uuid; first boolean := true;
begin
  if not public.tsk_sees(b) then raise exception 'Pick a board.'; end if;
  if exists (select 1 from public.tsk_boards where id = b and archived_at is not null) then raise exception 'That board is archived.'; end if;
  mgr := public.tsk_manages(b);
  if mgr then
    s := coalesce((p->>'status')::uuid, public.tsk_first('ready'));
    if public.tsk_kind(s) = 'blocked' then raise exception 'Add it first, then say what it''s waiting on.'; end if;
  else
    if not public.tsk_can('propose') then raise exception 'You can''t add tasks to this board.'; end if;
    s := public.tsk_first('idea');
    if s is null then raise exception 'Your team doesn''t take ideas right now. Ask someone who runs this board to add it.'; end if;
  end if;
  if coalesce(trim(p->>'title'), '') = '' then raise exception 'Give the task a title.'; end if;
  insert into public.tsk_tasks (board_id, status_id, title, body, priority, size, start_on, due_on, position, created_by)
  values (b, s, left(trim(p->>'title'), 160), coalesce(p->>'body', ''), coalesce(p->>'priority', 'normal'), nullif(p->>'size', ''),
          (nullif(p->>'start', ''))::date, (nullif(p->>'due', ''))::date, public.tsk_end_pos(b, s), auth.uid()) returning * into t;
  perform public.tsk_log(t.id, case when mgr then 'Added the task' else 'Suggested the task' end);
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

create or replace function public.tsk_can_edit(t public.tsk_tasks)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tsk_manages(t.board_id) or (t.created_by = auth.uid() and public.tsk_kind(t.status_id) = 'idea');
$$;

-- p holds only what changed: title, body, priority, size, start, due, board, labels ([name])
create or replace function public.tsk_update(p_task uuid, p jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); nb uuid; names text[];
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
    names := array(select l.name from public.tsk_task_labels tl join public.tsk_labels l on l.id = tl.label_id where tl.task_id = p_task);
    delete from public.tsk_task_labels where task_id = p_task;
    update public.tsk_tasks set board_id = nb, position = public.tsk_end_pos(nb, status_id) where id = p_task;
    delete from public.tsk_assignees a where a.task_id = p_task and not public.tsk_sees(nb, a.member_id);
    perform public.tsk_put_labels(p_task, nb, names, true);
    perform public.tsk_log(p_task, 'Moved it to the ' || (select name from public.tsk_boards where id = nb) || ' board');
  end if;
  return public.tsk_waiting();
end $$;

-- Records what a task is waiting on. b: {kind: task|purchase|text, task?: number, purchase?: uuid, text?}
create or replace function public.tsk_put_blocker(t public.tsk_tasks, b jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare o public.tsk_tasks; r public.pur_requests; lbl text; k text := b->>'kind';
begin
  if k = 'task' then
    select * into o from public.tsk_tasks where number = (b->>'task')::int;
    if not found or not public.tsk_sees(o.board_id) then raise exception 'Pick the task it''s waiting on.'; end if;
    if o.closed_at is not null then raise exception 'TSK-% is already done.', o.number; end if;
    -- a waits on b waits on a would never clear
    if exists (with recursive up(id) as (select o.id union
                 select k2.blocker_task_id from public.tsk_blockers k2 join up on k2.task_id = up.id where k2.resolved_at is null and k2.blocker_task_id is not null)
               select 1 from up where id = t.id) then
      raise exception 'TSK-% is already waiting on this task.', o.number;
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
  perform public.tsk_log(t.id, 'Blocked by ' || case when k = 'task' then 'TSK-' || o.number || ' ' else '' end || lbl);
end $$;

-- p_before: drop it above this task (same column). p_blocker: see tsk_put_blocker, needed when moving to a Blocked status.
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
  mgr := public.tsk_manages(b.id);
  mine := public.tsk_mine(p_task);
  if not mgr and not mine then raise exception 'Only the people on this task can move it.'; end if;
  if p_status <> t.status_id then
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

-- One more reason on a task that's already blocked.
create or replace function public.tsk_block(p_task uuid, p_blocker jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); s uuid := public.tsk_first('blocked');
begin
  if public.tsk_kind(t.status_id) <> 'blocked' then
    if s is null then raise exception 'Your team has no Blocked status. A Lead can add one under Statuses.'; end if;
    return public.tsk_move(p_task, s, null, p_blocker);
  end if;
  if not public.tsk_mine(p_task) and not public.tsk_manages(t.board_id) then raise exception 'Only the people on this task can do that.'; end if;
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
  if not public.tsk_mine(t.id) and not public.tsk_manages(t.board_id) then raise exception 'Only the people on this task can do that.'; end if;
  update public.tsk_blockers set resolved_at = now() where id = p_blocker and resolved_at is null;
  if found then perform public.tsk_release(t.id, b.label || ' is sorted.'); end if;
  return public.tsk_waiting();
end $$;

create or replace function public.tsk_assign(p_task uuid, p_member uuid, p_on boolean, p_lead boolean default null)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); me uuid := auth.uid(); mgr boolean := public.tsk_manages(t.board_id); has boolean := public.tsk_mine(p_task, p_member);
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

-- "Need help": the task stays where it is; the people who run its board hear about it.
create or replace function public.tsk_help(p_task uuid, p_note text default null)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); m uuid; n text := nullif(left(trim(coalesce(p_note, '')), 500), '');
begin
  if not public.tsk_works(p_task) then raise exception 'Only the people on this task can ask for help with it.'; end if;
  if t.closed_at is not null then raise exception 'This task is done.'; end if;
  update public.tsk_tasks set help_at = coalesce(help_at, now()), help_by = coalesce(help_by, auth.uid()), help_note = coalesce(n, help_note) where id = p_task;
  if t.help_at is null then
    perform public.tsk_log(p_task, 'Asked for help' || coalesce(': ' || n, ''));
    for m in select public.tsk_board_people(t.board_id) loop
      perform public.tsk_alert(m, 'help', p_task, public.tsk_name(auth.uid()) || ' needs help: ' || t.title, coalesce(n, ''));
    end loop;
  end if;
  return public.tsk_waiting();
end $$;

create or replace function public.tsk_help_take(p_task uuid)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task);
begin
  if not public.tsk_manages(t.board_id) and not public.tsk_is_staff() then raise exception 'Mentors and the people who run this board answer help requests.'; end if;
  if t.help_at is null then raise exception 'They don''t need help any more.'; end if;
  if t.help_taken_by is not null and t.help_taken_by <> auth.uid() then raise exception '% is already on it.', public.tsk_name(t.help_taken_by); end if;
  update public.tsk_tasks set help_taken_by = auth.uid(), help_taken_at = now() where id = p_task;
  perform public.tsk_log(p_task, 'Is helping');
  perform public.tsk_alert(t.help_by, 'help', p_task, public.tsk_name(auth.uid()) || ' is on the way', 'About ' || t.title);
  return public.tsk_waiting();
end $$;

create or replace function public.tsk_help_done(p_task uuid)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task);
begin
  if not public.tsk_works(p_task) and not public.tsk_is_staff() and t.help_taken_by is distinct from auth.uid() then raise exception 'Only the people on this task can do that.'; end if;
  if t.help_at is null then return public.tsk_waiting(); end if;
  update public.tsk_tasks set help_at = null, help_by = null, help_note = null, help_taken_by = null, help_taken_at = null where id = p_task;
  perform public.tsk_log(p_task, 'Got the help it needed');
  return public.tsk_waiting();
end $$;

-- Checklist. p_text null and p_done null deletes the step.
create or replace function public.tsk_step_add(p_task uuid, p_text text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); i uuid;
begin
  if not public.tsk_works(p_task) then raise exception 'Only the people on this task can change its checklist.'; end if;
  if coalesce(trim(p_text), '') = '' then raise exception 'Type the step first.'; end if;
  if (select count(*) from public.tsk_checklist where task_id = p_task) >= 60 then raise exception 'That''s a lot of steps. Split it into two tasks.'; end if;
  insert into public.tsk_checklist (task_id, text, sort)
  values (t.id, left(trim(p_text), 300), (select coalesce(max(sort), 0) + 10 from public.tsk_checklist where task_id = p_task)) returning id into i;
  return i;
end $$;

create or replace function public.tsk_step(p_step uuid, p_done boolean default null, p_text text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.tsk_checklist;
begin
  select * into c from public.tsk_checklist where id = p_step;
  if not found then return; end if;
  if not public.tsk_works(c.task_id) then raise exception 'Only the people on this task can change its checklist.'; end if;
  if p_done is null and p_text is null then delete from public.tsk_checklist where id = p_step; return; end if;
  update public.tsk_checklist set text = coalesce(nullif(left(trim(p_text), 300), ''), text),
    done_at = case when p_done is null then done_at when p_done then coalesce(done_at, now()) end,
    done_by = case when p_done is null then done_by when p_done then coalesce(done_by, auth.uid()) end where id = p_step;
end $$;

create or replace function public.tsk_comment(p_task uuid, p_body text, p_mentions uuid[] default '{}')
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); m uuid; msg text := left(trim(coalesce(p_body, '')), 4000);
begin
  if msg = '' then raise exception 'Write something first.'; end if;
  insert into public.tsk_comments (task_id, author_id, body) values (p_task, auth.uid(), msg);
  for m in select member_id from public.tsk_assignees where task_id = p_task
           union select t.created_by where public.tsk_kind(t.status_id) = 'idea'
           union select unnest(p_mentions[1:20]) loop
    perform public.tsk_alert(m, 'comment', p_task, public.tsk_name(auth.uid()) || case when m = any (p_mentions) then ' mentioned you: ' else ' commented: ' end || t.title, left(msg, 300));
  end loop;
  return public.tsk_waiting();
end $$;

-- p_body null deletes it.
create or replace function public.tsk_comment_edit(p_comment uuid, p_body text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.tsk_comments; t public.tsk_tasks;
begin
  select * into c from public.tsk_comments where id = p_comment;
  if not found then return; end if;
  t := public.tsk_get(c.task_id);
  if p_body is null then
    if c.author_id is distinct from auth.uid() and not public.tsk_manages(t.board_id) then raise exception 'You can only delete your own comments.'; end if;
    delete from public.tsk_comments where id = p_comment;
  else
    if c.author_id is distinct from auth.uid() then raise exception 'You can only edit your own comments.'; end if;
    if trim(p_body) = '' then raise exception 'Write something first.'; end if;
    update public.tsk_comments set body = left(trim(p_body), 4000), edited_at = now() where id = p_comment;
  end if;
end $$;

create or replace function public.tsk_attach(p_task uuid, p_path text, p_name text, p_mime text, p_size bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.tsk_get(p_task);
  if not public.tsk_works(p_task) then raise exception 'Only the people on this task can add files.'; end if;
  if public.funding_path_id(p_path, 'tasks') is distinct from p_task then raise exception 'That file isn''t for this task.'; end if;
  if (select count(*) from public.tsk_attachments where task_id = p_task) >= 30 then raise exception 'A task can hold 30 files.'; end if;
  insert into public.tsk_attachments (task_id, path, name, mime, size, added_by) values (p_task, p_path, left(p_name, 200), p_mime, p_size, auth.uid());
  perform public.tsk_log(p_task, 'Added ' || left(p_name, 200));
end $$;

create or replace function public.tsk_detach(p_file uuid)
returns text language plpgsql security definer set search_path = public as $$
declare a public.tsk_attachments; t public.tsk_tasks;
begin
  select * into a from public.tsk_attachments where id = p_file;
  if not found then return null; end if;
  t := public.tsk_get(a.task_id);
  if a.added_by is distinct from auth.uid() and not public.tsk_manages(t.board_id) then raise exception 'You can only remove files you added.'; end if;
  delete from public.tsk_attachments where id = p_file;
  perform public.tsk_log(t.id, 'Removed ' || a.name);
  return a.path;
end $$;

-- Returns the paths of the files that were on it, for the website to delete.
create or replace function public.tsk_delete(p_task uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); paths text[]; b record;
begin
  if not public.tsk_can_edit(t) then raise exception 'Only the people who run this board can delete tasks.'; end if;
  paths := array(select path from public.tsk_attachments where task_id = p_task);
  for b in update public.tsk_blockers set resolved_at = now() where blocker_task_id = p_task and resolved_at is null returning task_id loop
    perform public.tsk_release(b.task_id, 'TSK-' || t.number || ' ' || t.title || ' was deleted.');
  end loop;
  delete from public.tsk_tasks where id = p_task;
  return paths;
end $$;

-- ============================================================
-- 7. Purchases, Calendar and other apps
-- ============================================================
-- Orders a task can wait on: the ones this person can see in Purchases that haven't arrived.
create or replace function public.tsk_orders()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'ref', 'P-' || lpad(r.num::text, 4, '0'), 'title', r.title, 'status', r.status) order by r.num desc), '[]')
    from public.pur_requests r
   where public.tsk_can('view') and r.status in ('submitted','approved','ordered') and r.received_at is null and public.pur_can_see(r.id);
$$;

create or replace function public.tsk_waiting_on(p_purchase uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('n', t.number, 'title', t.title, 'board', b.name) order by t.number), '[]')
    from public.tsk_blockers k join public.tsk_tasks t on t.id = k.task_id join public.tsk_boards b on b.id = t.board_id
   where k.purchase_id = p_purchase and k.resolved_at is null and public.tsk_sees(b.id);
$$;

create or replace function public.tsk_due_for(uid uuid, p_from date, p_to date)
returns table (id uuid, number int, title text, due_on date, board text, updated_at timestamptz) language sql stable security definer set search_path = public as $$
  select t.id, t.number, t.title, t.due_on, b.name, t.updated_at
    from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id
   where t.closed_at is null and b.archived_at is null and t.due_on >= p_from and t.due_on < p_to
     and public.tsk_mine(t.id, uid) and public.tsk_sees(b.id, uid) order by t.due_on, t.number;
$$;

create or replace function public.tsk_due(p_from date, p_to date)
returns table (id uuid, number int, title text, due_on date, board text, updated_at timestamptz) language sql stable security definer set search_path = public as $$
  select * from public.tsk_due_for(auth.uid(), p_from, p_to);
$$;

-- What to work on today, for the Attendance check-in screens: due by today, or already started.
create or replace function public.tsk_today_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('n', q.number, 'title', q.title, 'due', q.due_on, 'status', q.name, 'color', q.color) order by q.due_on nulls last, q.number), '[]')
    from (select t.number, t.title, t.due_on, s.name, s.color from public.tsk_tasks t join public.tsk_statuses s on s.id = t.status_id join public.tsk_boards b on b.id = t.board_id
           where t.closed_at is null and b.archived_at is null and s.kind in ('ready','active') and public.tsk_mine(t.id, auth.uid()) and public.tsk_sees(b.id)
           order by (t.due_on <= public.tsk_today()) desc nulls last, (s.kind = 'active') desc, t.due_on nulls last limit 5) q;
$$;

-- ============================================================
-- 8. Alerts
-- ============================================================
-- Due and late reminders, once a day. Late ones repeat after 1 day, 3 days, then every week, so nobody gets one every day.
create or replace function public.tsk_daily()
returns void language plpgsql security definer set search_path = public as $$
declare r record; m uuid; late int; cfg public.tsk_settings;
begin
  select * into cfg from public.tsk_settings;
  for r in select t.* from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id
            where t.closed_at is null and b.archived_at is null and t.due_on <= public.tsk_today() + 1 and public.tsk_kind(t.status_id) <> 'review' loop
    late := public.tsk_today() - r.due_on;
    if late = -1 then
      for m in select member_id from public.tsk_assignees where task_id = r.id loop
        perform public.tsk_alert(m, 'due', r.id, 'Due tomorrow: ' || r.title, '');
      end loop;
    elsif late in (1, 3) or (late > 0 and late % 7 = 0) then
      for m in select member_id from public.tsk_assignees where task_id = r.id loop
        perform public.tsk_alert(m, 'overdue', r.id, 'Overdue: ' || r.title, 'It was due ' || to_char(r.due_on, 'FMMon FMDD') || '.');
      end loop;
    end if;
    if late = cfg.late_days or (late > cfg.late_days and late % 7 = 0) then
      for m in select public.tsk_board_people(r.board_id) loop
        if not public.tsk_mine(r.id, m) then
          perform public.tsk_alert(m, 'overdue', r.id, late || ' days late: ' || r.title,
            coalesce('With ' || (select string_agg(public.tsk_name(a.member_id), ', ') from public.tsk_assignees a where a.task_id = r.id), 'Nobody is on it'));
        end if;
      end loop;
    end if;
  end loop;
end $$;

-- Takes what's waiting and marks it sent, so two runs can't send the same alert twice.
create or replace function public.tsk_alert_batch()
returns jsonb language sql security definer set search_path = public as $$
  with took as (
    update public.tsk_alerts a set sent_at = now() from (select id from public.tsk_alerts where sent_at is null order by id limit 300 for update skip locked) w
     where a.id = w.id returning a.*),
  old as (delete from public.tsk_alerts where sent_at < now() - interval '30 days')
  select coalesce(jsonb_agg(jsonb_build_object('to', k.user_id, 'kind', k.kind, 'title', k.title, 'message', k.message, 'n', t.number) order by k.id), '[]')
    from took k join public.tsk_tasks t on t.id = k.task_id;
$$;

-- ============================================================
-- 9. Boards, statuses, labels, settings
-- ============================================================
-- p: {id?, name, subteam?, color, review, staff_only, managers: [uuid]}
create or replace function public.tsk_save_board(p jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare b public.tsk_boards; i uuid := (nullif(p->>'id', ''))::uuid; sl text; base text; n int := 1;
begin
  if not public.tsk_can('boards') then raise exception 'You can''t set up boards.'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Give the board a name.'; end if;
  if coalesce((p->>'staff_only')::boolean, false) and not public.tsk_is_staff() then raise exception 'Only a mentor or Lead can make a board private to mentors and Leads.'; end if;
  if i is null then
    base := trim(both '-' from left(regexp_replace(lower(trim(p->>'name')), '[^a-z0-9]+', '-', 'g'), 40));
    if base = '' then base := 'board'; end if;
    sl := base;
    while exists (select 1 from public.tsk_boards where slug = sl) loop n := n + 1; sl := base || '-' || n; end loop;
    insert into public.tsk_boards (slug, name, kind, subteam, season, color, review_required, staff_only, created_by)
    values (sl, left(trim(p->>'name'), 60), 'project', nullif(p->>'subteam', ''), public.tsk_season(), coalesce(p->>'color', '#0891b2'),
            coalesce((p->>'review')::boolean, (select review_project from public.tsk_settings)), coalesce((p->>'staff_only')::boolean, false), auth.uid()) returning * into b;
  else
    select * into b from public.tsk_boards where id = i;
    if not found or not public.tsk_sees(i) then raise exception 'That board is gone.'; end if;
    update public.tsk_boards set name = left(trim(p->>'name'), 60), color = coalesce(p->>'color', color),
      subteam = case when kind = 'project' then nullif(p->>'subteam', '') else subteam end,
      review_required = coalesce((p->>'review')::boolean, review_required), staff_only = coalesce((p->>'staff_only')::boolean, staff_only) where id = i;
    sl := b.slug;
  end if;
  if p ? 'managers' then
    delete from public.tsk_board_members where board_id = b.id;
    insert into public.tsk_board_members (board_id, member_id)
    select b.id, pr.id from public.profiles pr where pr.id::text in (select jsonb_array_elements_text(p->'managers')) and pr.status = 'active' and pr.role <> 'parent';
  end if;
  return sl;
end $$;

create or replace function public.tsk_archive_board(p_board uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tsk_can('boards') or not public.tsk_sees(p_board) then raise exception 'You can''t set up boards.'; end if;
  update public.tsk_boards set archived_at = case when p_on then now() end where id = p_board;
end $$;

create or replace function public.tsk_need_status_kinds()
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.tsk_first('ready') is null then raise exception 'Keep at least one status that means “ready to start”.'; end if;
  if public.tsk_first('done') is null then raise exception 'Keep at least one status that means “finished”.'; end if;
end $$;

-- p: {id?, name, color, kind}
create or replace function public.tsk_save_status(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare i uuid := (nullif(p->>'id', ''))::uuid; was text; nm text := left(trim(coalesce(p->>'name', '')), 30);
begin
  if not public.tsk_can('statuses') then raise exception 'You can''t change the statuses.'; end if;
  if nm = '' then raise exception 'Give the status a name.'; end if;
  if exists (select 1 from public.tsk_statuses where lower(trim(name)) = lower(nm) and id is distinct from i) then raise exception 'There''s already a status called %.', nm; end if;
  perform pg_advisory_xact_lock(918166);
  if i is null then
    if (select count(*) from public.tsk_statuses) >= 12 then raise exception 'Twelve statuses is the most a board can show.'; end if;
    -- New ones go in front of the finished ones.
    update public.tsk_statuses set sort = sort + 10 where kind = 'done';
    insert into public.tsk_statuses (name, color, kind, sort)
    values (nm, coalesce(p->>'color', '#475569'), p->>'kind', case when p->>'kind' = 'done' then (select coalesce(max(sort), 0) + 10 from public.tsk_statuses)
            else coalesce((select min(sort) - 5 from public.tsk_statuses where kind = 'done'), 10) end) returning id into i;
  else
    select kind into was from public.tsk_statuses where id = i for update;
    if was is null then raise exception 'That status was removed. Reload the page.'; end if;
    update public.tsk_statuses set name = nm, color = coalesce(p->>'color', color), kind = coalesce(p->>'kind', kind) where id = i;
    perform public.tsk_need_status_kinds();
    if was <> coalesce(p->>'kind', was) then
      if p->>'kind' = 'blocked' and exists (select 1 from public.tsk_tasks where status_id = i) then
        raise exception 'Move its tasks out first: a blocked task has to say what it''s waiting on.';
      end if;
      if was = 'blocked' then
        update public.tsk_blockers set resolved_at = now() where resolved_at is null and task_id in (select id from public.tsk_tasks where status_id = i);
      end if;
      update public.tsk_tasks set updated_at = now() where status_id = i;  -- opens or closes them to match (tsk_task_before)
    end if;
  end if;
  return i;
end $$;

create or replace function public.tsk_order_statuses(p_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tsk_can('statuses') then raise exception 'You can''t change the statuses.'; end if;
  update public.tsk_statuses s set sort = o.n * 10 from unnest(p_ids) with ordinality as o(id, n) where s.id = o.id;
end $$;

-- Tasks in it move to p_to first. Returns how many moved.
create or replace function public.tsk_delete_status(p_id uuid, p_to uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int; nm text;
begin
  if not public.tsk_can('statuses') then raise exception 'You can''t change the statuses.'; end if;
  perform pg_advisory_xact_lock(918166);
  select name into nm from public.tsk_statuses where id = p_id for update;
  if nm is null then return 0; end if;
  select count(*) into n from public.tsk_tasks where status_id = p_id;
  if n > 0 then
    if p_to is null or p_to = p_id or public.tsk_kind(p_to) is null then raise exception 'Pick where its % go.', case when n = 1 then 'task should' else n || ' tasks should' end; end if;
    if public.tsk_kind(p_to) = 'blocked' and public.tsk_kind(p_id) <> 'blocked' then raise exception 'They can''t all go to a blocked status: each one has to say what it''s waiting on.'; end if;
    insert into public.tsk_activity (task_id, actor_id, what)
    select id, auth.uid(), 'Moved it to ' || (select name from public.tsk_statuses where id = p_to) || ' when the ' || nm || ' status was deleted' from public.tsk_tasks where status_id = p_id;
    update public.tsk_tasks t set status_id = p_to, position = x.base + x.rn * 1024
      from (select s.id, row_number() over (partition by s.board_id order by s.position) rn, public.tsk_end_pos(s.board_id, p_to) base from public.tsk_tasks s where s.status_id = p_id) x
     where t.id = x.id;
  end if;
  delete from public.tsk_statuses where id = p_id;
  perform public.tsk_need_status_kinds();
  return n;
end $$;

create or replace function public.tsk_status_use()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_can('statuses') then coalesce(jsonb_object_agg(status_id, n), '{}') end from (select status_id, count(*) n from public.tsk_tasks group by 1) q;
$$;

-- p_name null deletes the label.
create or replace function public.tsk_save_label(p_label uuid, p_name text default null, p_color text default null)
returns void language plpgsql security definer set search_path = public as $$
declare l public.tsk_labels;
begin
  select * into l from public.tsk_labels where id = p_label;
  if not found then return; end if;
  perform public.tsk_need_board(l.board_id);
  if p_name is null then delete from public.tsk_labels where id = p_label; return; end if;
  if trim(p_name) = '' then raise exception 'Give the label a name.'; end if;
  if exists (select 1 from public.tsk_labels where board_id = l.board_id and id <> l.id and lower(trim(name)) = lower(trim(p_name))) then raise exception 'That label already exists.'; end if;
  update public.tsk_labels set name = left(trim(p_name), 30), color = coalesce(p_color, color) where id = p_label;
end $$;

create or replace function public.tsk_save_settings(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tsk_can('settings') then raise exception 'You can''t change the settings.'; end if;
  update public.tsk_settings set review_subteam = coalesce((p->>'review_subteam')::boolean, review_subteam), review_project = coalesce((p->>'review_project')::boolean, review_project),
    late_days = least(30, greatest(1, coalesce((p->>'late_days')::int, late_days))), due_hour = least(22, greatest(6, coalesce((p->>'due_hour')::int, due_hour))), updated_at = now();
end $$;

-- ============================================================
-- 10. RLS and who may call what
-- ============================================================
do $$
declare t text;
begin
  foreach t in array array['tsk_perms','tsk_role_defaults','tsk_perm_overrides','tsk_settings','tsk_statuses','tsk_boards','tsk_board_members','tsk_tasks','tsk_assignees',
    'tsk_labels','tsk_task_labels','tsk_checklist','tsk_blockers','tsk_comments','tsk_attachments','tsk_activity','tsk_alerts'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
drop policy if exists "read perms" on public.tsk_perms;
create policy "read perms" on public.tsk_perms for select using (public.is_active_member());
drop policy if exists "read role defaults" on public.tsk_role_defaults;
create policy "read role defaults" on public.tsk_role_defaults for select using (public.is_active_member());
drop policy if exists "edit role defaults" on public.tsk_role_defaults;
create policy "edit role defaults" on public.tsk_role_defaults for all
  using (public.tsk_can('manage_permissions') and role_key <> 'team_admin') with check (public.tsk_can('manage_permissions') and role_key <> 'team_admin');
drop policy if exists "read overrides" on public.tsk_perm_overrides;
create policy "read overrides" on public.tsk_perm_overrides for select using (user_id = auth.uid() or public.tsk_can('manage_permissions'));
drop policy if exists "edit overrides" on public.tsk_perm_overrides;
create policy "edit overrides" on public.tsk_perm_overrides for all
  using (public.tsk_can('manage_permissions')) with check (public.tsk_can('manage_permissions'));

-- Everything is closed to the browser, then the functions the pages use are opened to signed-in members.
do $$
declare f record;
  open_fns text[] := array['tsk_can','tsk_my_perms','tsk_my_counts','tsk_boot','tsk_board','tsk_my_tasks','tsk_stuck','tsk_search','tsk_task','tsk_create','tsk_update','tsk_move',
    'tsk_block','tsk_unblock','tsk_assign','tsk_help','tsk_help_take','tsk_help_done','tsk_step_add','tsk_step','tsk_comment','tsk_comment_edit','tsk_attach','tsk_detach','tsk_delete',
    'tsk_orders','tsk_waiting_on','tsk_due','tsk_today_list','tsk_save_board','tsk_archive_board','tsk_save_status','tsk_order_statuses','tsk_delete_status','tsk_status_use',
    'tsk_save_label','tsk_save_settings','tsk_works','tsk_sees_task'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'tsk\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (open_fns) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

-- ============================================================
-- 11. Files (private bucket 'tasks': tasks/{task_id}/{uuid}.ext)
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('tasks', 'tasks', false, 26214400, null)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "tasks read" on storage.objects;
create policy "tasks read" on storage.objects for select to authenticated using (bucket_id = 'tasks' and public.tsk_sees_task(public.funding_path_id(name, 'tasks')));
drop policy if exists "tasks upload" on storage.objects;
create policy "tasks upload" on storage.objects for insert to authenticated with check (bucket_id = 'tasks' and public.tsk_works(public.funding_path_id(name, 'tasks')));

insert into public.file_rules (bucket, max_bytes, mime_types) values ('tasks', 26214400, '{}')
on conflict (bucket) do update set max_bytes = excluded.max_bytes, mime_types = excluded.mime_types;

-- 0044's file_can(), plus the 'tasks' bucket. The website deletes task files itself after tsk_delete / tsk_detach.
create or replace function public.file_can(p_bucket text, p_name text, p_op text)
returns boolean language sql stable security invoker set search_path = public as $$
  select coalesce(p_op in ('select', 'insert', 'delete') and case p_bucket
    when 'avatars' then public.can_edit_profile(public.avatar_owner(p_name))

    when 'funding' then case p_op
      when 'select' then public.funding_can_view_item(public.funding_path_id(p_name, 'items'))
        or (public.funding_path_id(p_name, 'funders') is not null and public.funding_can('view'))
      when 'insert' then public.funding_can_edit_item(public.funding_path_id(p_name, 'items'))
        or (public.funding_path_id(p_name, 'funders') is not null and public.funding_can('manage_funders'))
      else public.funding_can('delete') end

    when 'finance' then case p_op
      when 'select' then public.fin_can_see_expense(public.funding_path_id(p_name, 'receipts'))
      else public.fin_can_attach_expense(public.funding_path_id(p_name, 'receipts')) end

    when 'purchases' then case p_op
      when 'select' then public.pur_can_see(public.funding_path_id(p_name, 'requests'))
        or (public.funding_path_id(p_name, 'orders') is not null and (public.pur_can('order') or public.pur_can('view_all')))
        or (public.funding_path_id(p_name, 'vendors') is not null and (public.pur_can('order') or public.pur_can('manage_vendors')))
      else public.pur_can_attach(public.funding_path_id(p_name, 'requests'))
        or (public.funding_path_id(p_name, 'orders') is not null and public.pur_can('order'))
        or (public.funding_path_id(p_name, 'vendors') is not null and public.pur_can('manage_vendors')) end

    when 'training' then case p_op
      when 'select' then (split_part(p_name, '/', 1) <> 'evidence' and public.is_active_member())
        or public.trn_evidence_ok(p_name, false)
      when 'insert' then public.trn_can_edit(public.funding_path_id(p_name, 'modules'))
        or public.trn_evidence_ok(p_name, true)
      else public.trn_can_edit(public.funding_path_id(p_name, 'modules')) end

    when 'attendance' then (storage.foldername(p_name))[1] = auth.uid()::text

    when 'inventory' then case p_op
      when 'select' then public.inv_can('open_app')
      when 'insert' then public.inv_can('edit_parts') or public.inv_can('request_edits') or public.inv_can('add_parts')
      else public.inv_can('edit_parts') end

    when 'tasks' then case p_op
      when 'select' then public.tsk_sees_task(public.funding_path_id(p_name, 'tasks'))
      when 'insert' then public.tsk_works(public.funding_path_id(p_name, 'tasks'))
      else false end

    else false end, false);
$$;

notify pgrst, 'reload schema';
