-- Team Events app v1 (portal /portal/events). Replaces the Service / Outreach placeholder.
-- Run after 0049_recruit_accounts.sql. Safe to run more than once.
--
-- A team event is a Calendar event (one date) with a sign-up sheet: shifts, roles,
-- waitlist, parent OK. On the day the organizer checks people in (tapping names or
-- showing a rotating QR). Marking the crew list Done turns check-ins into approved
-- Attendance sessions (kind 'event', tagged with the hour type), so service,
-- outreach and competition hours show up in Attendance / Hours. Photos and videos
-- go straight to the team's Google Drive; only their Drive ids are kept here.
--
-- Writes go through the security definer functions below or through server
-- actions with the service role after a permission check. RLS covers every read.

do $$
begin
  if to_regprocedure('public.funding_role_key(public.profiles)') is null then
    raise exception 'Run 0011_funding.sql first: Team Events uses funding_role_key().';
  end if;
  if to_regprocedure('public.att_code_for(text,bigint)') is null or to_regclass('public.att_fix_requests') is null then
    raise exception 'Run the Attendance migrations (0029 to 0048) first.';
  end if;
  if to_regclass('public.trn_member_badges') is null then
    raise exception 'Run 0027_training_v3.sql first: roles can require a Training badge.';
  end if;
end $$;

-- ============================================================
-- 1. Permissions (same shape as the other apps, plus a Team Captain column)
-- ============================================================
create table if not exists public.evt_perms (
  key text primary key,
  label text not null,
  description text not null,
  grp text not null check (grp in ('seeing','working','running')),
  sort int not null default 0
);

insert into public.evt_perms (key, label, description, grp, sort) values
  ('use',          'Sign up',            'See team events, sign up, check in by QR, write reflections and upload photos', 'seeing', 10),
  ('pitch',        'Pitch events',       'Suggest a new event for a mentor or Lead to approve', 'seeing', 20),
  ('see_private',  'See private details','Highlights, no-shows, reflections and media-consent flags for every event', 'seeing', 30),
  ('impact',       'Whole Impact log',   'Every member''s events and hours in the Impact log (others see totals and their own row)', 'seeing', 40),
  ('create',       'Create events',      'Create team events directly, without a pitch, and organize them', 'working', 50),
  ('approve_pitches','Approve pitches',  'Approve, edit or decline pitched events', 'working', 60),
  ('check_in',     'Check people in',    'Check people in and out at any event, including at the door without a parent OK', 'working', 70),
  ('share_media',  'Mark media share OK','Mark photos and videos as OK to share outside the team', 'working', 80),
  ('edit_any',     'Edit any event',     'Edit or cancel any team event, mark crew lists Done and reopen them', 'running', 90),
  ('export',       'Export CSV',         'Download the Impact log as CSV', 'running', 100),
  ('settings',     'Settings',           'Event types, Google Drive, sign-up and reminder settings', 'running', 110),
  ('manage_permissions', 'Permissions',  'Edit this permission grid and per-person overrides', 'running', 120)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

-- role_key: funding_role_key() with Team Captains split out of student_leader
-- (captains get mentor-level defaults; Sub-Team Leads stay with students).
create or replace function public.evt_role_key(p public.profiles)
returns text language sql stable as $$
  select case when p.role = 'student' and p.student_title = 'team_captain' then 'team_captain'
              else public.funding_role_key(p) end;
$$;

create table if not exists public.evt_role_defaults (
  role_key text not null check (role_key in ('student','student_leader','team_captain','mentor','mentor_business','parent','lead','lead_finance','team_admin')),
  perm text not null references public.evt_perms(key) on delete cascade,
  primary key (role_key, perm)
);

do $$
begin
  if not exists (select 1 from public.evt_role_defaults) then
    insert into public.evt_role_defaults (role_key, perm)
    select r, p from (values ('student'), ('student_leader')) as rr(r)
      cross join (values ('use'), ('pitch')) as pp(p);
    insert into public.evt_role_defaults (role_key, perm)
    select r, p from (values ('team_captain'), ('mentor'), ('mentor_business')) as rr(r)
      cross join (values ('use'), ('pitch'), ('see_private'), ('impact'), ('create'), ('approve_pitches'), ('check_in'), ('share_media')) as pp(p);
    insert into public.evt_role_defaults (role_key, perm) values ('parent', 'use');
    insert into public.evt_role_defaults (role_key, perm)
    select r.k, pp.key from (values ('lead'), ('lead_finance'), ('team_admin')) as r(k) cross join public.evt_perms pp;
  end if;
end $$;

create table if not exists public.evt_perm_overrides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  perm text not null references public.evt_perms(key) on delete cascade,
  allow boolean not null,
  note text,
  expires_on date,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, perm)
);

create or replace function public.evt_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else coalesce(
        (select o.allow from public.evt_perm_overrides o
          where o.user_id = p.id and o.perm = want
            and (o.expires_on is null or o.expires_on >= current_date)),
        exists (select 1 from public.evt_role_defaults d
                 where d.role_key = public.evt_role_key(p) and d.perm = want))
    end
    from public.profiles p where p.id = uid
  ), false);
$$;

create or replace function public.evt_my_perms(uid uuid default auth.uid())
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(pp.key order by pp.sort), '{}')
  from public.evt_perms pp
  where public.evt_can(pp.key, uid);
$$;

create or replace function public.evt_is_parent_of(student uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.guardian_links g where g.parent_id = uid and g.student_id = student);
$$;

