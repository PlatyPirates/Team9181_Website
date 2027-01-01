-- Checklists (2027-01-01). Run after 0122 (and 0123, if you have it). Safe to re-run.
--
-- Reusable lists for packing, robot inspection and closing the shop. A template is written once; starting it makes
-- a list for one event or meeting. Every item gets a tick for each round (Pack, Load trailer, Bring home).
--
-- Anyone who can see a list can check off anything on it. Whoever runs the list can limit that to the people on
-- each item, for the whole list or for one item.
--
-- The browser calls the chk_* functions directly. They decide who sees and changes what; the tables themselves are closed.

-- ============================================================
-- 1. Permissions (the same shape as Tasks, 0066)
-- ============================================================
create table if not exists public.chk_perms (
  key text primary key,
  label text not null,
  description text not null,
  grp text not null check (grp in ('seeing','working','running')),
  sort int not null default 0
);
insert into public.chk_perms (key, label, description, grp, sort) values
  ('view',               'Open app',          'See Checklists in the app list and the lists that are open to them. Without it, every other Checklists permission is off', 'seeing', 10),
  ('tick',               'Check things off',  'Tick items, count them, add photos, take an item, and say when something is stuck', 'working', 20),
  ('run_subteam',        'Start lists',       'Start lists, and run the ones they started or that belong to their own sub-team', 'working', 30),
  ('run_all',            'Run every list',    'Change, assign and finish every list they can see', 'running', 40),
  ('templates',          'Change templates',  'Add, change and delete the templates lists are started from', 'running', 50),
  ('delete_lists',       'Delete lists',      'Delete a list for good, with its photos and history', 'running', 60),
  ('screens',            'Buildspace screen', 'Pair a projector or TV that shows lists without signing in', 'running', 70),
  ('settings',           'Settings',          'Reminder times, and who can check things off on new lists', 'running', 80),
  ('manage_permissions', 'Permissions',       'Edit this permission grid and per-person overrides', 'running', 90)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

create table if not exists public.chk_role_defaults (
  role_key text not null check (role_key in ('student','student_leader','team_captain','mentor','mentor_business','parent','lead','lead_finance','team_admin')),
  perm text not null references public.chk_perms(key) on delete cascade,
  primary key (role_key, perm)
);
do $$
begin
  if not exists (select 1 from public.chk_role_defaults) then
    insert into public.chk_role_defaults (role_key, perm)
    select r, p from (values ('student'), ('student_leader'), ('team_captain'), ('mentor'), ('mentor_business'), ('parent')) as rr(r)
      cross join (values ('view'), ('tick')) as pp(p);
    insert into public.chk_role_defaults (role_key, perm) values ('student_leader', 'run_subteam');
    insert into public.chk_role_defaults (role_key, perm)
    select r, p from (values ('team_captain'), ('mentor'), ('mentor_business')) as rr(r)
      cross join (values ('run_subteam'), ('run_all'), ('templates'), ('screens')) as pp(p);
    insert into public.chk_role_defaults (role_key, perm)
    select r.k, pp.key from (values ('lead'), ('lead_finance'), ('team_admin')) as r(k) cross join public.chk_perms pp;
  end if;
end $$;

create table if not exists public.chk_perm_overrides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  perm text not null references public.chk_perms(key) on delete cascade,
  allow boolean not null,
  note text,
  expires_on date,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, perm)
);

create or replace function public.chk_has(want text, p public.profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select o.allow from public.chk_perm_overrides o
      where o.user_id = p.id and o.perm = want and (o.expires_on is null or o.expires_on >= current_date)),
    exists (select 1 from public.chk_role_defaults d where d.role_key = public.evt_role_key(p) and d.perm = want));
$$;
create or replace function public.chk_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else public.chk_has('view', p) and (want = 'view' or public.chk_has(want, p))
    end from public.profiles p where p.id = uid), false);
$$;
create or replace function public.chk_my_perms()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(key order by sort), '{}') from public.chk_perms where public.chk_can(key);
$$;

-- ============================================================
-- 2. Tables
-- ============================================================
create table if not exists public.chk_settings (
  id boolean primary key default true check (id),
  assigned_only boolean not null default false,  -- what new lists and templates start with
  remind_day boolean not null default true,      -- the day before a round is due
  remind_hours int not null default 2 check (remind_hours between 0 and 12),   -- and this many hours before. 0 = not
  seeded boolean not null default false,         -- the starter templates were added once
  updated_at timestamptz not null default now()
);
insert into public.chk_settings (id) values (true) on conflict do nothing;

-- payload: {"rounds": [{"id","name","due": {"from":"start"|"end","days":-1,"time":"20:00"|null} | null}],
--           "sections": [{"name","subteam","who":[],"items":[{"title","count","optional","photo","note","bin","part","subteam","who":[],"assigned_only"}]}]}
create table if not exists public.chk_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  about text check (about is null or length(about) <= 300),
  payload jsonb not null default '{"rounds":[{"id":"r1","name":"Done"}],"sections":[]}',
  offer text not null default 'all' check (offer in ('all','competition','outreach','none')),  -- which team events suggest it
  staff_only boolean not null default false,
  assigned_only boolean not null default false,
  editors uuid[] not null default '{}',          -- people who can change it without the permission
  calendar_event_id uuid references public.calendar_events(id) on delete set null,   -- starts itself for every date of this
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.chk_lists (
  id uuid primary key default gen_random_uuid(),
  template_id uuid references public.chk_templates(id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 120),
  event_id uuid references public.evt_events(id) on delete set null,
  calendar_event_id uuid references public.calendar_events(id) on delete set null,
  occurrence text not null default '',           -- as in evt_events: '' or the original start of that date (ISO, UTC)
  rounds jsonb not null default '[{"id":"r1","name":"Done","due":null}]',   -- [{"id","name","due": timestamp | null}]
  subteam text,
  staff_only boolean not null default false,     -- mentors and Leads
  people_only boolean not null default false,    -- only the people on it
  assigned_only boolean not null default false,  -- only the people on an item can check it off
  auto_key text unique,                          -- set on lists that started themselves, so each date gets one
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  finished_by uuid references public.profiles(id) on delete set null,
  finish_reason text check (finish_reason is null or length(finish_reason) <= 500),
  next_note text check (next_note is null or length(next_note) <= 1000)
);
create index if not exists chk_lists_event on public.chk_lists (event_id);
create index if not exists chk_lists_cal on public.chk_lists (calendar_event_id, occurrence);
create index if not exists chk_lists_open on public.chk_lists (created_at) where finished_at is null;

create table if not exists public.chk_runners (
  list_id uuid not null references public.chk_lists(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  primary key (list_id, member_id)
);
create table if not exists public.chk_sections (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.chk_lists(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  subteam text,
  sort int not null default 0
);
create index if not exists chk_sections_list on public.chk_sections (list_id);
create table if not exists public.chk_section_people (
  section_id uuid not null references public.chk_sections(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  primary key (section_id, member_id)
);
create table if not exists public.chk_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.chk_lists(id) on delete cascade,
  section_id uuid not null references public.chk_sections(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 160),
  count int not null default 1 check (count between 1 and 999),
  optional boolean not null default false,
  photo boolean not null default false,          -- the first round needs a photo
  note text check (note is null or length(note) <= 500),
  bin text check (bin is null or length(bin) <= 60),
  part_id uuid references public.inv_parts(id) on delete set null,
  subteam text,                                  -- null, and nobody in chk_item_people: whoever the section belongs to
  assigned_only boolean,                         -- null = as the list says
  sort int not null default 0
);
create index if not exists chk_items_list on public.chk_items (list_id);
create index if not exists chk_items_section on public.chk_items (section_id);
create table if not exists public.chk_item_people (
  item_id uuid not null references public.chk_items(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  primary key (item_id, member_id)
);
create index if not exists chk_item_people_member on public.chk_item_people (member_id);

-- One line for each item and round that something happened to.
create table if not exists public.chk_marks (
  item_id uuid not null references public.chk_items(id) on delete cascade,
  round text not null,
  qty int not null default 0,
  done boolean not null default false,
  by_id uuid references public.profiles(id) on delete set null,
  at timestamptz,
  gone text check (gone in ('used','left','skip')),        -- used up, left there, or not coming this time
  stuck text check (stuck in ('lost','broken','more','help')),
  stuck_note text check (stuck_note is null or length(stuck_note) <= 500),
  stuck_by uuid references public.profiles(id) on delete set null,
  stuck_at timestamptz,
  task_id uuid references public.tsk_tasks(id) on delete set null,
  changed_at timestamptz not null default now(),   -- a tick that was made earlier but arrives later doesn't undo a newer one
  primary key (item_id, round)
);
create table if not exists public.chk_photos (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.chk_items(id) on delete cascade,
  round text not null,
  path text not null unique,
  by_id uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists chk_photos_item on public.chk_photos (item_id);

create table if not exists public.chk_log (
  id bigint generated always as identity primary key,
  list_id uuid not null references public.chk_lists(id) on delete cascade,
  item_id uuid references public.chk_items(id) on delete cascade,
  by_id uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now(),
  body text not null
);
create index if not exists chk_log_list on public.chk_log (list_id, id desc);
create index if not exists chk_log_item on public.chk_log (item_id);

create table if not exists public.chk_alerts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('given','stuck','due','late')),
  list_id uuid not null references public.chk_lists(id) on delete cascade,
  item_id uuid references public.chk_items(id) on delete cascade,
  title text not null,
  message text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists chk_alerts_waiting on public.chk_alerts (id) where sent_at is null;
create table if not exists public.chk_reminded (
  list_id uuid not null references public.chk_lists(id) on delete cascade,
  round text not null,
  kind text not null check (kind in ('day','soon','late')),
  at timestamptz not null default now(),
  primary key (list_id, round, kind)
);

-- Projectors and TVs in the buildspace. They hold a token from pairing, never a sign-in.
create table if not exists public.chk_screens (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  lists uuid[] not null default '{}',            -- none picked = every open list
  seconds int not null default 30 check (seconds between 10 and 600),
  pair_code text,
  pair_expires timestamptz,
  token_hash text,
  last_seen_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.notification_prefs add column if not exists chk_email boolean not null default true;
alter table public.notification_prefs add column if not exists chk_push boolean not null default true;

-- ============================================================
-- 3. Who sees and does what
-- ============================================================
create or replace function public.chk_is_staff(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = uid and status = 'active' and role in ('mentor','lead'));
$$;
create or replace function public.chk_in_subteam(s text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select s is not null and exists (select 1 from public.profiles where id = uid and s = any (subteams));
$$;
create or replace function public.chk_runs(l public.chk_lists, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select public.chk_can('view', uid) and (not l.staff_only or public.chk_is_staff(uid)) and (
    public.chk_can('run_all', uid)
    or exists (select 1 from public.chk_runners r where r.list_id = l.id and r.member_id = uid)
    or (public.chk_can('run_subteam', uid) and (l.created_by = uid or public.chk_in_subteam(l.subteam, uid)))
    or (l.event_id is not null and public.evt_manages(l.event_id, uid)));
$$;
-- Named on the list, on a section or on an item.
create or replace function public.chk_named(l uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.chk_item_people p join public.chk_items i on i.id = p.item_id where i.list_id = l and p.member_id = uid)
      or exists (select 1 from public.chk_section_people p join public.chk_sections s on s.id = p.section_id where s.list_id = l and p.member_id = uid);
$$;
-- Parents see the lists of events they're helping at, and the ones they're on.
create or replace function public.chk_sees(l public.chk_lists, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when l.id is null or not public.chk_can('view', uid) then false
    when public.chk_runs(l, uid) then true
    when l.staff_only and not public.chk_is_staff(uid) then false
    when public.chk_named(l.id, uid) then true
    when l.people_only then exists (select 1 from public.chk_sections s where s.list_id = l.id and public.chk_in_subteam(s.subteam, uid))
                         or exists (select 1 from public.chk_items i where i.list_id = l.id and public.chk_in_subteam(i.subteam, uid))
    when (select role from public.profiles where id = uid) = 'parent' then
      exists (select 1 from public.evt_signups g where g.event_id = l.event_id and g.member_id = uid and g.status = 'going')
    else l.event_id is null or public.evt_visible(l.event_id, uid)
  end;
$$;
create or replace function public.chk_sees_item(i uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.chk_sees(l, uid) from public.chk_items x join public.chk_lists l on l.id = x.list_id where x.id = i), false);
$$;

-- An item belongs to its own people or sub-team, or else to its section's. 'direct' = by name, 'team' = through a sub-team,
-- 'free' = nobody's, 'other' = someone else's.
create or replace function public.chk_whose(i public.chk_items, uid uuid default auth.uid())
returns text language plpgsql stable security definer set search_path = public as $$
declare s public.chk_sections; named boolean;
begin
  select count(*) > 0 into named from public.chk_item_people where item_id = i.id;
  if named or i.subteam is not null then
    return case when exists (select 1 from public.chk_item_people where item_id = i.id and member_id = uid) then 'direct'
                when public.chk_in_subteam(i.subteam, uid) then 'team' else 'other' end;
  end if;
  select * into s from public.chk_sections where id = i.section_id;
  select count(*) > 0 into named from public.chk_section_people where section_id = s.id;
  return case when exists (select 1 from public.chk_section_people where section_id = s.id and member_id = uid) then 'direct'
              when public.chk_in_subteam(s.subteam, uid) then 'team' when named or s.subteam is not null then 'other' else 'free' end;
end $$;
-- Anyone who can see the list, unless it's kept to the people on the item. An item nobody is on stays open to anyone.
create or replace function public.chk_ticks(i public.chk_items, l public.chk_lists, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select public.chk_can('tick', uid) and public.chk_sees(l, uid)
     and (not coalesce(i.assigned_only, l.assigned_only) or public.chk_runs(l, uid) or public.chk_whose(i, uid) <> 'other');
$$;
create or replace function public.chk_ticks_id(i uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select l.finished_at is null and public.chk_can('tick', uid) and public.chk_sees(l, uid) from public.chk_items x join public.chk_lists l on l.id = x.list_id where x.id = i), false);
$$;
create or replace function public.chk_edits_template(t public.chk_templates, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select public.chk_can('view', uid) and (not t.staff_only or public.chk_is_staff(uid)) and (public.chk_can('templates', uid) or uid = any (t.editors));
$$;
create or replace function public.chk_get(p_list uuid, p_run boolean default false)
returns public.chk_lists language plpgsql stable security definer set search_path = public as $$
declare l public.chk_lists;
begin
  select * into l from public.chk_lists where id = p_list;
  if l.id is null or not public.chk_sees(l) then raise exception 'That list is gone, or you can''t see it.'; end if;
  if p_run and not public.chk_runs(l) then raise exception 'Only the people who run this list can do that.'; end if;
  return l;
end $$;

-- ============================================================
-- 4. Helpers
-- ============================================================
create or replace function public.chk_note(p_list uuid, p_item uuid, p_body text, p_at timestamptz default now())
returns void language sql security definer set search_path = public as $$
  insert into public.chk_log (list_id, item_id, by_id, body, at) values (p_list, p_item, auth.uid(), left(p_body, 400), p_at);
$$;
create or replace function public.chk_alert(p_to uuid, p_kind text, p_list uuid, p_item uuid, p_title text, p_message text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_to is distinct from auth.uid() and public.chk_sees((select l from public.chk_lists l where l.id = p_list), p_to) then
    insert into public.chk_alerts (user_id, kind, list_id, item_id, title, message) values (p_to, p_kind, p_list, p_item, left(p_title, 200), left(p_message, 500));
  end if;
end $$;
create or replace function public.chk_waiting()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.chk_alerts where sent_at is null;
$$;
create or replace function public.chk_name(uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select public.att_short_name(p) from public.profiles p where p.id = uid), 'Someone');
$$;
-- Who hears about a list: the people picked to run it and the event's organizers, or else whoever started it, or else the Leads.
create or replace function public.chk_bosses(l public.chk_lists)
returns setof uuid language plpgsql stable security definer set search_path = public as $$
begin
  return query select r.member_id from public.chk_runners r where r.list_id = l.id
    union select o.member_id from public.evt_organizers o where o.event_id = l.event_id;
  if not found then
    return query select l.created_by where l.created_by is not null;
    if not found then return query select p.id from public.profiles p where p.role = 'lead' and p.status = 'active'; end if;
  end if;
end $$;

-- Where each item stands in each round. Something not coming in one round is left out of the later ones too.
create or replace function public.chk_states(p_list uuid)
returns table (item_id uuid, section_id uuid, round text, ord int, state text, must boolean) language sql stable security definer set search_path = public as $$
  select i.id, i.section_id, r.v->>'id', r.o::int,
    case when m.done then 'done' when m.gone in ('used','left') then 'gone'
         when exists (select 1 from public.chk_marks e join jsonb_array_elements(l.rounds) with ordinality q(v, o) on q.v->>'id' = e.round where e.item_id = i.id and e.gone = 'skip' and q.o <= r.o) then 'skip'
         when m.stuck is not null then 'stuck' else 'open' end,
    not i.optional
  from public.chk_lists l join public.chk_items i on i.list_id = l.id cross join lateral jsonb_array_elements(l.rounds) with ordinality r(v, o)
  left join public.chk_marks m on m.item_id = i.id and m.round = r.v->>'id'
  where l.id = p_list;
$$;
create or replace function public.chk_rounds(l public.chk_lists)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.v->>'id', 'name', r.v->>'name', 'due', r.v->'due',
      'total', coalesce(n.total, 0), 'done', coalesce(n.done, 0), 'stuck', coalesce(n.stuck, 0), 'must', coalesce(n.must, 0)) order by r.o), '[]')
    from jsonb_array_elements(l.rounds) with ordinality r(v, o)
    left join (select s.round, count(*) filter (where s.state <> 'skip') total, count(*) filter (where s.state in ('done','gone')) done,
                      count(*) filter (where s.state = 'stuck') stuck, count(*) filter (where s.state in ('open','stuck') and s.must) must
                 from public.chk_states(l.id) s group by s.round) n on n.round = r.v->>'id';
$$;
-- The round people are on: the first with something needed still open. One that was due over 12 hours ago is left behind.
create or replace function public.chk_cur(l public.chk_lists)
returns text language sql stable security definer set search_path = public as $$
  with r as (select x.v, x.o from jsonb_array_elements(public.chk_rounds(l)) with ordinality x(v, o))
  select coalesce((select v->>'id' from r where (v->>'must')::int > 0 and ((v->>'due') is null or (v->>'due')::timestamptz > now() - interval '12 hours') order by o limit 1),
                  (select v->>'id' from r order by o desc limit 1));
$$;
create or replace function public.chk_cur_due(l public.chk_lists)
returns timestamptz language sql stable security definer set search_path = public as $$
  select (r->>'due')::timestamptz from jsonb_array_elements(l.rounds) r where r->>'id' = public.chk_cur(l);
$$;
create or replace function public.chk_about(l public.chk_lists)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'event', (select jsonb_build_object('id', e.id, 'title', e.title, 'start', e.starts_at, 'end', e.ends_at, 'opens', public.evt_visible(e.id)) from public.evt_events e where e.id = l.event_id),
    'cal', (select jsonb_build_object('id', c.id, 'title', c.title, 'occ', l.occurrence, 'start', coalesce(nullif(l.occurrence, '')::timestamptz, c.starts_at)) from public.calendar_events c where c.id = l.calendar_event_id and not c.is_private));
$$;
create or replace function public.chk_card(l public.chk_lists)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', l.id, 'title', l.title, 'rounds', public.chk_rounds(l), 'cur', public.chk_cur(l), 'runs', public.chk_runs(l), 'subteam', l.subteam,
    'staff_only', l.staff_only, 'created_at', l.created_at, 'finished_at', l.finished_at, 'auto', l.auto_key is not null, 'template', l.template_id,
    'who', coalesce((select jsonb_agg(distinct q.m) from (select p.member_id m from public.chk_item_people p join public.chk_items i on i.id = p.item_id where i.list_id = l.id
              union select p.member_id from public.chk_section_people p join public.chk_sections s on s.id = p.section_id where s.list_id = l.id
              union select r.member_id from public.chk_runners r where r.list_id = l.id) q), '[]')) || public.chk_about(l);
$$;

-- Tells open pages and screens that something changed. It carries no data; they read again what they may see.
-- Once per change, however many rows it touched.
create or replace function public.chk_ping()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('chk.pinged', true), '') = '1' then return null; end if;
  perform set_config('chk.pinged', '1', true);
  begin
    perform realtime.send(jsonb_build_object('at', extract(epoch from now())), 'changed', 'checklists', false);
  exception when others then null;  -- no Realtime: pages look again by themselves
  end;
  return null;
end $$;
do $$
declare t text;
begin
  foreach t in array array['chk_templates','chk_lists','chk_runners','chk_sections','chk_section_people','chk_items','chk_item_people','chk_marks','chk_photos','chk_screens'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_ping', t);
    -- Screens write down when they were last seen, which nobody has to hear about.
    execute format('create trigger %I after insert or %s delete on public.%I for each statement execute function public.chk_ping()', t || '_ping', case when t = 'chk_screens' then 'update of lists, seconds, name or' else 'update or' end, t);
  end loop;
end $$;

-- ============================================================
-- 5. Reading
-- ============================================================
create or replace function public.chk_item_json(i public.chk_items)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', i.id, 'section', i.section_id, 'title', i.title, 'count', i.count, 'optional', i.optional, 'photo', i.photo, 'note', i.note, 'bin', i.bin,
    'part', (select jsonb_build_object('id', p.id, 'code', coalesce(p.ipn, p.code), 'name', p.name, 'bin', (select o.code from public.inv_locations o where o.id = p.default_location_id)) from public.inv_parts p where p.id = i.part_id),
    'subteam', i.subteam, 'assigned_only', i.assigned_only, 'who', coalesce((select jsonb_agg(w.member_id) from public.chk_item_people w where w.item_id = i.id), '[]'),
    'whose', public.chk_whose(i),
    'marks', coalesce((select jsonb_object_agg(m.round, jsonb_strip_nulls(jsonb_build_object('qty', m.qty, 'done', m.done, 'by', m.by_id, 'at', m.at, 'gone', m.gone, 'stuck', m.stuck, 'note', m.stuck_note, 'sby', m.stuck_by, 'sat', m.stuck_at,
        'task', (select t.number from public.tsk_tasks t where t.id = m.task_id)))) from public.chk_marks m where m.item_id = i.id), '{}'),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'round', f.round, 'path', f.path, 'by', f.by_id, 'at', f.at) order by f.at) from public.chk_photos f where f.item_id = i.id), '[]'));
$$;

create or replace function public.chk_mine(uid uuid default auth.uid())
returns table (list_id uuid, item_id uuid, round text, state text, whose text, must boolean) language sql stable security definer set search_path = public as $$
  select l.id, i.id, s.round, s.state, w.whose, s.must
    from public.chk_lists l cross join lateral (select public.chk_cur(l) cur) c
    join lateral public.chk_states(l.id) s on s.round = c.cur
    join public.chk_items i on i.id = s.item_id cross join lateral (select public.chk_whose(i, uid) whose) w
   where l.finished_at is null and public.chk_sees(l, uid) and w.whose in ('direct','team','free');
$$;
create or replace function public.chk_my_counts()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.chk_can('view') then jsonb_build_object(
    'mine', (select count(*) from public.chk_mine() where whose = 'direct' and state in ('open','stuck')),
    'stuck', (select count(*) from public.chk_lists l cross join lateral public.chk_states(l.id) s where l.finished_at is null and s.state = 'stuck' and public.chk_runs(l))) end;
$$;

create or replace function public.chk_boot()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not public.chk_can('view') then return null; end if;
  return jsonb_build_object('me', me, 'staff', public.chk_is_staff(me), 'subteams', (select to_jsonb(subteams) from public.profiles where id = me),
    'perms', to_jsonb(public.chk_my_perms()),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', public.att_display_name(p), 'role', p.role, 'subteams', p.subteams) order by public.att_display_name(p)), '[]')
                 from public.profiles p where p.status = 'active' and not coalesce(p.is_alumni, false) and public.chk_can('view', p.id)),
    'settings', (select to_jsonb(s) - 'id' - 'updated_at' - 'seeded' from public.chk_settings s),
    'inventory', public.inv_can('open_app'), 'tasks', public.tsk_can('view'),
    'counts', public.chk_my_counts());
end $$;

create or replace function public.chk_home()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.chk_can('view') then jsonb_build_object(
    'lists', (select coalesce(jsonb_agg(public.chk_card(l) order by (select min((r->>'due')::timestamptz) from jsonb_array_elements(l.rounds) r where (r->>'due')::timestamptz > now() - interval '12 hours') nulls last, l.created_at desc), '[]')
                from public.chk_lists l where l.finished_at is null and public.chk_sees(l)),
    'stuck', (select coalesce(jsonb_agg(jsonb_build_object('item', i.id, 'list', l.id, 'title', i.title, 'on', l.title, 'round', m.round, 'kind', m.stuck, 'note', m.stuck_note, 'by', m.stuck_by, 'at', m.stuck_at) order by m.stuck_at desc), '[]')
                from public.chk_marks m join public.chk_items i on i.id = m.item_id join public.chk_lists l on l.id = i.list_id
               where l.finished_at is null and m.stuck is not null and not m.done and m.gone is null and public.chk_sees(l))) end;