-- ============================================================
-- 2. Settings, Google Drive link, event types
-- ============================================================
create table if not exists public.evt_settings (
  id boolean primary key default true check (id),
  waitlist_cutoff_hours int not null default 24 check (waitlist_cutoff_hours between 0 and 168),
  short_shift_days int not null default 3 check (short_shift_days between 0 and 30),
  wrapup_reminder_days int not null default 2 check (wrapup_reminder_days between 0 and 30),
  checkin_default text not null default 'list' check (checkin_default in ('list','qr')),
  noshow_visibility text not null default 'staff' check (noshow_visibility in ('staff','everyone')),
  pitch_alerts boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.evt_settings (id) values (true) on conflict do nothing;

-- One row: the team Google account that owns the Drive folders. Never readable
-- by members (no grant); the server reads it with the service role.
create table if not exists public.evt_drive (
  id boolean primary key default true check (id),
  google_email text,
  refresh_token_enc text,
  access_token_enc text,
  access_expires_at timestamptz,
  root_folder_id text,
  season_folders jsonb not null default '{}',
  connected_by uuid references public.profiles(id) on delete set null,
  connected_at timestamptz,
  last_error text
);

-- Where uploads go (SirFelix 2026-12-17: the team Shared drive). The base folder is
-- picked in Settings; the pattern makes subfolders under it, e.g.
-- "{season} Season/{title}" -> "2027 Season/Mock Kick-Off". Event types can override both.
alter table public.evt_drive add column if not exists base_folder_id text;
alter table public.evt_drive add column if not exists base_folder_path text;
alter table public.evt_drive add column if not exists folder_pattern text not null default '{season} Season/{title}';

create table if not exists public.evt_types (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,30}$'),
  name text not null check (length(trim(name)) between 1 and 40),
  color text not null default '#c2410c' check (color ~ '^#[0-9a-fA-F]{6}$'),
  category_id uuid references public.calendar_categories(id) on delete set null,
  hour_type text check (hour_type in ('service','outreach','competition')),
  reflection_required boolean not null default false,
  sort int not null default 100,
  archived boolean not null default false
);

alter table public.evt_types add column if not exists drive_folder_id text;
alter table public.evt_types add column if not exists drive_folder_path text;
alter table public.evt_types add column if not exists folder_pattern text;

insert into public.evt_types (key, name, color, category_id, hour_type, reflection_required, sort)
select v.key, v.name, v.color, (select c.id from public.calendar_categories c where c.name = v.cat order by c.is_preset desc limit 1), v.hour_type, v.refl, v.sort
  from (values
    ('service',     'Service',     '#15803d', 'Outreach',    'service',     true,  10),
    ('outreach',    'Outreach',    '#c2410c', 'Outreach',    'outreach',    false, 20),
    ('competition', 'Competition', '#1e40af', 'Competition', 'competition', false, 30),
    ('social',      'Social',      '#7c3aed', 'Social',      null,          false, 40)
  ) as v(key, name, color, cat, hour_type, refl, sort)
on conflict (key) do nothing;

-- ============================================================
-- 3. Events, organizers, shifts, roles
-- ============================================================
create table if not exists public.evt_events (
  id uuid primary key default gen_random_uuid(),
  calendar_event_id uuid references public.calendar_events(id) on delete set null,
  occurrence text not null default '',         -- '' for a one-off Calendar event, else the occurrence's original start (ISO, UTC)
  type_key text not null references public.evt_types(key) on update cascade,
  status text not null default 'draft' check (status in ('pitch','declined','draft','open','closed','done','cancelled')),
  title text not null check (length(trim(title)) between 1 and 200),
  location text check (location is null or length(location) <= 300),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  summary text check (summary is null or length(summary) <= 5000),     -- what the crew will do (shown to everyone)
  signup_scope text not null default 'everyone' check (signup_scope in ('everyone','students','subteam','invite')),
  scope_subteam text,
  needs_parent_ok boolean not null default false,
  closes_at timestamptz,
  students_per_adult int check (students_per_adult is null or students_per_adult between 1 and 50),
  reflection_required boolean not null default false,
  travel_hours numeric(4,2) not null default 0 check (travel_hours between 0 and 24),
  -- pitch
  pitched_by uuid references public.profiles(id) on delete set null,
  pitch_note text check (pitch_note is null or length(pitch_note) <= 2000),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  decision_note text check (decision_note is null or length(decision_note) <= 1000),
  -- wrap-up
  reached int check (reached is null or reached between 0 and 1000000),
  reached_estimate boolean not null default false,
  audience text[] not null default '{}',
  outcome text check (outcome is null or length(outcome) <= 2000),
  partners text check (partners is null or length(partners) <= 500),
  media_links text[] not null default '{}',
  drive_folder_id text,
  -- bookkeeping
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid references public.profiles(id) on delete set null,
  cancelled_at timestamptz,
  wrapup_reminded_at timestamptz,
  check (ends_at >= starts_at)
);
-- Upload folder: found/made from the type's pattern, or picked by an organizer (then used as is).
alter table public.evt_events add column if not exists drive_folder_path text;
alter table public.evt_events add column if not exists drive_folder_picked boolean not null default false;
create unique index if not exists evt_events_calendar_occ on public.evt_events (calendar_event_id, occurrence)
  where calendar_event_id is not null and status not in ('declined','cancelled');
create index if not exists evt_events_starts on public.evt_events (starts_at);
create index if not exists evt_events_status on public.evt_events (status);

-- Private per-event details: highlights and the QR secret (organizers and staff only).
create table if not exists public.evt_private (
  event_id uuid primary key references public.evt_events(id) on delete cascade,
  highlights text check (highlights is null or length(highlights) <= 5000),
  checkin_secret text not null default encode(extensions.gen_random_bytes(32), 'hex')
);