$$;

-- What's mine, what's my sub-team's, and what nobody has yet, in the round each list is on.
create or replace function public.chk_my_items()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.chk_can('view') then (
    with m as (select * from public.chk_mine())
    select coalesce(jsonb_agg(public.chk_card(l) || jsonb_build_object('assigned_only', l.assigned_only, 'items',
        (select coalesce(jsonb_agg(public.chk_item_json(i) || jsonb_build_object('in', s.name) order by s.sort, i.sort), '[]')
           from m join public.chk_items i on i.id = m.item_id join public.chk_sections s on s.id = i.section_id where m.list_id = l.id)) order by (public.chk_cur_due(l)) nulls last, l.created_at), '[]')
      from public.chk_lists l where l.id in (select list_id from m)) end;
$$;

create or replace function public.chk_list(p_list uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare l public.chk_lists;
begin
  select * into l from public.chk_lists where id = p_list;
  if l.id is null or not public.chk_sees(l) then return null; end if;
  return public.chk_card(l) || jsonb_build_object(
    'people_only', l.people_only, 'assigned_only', l.assigned_only, 'ticks', public.chk_can('tick') and l.finished_at is null, 'created_by', l.created_by,
    'finished_by', l.finished_by, 'finish_reason', l.finish_reason, 'next_note', l.next_note,
    'runners', coalesce((select jsonb_agg(r.member_id) from public.chk_runners r where r.list_id = l.id), '[]'), 'bosses', coalesce((select jsonb_agg(b) from public.chk_bosses(l) b), '[]'),
    'from', (select jsonb_build_object('id', t.id, 'name', t.name, 'edits', public.chk_edits_template(t)) from public.chk_templates t where t.id = l.template_id),
    'sections', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'subteam', s.subteam, 'who', coalesce((select jsonb_agg(p.member_id) from public.chk_section_people p where p.section_id = s.id), '[]')) order by s.sort, s.name), '[]')
                   from public.chk_sections s where s.list_id = l.id),
    'items', (select coalesce(jsonb_agg(public.chk_item_json(i) order by i.sort, i.title), '[]') from public.chk_items i where i.list_id = l.id));
end $$;

create or replace function public.chk_history(p_list uuid, p_item uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.chk_get(p_list);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'by', q.by_id, 'at', q.at, 'body', q.body, 'item', q.title) order by q.at desc, q.id desc), '[]') from (
    select g.*, i.title from public.chk_log g left join public.chk_items i on i.id = g.item_id
     where g.list_id = p_list and (p_item is null or g.item_id = p_item) order by g.at desc, g.id desc limit 200) q);
end $$;

create or replace function public.chk_finished()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.chk_can('view') then (select coalesce(jsonb_agg(public.chk_card(l) || jsonb_build_object('next_note', l.next_note, 'finished_by', l.finished_by) order by l.finished_at desc), '[]')
    from (select * from public.chk_lists x where x.finished_at is not null and public.chk_sees(x) order by x.finished_at desc limit 100) y join public.chk_lists l on l.id = y.id) end;
$$;

-- On a team event's page.
create or replace function public.chk_event(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare host boolean := public.evt_manages(p_event); t text;
begin
  if not public.chk_can('view') or not public.evt_visible(p_event) then return null; end if;
  select y.hour_type into t from public.evt_events e left join public.evt_types y on y.key = e.type_key where e.id = p_event;
  return jsonb_build_object('starts', host or public.chk_can('run_subteam') or public.chk_can('run_all'),
    'lists', (select coalesce(jsonb_agg(public.chk_card(l) || jsonb_build_object('mine', (select count(*) from public.chk_mine() m where m.list_id = l.id and m.whose = 'direct' and m.state in ('open','stuck'))) order by l.created_at), '[]')
                from public.chk_lists l where l.event_id = p_event and public.chk_sees(l)),
    'templates', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.name), '[]') from public.chk_templates x
                   where (not x.staff_only or public.chk_is_staff()) and (x.offer = 'all' or (x.offer = 'competition' and t = 'competition') or (x.offer = 'outreach' and t in ('outreach','service')))));
end $$;
create or replace function public.chk_calendar(p_cal uuid, p_occ text default '')
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.chk_can('view') and public.cal_can_see_event(p_cal, auth.uid()) then jsonb_build_object('starts', public.chk_can('run_subteam') or public.chk_can('run_all'),
    'lists', (select coalesce(jsonb_agg(public.chk_card(l) order by l.created_at), '[]') from public.chk_lists l
               where public.chk_sees(l) and ((l.calendar_event_id = p_cal and l.occurrence = coalesce(p_occ, ''))
                  or l.event_id in (select e.id from public.evt_events e where e.calendar_event_id = p_cal and e.occurrence = coalesce(p_occ, ''))))) end;
$$;

-- What the "Start a list" and template forms can pick from.
create or replace function public.chk_choices()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.chk_can('view') then jsonb_build_object(
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'start', e.starts_at, 'end', e.ends_at, 'kind', y.hour_type, 'hosts', public.evt_manages(e.id)) order by e.starts_at), '[]')
                 from public.evt_events e left join public.evt_types y on y.key = e.type_key where e.ends_at > now() - interval '1 day' and e.status in ('draft','open','closed') and public.evt_visible(e.id)),
    'series', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title) order by c.title), '[]') from public.calendar_events c
                where c.rrule is not null and c.status = 'approved' and not c.is_private and (c.rrule_until is null or c.rrule_until > now()) and public.cal_can_see_event(c.id, auth.uid()))) end;
$$;
create or replace function public.chk_cal_info(p_cal uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('title', c.title, 'start', c.starts_at, 'end', c.ends_at) from public.calendar_events c where c.id = p_cal and public.chk_can('view') and public.cal_can_see_event(c.id, auth.uid());
$$;
create or replace function public.chk_find_parts(p_q text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.chk_can('view') and public.inv_can('open_app') then (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
    select p.id, coalesce(p.ipn, p.code) code, p.name, o.code bin from public.inv_parts p left join public.inv_locations o on o.id = p.default_location_id
     where p.archived_at is null and length(trim(p_q)) > 0
       and (position(lower(trim(p_q)) in lower(p.name)) > 0 or position(lower(trim(p_q)) in lower(coalesce(p.ipn, ''))) > 0 or position(lower(trim(p_q)) in lower(p.code)) > 0)
     order by p.name limit 12) q) end;
$$;

-- ============================================================
-- 6. Checking things off
-- ============================================================
-- One change from a phone. Phones keep these while there's no signal and send them later, so each says how long ago it
-- was made. k: mark (n = how many), gone, stuck, unstuck, take, drop, photo.
create or replace function public.chk_apply(o jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); i public.chk_items; l public.chk_lists; m public.chk_marks; r text := o->>'round'; k text := o->>'k'; rn text; n int; b uuid; label text;
  t timestamptz := now() - make_interval(secs => least(2592000, greatest(0, coalesce((o->>'ago')::numeric, 0) / 1000.0))::double precision);
begin
  select * into i from public.chk_items where id = (o->>'item')::uuid;
  if i.id is null then raise exception 'That item was taken off the list.'; end if;
  select * into l from public.chk_lists where id = i.list_id;
  if not public.chk_sees(l) then raise exception 'You can''t see that list any more.'; end if;
  if l.finished_at is not null then raise exception '“%” is finished. Reopen it first.', l.title; end if;
  if not public.chk_can('tick') then raise exception 'You can''t check things off. Ask a Lead.'; end if;

  if k in ('take','drop') then
    if k = 'drop' then
      delete from public.chk_item_people where item_id = i.id and member_id = me;
      if found then perform public.chk_note(l.id, i.id, 'Gave it back', t); end if;
    else
      if not public.chk_ticks(i, l) then raise exception 'Someone else is on “%”.', i.title; end if;
      insert into public.chk_item_people (item_id, member_id) values (i.id, me) on conflict do nothing;
      if found then perform public.chk_note(l.id, i.id, 'Took it', t); end if;
    end if;
    return;
  end if;

  select x->>'name' into rn from jsonb_array_elements(l.rounds) x where x->>'id' = r;
  if rn is null then raise exception 'That round was taken off the list.'; end if;
  label := case when jsonb_array_length(l.rounds) > 1 then ' (' || rn || ')' else '' end;

  if k = 'photo' then
    if public.funding_path_id(o->>'path', 'items') is distinct from i.id then raise exception 'That photo is for something else.'; end if;
    insert into public.chk_photos (item_id, round, path, by_id, at) values (i.id, r, o->>'path', me, t) on conflict (path) do nothing;
    if found then perform public.chk_note(l.id, i.id, 'Added a photo' || label, t); end if;
    return;
  end if;

  if k in ('mark','gone','unstuck') and not public.chk_ticks(i, l) then raise exception 'Only the people on “%” can check it off.', i.title; end if;
  insert into public.chk_marks (item_id, round, changed_at) values (i.id, r, '-infinity') on conflict do nothing;
  select * into m from public.chk_marks where item_id = i.id and round = r for update;
  if m.changed_at > t then return; end if;   -- someone changed it after this was made

  if k = 'mark' then
    n := least(i.count, greatest(0, coalesce((o->>'n')::int, 0)));
    if n = m.qty and m.done = (n >= i.count) and m.gone is null and (m.stuck is null or n < i.count) then return; end if;
    if n >= i.count and i.photo and r = l.rounds->0->>'id' and not exists (select 1 from public.chk_photos f where f.item_id = i.id and f.round = r) then
      raise exception '“%” needs a photo first.', i.title;
    end if;
    update public.chk_marks set qty = n, done = n >= i.count, by_id = me, at = t, gone = null, changed_at = t,
        stuck = case when n >= i.count then null else stuck end, stuck_note = case when n >= i.count then null else stuck_note end,
        stuck_by = case when n >= i.count then null else stuck_by end, stuck_at = case when n >= i.count then null else stuck_at end
      where item_id = i.id and round = r;
    perform public.chk_note(l.id, i.id, case when n >= i.count then 'Checked it off' when n = 0 then 'Unchecked it' else 'Counted ' || n || ' of ' || i.count end || label, t);
  elsif k = 'gone' then
    if coalesce(o->>'gone', '') not in ('used','left','skip') then raise exception 'Say what happened to it.'; end if;
    update public.chk_marks set gone = o->>'gone', done = false, by_id = me, at = t, stuck = null, stuck_note = null, stuck_by = null, stuck_at = null, changed_at = t where item_id = i.id and round = r;
    perform public.chk_note(l.id, i.id, case o->>'gone' when 'used' then 'Used up' when 'left' then 'Left there' else 'Not needed this time' end || label, t);
  elsif k = 'stuck' then
    if coalesce(o->>'stuck', '') not in ('lost','broken','more','help') then raise exception 'Say what''s wrong.'; end if;
    update public.chk_marks set stuck = o->>'stuck', stuck_note = nullif(left(trim(o->>'note'), 500), ''), stuck_by = me, stuck_at = t, done = false, gone = null, changed_at = t,
        qty = case when qty >= i.count then 0 else qty end where item_id = i.id and round = r;
    rn := case o->>'stuck' when 'lost' then 'Can''t find it' when 'broken' then 'It''s broken' when 'more' then 'We need more' else 'Needs help' end;
    perform public.chk_note(l.id, i.id, 'Stuck: ' || lower(left(rn, 1)) || substr(rn, 2) || coalesce('. ' || nullif(trim(o->>'note'), ''), '') || label, t);
    for b in select * from public.chk_bosses(l) loop
      perform public.chk_alert(b, 'stuck', l.id, i.id, rn || ': ' || i.title, public.chk_name(me) || ', ' || l.title || coalesce(E'\n' || nullif(trim(o->>'note'), ''), ''));
    end loop;
  elsif k = 'unstuck' then
    if m.stuck is null then return; end if;
    update public.chk_marks set stuck = null, stuck_note = null, stuck_by = null, stuck_at = null, changed_at = t where item_id = i.id and round = r;
    perform public.chk_note(l.id, i.id, 'Not stuck any more' || label, t);
  else raise exception 'This page is out of date. Reload it.'; end if;
end $$;

-- {"ok": [ids], "bad": {id: reason}, "alerts": n}. One that's refused doesn't stop the others.
create or replace function public.chk_send(p_ops jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o jsonb; ok text[] := '{}'; bad jsonb := '{}';
begin
  if auth.uid() is null or not public.chk_can('view') then return jsonb_build_object('signin', true); end if;
  for o in select * from jsonb_array_elements(p_ops) limit 200 loop
    begin
      perform public.chk_apply(o);
      ok := ok || (o->>'id');
    exception when raise_exception or data_exception or integrity_constraint_violation then
      bad := bad || jsonb_build_object(o->>'id', case when sqlstate = 'P0001' then sqlerrm else 'That change couldn''t be saved.' end);
    end;
  end loop;
  return jsonb_build_object('ok', to_jsonb(ok), 'bad', bad, 'alerts', public.chk_waiting());
end $$;

-- ============================================================
-- 7. Starting and changing lists
-- ============================================================
create or replace function public.chk_ids(j jsonb)
returns uuid[] language sql immutable as $$
  select coalesce(array_agg(distinct v::uuid), '{}') from jsonb_array_elements_text(case when jsonb_typeof(j) = 'array' then j else '[]' end) v where v ~ '^[0-9a-f-]{36}$';
$$;
-- 1 to 3 rounds with a name and an id. `due` comes through as it is.
create or replace function public.chk_clean_rounds(j jsonb)
returns jsonb language plpgsql immutable as $$
declare res jsonb;
begin
  select jsonb_agg(jsonb_build_object('id', r.v->>'id', 'name', left(trim(r.v->>'name'), 30), 'due', coalesce(r.v->'due', 'null'::jsonb)) order by r.o) into res
    from jsonb_array_elements(case when jsonb_typeof(j) = 'array' then j else '[]' end) with ordinality r(v, o) where trim(coalesce(r.v->>'name', '')) <> '';
  if res is null then raise exception 'A list needs at least one round.'; end if;
  if jsonb_array_length(res) > 3 then raise exception 'A list can have up to three rounds.'; end if;
  if (select count(distinct x->>'id') from jsonb_array_elements(res) x where x->>'id' ~ '^[a-z0-9]{1,12}$') < jsonb_array_length(res) then raise exception 'Two rounds got mixed up. Reload the page.'; end if;
  return res;
end $$;

-- Puts one item in, or changes it. Only what's in x changes. Returns its id.
create or replace function public.chk_put_item(p_list uuid, p_section uuid, p_sort int, x jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare i public.chk_items; iid uuid := coalesce((nullif(x->>'id', ''))::uuid, gen_random_uuid());
begin
  select * into i from public.chk_items where id = iid;
  if i.id is not null and i.list_id <> p_list then raise exception 'That item is on another list.'; end if;
  if i.id is null then
    if trim(coalesce(x->>'title', '')) = '' then raise exception 'Every item needs a name.'; end if;
    if (select count(*) from public.chk_items where list_id = p_list) >= 400 then raise exception 'A list can have up to 400 items.'; end if;
    insert into public.chk_items (id, list_id, section_id, title, sort) values (iid, p_list, p_section, left(trim(x->>'title'), 160), coalesce(p_sort, 0)) returning * into i;
  end if;
  update public.chk_items set section_id = coalesce(p_section, section_id), sort = coalesce(p_sort, sort),
    title = coalesce(nullif(left(trim(x->>'title'), 160), ''), title), count = case when x ? 'count' then least(999, greatest(1, coalesce((x->>'count')::int, 1))) else count end,
    optional = coalesce((x->>'optional')::boolean, optional), photo = coalesce((x->>'photo')::boolean, photo),
    note = case when x ? 'note' then nullif(left(trim(x->>'note'), 500), '') else note end, bin = case when x ? 'bin' then nullif(left(trim(x->>'bin'), 60), '') else bin end,
    part_id = case when x ? 'part' then (select p.id from public.inv_parts p where p.id = (case jsonb_typeof(x->'part') when 'object' then x->'part'->>'id' else x->>'part' end)::uuid) else part_id end,
    subteam = case when x ? 'subteam' then nullif(left(x->>'subteam', 40), '') else subteam end, assigned_only = case when x ? 'assigned_only' then (x->>'assigned_only')::boolean else assigned_only end
   where id = iid;
  -- A new count changes what "done" means.
  update public.chk_marks m set done = m.qty >= q.count, qty = least(m.qty, q.count) from public.chk_items q where q.id = iid and m.item_id = iid and q.count <> i.count and m.qty > 0;
  if x ? 'who' then
    delete from public.chk_item_people where item_id = iid and not member_id = any (public.chk_ids(x->'who'));
    insert into public.chk_item_people (item_id, member_id) select iid, p.id from public.profiles p where p.id = any (public.chk_ids(x->'who')) and p.status = 'active' on conflict do nothing;
  end if;
  return iid;
end $$;
create or replace function public.chk_put_sections(p_list uuid, p_sections jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare s record; it record; sid uuid;
begin
  for s in select * from jsonb_array_elements(coalesce(p_sections, '[]')) with ordinality e(v, o) loop
    if trim(coalesce(s.v->>'name', '')) = '' then raise exception 'Every section needs a name.'; end if;
    sid := coalesce((nullif(s.v->>'id', ''))::uuid, gen_random_uuid());
    if exists (select 1 from public.chk_sections where id = sid and list_id <> p_list) then raise exception 'That section is on another list.'; end if;
    insert into public.chk_sections (id, list_id, name, subteam, sort) values (sid, p_list, left(trim(s.v->>'name'), 80), nullif(left(s.v->>'subteam', 40), ''), s.o)
      on conflict (id) do update set name = excluded.name, subteam = excluded.subteam, sort = excluded.sort;
    delete from public.chk_section_people where section_id = sid and not member_id = any (public.chk_ids(s.v->'who'));
    insert into public.chk_section_people (section_id, member_id) select sid, p.id from public.profiles p where p.id = any (public.chk_ids(s.v->'who')) and p.status = 'active' on conflict do nothing;
    for it in select * from jsonb_array_elements(coalesce(s.v->'items', '[]')) with ordinality e(v, o) loop
      perform public.chk_put_item(p_list, sid, it.o::int, it.v);
    end loop;
  end loop;
end $$;

-- Who was named on what, to tell people only about what's new.
create or replace function public.chk_given(p_list uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(q.k, true), '{}') from (
    select i.id || '/' || p.member_id k from public.chk_item_people p join public.chk_items i on i.id = p.item_id where i.list_id = p_list
    union select s.id || '/' || p.member_id from public.chk_section_people p join public.chk_sections s on s.id = p.section_id where s.list_id = p_list) q;
$$;
create or replace function public.chk_tell(p_list uuid, p_before jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare r record; l public.chk_lists;
begin
  select * into l from public.chk_lists where id = p_list;
  for r in select q.m, count(*) n, string_agg(q.t, ', ' order by q.o, q.t) names from (
      select p.member_id m, i.title t, 1 o, i.id || '/' || p.member_id k from public.chk_item_people p join public.chk_items i on i.id = p.item_id where i.list_id = p_list
      union all select p.member_id, 'all of ' || s.name, 0, s.id || '/' || p.member_id from public.chk_section_people p join public.chk_sections s on s.id = p.section_id where s.list_id = p_list) q
    where not p_before ? q.k group by q.m loop
    perform public.chk_alert(r.m, 'given', p_list, null, 'For you: ' || l.title, left(r.names, 300));
  end loop;
end $$;

-- A template's due rule ("8 PM the day before it starts") as a moment.
create or replace function public.chk_due(d jsonb, p_start timestamptz, p_end timestamptz)
returns timestamptz language sql stable as $$
  select case when d is null or jsonb_typeof(d) <> 'object' then null else (
    select case when nullif(d->>'time', '') is null then b.at + make_interval(days => coalesce((d->>'days')::int, 0))
                else (((b.at at time zone 'America/Chicago')::date + coalesce((d->>'days')::int, 0)) + (d->>'time')::time) at time zone 'America/Chicago' end
      from (select case when d->>'from' = 'end' then p_end else p_start end at) b) end;
$$;

create or replace function public.chk_new_list(p jsonb, p_by uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare lid uuid;
begin
  if trim(coalesce(p->>'title', '')) = '' then raise exception 'Give the list a name.'; end if;
  insert into public.chk_lists (template_id, title, event_id, calendar_event_id, occurrence, rounds, subteam, staff_only, people_only, assigned_only, auto_key, created_by)
  values ((nullif(p->>'template', ''))::uuid, left(trim(p->>'title'), 120), (nullif(p->>'event', ''))::uuid, (nullif(p->>'cal', ''))::uuid, coalesce(p->>'occ', ''), public.chk_clean_rounds(p->'rounds'),
          nullif(p->>'subteam', ''), coalesce((p->>'staff_only')::boolean, false), coalesce((p->>'people_only')::boolean, false),
          coalesce((p->>'assigned_only')::boolean, (select assigned_only from public.chk_settings)), p->>'auto', p_by) returning id into lid;
  insert into public.chk_runners (list_id, member_id) select lid, x.id from public.profiles x where x.id = any (public.chk_ids(p->'runners')) and x.status = 'active';
  perform public.chk_put_sections(lid, p->'sections');
  return lid;
end $$;

-- p: {template?, title, event?, cal?, occ?, rounds: [{id,name,due}], sections, runners, subteam?, staff_only, people_only, assigned_only}
create or replace function public.chk_start(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare lid uuid; ev uuid := (nullif(p->>'event', ''))::uuid; c uuid := (nullif(p->>'cal', ''))::uuid; t public.chk_templates; x jsonb;
begin
  if not (public.chk_can('run_subteam') or public.chk_can('run_all') or (public.chk_can('view') and ev is not null and public.evt_manages(ev))) then raise exception 'You can''t start lists. Ask whoever runs the event, or a Lead.'; end if;
  if ev is not null and not public.evt_visible(ev) then raise exception 'That event is gone.'; end if;
  if c is not null and not public.cal_can_see_event(c, auth.uid()) then raise exception 'That calendar event is gone.'; end if;
  if nullif(p->>'template', '') is not null then
    select * into t from public.chk_templates where id = (p->>'template')::uuid;
    if t.id is null or (t.staff_only and not public.chk_is_staff()) then raise exception 'That template is gone.'; end if;
  end if;
  if coalesce((p->>'staff_only')::boolean, false) and not public.chk_is_staff() then raise exception 'Only a mentor or Lead can keep a list to mentors and Leads.'; end if;
  -- Ids are made here, so a copy never lands on the list it came from.
  select coalesce(jsonb_agg((s - 'id') || jsonb_build_object('items', (select coalesce(jsonb_agg(i - 'id'), '[]') from jsonb_array_elements(coalesce(s->'items', '[]')) i))), '[]') into x from jsonb_array_elements(coalesce(p->'sections', '[]')) s;
  lid := public.chk_new_list((p - 'auto') || jsonb_build_object('sections', x), auth.uid());
  perform public.chk_note(lid, null, 'Started the list' || coalesce(' from ' || t.name, ''));
  perform public.chk_tell(lid, '{}');
  return jsonb_build_object('id', lid, 'alerts', public.chk_waiting());
end $$;

-- p: {id, title, rounds, runners, subteam, staff_only, people_only, assigned_only, sections?, gone_sections?, gone_items?}. What was added by someone else meanwhile stays.
create or replace function public.chk_save_list(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.chk_lists := public.chk_get((p->>'id')::uuid, true); r jsonb; before jsonb;
begin
  if coalesce((p->>'staff_only')::boolean, false) and not public.chk_is_staff() then raise exception 'Only a mentor or Lead can keep a list to mentors and Leads.'; end if;
  before := public.chk_given(l.id);
  r := case when p ? 'rounds' then public.chk_clean_rounds(p->'rounds') else l.rounds end;
  delete from public.chk_reminded d where d.list_id = l.id and (select x->>'due' from jsonb_array_elements(r) x where x->>'id' = d.round) is distinct from (select x->>'due' from jsonb_array_elements(l.rounds) x where x->>'id' = d.round);
  delete from public.chk_marks m using public.chk_items i where i.id = m.item_id and i.list_id = l.id and not exists (select 1 from jsonb_array_elements(r) x where x->>'id' = m.round);
  update public.chk_lists set title = coalesce(nullif(left(trim(p->>'title'), 120), ''), title), rounds = r, subteam = case when p ? 'subteam' then nullif(p->>'subteam', '') else subteam end,
    staff_only = coalesce((p->>'staff_only')::boolean, staff_only), people_only = coalesce((p->>'people_only')::boolean, people_only), assigned_only = coalesce((p->>'assigned_only')::boolean, assigned_only) where id = l.id;
  if p ? 'runners' then
    delete from public.chk_runners where list_id = l.id and not member_id = any (public.chk_ids(p->'runners'));
    insert into public.chk_runners (list_id, member_id) select l.id, x.id from public.profiles x where x.id = any (public.chk_ids(p->'runners')) and x.status = 'active' on conflict do nothing;
  end if;
  if p ? 'sections' then
    perform public.chk_put_sections(l.id, p->'sections');
    delete from public.chk_items where list_id = l.id and id = any (public.chk_ids(p->'gone_items'));
    delete from public.chk_sections where list_id = l.id and id = any (public.chk_ids(p->'gone_sections'));
  end if;
  perform public.chk_note(l.id, null, 'Changed the list');
  perform public.chk_tell(l.id, before);
  return jsonb_build_object('id', l.id, 'alerts', public.chk_waiting());
end $$;

-- One item, from the list's own page: p = {id, …what changes} or {list, section, title, …} for a new one. remove = true takes it off.
create or replace function public.chk_save_item(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.chk_items; l public.chk_lists; before jsonb; iid uuid; s uuid := (nullif(p->>'section', ''))::uuid;
begin
  select * into i from public.chk_items where id = (nullif(p->>'id', ''))::uuid;
  l := public.chk_get(coalesce(i.list_id, (nullif(p->>'list', ''))::uuid), true);
  if l.finished_at is not null then raise exception 'This list is finished. Reopen it first.'; end if;
  if i.id is null and nullif(p->>'id', '') is not null then raise exception 'That item was taken off the list.'; end if;
  if i.id is not null and coalesce((p->>'remove')::boolean, false) then
    delete from public.chk_items where id = i.id;
    perform public.chk_note(l.id, null, 'Took off “' || i.title || '”');
    return jsonb_build_object('alerts', 0);
  end if;
  if s is not null and not exists (select 1 from public.chk_sections where id = s and list_id = l.id) then raise exception 'That section is gone. Reload the page.'; end if;
  if i.id is null and s is null then raise exception 'Pick a section.'; end if;
  before := public.chk_given(l.id);
  iid := public.chk_put_item(l.id, s, case when i.id is null then (select coalesce(max(sort), 0) + 1 from public.chk_items where section_id = s) end, p);
  perform public.chk_note(l.id, iid, case when i.id is null then 'Added it' else 'Changed it' end);
  perform public.chk_tell(l.id, before);
  return jsonb_build_object('id', iid, 'alerts', public.chk_waiting());
end $$;

create or replace function public.chk_finish(p_list uuid, p_reason text default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare l public.chk_lists := public.chk_get(p_list, true); n int;
begin
  if l.finished_at is not null then return; end if;
  select count(*) into n from public.chk_states(l.id) where must and state in ('open','stuck');
  if n > 0 and trim(coalesce(p_reason, '')) = '' then raise exception 'Something needed is still open. Say why you''re finishing anyway.'; end if;
  update public.chk_lists set finished_at = now(), finished_by = auth.uid(), finish_reason = case when n > 0 then left(trim(p_reason), 500) end, next_note = nullif(left(trim(coalesce(p_note, '')), 1000), '') where id = l.id;
  perform public.chk_note(l.id, null, 'Finished the list' || case when n > 0 then ' anyway: ' || trim(p_reason) else '' end);
end $$;
create or replace function public.chk_reopen(p_list uuid)
returns void language plpgsql security definer set search_path = public as $$
declare l public.chk_lists := public.chk_get(p_list, true);
begin
  update public.chk_lists set finished_at = null, finished_by = null, finish_reason = null where id = l.id;
  perform public.chk_note(l.id, null, 'Reopened the list');
end $$;
-- Gives back the photos' paths, for the website to delete.
create or replace function public.chk_delete_list(p_list uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare l public.chk_lists := public.chk_get(p_list, true); f text[];
begin
  if not public.chk_can('delete_lists') then raise exception 'You can''t delete lists. Finish it instead.'; end if;
  select coalesce(array_agg(p.path), '{}') into f from public.chk_photos p join public.chk_items i on i.id = p.item_id where i.list_id = l.id;
  delete from public.chk_lists where id = l.id;
  return f;
end $$;
create or replace function public.chk_remove_photo(p_photo uuid)
returns text language plpgsql security definer set search_path = public as $$
declare f public.chk_photos; l public.chk_lists;
begin
  select * into f from public.chk_photos where id = p_photo;
  if f.id is null then return null; end if;
  select x.* into l from public.chk_lists x join public.chk_items i on i.list_id = x.id where i.id = f.item_id;
  if f.by_id is distinct from auth.uid() and not public.chk_runs(l) then raise exception 'Only whoever added a photo, or runs the list, can remove it.'; end if;
  delete from public.chk_photos where id = f.id;
  perform public.chk_note(l.id, f.item_id, 'Removed a photo');
  return f.path;
end $$;

-- A stuck item as a real task. Tasks decides where this person may add one.
create or replace function public.chk_task_boards()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'subteam', b.subteam) order by b.kind desc, b.name), '[]') from public.tsk_boards b where b.archived_at is null and public.tsk_sees(b.id);
$$;
create or replace function public.chk_make_task(p_item uuid, p_round text, p_board uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.chk_items; l public.chk_lists; m public.chk_marks; r jsonb; n int; tid uuid;
begin
  select * into i from public.chk_items where id = p_item;
  l := public.chk_get(i.list_id);
  select * into m from public.chk_marks where item_id = i.id and round = p_round;
  if m.stuck is null then raise exception 'It isn''t stuck any more.'; end if;
  if m.task_id is not null then raise exception 'It''s already a task.'; end if;
  r := public.tsk_create(jsonb_build_object('board', p_board, 'title', left(case m.stuck when 'lost' then 'Find: ' when 'broken' then 'Fix: ' when 'more' then 'Get more: ' else 'Help with: ' end || i.title, 160),
         'body', concat_ws(E'\n', 'From the checklist “' || l.title || '”.', m.stuck_note)));
  n := coalesce((r->>'n')::int, (r->>'number')::int);
  select t.id into tid from public.tsk_tasks t where t.number = n;
  update public.chk_marks set task_id = tid where item_id = i.id and round = p_round;
  perform public.chk_note(l.id, i.id, 'Made it a task' || coalesce(' (TSK-' || n || ')', ''));
  return jsonb_build_object('n', n, 'task_alerts', coalesce((r->>'alerts')::int, 0));
end $$;

-- ============================================================
-- 8. Templates
-- ============================================================
create or replace function public.chk_clean_payload(j jsonb)
returns jsonb language plpgsql immutable as $$
declare n int;
begin
  select count(*) into n from jsonb_array_elements(coalesce(j->'sections', '[]')) s, jsonb_array_elements(coalesce(s->'items', '[]')) i;
  if n > 400 then raise exception 'A template can have up to 400 items.'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(j->'sections', '[]')) s where trim(coalesce(s->>'name', '')) = '') then raise exception 'Every section needs a name.'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(j->'sections', '[]')) s, jsonb_array_elements(coalesce(s->'items', '[]')) i where trim(coalesce(i->>'title', '')) = '') then raise exception 'Every item needs a name.'; end if;
  return jsonb_build_object('rounds', public.chk_clean_rounds(j->'rounds'), 'sections', coalesce(j->'sections', '[]'));
end $$;
create or replace function public.chk_template_json(t public.chk_templates)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'name', t.name, 'about', t.about, 'rounds', t.payload->'rounds', 'sections', t.payload->'sections', 'offer', t.offer, 'staff_only', t.staff_only, 'assigned_only', t.assigned_only,
    'editors', to_jsonb(t.editors), 'cal', t.calendar_event_id, 'cal_title', (select c.title from public.calendar_events c where c.id = t.calendar_event_id), 'edits', public.chk_edits_template(t),
    'used', (select count(*) from public.chk_lists l where l.template_id = t.id), 'updated_at', t.updated_at,
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('list', q.title, 'at', q.finished_at, 'note', q.next_note) order by q.finished_at desc), '[]')
                from (select l.title, l.finished_at, l.next_note from public.chk_lists l where l.template_id = t.id and l.next_note is not null and l.finished_at is not null and public.chk_sees(l) order by l.finished_at desc limit 3) q));
$$;
create or replace function public.chk_templates_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.chk_can('view') then (select coalesce(jsonb_agg(public.chk_template_json(t) order by lower(t.name)), '[]') from public.chk_templates t where not t.staff_only or public.chk_is_staff()) end;
$$;
-- p: {id?, name, about, rounds, sections, offer, staff_only, assigned_only, editors, cal}
create or replace function public.chk_save_template(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare t public.chk_templates; c uuid := (nullif(p->>'cal', ''))::uuid;
begin
  select * into t from public.chk_templates where id = (nullif(p->>'id', ''))::uuid;
  if t.id is null and nullif(p->>'id', '') is not null then raise exception 'That template was deleted.'; end if;
  if (t.id is null and not public.chk_can('templates')) or (t.id is not null and not public.chk_edits_template(t)) then raise exception 'You can''t change templates. Ask a Lead.'; end if;
  if trim(coalesce(p->>'name', '')) = '' then raise exception 'Give the template a name.'; end if;
  if coalesce((p->>'staff_only')::boolean, false) and not public.chk_is_staff() then raise exception 'Only a mentor or Lead can keep a template to mentors and Leads.'; end if;
  if c is not null and c is distinct from t.calendar_event_id and not public.cal_can_see_event(c, auth.uid()) then raise exception 'That calendar event is gone.'; end if;
  if t.id is null then insert into public.chk_templates (name, created_by) values (left(trim(p->>'name'), 80), auth.uid()) returning * into t; end if;
  update public.chk_templates set name = left(trim(p->>'name'), 80), about = nullif(left(trim(coalesce(p->>'about', '')), 300), ''), payload = public.chk_clean_payload(p),
    offer = coalesce(p->>'offer', offer), staff_only = coalesce((p->>'staff_only')::boolean, staff_only), assigned_only = coalesce((p->>'assigned_only')::boolean, assigned_only),
    -- Someone let in to one template can't let others in.
    editors = case when public.chk_can('templates') and p ? 'editors' then public.chk_ids(p->'editors') else editors end,
    calendar_event_id = case when p ? 'cal' then c else calendar_event_id end, updated_at = now() where id = t.id;
  return t.id;
end $$;
create or replace function public.chk_delete_template(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.chk_templates;
begin
  select * into t from public.chk_templates where id = p_id;
  if t.id is null then return; end if;
  if not public.chk_can('templates') or not public.chk_edits_template(t) then raise exception 'You can''t delete templates.'; end if;
  delete from public.chk_templates where id = p_id;
end $$;

-- A list's items back as a template: over the one it came from, or as a new one. People and due dates stay off it;
-- a template that's replaced keeps its own due rules.
create or replace function public.chk_to_template(p_list uuid, p_over boolean, p_name text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare l public.chk_lists := public.chk_get(p_list); t public.chk_templates; j jsonb;
begin
  select * into t from public.chk_templates where id = l.template_id;
  j := jsonb_build_object('rounds', (select jsonb_agg(jsonb_build_object('id', r.v->>'id', 'name', r.v->>'name', 'due', (select x->'due' from jsonb_array_elements(t.payload->'rounds') x where x->>'id' = r.v->>'id')) order by r.o) from jsonb_array_elements(l.rounds) with ordinality r(v, o)),
    'sections', (select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'subteam', s.subteam, 'who', '[]'::jsonb, 'items', (select coalesce(jsonb_agg(jsonb_build_object('title', i.title, 'count', i.count, 'optional', i.optional, 'photo', i.photo,
        'note', i.note, 'bin', i.bin, 'part', (public.chk_item_json(i))->'part', 'subteam', i.subteam, 'who', '[]'::jsonb, 'assigned_only', i.assigned_only) order by i.sort), '[]') from public.chk_items i where i.section_id = s.id)) order by s.sort), '[]')
      from public.chk_sections s where s.list_id = l.id));
  if p_over then
    if t.id is null then raise exception 'The template it came from was deleted. Save it as a new one.'; end if;
    return public.chk_save_template(public.chk_template_json(t) || j);
  end if;
  return public.chk_save_template(j || jsonb_build_object('name', coalesce(nullif(trim(p_name), ''), l.title), 'assigned_only', l.assigned_only, 'staff_only', l.staff_only));
end $$;

-- ============================================================
-- 9. Lists that start themselves, and reminders (the website's background job)
-- ============================================================
create or replace function public.chk_repeats()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('template', t.id, 'cal', t.calendar_event_id)), '[]') from public.chk_templates t join public.calendar_events c on c.id = t.calendar_event_id where c.status = 'approved';
$$;
-- Makes the list for one date, once. The last date's list, if nobody finished it, is closed so they don't pile up.
create or replace function public.chk_start_auto(p_template uuid, p_occ text, p_start timestamptz, p_end timestamptz)
returns boolean language plpgsql security definer set search_path = public as $$
declare t public.chk_templates; k text := p_template || '/' || p_occ; lid uuid;
begin
  select * into t from public.chk_templates where id = p_template;
  if t.id is null or t.calendar_event_id is null or exists (select 1 from public.chk_lists where auto_key = k) then return false; end if;
  lid := public.chk_new_list(jsonb_build_object('template', t.id, 'title', t.name || ', ' || to_char(p_start at time zone 'America/Chicago', 'FMMon FMDD'), 'cal', t.calendar_event_id, 'occ', p_occ, 'auto', k,
    'rounds', (select jsonb_agg((r.v - 'due') || jsonb_build_object('due', public.chk_due(r.v->'due', p_start, p_end)) order by r.o) from jsonb_array_elements(t.payload->'rounds') with ordinality r(v, o)),
    'sections', (select coalesce(jsonb_agg((s.v - 'id') || jsonb_build_object('items', (select coalesce(jsonb_agg(i.v - 'id' order by i.o), '[]') from jsonb_array_elements(coalesce(s.v->'items', '[]')) with ordinality i(v, o))) order by s.o), '[]') from jsonb_array_elements(t.payload->'sections') with ordinality s(v, o)),
    'staff_only', t.staff_only, 'assigned_only', t.assigned_only), t.created_by);
  perform public.chk_note(lid, null, 'Started by itself from ' || t.name);
  update public.chk_lists set finished_at = now(), finish_reason = 'The next one started.' where template_id = t.id and auto_key is not null and id <> lid and finished_at is null;
  perform public.chk_tell(lid, '{}');
  return true;