create table if not exists public.evt_organizers (
  event_id uuid not null references public.evt_events(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  added_by uuid references public.profiles(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (event_id, member_id)
);
create index if not exists evt_organizers_member on public.evt_organizers (member_id);

create table if not exists public.evt_shifts (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.evt_events(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 80),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity int check (capacity is null or capacity between 1 and 1000),
  min_needed int check (min_needed is null or min_needed between 1 and 1000),
  is_default boolean not null default false,       -- the "Whole event" shift that follows the event's times
  sort int not null default 0,
  short_alerted_at timestamptz,
  check (ends_at >= starts_at)
);
create index if not exists evt_shifts_event on public.evt_shifts (event_id);

create table if not exists public.evt_roles (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.evt_events(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  capacity int check (capacity is null or capacity between 1 and 1000),
  badge_id uuid references public.trn_badges(id) on delete set null,
  sort int not null default 0
);
create index if not exists evt_roles_event on public.evt_roles (event_id);

-- ============================================================
-- 4. Sign-ups, check-ins, reflections, media
-- ============================================================
create table if not exists public.evt_signups (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.evt_events(id) on delete cascade,
  shift_id uuid not null references public.evt_shifts(id) on delete cascade,
  role_id uuid references public.evt_roles(id) on delete set null,
  member_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'member' check (kind in ('member','helper')),
  status text not null default 'going' check (status in ('going','waitlist','dropped')),
  wait_pos int,
  parent_ok text not null default 'not_needed' check (parent_ok in ('not_needed','pending','ok','declined')),
  parent_ok_by uuid references public.profiles(id) on delete set null,
  parent_ok_at timestamptz,
  no_show boolean not null default false,
  signed_up_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  remind_day_at timestamptz,
  remind_soon_at timestamptz,
  unique (shift_id, member_id)
);
create index if not exists evt_signups_event on public.evt_signups (event_id);
create index if not exists evt_signups_member on public.evt_signups (member_id);

create table if not exists public.evt_checkins (
  event_id uuid not null references public.evt_events(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  in_at timestamptz not null,
  out_at timestamptz,
  walkup boolean not null default false,
  ok_override boolean not null default false,
  source text not null default 'list' check (source in ('list','qr','present')),
  by_id uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (event_id, member_id),
  check (out_at is null or out_at >= in_at)
);

create table if not exists public.evt_reflections (
  event_id uuid not null references public.evt_events(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 3000),
  ok_to_quote boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (event_id, member_id)
);

create table if not exists public.evt_media (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.evt_events(id) on delete cascade,
  drive_file_id text not null unique,
  name text not null,
  mime text not null,
  size bigint,
  web_link text,
  uploaded_by uuid references public.profiles(id) on delete set null,
  share_ok boolean not null default false,
  share_set_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists evt_media_event on public.evt_media (event_id);

alter table public.notification_prefs add column if not exists evt_email boolean not null default true;
alter table public.notification_prefs add column if not exists evt_push boolean not null default true;

-- ============================================================
-- 5. Who sees and runs what
-- ============================================================
create or replace function public.evt_manages(e uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select public.evt_can('edit_any', uid)
      or (public.evt_can('use', uid) and exists (select 1 from public.evt_organizers o where o.event_id = e and o.member_id = uid));
$$;

create or replace function public.evt_visible(e uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when public.evt_manages(x.id, uid) then true
      when x.status in ('pitch','declined') then x.pitched_by = uid or public.evt_can('approve_pitches', uid)
      when x.status = 'draft' then public.evt_can('approve_pitches', uid)
      when not public.evt_can('use', uid) then false
      when x.signup_scope <> 'invite' then true
      else public.evt_can('see_private', uid)
        or exists (select 1 from public.evt_signups s where s.event_id = x.id
                    and (s.member_id = uid or public.evt_is_parent_of(s.member_id, uid)))
    end
    from public.evt_events x where x.id = e
  ), false);
$$;

-- Organizers, staff with see_private, the member, their parents; everyone when a Lead allows it.
create or replace function public.evt_can_see_checkin(e uuid, member uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select member = uid or public.evt_is_parent_of(member, uid) or public.evt_manages(e, uid) or public.evt_can('see_private', uid)
      or (public.evt_visible(e, uid) and coalesce((select noshow_visibility = 'everyone' from public.evt_settings where id), false));
$$;

-- ============================================================
-- 6. Sign-up, drop, parent OK
-- ============================================================
create or replace function public.evt_has_badge(member uuid, badge uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trn_member_badges b where b.member_id = member and b.badge_id = badge
                  and (b.expires_at is null or b.expires_at > now()));
$$;

create or replace function public.evt_signup(p_shift uuid, p_member uuid, p_role uuid default null, p_kind text default 'member')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  s public.evt_shifts;
  e public.evt_events;
  r public.evt_roles;
  p public.profiles;
  mgr boolean;
  is_full boolean := false;
  n int;
  st text := 'going';
  pos int;
  ok text := 'not_needed';
  sid uuid;
begin
  select * into s from public.evt_shifts where id = p_shift for update;
  if not found then raise exception 'That shift no longer exists.'; end if;
  select * into e from public.evt_events where id = s.event_id;
  mgr := public.evt_manages(e.id, me);
  if not (p_member = me or mgr or public.evt_is_parent_of(p_member, me)) then
    raise exception 'You can only sign up yourself or your own student.';
  end if;
  if not public.evt_can('use', me) then raise exception 'You don''t have permission to sign up for team events.'; end if;
  if p_kind not in ('member','helper') then raise exception 'Unknown sign-up kind.'; end if;
  if e.status in ('done','cancelled') then raise exception 'This event is %.', case when e.status = 'done' then 'finished' else 'cancelled' end; end if;
  if not mgr then
    if e.status <> 'open' or (e.closes_at is not null and now() >= e.closes_at) or now() >= e.ends_at then
      raise exception 'Sign-ups are closed for this event.';
    end if;
  end if;
  select * into p from public.profiles where id = p_member;
  if not found or p.status <> 'active' then raise exception 'That member''s account isn''t active.'; end if;
  if p_kind = 'helper' and p.role = 'student' then raise exception 'Students sign up as crew, not as adult helpers.'; end if;
  if p_kind = 'member' and not mgr then
    if e.signup_scope = 'invite' then raise exception 'This event is invite-only. Ask the organizer to add you.'; end if;
    if e.signup_scope = 'students' and p.role <> 'student' then raise exception 'This event is for students. Adults can sign up as helpers.'; end if;
    if e.signup_scope = 'subteam' and not (coalesce(e.scope_subteam, '') = any(coalesce(p.subteams, '{}'))) then
      raise exception 'This event is for the % subteam.', e.scope_subteam;
    end if;
  end if;
  if p_role is not null then
    select * into r from public.evt_roles where id = p_role and event_id = e.id;
    if not found then raise exception 'That role no longer exists.'; end if;
    if r.badge_id is not null and not mgr and not public.evt_has_badge(p_member, r.badge_id) then
      raise exception 'The % role needs the % badge from Training.', r.name, (select name from public.trn_badges where id = r.badge_id);
    end if;
  end if;
  if exists (select 1 from public.evt_signups x where x.shift_id = p_shift and x.member_id = p_member and x.status <> 'dropped') then
    raise exception 'Already signed up for this shift.';
  end if;

  if p_kind = 'member' then
    select count(*) into n from public.evt_signups x where x.shift_id = p_shift and x.kind = 'member' and x.status = 'going';
    is_full := s.capacity is not null and n >= s.capacity;
    if r.id is not null and r.capacity is not null then
      select count(*) into n from public.evt_signups x where x.role_id = r.id and x.shift_id = p_shift and x.status = 'going';
      is_full := is_full or n >= r.capacity;
    end if;
  end if;
  -- An organizer adding someone else may go over capacity.
  if is_full and not (mgr and p_member <> me) then
    st := 'waitlist';
    select coalesce(max(wait_pos), 0) + 1 into pos from public.evt_signups x where x.shift_id = p_shift and x.status = 'waitlist';
  end if;
  if e.needs_parent_ok and p.role = 'student' then
    ok := case when public.evt_is_parent_of(p_member, me) then 'ok' else 'pending' end;
  end if;

  insert into public.evt_signups (event_id, shift_id, role_id, member_id, kind, status, wait_pos, parent_ok, parent_ok_by, parent_ok_at, signed_up_by)
  values (e.id, p_shift, r.id, p_member, p_kind, st, pos, ok,
          case when ok = 'ok' then me end, case when ok = 'ok' then now() end, me)
  on conflict (shift_id, member_id) do update
     set role_id = excluded.role_id, kind = excluded.kind, status = excluded.status, wait_pos = excluded.wait_pos,
         parent_ok = case when evt_signups.parent_ok = 'ok' then 'ok' else excluded.parent_ok end,
         parent_ok_by = coalesce(case when evt_signups.parent_ok = 'ok' then evt_signups.parent_ok_by end, excluded.parent_ok_by),
         parent_ok_at = coalesce(case when evt_signups.parent_ok = 'ok' then evt_signups.parent_ok_at end, excluded.parent_ok_at),
         signed_up_by = excluded.signed_up_by, no_show = false, updated_at = now()
  returning id, parent_ok into sid, ok;
  return jsonb_build_object('ok', true, 'id', sid, 'status', st, 'wait_pos', pos, 'parent_ok', ok);
end $$;

-- First person waiting for this shift (and a role with room), moved in. Returns their id.
create or replace function public.evt_promote(p_shift uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  s public.evt_shifts;
  w public.evt_signups;
  n int;
begin
  select * into s from public.evt_shifts where id = p_shift;
  select count(*) into n from public.evt_signups x where x.shift_id = p_shift and x.kind = 'member' and x.status = 'going';
  if s.capacity is not null and n >= s.capacity then return null; end if;
  for w in select * from public.evt_signups x where x.shift_id = p_shift and x.status = 'waitlist' order by x.wait_pos nulls last, x.created_at loop
    if w.role_id is not null then
      select count(*) into n from public.evt_signups x where x.role_id = w.role_id and x.shift_id = p_shift and x.status = 'going';
      if exists (select 1 from public.evt_roles rr where rr.id = w.role_id and rr.capacity is not null and n >= rr.capacity) then continue; end if;
    end if;
    update public.evt_signups set status = 'going', wait_pos = null, updated_at = now() where id = w.id;
    return w.member_id;
  end loop;
  return null;
end $$;
revoke execute on function public.evt_promote(uuid) from public, anon, authenticated;

-- Drop a sign-up. Moves the first person on the waitlist in, unless the event
-- starts within the Lead's cut-off (then the organizer decides).
create or replace function public.evt_drop(p_signup uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  x public.evt_signups;
  e public.evt_events;
  cutoff int;
  promoted uuid;
  ask boolean := false;
begin
  select * into x from public.evt_signups where id = p_signup;
  if not found then raise exception 'That sign-up no longer exists.'; end if;
  select * into e from public.evt_events where id = x.event_id;
  if not (x.member_id = me or public.evt_is_parent_of(x.member_id, me) or public.evt_manages(e.id, me)) then
    raise exception 'You can only change your own sign-ups.';
  end if;
  if e.status = 'done' then raise exception 'This event is finished.'; end if;
  perform 1 from public.evt_shifts where id = x.shift_id for update;
  update public.evt_signups set status = 'dropped', wait_pos = null, updated_at = now() where id = x.id;
  if x.status = 'going' and x.kind = 'member' and e.status in ('open','closed') then
    select waitlist_cutoff_hours into cutoff from public.evt_settings where id;
    if e.starts_at - now() > make_interval(hours => coalesce(cutoff, 24)) then
      promoted := public.evt_promote(x.shift_id);
    else
      ask := exists (select 1 from public.evt_signups w where w.shift_id = x.shift_id and w.status = 'waitlist');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'promoted', promoted, 'ask_organizer', ask, 'event_id', e.id, 'member_id', x.member_id);
end $$;

-- Organizer: move someone in (over capacity if needed) or back to the waitlist.
create or replace function public.evt_set_signup(p_signup uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  x public.evt_signups;
  pos int;
begin
  select * into x from public.evt_signups where id = p_signup;
  if not found then raise exception 'That sign-up no longer exists.'; end if;
  if not public.evt_manages(x.event_id) then raise exception 'Only the organizers can do that.'; end if;
  if p_status not in ('going','waitlist','dropped') then raise exception 'Unknown status.'; end if;
  if p_status = 'waitlist' then
    select coalesce(max(wait_pos), 0) + 1 into pos from public.evt_signups w where w.shift_id = x.shift_id and w.status = 'waitlist';
  end if;
  update public.evt_signups set status = p_status, wait_pos = pos, updated_at = now() where id = x.id;
  return jsonb_build_object('ok', true, 'member_id', x.member_id);
end $$;

create or replace function public.evt_parent_ok(p_signup uuid, p_ok boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  x public.evt_signups;
begin
  select * into x from public.evt_signups where id = p_signup;
  if not found then raise exception 'That sign-up no longer exists.'; end if;
  if not public.evt_is_parent_of(x.member_id) then raise exception 'Only a linked parent can answer this.'; end if;
  update public.evt_signups set parent_ok = case when p_ok then 'ok' else 'declined' end,
         parent_ok_by = auth.uid(), parent_ok_at = now(), updated_at = now()
   where event_id = x.event_id and member_id = x.member_id and parent_ok <> 'not_needed';
  return jsonb_build_object('ok', true, 'event_id', x.event_id, 'member_id', x.member_id);
end $$;

-- ============================================================
-- 7. Check-in (organizer taps, or the member scans the event QR)
-- ============================================================
-- The event QR shows a 6-character code that changes every minute (HMAC of the
-- minute, keyed with evt_private.checkin_secret, same alphabet as the kiosk).
-- A code stays good for 10 minutes so a member can sign in first.
create or replace function public.evt_code_ok(p_event uuid, p_code text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.evt_private pv,
         generate_series(floor(extract(epoch from now()) / 60)::bigint - 10, floor(extract(epoch from now()) / 60)::bigint + 1) w
     where pv.event_id = p_event and public.att_code_for(pv.checkin_secret, w) = upper(coalesce(p_code, '')));
$$;
revoke execute on function public.evt_code_ok(uuid, text) from public, anon, authenticated;

create or replace function public.evt_do_check(e public.evt_events, p_member uuid, p_action text, p_override boolean, p_source text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  p public.profiles;
  signed boolean;
  okd boolean;
  t0 timestamptz;
  t1 timestamptz;
begin
  if e.status in ('done','cancelled','pitch','declined') then raise exception 'Check-in is closed for this event.'; end if;
  select * into p from public.profiles where id = p_member;
  if not found then raise exception 'Member not found.'; end if;
  select exists (select 1 from public.evt_signups s where s.event_id = e.id and s.member_id = p_member and s.status = 'going') into signed;
  if p_action = 'in' or p_action = 'present' then
    if e.needs_parent_ok and p.role = 'student' and not p_override then
      select exists (select 1 from public.evt_signups s where s.event_id = e.id and s.member_id = p_member and s.parent_ok = 'ok') into okd;
      if not okd then
        return jsonb_build_object('ok', false, 'needs_ok', true, 'error', 'No parent OK yet. A mentor can let them in at the door.');
      end if;
    end if;
    if p_action = 'present' then
      select min(sh.starts_at), max(sh.ends_at) into t0, t1
        from public.evt_signups s join public.evt_shifts sh on sh.id = s.shift_id
       where s.event_id = e.id and s.member_id = p_member and s.status = 'going';
      t0 := coalesce(t0, e.starts_at);
      t1 := coalesce(t1, e.ends_at);
    else
      t0 := now();
    end if;
    insert into public.evt_checkins (event_id, member_id, in_at, out_at, walkup, ok_override, source, by_id)
    values (e.id, p_member, t0, t1, not signed, p_override, p_source, me)
    on conflict (event_id, member_id) do update
      set in_at = case when p_action = 'present' then excluded.in_at else least(evt_checkins.in_at, excluded.in_at) end,
          out_at = excluded.out_at, ok_override = evt_checkins.ok_override or excluded.ok_override,
          by_id = excluded.by_id, updated_at = now();
  elsif p_action = 'out' then
    update public.evt_checkins set out_at = greatest(in_at, now()), by_id = me, updated_at = now()
     where event_id = e.id and member_id = p_member;
    if not found then raise exception 'They aren''t checked in.'; end if;
  elsif p_action = 'undo' then
    delete from public.evt_checkins where event_id = e.id and member_id = p_member;
  else
    raise exception 'Unknown action.';
  end if;
  return jsonb_build_object('ok', true, 'walkup', not signed);
end $$;
revoke execute on function public.evt_do_check(public.evt_events, uuid, text, boolean, text) from public, anon, authenticated;

-- Organizer, or anyone with check_in, checks a member in or out.
create or replace function public.evt_check(p_event uuid, p_member uuid, p_action text, p_override boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e public.evt_events;
begin
  select * into e from public.evt_events where id = p_event;
  if not found then raise exception 'Event not found.'; end if;
  if not (public.evt_manages(p_event) or public.evt_can('check_in')) then
    raise exception 'Only the organizers can check people in.';
  end if;
  -- Letting someone in without a parent OK needs check_in or edit_any, not just being an organizer.
  if p_override and not (public.evt_can('check_in') or public.evt_can('edit_any')) then
    raise exception 'Ask a mentor to let them in without a parent OK.';
  end if;
  return public.evt_do_check(e, p_member, p_action, p_override, case when p_action = 'present' then 'present' else 'list' end);
end $$;

-- The member scans the event's QR code.
create or replace function public.evt_self_check(p_event uuid, p_code text, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e public.evt_events;
begin
  select * into e from public.evt_events where id = p_event;
  if not found or not public.evt_visible(p_event) then raise exception 'Event not found.'; end if;
  if not public.evt_can('use') then raise exception 'You don''t have permission to check in.'; end if;
  if not public.evt_code_ok(p_event, p_code) then
    return jsonb_build_object('ok', false, 'expired', true, 'error', 'That code has expired. Scan the QR code again.');
  end if;
  if p_action not in ('in','out') then raise exception 'Unknown action.'; end if;
  if now() < e.starts_at - interval '2 hours' or now() > e.ends_at + interval '4 hours' then
    return jsonb_build_object('ok', false, 'error', 'Check-in opens 2 hours before the event.');
  end if;
  return public.evt_do_check(e, auth.uid(), p_action, false, 'qr');
end $$;

-- ============================================================
-- 8. Done: check-ins become Attendance hours
-- ============================================================
alter table public.att_sessions add column if not exists team_event_id uuid references public.evt_events(id) on delete cascade;
alter table public.att_sessions add column if not exists hour_type text;
create index if not exists att_sessions_team_event on public.att_sessions (team_event_id) where team_event_id is not null;
do $$ begin
  alter table public.att_sessions drop constraint if exists att_sessions_kind_chk;
  alter table public.att_sessions add constraint att_sessions_kind_chk check (kind in ('meeting','tracked','event'));
  alter table public.att_sessions drop constraint if exists att_sessions_source_check;
  alter table public.att_sessions add constraint att_sessions_source_check check (source in ('app','kiosk','kiosk_search','mentor','fix','lead','event'));
  alter table public.att_sessions drop constraint if exists att_sessions_hour_type_chk;
  alter table public.att_sessions add constraint att_sessions_hour_type_chk check (hour_type is null or hour_type in ('service','outreach','competition'));
end $$;

create or replace function public.evt_finish(p_event uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  e public.evt_events;
  ht text;
  made int := 0;
  c record;
  stop timestamptz;
begin
  select * into e from public.evt_events where id = p_event for update;
  if not found then raise exception 'Event not found.'; end if;
  if not public.evt_manages(p_event) then raise exception 'Only the organizers or a Lead can mark the crew list Done.'; end if;
  if e.status = 'done' then raise exception 'Already marked Done.'; end if;
  if e.status not in ('open','closed') then raise exception 'Only an open or closed event can be marked Done.'; end if;
  select hour_type into ht from public.evt_types where key = e.type_key;

  delete from public.att_sessions where team_event_id = e.id;
  if ht is not null then
    for c in select * from public.evt_checkins where event_id = e.id loop
      select coalesce(c.out_at,
             (select max(sh.ends_at) from public.evt_signups s join public.evt_shifts sh on sh.id = s.shift_id
               where s.event_id = e.id and s.member_id = c.member_id and s.status = 'going'),
             e.ends_at) into stop;
      -- Never more than 16 hours from one forgotten check-out.
      stop := least(stop, c.in_at + interval '16 hours');
      if stop <= c.in_at then continue; end if;
      insert into public.att_sessions (member_id, started_at, ended_at, source, kind, review, reviewed_by, reviewed_at,
                                       team_event_id, hour_type, note, created_by)
      values (c.member_id, c.in_at, stop + make_interval(secs => (e.travel_hours * 3600)::int), 'event', 'event', 'approved', me, now(),
              e.id, ht, left(e.title || case when e.travel_hours > 0 then ' (includes ' || e.travel_hours || ' h travel)' else '' end, 1000), me);
      made := made + 1;
    end loop;
  end if;

  -- Signed up, never checked in, no away notice for that date: no-show.
  update public.evt_signups s set no_show = true, updated_at = now()
   where s.event_id = e.id and s.status = 'going'
     and not exists (select 1 from public.evt_checkins c2 where c2.event_id = e.id and c2.member_id = s.member_id)
     and not exists (select 1 from public.att_away a where a.member_id = s.member_id and a.kind = 'away'
                      and a.event_id is not distinct from e.calendar_event_id and e.calendar_event_id is not null);
  update public.evt_events set status = 'done', done_at = now(), done_by = me, updated_at = now() where id = e.id;
  return jsonb_build_object('ok', true, 'sessions', made);
end $$;

create or replace function public.evt_reopen(p_event uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.evt_can('edit_any') then raise exception 'Only a Lead can reopen a finished event.'; end if;
  delete from public.att_sessions where team_event_id = p_event;
  update public.evt_signups set no_show = false where event_id = p_event;
  update public.evt_events set status = 'closed', done_at = null, done_by = null, updated_at = now() where id = p_event and status = 'done';
  return jsonb_build_object('ok', true);
end $$;

-- ============================================================
-- 9. Impact log
-- ============================================================
create or replace function public.evt_impact(p_from date, p_to date)
returns table (id uuid, title text, type_key text, starts_at timestamptz, status text, crew bigint, hours numeric,
               reached int, reached_estimate boolean, audience text[], partners text, outcome text)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.type_key, e.starts_at, e.status,
         (select count(*) from public.evt_checkins c where c.event_id = e.id),
         round(coalesce((select sum(extract(epoch from x.ended_at - x.started_at) / 3600.0) from public.att_sessions x where x.team_event_id = e.id), 0), 2),
         e.reached, e.reached_estimate, e.audience, e.partners, e.outcome
    from public.evt_events e
   where public.evt_can('use') and e.status = 'done'
     and e.starts_at >= (p_from::timestamp at time zone 'America/Chicago')
     and e.starts_at < ((coalesce(p_to, current_date + 3650) + 1)::timestamp at time zone 'America/Chicago')
     and (e.signup_scope <> 'invite' or public.evt_visible(e.id))
   order by e.starts_at desc;
$$;

-- Per-member hours by type. Whole team with the impact perm; otherwise only yourself and your students.
create or replace function public.evt_member_hours(p_from date, p_to date)
returns table (member_id uuid, name text, role text, events bigint, service numeric, outreach numeric, competition numeric, no_shows bigint)
language sql stable security definer set search_path = public as $$
  with x as (
    select s.member_id, s.hour_type, s.team_event_id, extract(epoch from s.ended_at - s.started_at) / 3600.0 as h
      from public.att_sessions s
     where s.kind = 'event' and not s.excluded and s.ended_at is not null
       and s.started_at >= (p_from::timestamp at time zone 'America/Chicago')
       and s.started_at < ((coalesce(p_to, current_date + 3650) + 1)::timestamp at time zone 'America/Chicago'))
  select p.id, public.att_display_name(p), p.role,
         count(distinct x.team_event_id),
         round(coalesce(sum(x.h) filter (where x.hour_type = 'service'), 0), 2),
         round(coalesce(sum(x.h) filter (where x.hour_type = 'outreach'), 0), 2),
         round(coalesce(sum(x.h) filter (where x.hour_type = 'competition'), 0), 2),
         (select count(*) from public.evt_signups ns join public.evt_events ne on ne.id = ns.event_id
           where ns.member_id = p.id and ns.no_show and ne.starts_at >= (p_from::timestamp at time zone 'America/Chicago')
             and (public.evt_can('see_private') or (select noshow_visibility = 'everyone' from public.evt_settings where id)
                  or p.id = auth.uid() or public.evt_is_parent_of(p.id)))
    from x join public.profiles p on p.id = x.member_id
   where public.evt_can('impact') or p.id = auth.uid() or public.evt_is_parent_of(p.id)
   group by p.id
   order by 4 desc, 2;
$$;

-- ============================================================
-- 10. Keep event times in step with the Calendar
-- ============================================================
create or replace function public.evt_follow_calendar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.rrule is null and (new.title, new.location, new.starts_at, new.ends_at, new.all_day)
       is distinct from (old.title, old.location, old.starts_at, old.ends_at, old.all_day) then
    update public.evt_events e
       set title = new.title, location = new.location, starts_at = new.starts_at, ends_at = new.ends_at,
           all_day = new.all_day, updated_at = now()
     where e.calendar_event_id = new.id and e.occurrence = '' and e.status not in ('done','cancelled');
    update public.evt_shifts sh set starts_at = new.starts_at, ends_at = new.ends_at
      from public.evt_events e
     where sh.event_id = e.id and sh.is_default and e.calendar_event_id = new.id and e.occurrence = '';
  end if;
  return null;
end $$;
drop trigger if exists evt_follow_calendar on public.calendar_events;
create trigger evt_follow_calendar after update on public.calendar_events
  for each row execute function public.evt_follow_calendar();

-- ============================================================
-- 11. Hours board with a breakdown by type (Attendance / Hours)
-- ============================================================
drop function if exists public.att_board(date, date, text, text);
create or replace function public.att_board(p_from date, p_to date, p_board text, p_subteam text default null)
returns table (member_id uuid, name text, role text, subteams text[], avatar_config jsonb, hours numeric, days bigint, live boolean,
               h_meeting numeric, h_tracked numeric, h_service numeric, h_outreach numeric, h_competition numeric)
language sql stable security definer set search_path = public as $$
  with s as (select * from public.att_settings_row()),
  y as (
    select x.*, case when x.ended_at is null then 0 else public.att_hours(x, (select online_rate from s)) end as h
      from public.att_sessions x
     where public.att_counts(x)
       and x.started_at >= (p_from::timestamp at time zone 'America/Chicago')
       and x.started_at < ((coalesce(p_to, current_date) + 1)::timestamp at time zone 'America/Chicago')),
  x as (
    select y.member_id,
           sum(y.h) as hours,
           count(distinct (y.started_at at time zone 'America/Chicago')::date) as days,
           bool_or(y.ended_at is null) as live,
           sum(y.h) filter (where y.kind = 'meeting') as h_meeting,
           sum(y.h) filter (where y.kind = 'tracked') as h_tracked,
           sum(y.h) filter (where y.kind = 'event' and y.hour_type = 'service') as h_service,
           sum(y.h) filter (where y.kind = 'event' and y.hour_type = 'outreach') as h_outreach,
           sum(y.h) filter (where y.kind = 'event' and y.hour_type = 'competition') as h_competition
      from y group by y.member_id)
  select p.id, public.att_display_name(p), p.role, p.subteams, to_jsonb(p.avatar_config),
         round(coalesce(x.hours, 0), 1), x.days, coalesce(x.live, false),
         round(coalesce(x.h_meeting, 0), 2), round(coalesce(x.h_tracked, 0), 2), round(coalesce(x.h_service, 0), 2),
         round(coalesce(x.h_outreach, 0), 2), round(coalesce(x.h_competition, 0), 2)
    from x join public.profiles p on p.id = x.member_id
   where (public.is_active_member() or auth.role() = 'service_role') and p.status = 'active'
     and case when p_board = 'students' then p.role = 'student' else p.role <> 'student' end
     and (p_subteam is null or p_subteam = any(p.subteams))
     and (p.role = 'student' or not coalesce((select hide_from_board from public.att_prefs f where f.member_id = p.id), false)
          or not public.att_can('hide_board', p.id))
   order by 6 desc, 2;
$$;
grant execute on function public.att_board(date, date, text, text) to authenticated, service_role;

-- ============================================================
-- 12. Row level security
-- ============================================================
alter table public.evt_perms enable row level security;
alter table public.evt_role_defaults enable row level security;
alter table public.evt_perm_overrides enable row level security;
alter table public.evt_settings enable row level security;
alter table public.evt_drive enable row level security;
alter table public.evt_types enable row level security;
alter table public.evt_events enable row level security;
alter table public.evt_private enable row level security;
alter table public.evt_organizers enable row level security;
alter table public.evt_shifts enable row level security;
alter table public.evt_roles enable row level security;
alter table public.evt_signups enable row level security;
alter table public.evt_checkins enable row level security;
alter table public.evt_reflections enable row level security;
alter table public.evt_media enable row level security;

drop policy if exists "read perms" on public.evt_perms;
create policy "read perms" on public.evt_perms for select using (public.is_active_member());
drop policy if exists "read role defaults" on public.evt_role_defaults;
create policy "read role defaults" on public.evt_role_defaults for select using (public.is_active_member());
drop policy if exists "edit role defaults" on public.evt_role_defaults;
create policy "edit role defaults" on public.evt_role_defaults for all
  using (public.evt_can('manage_permissions')) with check (public.evt_can('manage_permissions') and role_key <> 'team_admin');
drop policy if exists "read overrides" on public.evt_perm_overrides;
create policy "read overrides" on public.evt_perm_overrides for select using (user_id = auth.uid() or public.evt_can('manage_permissions'));
drop policy if exists "edit overrides" on public.evt_perm_overrides;
create policy "edit overrides" on public.evt_perm_overrides for all
  using (public.evt_can('manage_permissions')) with check (public.evt_can('manage_permissions'));
drop policy if exists "read settings" on public.evt_settings;
create policy "read settings" on public.evt_settings for select using (public.is_active_member());
drop policy if exists "read types" on public.evt_types;
create policy "read types" on public.evt_types for select using (public.is_active_member());

drop policy if exists "read events" on public.evt_events;
create policy "read events" on public.evt_events for select using (public.evt_visible(id));
drop policy if exists "read private" on public.evt_private;
create policy "read private" on public.evt_private for select using (public.evt_manages(event_id) or public.evt_can('see_private'));
drop policy if exists "read organizers" on public.evt_organizers;
create policy "read organizers" on public.evt_organizers for select using (public.evt_visible(event_id));
drop policy if exists "read shifts" on public.evt_shifts;
create policy "read shifts" on public.evt_shifts for select using (public.evt_visible(event_id));
drop policy if exists "read roles" on public.evt_roles;
create policy "read roles" on public.evt_roles for select using (public.evt_visible(event_id));
drop policy if exists "read signups" on public.evt_signups;
create policy "read signups" on public.evt_signups for select using (public.evt_visible(event_id));
drop policy if exists "read checkins" on public.evt_checkins;
create policy "read checkins" on public.evt_checkins for select using (public.evt_can_see_checkin(event_id, member_id));
drop policy if exists "read reflections" on public.evt_reflections;
create policy "read reflections" on public.evt_reflections for select
  using (member_id = auth.uid() or public.evt_is_parent_of(member_id) or public.evt_manages(event_id) or public.evt_can('see_private'));
drop policy if exists "write own reflection" on public.evt_reflections;
create policy "write own reflection" on public.evt_reflections for all
  using (member_id = auth.uid())
  with check (member_id = auth.uid() and exists (select 1 from public.evt_checkins c where c.event_id = evt_reflections.event_id and c.member_id = auth.uid()));
drop policy if exists "read media" on public.evt_media;
create policy "read media" on public.evt_media for select using (public.evt_visible(event_id));

grant select on public.evt_perms, public.evt_role_defaults, public.evt_perm_overrides, public.evt_settings, public.evt_types,
  public.evt_events, public.evt_private, public.evt_organizers, public.evt_shifts, public.evt_roles, public.evt_signups,
  public.evt_checkins, public.evt_reflections, public.evt_media to authenticated;
grant insert, update, delete on public.evt_role_defaults, public.evt_perm_overrides, public.evt_reflections to authenticated;
revoke all on public.evt_drive from anon, authenticated;

grant execute on function public.evt_can(text, uuid), public.evt_my_perms(uuid), public.evt_manages(uuid, uuid), public.evt_visible(uuid, uuid),
  public.evt_signup(uuid, uuid, uuid, text), public.evt_drop(uuid), public.evt_set_signup(uuid, text), public.evt_parent_ok(uuid, boolean),
  public.evt_check(uuid, uuid, text, boolean), public.evt_self_check(uuid, text, text), public.evt_finish(uuid), public.evt_reopen(uuid),
  public.evt_impact(date, date), public.evt_member_hours(date, date) to authenticated;