end $$;

-- People with something open: the day before, and again shortly before. When a round is due with something needed still
-- open, whoever runs the list and the Leads hear about it. A sub-team's items go to that sub-team's lead.
create or replace function public.chk_remind()
returns void language plpgsql security definer set search_path = public as $$
declare l public.chk_lists; r jsonb; cfg public.chk_settings; due timestamptz; k text; m record; n int; names text; b uuid; w text;
begin
  select * into cfg from public.chk_settings;
  for l in select * from public.chk_lists where finished_at is null loop
    for r in select * from jsonb_array_elements(public.chk_rounds(l)) loop
      due := (r->>'due')::timestamptz;
      continue when due is null or due < now() - interval '12 hours' or due > now() + interval '1 day';
      k := case when due <= now() then 'late' when cfg.remind_hours > 0 and due <= now() + make_interval(hours => cfg.remind_hours) then 'soon'
                when cfg.remind_day and l.created_at < now() - interval '2 hours' then 'day' end;
      continue when k is null;
      insert into public.chk_reminded (list_id, round, kind) values (l.id, r->>'id', k) on conflict do nothing;
      continue when not found;
      w := to_char(due at time zone 'America/Chicago', 'FMDy, FMMon FMDD, FMHH12:MI AM');
      if k = 'late' then
        continue when (r->>'must')::int = 0;
        select count(*), string_agg(i.title, ', ' order by i.sort) into n, names from public.chk_states(l.id) s join public.chk_items i on i.id = s.item_id where s.round = r->>'id' and s.must and s.state in ('open','stuck');
        for b in select * from public.chk_bosses(l) union select p.id from public.profiles p where p.role = 'lead' and p.status = 'active' loop
          perform public.chk_alert(b, 'late', l.id, null, n || ' still open: ' || l.title, (r->>'name') || ' was due ' || w || '. ' || left(names, 250));
        end loop;
      else
        for m in select q.who, count(*) n, string_agg(q.title, ', ' order by q.sort) names from (
            select i.title, i.sort, x.who from public.chk_states(l.id) s join public.chk_items i on i.id = s.item_id join public.chk_sections c on c.id = i.section_id
              cross join lateral (
                select p.member_id who from public.chk_item_people p where p.item_id = i.id
                union select p.member_id from public.chk_section_people p where p.section_id = c.id and i.subteam is null and not exists (select 1 from public.chk_item_people z where z.item_id = i.id)
                union select g.id from public.profiles g where g.status = 'active' and g.role = 'student' and g.student_title = 'subteam_lead'
                   and coalesce(i.subteam, case when not exists (select 1 from public.chk_item_people z where z.item_id = i.id) and not exists (select 1 from public.chk_section_people z where z.section_id = c.id) then c.subteam end) = any (g.subteams)) x
             where s.round = r->>'id' and s.state in ('open','stuck')) q group by q.who loop
          perform public.chk_alert(m.who, 'due', l.id, null, m.n || ' left for you: ' || l.title, (r->>'name') || ' is due ' || w || '. ' || left(m.names, 250));
        end loop;
      end if;
    end loop;
  end loop;
end $$;
create or replace function public.chk_alert_batch()
returns jsonb language sql security definer set search_path = public as $$
  with took as (
    update public.chk_alerts a set sent_at = now() from (select id from public.chk_alerts where sent_at is null order by id limit 300 for update skip locked) w where a.id = w.id returning a.*),
  old as (delete from public.chk_alerts where sent_at < now() - interval '30 days')
  select coalesce(jsonb_agg(jsonb_build_object('to', user_id, 'kind', kind, 'title', title, 'message', message, 'list', list_id, 'item', item_id) order by id), '[]') from took;
$$;
create or replace function public.chk_save_settings(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.chk_can('settings') then raise exception 'You can''t change the settings.'; end if;
  update public.chk_settings set assigned_only = coalesce((p->>'assigned_only')::boolean, assigned_only), remind_day = coalesce((p->>'remind_day')::boolean, remind_day),
    remind_hours = least(12, greatest(0, coalesce((p->>'remind_hours')::int, remind_hours))), updated_at = now() where id;
end $$;

-- ============================================================
-- 10. The buildspace screen
-- ============================================================
-- One list as the projector shows it. People show as a first name and last initial, as on the other screens.
create or replace function public.chk_tv_list(l public.chk_lists)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', l.id, 'title', l.title, 'rounds', public.chk_rounds(l), 'cur', public.chk_cur(l), 'finished', l.finished_at is not null) || public.chk_about(l) || jsonb_build_object(
    'sections', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'who', coalesce((select string_agg(public.chk_name(p.member_id), ', ') from public.chk_section_people p where p.section_id = s.id), s.subteam)) order by s.sort, s.name), '[]') from public.chk_sections s where s.list_id = l.id),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'section', i.section_id, 'title', i.title, 'count', i.count, 'optional', i.optional,
        'bin', coalesce(i.bin, (select o.code from public.inv_parts p join public.inv_locations o on o.id = p.default_location_id where p.id = i.part_id)),
        'who', coalesce((select string_agg(public.chk_name(p.member_id), ', ') from public.chk_item_people p where p.item_id = i.id), i.subteam),
        'marks', (select jsonb_object_agg(s.round, jsonb_strip_nulls(jsonb_build_object('state', s.state, 'qty', m.qty, 'by', case when m.by_id is not null then public.chk_name(m.by_id) end, 'at', m.at, 'stuck', m.stuck, 'note', m.stuck_note, 'sby', case when m.stuck_by is not null then public.chk_name(m.stuck_by) end)))
                    from public.chk_states(l.id) s left join public.chk_marks m on m.item_id = s.item_id and m.round = s.round where s.item_id = i.id)) order by i.sort, i.title), '[]') from public.chk_items i where i.list_id = l.id));
$$;
create or replace function public.chk_tv(p_token text default null, p_list uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.chk_screens; l public.chk_lists;
begin
  if p_list is not null then
    select * into l from public.chk_lists where id = p_list;
    if l.id is null or not public.chk_sees(l) then return jsonb_build_object('ok', false); end if;
    return jsonb_build_object('ok', true, 'seconds', 30, 'lists', jsonb_build_array(public.chk_tv_list(l)));
  end if;
  select * into s from public.chk_screens where token_hash = encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex');
  if s.id is null then return jsonb_build_object('ok', false); end if;
  if s.last_seen_at is null or s.last_seen_at < now() - interval '5 minutes' then update public.chk_screens set last_seen_at = now() where id = s.id; end if;
  return jsonb_build_object('ok', true, 'name', s.name, 'seconds', s.seconds, 'lists', (select coalesce(jsonb_agg(public.chk_tv_list(x) order by array_position(s.lists, x.id), public.chk_cur_due(x) nulls last, x.created_at), '[]')
    from public.chk_lists x where not x.staff_only and not x.people_only and x.finished_at is null and (cardinality(s.lists) = 0 or x.id = any (s.lists))));
end $$;
create or replace function public.chk_screen_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.chk_can('screens') then jsonb_build_object(
    'screens', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'lists', to_jsonb(lists), 'seconds', seconds, 'paired', token_hash is not null, 'seen', last_seen_at) order by created_at), '[]') from public.chk_screens),
    'lists', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title) order by l.created_at desc), '[]') from public.chk_lists l where l.finished_at is null and not l.staff_only and not l.people_only and public.chk_sees(l))) end;
$$;
create or replace function public.chk_save_screen(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare i uuid := (nullif(p->>'id', ''))::uuid; ls uuid[] := '{}';
begin
  if not public.chk_can('screens') then raise exception 'You can''t set up screens.'; end if;
  if trim(coalesce(p->>'name', '')) = '' then raise exception 'Give the screen a name.'; end if;
  select coalesce(array_agg(l.id), '{}') into ls from public.chk_lists l where l.id = any (public.chk_ids(p->'lists')) and not l.staff_only and not l.people_only and public.chk_sees(l);
  if i is null then insert into public.chk_screens (name, lists, seconds, created_by) values (left(trim(p->>'name'), 60), ls, least(600, greatest(10, coalesce((p->>'seconds')::int, 30))), auth.uid()) returning id into i;
  else update public.chk_screens set name = left(trim(p->>'name'), 60), lists = ls, seconds = least(600, greatest(10, coalesce((p->>'seconds')::int, seconds))) where id = i; end if;
  return i;
end $$;
create or replace function public.chk_screen_code(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare code text;
begin
  if not public.chk_can('screens') then raise exception 'You can''t set up screens.'; end if;
  loop
    code := lpad((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000)::text, 6, '0');
    exit when not exists (select 1 from public.chk_screens where pair_code = code and pair_expires > now());
  end loop;
  update public.chk_screens set pair_code = code, pair_expires = now() + interval '15 minutes', token_hash = null where id = p_id;
  if not found then raise exception 'That screen was removed.'; end if;
  return code;
end $$;
create or replace function public.chk_delete_screen(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.chk_can('screens') then raise exception 'You can''t set up screens.'; end if;
  delete from public.chk_screens where id = p_id;
end $$;
-- Not signed in: the screen trades its code for a token, then reads with that.
create or replace function public.chk_screen_pair(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.chk_screens; tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  select * into s from public.chk_screens where pair_code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g') and pair_expires > now() for update;
  if s.id is null then return jsonb_build_object('ok', false, 'error', 'That code is wrong or has expired. Make a new one in Checklists, under Admin → Buildspace screen.'); end if;
  update public.chk_screens set token_hash = encode(extensions.digest(convert_to(tok, 'UTF8'), 'sha256'), 'hex'), pair_code = null, pair_expires = null, last_seen_at = now() where id = s.id;
  return jsonb_build_object('ok', true, 'token', tok);
end $$;

-- ============================================================
-- 11. RLS and who may call what
-- ============================================================
do $$
declare t text;
begin
  foreach t in array array['chk_perms','chk_role_defaults','chk_perm_overrides','chk_settings','chk_templates','chk_lists','chk_runners','chk_sections','chk_section_people','chk_items','chk_item_people',
    'chk_marks','chk_photos','chk_log','chk_alerts','chk_reminded','chk_screens'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
drop policy if exists "read perms" on public.chk_perms;
create policy "read perms" on public.chk_perms for select using (public.is_active_member());
drop policy if exists "read role defaults" on public.chk_role_defaults;
create policy "read role defaults" on public.chk_role_defaults for select using (public.is_active_member());
drop policy if exists "edit role defaults" on public.chk_role_defaults;
create policy "edit role defaults" on public.chk_role_defaults for all
  using (public.chk_can('manage_permissions') and role_key <> 'team_admin') with check (public.chk_can('manage_permissions') and role_key <> 'team_admin');
drop policy if exists "read overrides" on public.chk_perm_overrides;
create policy "read overrides" on public.chk_perm_overrides for select using (user_id = auth.uid() or public.chk_can('manage_permissions'));
drop policy if exists "edit overrides" on public.chk_perm_overrides;
create policy "edit overrides" on public.chk_perm_overrides for all
  using (public.chk_can('manage_permissions')) with check (public.chk_can('manage_permissions'));

do $$
declare f record;
  open_fns text[] := array['chk_can','chk_my_perms','chk_my_counts','chk_boot','chk_home','chk_my_items','chk_list','chk_history','chk_finished','chk_event','chk_calendar','chk_choices','chk_cal_info','chk_find_parts',
    'chk_send','chk_start','chk_save_list','chk_save_item','chk_finish','chk_reopen','chk_delete_list','chk_remove_photo','chk_task_boards','chk_make_task',
    'chk_templates_list','chk_save_template','chk_delete_template','chk_to_template','chk_save_settings','chk_tv','chk_screen_list','chk_save_screen','chk_screen_code','chk_delete_screen','chk_screen_pair','chk_sees_item','chk_ticks_id'];
  anon_fns text[] := array['chk_tv','chk_screen_pair'];   -- a paired screen has no sign-in
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'chk\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (open_fns) then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.proname = any (anon_fns) then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;

-- ============================================================
-- 12. Settings, and who changed which permission (0092, 0097, 0104)
-- ============================================================
drop trigger if exists perm_log on public.chk_role_defaults;
create trigger perm_log after insert or delete on public.chk_role_defaults for each row execute function public.perm_log_role('checklists');
drop trigger if exists perm_log on public.chk_perm_overrides;
create trigger perm_log after insert or update or delete on public.chk_perm_overrides for each row execute function public.perm_log_person('checklists');

-- As in 0104, plus Checklists.
create or replace function public.settings_scope()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'calendar',      array(select w from unnest(array['manage_permissions','manage_categories','manage_groups']) w
                            where public.has_cal_perm(w) and exists (select 1 from public.calendar_user_permissions u where u.user_id = auth.uid() and u.permission = w)),
    'sponsors',      array(select w from unnest(array['settings','manage_permissions']) w where public.funding_can(w)),
    'inventory',     array(select w from unnest(array['settings','manage_categories','manage_locations','delete_parts','manage_permissions']) w where public.inv_can(w)),
    'attendance',    array(select w from unnest(array['settings','manage_permissions','hide_board','use']) w where public.att_can(w)),
    'events',        array(select w from unnest(array['settings','manage_permissions']) w where public.evt_can(w)),
    'scouting',      array(select w from unnest(array['pit_setup','give_drive_badge','manage_permissions']) w where public.sct_can(w)),
    'documentation', array(select w from unnest(array['folders','manage_permissions']) w where public.doc_can(w)),
    'training',      array(select w from unnest(array['settings','manage_areas','manage_permissions','take']) w where public.trn_can(w)),
    'tasks',         array(select w from unnest(array['settings','manage_permissions']) w where public.tsk_can(w)),
    'purchases',     array(select w from unnest(array['settings','grant_access','manage_permissions']) w where public.pur_can(w)),
    'finances',      array(select w from unnest(array['settings','manage_budget','grant_access','manage_permissions']) w where public.fin_can(w)),
    'checklists',    array(select w from unnest(array['settings','manage_permissions']) w where public.chk_can(w)),
    'dashboard',     array(select w from unnest(array['manage_permissions']) w where public.dash_can(w))
  );
$$;

create or replace function public.settings_person(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles;
  a record;
  v_rows jsonb;
  -- "Student leaders and selected students only" in Purchases: plain students' Submit is off whatever the grid says.
  v_limited boolean;
  allowed boolean;
  res jsonb := '{}'::jsonb;
begin
  select * into p from public.profiles where id = p_user and status <> 'disabled';
  if not found then return null; end if;

  v_limited := public.funding_role_key(p) = 'student' and coalesce((select submit_mode from public.pur_settings limit 1) = 'selected', false);

  if public.has_cal_perm('manage_permissions')
     and exists (select 1 from public.calendar_user_permissions u where u.user_id = auth.uid() and u.permission = 'manage_permissions') then
    select jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'description', c.description, 'grp', 'working', 'role', null,
        'allow', exists (select 1 from public.calendar_user_permissions u where u.user_id = p_user and u.permission = c.key), 'expires_on', null) order by c.sort)
      into v_rows from public.calendar_permissions c;
    res := res || jsonb_build_object('calendar', coalesce(v_rows, '[]'::jsonb));
  end if;

  for a in select * from (values
      ('sponsors','funding','funding_role_key'), ('inventory','inv','funding_role_key'), ('attendance','att','funding_role_key'),
      ('events','evt','evt_role_key'), ('scouting','sct','evt_role_key'), ('documentation','doc','evt_role_key'),
      ('training','trn','funding_role_key'), ('tasks','tsk','evt_role_key'), ('purchases','pur','funding_role_key'), ('finances','fin','funding_role_key'),
      ('dashboard','dash','evt_role_key'), ('checklists','chk','evt_role_key')
    ) v(app, pre, rolefn)
  loop
    execute format('select public.%I(''manage_permissions'')', a.pre || '_can') into allowed;
    continue when not coalesce(allowed, false);
    execute format($q$
      select jsonb_agg(jsonb_build_object('key', d.key, 'label', d.label, 'description', d.description, 'grp', d.grp,
          'role', exists (select 1 from public.%1$I r where (r.role_key = public.%2$I($1) or ($3 and r.role_key = 'drive_team')) and r.perm = d.key) and not ($2 and d.key = 'submit'),
          'allow', o.allow, 'expires_on', o.expires_on) order by d.sort)
        from public.%3$I d
        left join public.%4$I o on o.user_id = $1.id and o.perm = d.key and (o.expires_on is null or o.expires_on >= current_date)
    $q$, a.pre || '_role_defaults', a.rolefn, a.pre || '_perms', a.pre || '_perm_overrides') into v_rows using p, v_limited and a.app = 'purchases', a.app = 'scouting' and p.is_drive_team;
    res := res || jsonb_build_object(a.app, coalesce(v_rows, '[]'::jsonb));
  end loop;
  return res;
end $$;

-- As in 0097, plus Checklists.
create or replace function public.settings_history(p jsonb default '{}'::jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  with scope as (select public.settings_scope() s),
  apps as (
    select e.key app from scope, jsonb_each(scope.s) e where e.value ? 'manage_permissions'
    union all select 'profile' where public.is_lead()
  ),
  labels as (
    select 'calendar' app, key, label from public.calendar_permissions
    union all select 'sponsors', key, label from public.funding_perms
    union all select 'inventory', key, label from public.inv_perms
    union all select 'attendance', key, label from public.att_perms
    union all select 'events', key, label from public.evt_perms
    union all select 'scouting', key, label from public.sct_perms
    union all select 'documentation', key, label from public.doc_perms
    union all select 'training', key, label from public.trn_perms
    union all select 'tasks', key, label from public.tsk_perms
    union all select 'purchases', key, label from public.pur_perms
    union all select 'finances', key, label from public.fin_perms
    union all select 'dashboard', key, label from public.dash_perms
    union all select 'checklists', key, label from public.chk_perms
  ),
  rows as (
    select l.* from public.perm_log l join apps on apps.app = l.app
     where (p->>'app' is null or l.app = p->>'app')
       and (p->>'user' is null or l.user_id = (p->>'user')::uuid)
       and (p->>'before' is null or l.id < (p->>'before')::bigint)
     order by l.id desc limit 100
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'at', r.at, 'by', coalesce(b.full_name, b.username), 'app', r.app,
      'user_id', r.user_id, 'person', coalesce(u.full_name, u.username), 'role_key', r.role_key, 'perm', r.perm, 'label', coalesce(l.label, r.perm),
      'was', r.was, 'now', r.now, 'until', r.until, 'note', r.note) order by r.id desc), '[]'::jsonb)
    from rows r
    left join public.profiles b on b.id = r.by
    left join public.profiles u on u.id = r.user_id
    left join labels l on l.app = r.app and l.key = r.perm;
$$;

-- ============================================================
-- 13. Photos: kept in Google Drive like other uploads (0089, 0090). Path: items/<item>/<random>-<name>
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('checklists', 'checklists', false, 26214400, null) on conflict (id) do nothing;
insert into public.file_rules (bucket, max_bytes, mime_types) values ('checklists', 26214400, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (bucket) do update set max_bytes = excluded.max_bytes, mime_types = excluded.mime_types;
alter table public.app_files drop constraint if exists app_files_bucket_check;
alter table public.app_files add constraint app_files_bucket_check check (bucket in ('training','funding','purchases','finance','checklists'));
drop policy if exists "checklists read" on storage.objects;
create policy "checklists read" on storage.objects for select to authenticated using (bucket_id = 'checklists' and public.chk_sees_item(public.funding_path_id(name, 'items')));
drop policy if exists "checklists upload" on storage.objects;
create policy "checklists upload" on storage.objects for insert to authenticated with check (bucket_id = 'checklists' and public.chk_ticks_id(public.funding_path_id(name, 'items')));

-- As in 0104, plus the 'checklists' bucket.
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

    when 'checklists' then case p_op
      when 'select' then public.chk_sees_item(public.funding_path_id(p_name, 'items'))
      when 'insert' then public.chk_ticks_id(public.funding_path_id(p_name, 'items'))
      else false end   -- the website deletes them, after chk_remove_photo or chk_delete_list

    when 'tasks' then case p_op
      when 'select' then public.tsk_sees_task(public.funding_path_id(p_name, 'tasks'))
      when 'insert' then public.tsk_works(public.funding_path_id(p_name, 'tasks'))
      else false end

    when 'scouting' then case p_op
      when 'select' then public.sct_file_ok(p_name, false)
      when 'insert' then public.sct_file_ok(p_name, true)
      else false end

    when 'documentation' then public.doc_file_can(p_name, p_op)

    else false end, false);
$$;

-- As in 0090, plus Checklists.
create or replace function public.app_file_place(p_bucket text, p_path text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case
    when p_bucket = 'training' and p_path like 'modules/%' then
      (select jsonb_build_object('who', 'open', 'grp', 'training/' || m.id, 'dirs', jsonb_build_array('Training', m.title)) from public.trn_modules m where m.id = public.funding_path_id(p_path, 'modules'))
    when p_bucket = 'training' and p_path like 'evidence/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'training/evidence', 'dirs', jsonb_build_array('Training', 'Hands-on task photos')) from public.trn_modules m where m.id = public.funding_path_id(p_path, 'evidence'))
    when p_bucket = 'funding' and p_path like 'items/%' then
      -- The private folder is open to more people than a confidential record is.
      (select jsonb_build_object('who', case when i.confidential then 'team' else 'some' end, 'grp', 'funding/' || i.id, 'dirs', jsonb_build_array('Grants & Sponsors', i.season, f.name || ' - ' || i.title))
         from public.funding_items i join public.funders f on f.id = i.funder_id where i.id = public.funding_path_id(p_path, 'items'))
    when p_bucket = 'funding' and p_path like 'funders/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'funding/logos', 'dirs', jsonb_build_array('Grants & Sponsors', 'Logos')) from public.funders f where f.id = public.funding_path_id(p_path, 'funders'))
    -- Purchases and Finances: money and names, so always the private folder. 'pre' goes in front of the file's name in
    -- Drive, because a folder full of IMG_1234.jpg is no use to anyone.
    when p_bucket = 'purchases' and p_path like 'requests/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'purchases/' || r.id, 'dirs', jsonb_build_array('Purchases', coalesce(r.season, public.fin_season_for(current_date)), 'P-' || lpad(r.num::text, greatest(4, length(r.num::text)), '0') || ' ' || r.title))
         from public.pur_requests r where r.id = public.funding_path_id(p_path, 'requests'))
    when p_bucket = 'purchases' and p_path like 'orders/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'purchases/orders/' || public.fin_season_for(o.placed_on), 'dirs', jsonb_build_array('Purchases', public.fin_season_for(o.placed_on), 'Orders'),
          'pre', concat_ws(' ', o.placed_on, v.name, o.order_no))
         from public.pur_orders o left join public.pur_vendors v on v.id = o.vendor_id where o.id = public.funding_path_id(p_path, 'orders'))
    when p_bucket = 'purchases' and p_path like 'vendors/%' then
      -- A merged vendor is gone, but the certificate can still be in use.
      (select jsonb_build_object('who', 'some', 'grp', 'purchases/vendors', 'dirs', jsonb_build_array('Purchases', 'Tax certificates'), 'pre', (select v.name from public.pur_vendors v where v.id = x.id))
         from (select public.funding_path_id(p_path, 'vendors') as id) x where x.id is not null)
    when p_bucket = 'finance' and p_path like 'receipts/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'finance/' || e.season, 'dirs', jsonb_build_array('Finances', e.season, 'Receipts'), 'pre', concat_ws(' ', e.spent_on, coalesce(nullif(trim(e.vendor), ''), left(e.description, 60))))
         from public.fin_expenses e where e.id = public.funding_path_id(p_path, 'receipts'))
    when p_bucket = 'checklists' and p_path like 'items/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'checklists/' || l.id, 'dirs', jsonb_build_array('Checklists', l.title), 'pre', i.title)
         from public.chk_items i join public.chk_lists l on l.id = i.list_id where i.id = public.funding_path_id(p_path, 'items'))
  end;
$$;

create or replace function public.app_file_check(p_bucket text, p_path text, p_mime text, p_size bigint)
returns text language sql stable security definer set search_path = public as $$
  select case
    when p_bucket not in ('training','funding','purchases','finance','checklists') or p_path ~ '\.\.' or length(p_path) > 400 or not public.file_can(p_bucket, p_path, 'insert') then 'You can''t add files here.'
    when p_size <= 0 then 'That file is empty.'
    when p_size > r.max_bytes then 'That file is too big. The limit is ' || r.max_bytes / 1048576 || ' MB.'
    when cardinality(r.mime_types) > 0 and not p_mime = any (r.mime_types) then 'That kind of file can''t be added here.'
  end from (select 1) one left join public.file_rules r on r.bucket = p_bucket;
$$;

create or replace function public.app_old_files(p_skip text[], p_limit int)
returns table (bucket text, path text) language sql stable security definer set search_path = public as $$
  select o.bucket_id, o.name from storage.objects o
   where o.bucket_id in ('training','funding','purchases','finance','checklists') and o.created_at < now() - interval '2 hours' and not (o.bucket_id || '/' || o.name) = any (p_skip)
     and public.app_file_place(o.bucket_id, o.name) is not null
   order by o.created_at limit p_limit;
$$;

-- ============================================================
-- 14. Starter templates, once. Change or delete them like any other.
-- ============================================================
do $$
begin
  if not (select seeded from public.chk_settings) then
    insert into public.chk_templates (name, about, offer, payload) values
      ('Comp pack-up', 'Everything that goes to a competition, and has to come back.', 'competition', '{"rounds": [{"id": "r1", "name": "Pack", "due": {"from": "start", "days": -1, "time": "20:00"}}, {"id": "r2", "name": "Load trailer", "due": {"from": "start", "days": 0, "time": "06:00"}}, {"id": "r3", "name": "Bring home", "due": {"from": "end", "days": 0, "time": null}}], "sections": [{"name": "Robot and cart", "subteam": "Mechanical", "who": [], "items": [{"title": "Robot", "count": 1, "optional": false, "photo": false}, {"title": "Bumpers, red and blue", "count": 2, "optional": false, "photo": false}, {"title": "Robot cart", "count": 1, "optional": false, "photo": false}, {"title": "Robot cover", "count": 1, "optional": false, "photo": false}, {"title": "Ratchet straps", "count": 4, "optional": false, "photo": false}, {"title": "Wheel chocks", "count": 2, "optional": true, "photo": false}]}, {"name": "Pit tools", "subteam": "Mechanical", "who": [], "items": [{"title": "Impact driver and 2 batteries", "count": 1, "optional": false, "photo": false}, {"title": "Hex keys, metric and inch", "count": 1, "optional": false, "photo": false}, {"title": "Torque wrench", "count": 1, "optional": false, "photo": false}, {"title": "Soldering iron and solder", "count": 1, "optional": false, "photo": false}, {"title": "Rivet gun and rivets", "count": 1, "optional": false, "photo": false}, {"title": "Drill bits and taps", "count": 1, "optional": false, "photo": false}, {"title": "Work lights", "count": 2, "optional": false, "photo": false}, {"title": "Shop vac", "count": 1, "optional": false, "photo": false}, {"title": "Pit table cover", "count": 1, "optional": true, "photo": false}]}, {"name": "Power and batteries", "subteam": "Electrical", "who": [], "items": [{"title": "Robot batteries", "count": 8, "optional": false, "photo": true, "note": "Strapped into the battery cart"}, {"title": "Battery cart", "count": 1, "optional": false, "photo": false}, {"title": "Chargers", "count": 3, "optional": false, "photo": false}, {"title": "Battery tester", "count": 1, "optional": false, "photo": false}, {"title": "Extension cords", "count": 3, "optional": false, "photo": false}, {"title": "Power strip", "count": 1, "optional": false, "photo": false}, {"title": "Spare SB50 connectors", "count": 10, "optional": false, "photo": false}]}, {"name": "Driver station", "subteam": "Programming", "who": [], "items": [{"title": "Driver station laptop", "count": 1, "optional": false, "photo": false}, {"title": "Laptop charger", "count": 1, "optional": false, "photo": false}, {"title": "Driver station board", "count": 1, "optional": false, "photo": false}, {"title": "Controllers", "count": 2, "optional": false, "photo": false}, {"title": "Spare controller", "count": 1, "optional": false, "photo": false}, {"title": "Ethernet cable and USB cables", "count": 1, "optional": false, "photo": false}]}, {"name": "Spare parts", "subteam": "Mechanical", "who": [], "items": [{"title": "Spare motors", "count": 2, "optional": false, "photo": false}, {"title": "Spare motor controllers", "count": 2, "optional": false, "photo": false}, {"title": "Chain, belts and links", "count": 1, "optional": false, "photo": false}, {"title": "Bolts and nuts", "count": 1, "optional": false, "photo": false}, {"title": "Zip ties", "count": 1, "optional": false, "photo": false}, {"title": "Bearings and shafts", "count": 1, "optional": false, "photo": false}, {"title": "Polycarbonate sheet", "count": 1, "optional": false, "photo": false}, {"title": "3D printed spares", "count": 1, "optional": true, "photo": false}]}, {"name": "Business and safety", "subteam": "Business", "who": [], "items": [{"title": "Safety glasses", "count": 20, "optional": false, "photo": false}, {"title": "First aid kit", "count": 1, "optional": false, "photo": false}, {"title": "Team banner", "count": 1, "optional": false, "photo": false}, {"title": "Buttons and giveaways", "count": 1, "optional": true, "photo": false}, {"title": "Judging binder", "count": 1, "optional": false, "photo": false}, {"title": "Snacks and water", "count": 1, "optional": true, "photo": false}]}]}'::jsonb),
      ('Robot inspection prep', 'Check these before you get in the inspection line.', 'competition', '{"rounds": [{"id": "r1", "name": "Checked", "due": {"from": "start", "days": -1, "time": "18:00"}}], "sections": [{"name": "Robot", "subteam": "Mechanical", "who": [], "items": [{"title": "Weighed, under the limit", "count": 1, "optional": false, "photo": false}, {"title": "Fits inside the starting size", "count": 1, "optional": false, "photo": false}, {"title": "No sharp edges", "count": 1, "optional": false, "photo": false}, {"title": "Bumpers fit, with the right numbers", "count": 1, "optional": false, "photo": false}, {"title": "Everything that stores energy can be let down safely", "count": 1, "optional": false, "photo": false}]}, {"name": "Electrical", "subteam": "Electrical", "who": [], "items": [{"title": "Main breaker is easy to reach", "count": 1, "optional": false, "photo": false}, {"title": "Battery is strapped down", "count": 1, "optional": false, "photo": false}, {"title": "Wires are the right size for their breakers", "count": 1, "optional": false, "photo": false}, {"title": "No bare wire or loose connectors", "count": 1, "optional": false, "photo": false}, {"title": "Robot signal light is easy to see", "count": 1, "optional": false, "photo": false}]}, {"name": "Software and paperwork", "subteam": "Programming", "who": [], "items": [{"title": "Robot software is this season''s version", "count": 1, "optional": false, "photo": false}, {"title": "Driver station software is up to date", "count": 1, "optional": false, "photo": false}, {"title": "Radio is set up for the event", "count": 1, "optional": false, "photo": false}, {"title": "Parts and cost list is ready to show", "count": 1, "optional": false, "photo": false}]}]}'::jsonb),
      ('Pit set-up and tear-down', 'Putting the pit together, and taking it apart.', 'competition', '{"rounds": [{"id": "r1", "name": "Set up", "due": {"from": "start", "days": 0, "time": "08:00"}}, {"id": "r2", "name": "Tear down", "due": {"from": "end", "days": 0, "time": null}}], "sections": [{"name": "Pit", "subteam": "Mechanical", "who": [], "items": [{"title": "Floor and tables", "count": 1, "optional": false, "photo": false}, {"title": "Tool chest in place", "count": 1, "optional": false, "photo": false}, {"title": "Shelves and bins", "count": 1, "optional": false, "photo": false}, {"title": "Work lights", "count": 1, "optional": false, "photo": false}, {"title": "Canopy or frame", "count": 1, "optional": true, "photo": false}]}, {"name": "Power", "subteam": "Electrical", "who": [], "items": [{"title": "Power strip and cords taped down", "count": 1, "optional": false, "photo": false}, {"title": "Battery charging station", "count": 1, "optional": false, "photo": false}, {"title": "Pit screen or monitor", "count": 1, "optional": false, "photo": false}]}, {"name": "Looks and safety", "subteam": "Business", "who": [], "items": [{"title": "Banner up", "count": 1, "optional": false, "photo": false}, {"title": "Safety glasses at the front", "count": 1, "optional": false, "photo": false}, {"title": "First aid kit and fire extinguisher easy to see", "count": 1, "optional": false, "photo": false}, {"title": "Giveaways and handouts", "count": 1, "optional": false, "photo": false}, {"title": "Floor swept", "count": 1, "optional": false, "photo": false}]}]}'::jsonb),
      ('Outreach kit', 'For demos, fairs and school visits.', 'outreach', '{"rounds": [{"id": "r1", "name": "Pack", "due": {"from": "start", "days": -1, "time": "20:00"}}, {"id": "r2", "name": "Bring home", "due": {"from": "end", "days": 0, "time": null}}], "sections": [{"name": "Table", "subteam": "Business", "who": [], "items": [{"title": "Tablecloth", "count": 1, "optional": false, "photo": false}, {"title": "Team banner", "count": 1, "optional": false, "photo": false}, {"title": "Flyers and sponsor sheet", "count": 1, "optional": false, "photo": false}, {"title": "Sign-up sheet or tablet", "count": 1, "optional": false, "photo": false}, {"title": "Buttons and giveaways", "count": 1, "optional": false, "photo": false}, {"title": "Folding table", "count": 1, "optional": true, "photo": false}, {"title": "Folding chairs", "count": 4, "optional": true, "photo": false}]}, {"name": "Demo robot", "subteam": "Mechanical", "who": [], "items": [{"title": "Demo robot", "count": 1, "optional": false, "photo": false}, {"title": "Driver station and controller", "count": 1, "optional": false, "photo": false}, {"title": "Charged batteries", "count": 3, "optional": false, "photo": false}, {"title": "Battery charger", "count": 1, "optional": false, "photo": false}, {"title": "Game pieces", "count": 1, "optional": false, "photo": false}, {"title": "Basic tool bag", "count": 1, "optional": false, "photo": false}]}, {"name": "People", "subteam": "Business", "who": [], "items": [{"title": "Team shirts", "count": 1, "optional": false, "photo": false, "note": "Everyone wears theirs"}, {"title": "Safety glasses", "count": 6, "optional": false, "photo": false}, {"title": "First aid kit", "count": 1, "optional": false, "photo": false}]}]}'::jsonb),
      ('Shop close-down', 'The last ten minutes of every meeting. Pick the meeting it goes with, and a new list starts itself each time.', 'none', '{"rounds": [{"id": "r1", "name": "Done", "due": {"from": "end", "days": 0, "time": null}}], "sections": [{"name": "Machines", "subteam": "Mechanical", "who": [], "items": [{"title": "Machines off and unplugged", "count": 1, "optional": false, "photo": false}, {"title": "Compressor off", "count": 1, "optional": false, "photo": false, "note": "And drain the tank"}, {"title": "Tools back where they live", "count": 1, "optional": false, "photo": false}, {"title": "Floor swept", "count": 1, "optional": false, "photo": false}]}, {"name": "Power", "subteam": "Electrical", "who": [], "items": [{"title": "Batteries on the chargers", "count": 1, "optional": false, "photo": false}, {"title": "Soldering irons off", "count": 1, "optional": false, "photo": false}]}, {"name": "Last one out", "subteam": null, "who": [], "items": [{"title": "Trash out", "count": 1, "optional": false, "photo": false}, {"title": "Lights and fans off", "count": 1, "optional": false, "photo": false}, {"title": "Doors locked", "count": 1, "optional": false, "photo": false}]}]}'::jsonb);
    update public.chk_settings set seeded = true where id;
  end if;
end $$;

notify pgrst, 'reload schema';
