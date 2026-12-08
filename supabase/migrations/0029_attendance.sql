-- Attendance app v1 (portal /portal/attendance, kiosk /kiosk, scan page /here).
-- Run after 0028_job_schedule.sql. Safe to run more than once.
--
-- Members check in and out with one tap, from the portal or by scanning a kiosk's
-- rotating QR code. Kiosks also offer "Find my name" (optionally with a PIN).
-- Forgotten times are fixed through approved requests; away notices hang off
-- Calendar meetings. Leaderboards and Lead metrics are SQL functions.
--
-- Built to keep Vercel CPU near zero: browsers call the functions below directly
-- with supabase-js, live lists listen to a Realtime broadcast ("attendance" topic,
-- no data in it) and re-read att_on_deck(); kiosks are not signed in and use the
-- att_kiosk_* functions with their own secret token.

do $$
begin
  if to_regprocedure('public.funding_role_key(public.profiles)') is null then
    raise exception 'Run 0011_funding.sql first: Attendance uses funding_role_key().';
  end if;
  if to_regclass('public.cron_daily_runs') is null then
    raise exception 'Run 0028_job_schedule.sql first.';
  end if;
  if to_regprocedure('extensions.hmac(bytea,bytea,text)') is null then
    raise exception 'Attendance needs the pgcrypto extension in the extensions schema (Database > Extensions > pgcrypto).';
  end if;
end $$;

-- ============================================================
-- 1. Permissions (same shape as Training, Finances and Purchases)
-- ============================================================
create table if not exists public.att_perms (
  key text primary key,
  label text not null,
  description text not null,
  grp text not null check (grp in ('seeing','working','running')),
  sort int not null default 0
);

insert into public.att_perms (key, label, description, grp, sort) values
  ('use',          'Check in / out',     'Check in and out, see who is on deck and the leaderboards, request time fixes, post away notices', 'seeing', 10),
  ('hide_board',   'Hide from leaderboard', 'May hide themselves from the leaderboard (students are always shown)', 'seeing', 20),
  ('see_history',  'See others'' hours', 'See other members'' sessions, hours and away-notice notes', 'seeing', 30),
  ('approve',      'Approve time fixes', 'Approve or decline other members'' time-fix requests', 'working', 40),
  ('check_others', 'Check others in/out', 'Check someone else in or out by hand (for a dead phone)', 'working', 50),
  ('run_kiosk',    'Run kiosks',         'Set up, pair, pause and revoke kiosk screens', 'working', 60),
  ('metrics',      'Metrics',            'Dashboards, heatmaps and CSV export', 'running', 70),
  ('edit_sessions','Edit sessions',      'Edit or delete any session and exclude sessions from the leaderboard', 'running', 80),
  ('settings',     'Settings',           'Seasons, check-in rules, kiosk and fix settings', 'running', 90),
  ('manage_permissions', 'Permissions',  'Edit this permission grid and per-person overrides', 'running', 100)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

create table if not exists public.att_role_defaults (
  role_key text not null check (role_key in ('student','student_leader','mentor','mentor_business','parent','lead','lead_finance','team_admin')),
  perm text not null references public.att_perms(key) on delete cascade,
  primary key (role_key, perm)
);

-- Seed defaults only the first time (a rerun must not undo a Lead's edits).
do $$
begin
  if not exists (select 1 from public.att_role_defaults) then
    insert into public.att_role_defaults (role_key, perm)
    select r, p from (values
      ('student','use'),
      ('student_leader','use'),
      ('mentor','use'), ('mentor','hide_board'), ('mentor','see_history'), ('mentor','approve'), ('mentor','check_others'), ('mentor','run_kiosk'),
      ('mentor_business','use'), ('mentor_business','hide_board'), ('mentor_business','see_history'), ('mentor_business','approve'),
      ('mentor_business','check_others'), ('mentor_business','run_kiosk'),
      ('parent','use'), ('parent','hide_board')
    ) as v(r, p);
    insert into public.att_role_defaults (role_key, perm)
    select r.k, pp.key from (values ('lead'), ('lead_finance'), ('team_admin')) as r(k) cross join public.att_perms pp;
  end if;
end $$;

create table if not exists public.att_perm_overrides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  perm text not null references public.att_perms(key) on delete cascade,
  allow boolean not null,
  note text,
  expires_on date,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, perm)
);

create or replace function public.att_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else coalesce(
        (select o.allow from public.att_perm_overrides o
          where o.user_id = p.id and o.perm = want
            and (o.expires_on is null or o.expires_on >= current_date)),
        exists (select 1 from public.att_role_defaults d
                 where d.role_key = public.funding_role_key(p) and d.perm = want))
    end
    from public.profiles p where p.id = uid
  ), false);
$$;

create or replace function public.att_my_perms(uid uuid default auth.uid())
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(pp.key order by pp.sort), '{}')
  from public.att_perms pp
  where public.att_can(pp.key, uid);
$$;

-- ============================================================
-- 2. Settings and seasons
-- ============================================================
create table if not exists public.att_settings (
  id boolean primary key default true check (id),
  student_kiosk_only boolean not null default false,       -- students must scan a kiosk (or have an online notice)
  online_rate numeric(3,2) not null default 1 check (online_rate in (0, 0.5, 1)),
  auto_close_hours int not null default 4 check (auto_close_hours between 1 and 12),
  fix_days int not null default 14 check (fix_days between 1 and 60),
  max_session_hours int not null default 12 check (max_session_hours between 2 and 24),
  auto_approve_minutes int not null default 0 check (auto_approve_minutes between 0 and 60),
  qr_seconds int not null default 30 check (qr_seconds between 15 and 120),
  search_mode text not null default 'pin' check (search_mode in ('off','on','pin')),
  search_needs_mentor boolean not null default true,
  meeting_categories uuid[] not null default '{}',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.att_settings (id, meeting_categories)
select true, coalesce((select array_agg(id) from public.calendar_categories where name in ('Meeting','Build Night')), '{}')
on conflict do nothing;

create table if not exists public.att_seasons (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  starts_on date not null,
  ends_on date,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
insert into public.att_seasons (name, starts_on)
select 'This season', date_trunc('month', current_date)::date
where not exists (select 1 from public.att_seasons);

-- ============================================================
-- 3. Kiosks
-- ============================================================
create table if not exists public.att_kiosks (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  token_hash text unique,                 -- sha256 of the device token (set at pairing)
  code_secret text not null default encode(extensions.gen_random_bytes(20), 'hex'),
  pair_code text,                         -- 6 digits, one use
  pair_expires timestamptz,
  paired_at timestamptz,
  search_mode text check (search_mode in ('off','on','pin')),  -- null = team setting
  staff_pin_hash text,                    -- for "Check everyone out"
  paused boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);

-- ============================================================
-- 4. Sessions, audit log, fix requests, away notices, prefs
-- ============================================================
create table if not exists public.att_sessions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  source text not null default 'app' check (source in ('app','kiosk','kiosk_search','mentor','fix','lead')),
  kiosk_id uuid references public.att_kiosks(id) on delete set null,
  online boolean not null default false,
  auto_closed boolean not null default false,
  excluded boolean not null default false,
  exclude_reason text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at)
);
create unique index if not exists att_sessions_one_open on public.att_sessions (member_id) where ended_at is null;
create index if not exists att_sessions_member_idx on public.att_sessions (member_id, started_at desc);
create index if not exists att_sessions_started_idx on public.att_sessions (started_at);

create table if not exists public.att_session_log (
  id bigserial primary key,
  session_id uuid references public.att_sessions(id) on delete set null,
  member_id uuid references public.profiles(id) on delete cascade,
  action text not null,
  old_started_at timestamptz, old_ended_at timestamptz,
  new_started_at timestamptz, new_ended_at timestamptz,
  actor_id uuid references public.profiles(id) on delete set null,
  reason text,
  at timestamptz not null default now()
);
create index if not exists att_session_log_session_idx on public.att_session_log (session_id);

create table if not exists public.att_fix_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid references public.att_sessions(id) on delete set null,
  kind text not null check (kind in ('in','out','missing')),
  want_started_at timestamptz,
  want_ended_at timestamptz,
  reason text not null check (length(trim(reason)) between 2 and 500),
  status text not null default 'pending' check (status in ('pending','approved','declined','cancelled')),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);
create index if not exists att_fix_status_idx on public.att_fix_requests (status, created_at);
create index if not exists att_fix_member_idx on public.att_fix_requests (member_id);

create table if not exists public.att_away (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete cascade,
  event_id uuid references public.calendar_events(id) on delete cascade,
  occurrence_start timestamptz,
  date_from date,
  date_to date,
  kind text not null check (kind in ('away','late','early','online')),
  at_time time,
  note text check (note is null or length(note) <= 200),
  created_at timestamptz not null default now(),
  check ((event_id is not null and occurrence_start is not null) or (date_from is not null and date_to is not null and date_to >= date_from))
);
create unique index if not exists att_away_one_per_meeting on public.att_away (member_id, event_id, occurrence_start) where event_id is not null;
create index if not exists att_away_occ_idx on public.att_away (occurrence_start);
create index if not exists att_away_range_idx on public.att_away (date_from, date_to);

create table if not exists public.att_prefs (
  member_id uuid primary key references public.profiles(id) on delete cascade,
  hide_from_board boolean not null default false,
  pin_hash text,
  pin_fails int not null default 0,
  pin_locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.notification_prefs add column if not exists att_email boolean not null default true;
alter table public.notification_prefs add column if not exists att_push boolean not null default true;

-- ============================================================
-- 5. Helpers
-- ============================================================
create or replace function public.att_short_name(p public.profiles)
returns text language sql immutable as $$
  select trim(
    coalesce(nullif(trim(p.preferred_name), ''), split_part(trim(coalesce(p.full_name, p.username)), ' ', 1))
    || case when position(' ' in trim(coalesce(p.full_name, ''))) > 0
            then ' ' || left(regexp_replace(trim(p.full_name), '^.*\s', ''), 1) || '.'
            else '' end);
$$;

create or replace function public.att_display_name(p public.profiles)
returns text language sql immutable as $$
  select coalesce(nullif(trim(p.preferred_name), '') || ' ' || nullif(regexp_replace(trim(coalesce(p.full_name, '')), '^\S+\s*', ''), ''),
                  nullif(trim(p.full_name), ''), p.username);
$$;

create or replace function public.att_settings_row()
returns public.att_settings language sql stable security definer set search_path = public as $$
  select * from public.att_settings where id;
$$;

-- Ping every open live list and kiosk. Carries no data; they re-read what they may see.
create or replace function public.att_ping()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    perform realtime.send(jsonb_build_object('at', extract(epoch from now())), 'changed', 'attendance', false);
  exception when others then null;  -- Realtime not available (local Postgres): live lists fall back to polling
  end;
  return null;
end $$;
drop trigger if exists att_sessions_ping on public.att_sessions;
create trigger att_sessions_ping after insert or update or delete on public.att_sessions
  for each statement execute function public.att_ping();

create or replace function public.att_log(p_session uuid, p_member uuid, p_action text,
  o_start timestamptz, o_end timestamptz, n_start timestamptz, n_end timestamptz, p_actor uuid, p_reason text)
returns void language sql security definer set search_path = public as $$
  insert into public.att_session_log (session_id, member_id, action, old_started_at, old_ended_at, new_started_at, new_ended_at, actor_id, reason)
  values (p_session, p_member, p_action, o_start, o_end, n_start, n_end, p_actor, p_reason);
$$;

-- Does a member have an "online" away notice today (Chicago)?
create or replace function public.att_online_today(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.att_away a
     where a.member_id = uid and a.kind = 'online'
       and ((a.occurrence_start is not null and (a.occurrence_start at time zone 'America/Chicago')::date = (now() at time zone 'America/Chicago')::date)
         or (a.date_from is not null and (now() at time zone 'America/Chicago')::date between a.date_from and a.date_to)));
$$;

-- ---------------------------------------------------- QR codes and passes
-- A kiosk shows a 6-character code that changes every qr_seconds: HMAC-SHA256 of
-- the time window, keyed with the kiosk's code_secret (the kiosk computes the
-- same thing in the browser). Scanning trades a fresh code for a 10-minute pass.
create or replace function public.att_code_for(secret text, w bigint)
returns text language sql immutable set search_path = public as $$
  select string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', (get_byte(h, i) % 32) + 1, 1), '' order by i)
  from (select extensions.hmac(convert_to(w::text, 'UTF8'), decode(secret, 'hex'), 'sha256') as h) x,
       generate_series(0, 5) i;
$$;

create or replace function public.att_pass_sig(k public.att_kiosks, exp bigint)
returns text language sql immutable set search_path = public as $$
  select left(encode(extensions.hmac(convert_to(k.id::text || '.' || exp::text, 'UTF8'), decode(k.code_secret, 'hex'), 'sha256'), 'hex'), 32);
$$;

create or replace function public.att_kiosk_pass(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.att_settings := public.att_settings_row();
  c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  w bigint := floor(extract(epoch from now()) / s.qr_seconds)::bigint;
  k public.att_kiosks;
  exp bigint := floor(extract(epoch from now()))::bigint + 600;
begin
  if length(c) <> 6 then return jsonb_build_object('ok', false, 'error', 'That code should be 6 letters and numbers.'); end if;
  for k in select * from public.att_kiosks where revoked_at is null and not paused and token_hash is not null loop
    if exists (select 1 from generate_series(w - 3, w + 1) g where public.att_code_for(k.code_secret, g) = c) then
      return jsonb_build_object('ok', true, 'kiosk', k.name,
        'pass', k.id::text || '.' || exp::text || '.' || public.att_pass_sig(k, exp));
    end if;
  end loop;
  return jsonb_build_object('ok', false, 'error', 'That code has expired or doesn''t match a kiosk. Scan the screen again.');
end $$;

-- Kiosk id from a valid pass, else null.
create or replace function public.att_pass_kiosk(p_pass text)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare parts text[] := string_to_array(coalesce(p_pass, ''), '.'); k public.att_kiosks;
begin
  if array_length(parts, 1) <> 3 or parts[1] !~ '^[0-9a-f-]{36}$' or parts[2] !~ '^\d{9,12}$' then return null; end if;
  if parts[2]::bigint < extract(epoch from now()) then return null; end if;
  select * into k from public.att_kiosks where id = parts[1]::uuid and revoked_at is null and not paused;
  if not found or public.att_pass_sig(k, parts[2]::bigint) <> parts[3] then return null; end if;
  return k.id;
end $$;

-- ============================================================
-- 6. Checking in and out
-- ============================================================
create or replace function public.att_session_json(x public.att_sessions)
returns jsonb language sql stable as $$
  select jsonb_build_object('id', x.id, 'member_id', x.member_id, 'started_at', x.started_at, 'ended_at', x.ended_at,
    'source', x.source, 'online', x.online, 'auto_closed', x.auto_closed);
$$;

-- Core punch used by every path. Caller has already decided who may do it.
create or replace function public.att_punch(uid uuid, p_action text, p_source text, p_kiosk uuid, p_online boolean, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare open_s public.att_sessions; mins numeric;
begin
  select * into open_s from public.att_sessions where member_id = uid and ended_at is null for update;
  if p_action = 'in' then
    if found then return jsonb_build_object('ok', true, 'already', true, 'session', public.att_session_json(open_s)); end if;
    insert into public.att_sessions (member_id, source, kiosk_id, online, created_by)
    values (uid, p_source, p_kiosk, coalesce(p_online, false), p_actor)
    returning * into open_s;
    return jsonb_build_object('ok', true, 'session', public.att_session_json(open_s));
  elsif p_action = 'out' then
    if not found then return jsonb_build_object('ok', true, 'already', true); end if;
    mins := extract(epoch from now() - open_s.started_at) / 60;
    if mins < 2 then
      delete from public.att_sessions where id = open_s.id;
      return jsonb_build_object('ok', true, 'dropped', true, 'minutes', round(mins, 1));
    end if;
    update public.att_sessions set ended_at = now(), updated_at = now() where id = open_s.id returning * into open_s;
    if p_actor is distinct from uid then
      perform public.att_log(open_s.id, uid, 'checked_out_by', null, null, open_s.started_at, open_s.ended_at, p_actor, null);
    end if;
    return jsonb_build_object('ok', true, 'minutes', round(mins), 'session', public.att_session_json(open_s));
  end if;
  raise exception 'Unknown action.';
end $$;
revoke execute on function public.att_punch(uuid, text, text, uuid, boolean, uuid) from public, anon, authenticated;

-- Signed-in member checks themself in or out. p_pass comes from a kiosk scan.
create or replace function public.att_check(p_action text, p_online boolean default false, p_pass text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  p public.profiles;
  s public.att_settings := public.att_settings_row();
  kiosk uuid := public.att_pass_kiosk(p_pass);
  online boolean := coalesce(p_online, false);
begin
  select * into p from public.profiles where id = uid;
  if not found or not public.att_can('use', uid) then raise exception 'You can''t use Attendance.'; end if;
  if p_action = 'in' and kiosk is null and p.role = 'student' and s.student_kiosk_only and not public.att_online_today(uid) then
    raise exception 'Students check in by scanning the kiosk QR code at the meeting.';
  end if;
  if kiosk is not null then online := false; end if;
  return public.att_punch(uid, p_action, case when kiosk is not null then 'kiosk' else 'app' end, kiosk, online, uid);
end $$;

-- A mentor or Lead checks someone else in or out.
create or replace function public.att_check_other(p_member uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.att_can('check_others') then raise exception 'You don''t have permission to check others in or out.'; end if;
  if not exists (select 1 from public.profiles where id = p_member and status = 'active') then raise exception 'Unknown member.'; end if;
  return public.att_punch(p_member, p_action, 'mentor', null, false, auth.uid());
end $$;

-- Check out everyone still on deck (end of meeting).
create or replace function public.att_check_out_all()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.att_can('check_others') then raise exception 'You don''t have permission to check others out.'; end if;
  delete from public.att_sessions where ended_at is null and started_at > now() - interval '2 minutes';
  update public.att_sessions set ended_at = now(), updated_at = now() where ended_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- Who is on deck right now (any active member).
create or replace function public.att_on_deck()
returns table (session_id uuid, member_id uuid, name text, short_name text, role text, subteams text[],
               avatar_config jsonb, started_at timestamptz, online boolean, source text)
language sql stable security definer set search_path = public as $$
  select s.id, p.id, public.att_display_name(p), public.att_short_name(p), p.role, p.subteams,
         to_jsonb(p.avatar_config), s.started_at, s.online, s.source
    from public.att_sessions s join public.profiles p on p.id = s.member_id
   where s.ended_at is null and public.is_active_member()
   order by s.started_at;
$$;

-- ============================================================
-- 7. Kiosk (not signed in: every call carries the device token)
-- ============================================================
create or replace function public.att_kiosk_by_token(p_token text)
returns public.att_kiosks language sql stable security definer set search_path = public as $$
  select * from public.att_kiosks
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex')
     and revoked_at is null;
$$;
revoke execute on function public.att_kiosk_by_token(text) from public, anon, authenticated;

-- A Lead or mentor creates a kiosk; returns its one-time pairing code.
create or replace function public.att_kiosk_create(p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.att_kiosks; code text := lpad((floor(random() * 1000000))::int::text, 6, '0');
begin
  if not public.att_can('run_kiosk') then raise exception 'You don''t have permission to set up kiosks.'; end if;
  insert into public.att_kiosks (name, pair_code, pair_expires, created_by)
  values (left(trim(p_name), 60), code, now() + interval '15 minutes', auth.uid()) returning * into k;
  return jsonb_build_object('id', k.id, 'pair_code', code, 'expires', k.pair_expires);
end $$;

-- New pairing code for an existing kiosk (moves it to another screen).
create or replace function public.att_kiosk_repair(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare code text := lpad((floor(random() * 1000000))::int::text, 6, '0');
begin
  if not public.att_can('run_kiosk') then raise exception 'You don''t have permission to set up kiosks.'; end if;
  update public.att_kiosks set pair_code = code, pair_expires = now() + interval '15 minutes', token_hash = null, revoked_at = null
   where id = p_id;
  return jsonb_build_object('pair_code', code);
end $$;

-- The kiosk screen trades the pairing code for its long-lived token.
create or replace function public.att_kiosk_pair(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.att_kiosks; tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  select * into k from public.att_kiosks
   where pair_code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g') and pair_expires > now() and revoked_at is null
   for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'That pairing code is wrong or has expired. Make a new one in Attendance > Kiosks.'); end if;
  update public.att_kiosks
     set token_hash = encode(extensions.digest(convert_to(tok, 'UTF8'), 'sha256'), 'hex'),
         code_secret = encode(extensions.gen_random_bytes(20), 'hex'),
         pair_code = null, pair_expires = null, paired_at = now(), last_seen_at = now()
   where id = k.id returning * into k;
  return jsonb_build_object('ok', true, 'kiosk_id', k.id, 'name', k.name, 'token', tok, 'code_secret', k.code_secret);
end $$;

create or replace function public.att_kiosk_search_mode(k public.att_kiosks)
returns text language plpgsql stable security definer set search_path = public as $$
declare s public.att_settings := public.att_settings_row(); m text := coalesce(k.search_mode, s.search_mode);
begin
  if m <> 'off' and s.search_needs_mentor and not exists (
      select 1 from public.att_sessions x join public.profiles p on p.id = x.member_id
       where x.ended_at is null and not x.online and p.role in ('mentor','lead')) then
    return 'needs_mentor';
  end if;
  return m;
end $$;

-- Everything the kiosk screen shows. Called on load, on each Realtime ping and every 60 s as a fallback.
create or replace function public.att_kiosk_state(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k public.att_kiosks := public.att_kiosk_by_token(p_token);
  s public.att_settings := public.att_settings_row();
  today date := (now() at time zone 'America/Chicago')::date;
begin
  if k.id is null then return jsonb_build_object('ok', false, 'error', 'unpaired'); end if;
  if k.last_seen_at is null or k.last_seen_at < now() - interval '2 minutes' then
    update public.att_kiosks set last_seen_at = now() where id = k.id;
  end if;
  return jsonb_build_object(
    'ok', true,
    'now', extract(epoch from now()),
    'kiosk', jsonb_build_object('id', k.id, 'name', k.name, 'paused', k.paused, 'qr_seconds', s.qr_seconds,
                                'code_secret', k.code_secret,
                                'search', public.att_kiosk_search_mode(k), 'staff_pin', k.staff_pin_hash is not null),
    'deck', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', public.att_short_name(p), 'role', p.role,
               'subteam', p.subteams[1], 'avatar', p.avatar_config, 'started_at', x.started_at, 'online', x.online)
               order by x.started_at desc)
        from public.att_sessions x join public.profiles p on p.id = x.member_id
       where x.ended_at is null and p.status = 'active'), '[]'::jsonb),
    'away', coalesce((
      select jsonb_agg(distinct jsonb_build_object('name', public.att_short_name(p), 'kind', a.kind, 'at', a.at_time))
        from public.att_away a join public.profiles p on p.id = a.member_id
       where a.kind <> 'online'
         and ((a.occurrence_start is not null and (a.occurrence_start at time zone 'America/Chicago')::date = today)
           or (a.date_from is not null and today between a.date_from and a.date_to))), '[]'::jsonb));
end $$;

-- Name list for "Find my name" (only when the kiosk allows search right now).
create or replace function public.att_kiosk_people(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.att_kiosks := public.att_kiosk_by_token(p_token); m text;
begin
  if k.id is null or k.paused then return jsonb_build_object('ok', false, 'error', 'unpaired'); end if;
  m := public.att_kiosk_search_mode(k);
  if m not in ('on','pin') then return jsonb_build_object('ok', false, 'mode', m); end if;
  return jsonb_build_object('ok', true, 'mode', m, 'people', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', public.att_short_name(p), 'role', p.role,
             'subteam', p.subteams[1], 'avatar', p.avatar_config,
             'in_since', (select x.started_at from public.att_sessions x where x.member_id = p.id and x.ended_at is null),
             'has_pin', exists (select 1 from public.att_prefs f where f.member_id = p.id and f.pin_hash is not null))
             order by public.att_short_name(p))
      from public.profiles p
     where p.status = 'active' and public.att_can('use', p.id)
       and (p.role <> 'parent' or exists (select 1 from public.att_sessions x where x.member_id = p.id))), '[]'::jsonb));
end $$;

-- Check in or out from "Find my name".
create or replace function public.att_kiosk_punch(p_token text, p_member uuid, p_action text, p_pin text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.att_kiosks := public.att_kiosk_by_token(p_token); m text; f public.att_prefs;
begin
  if k.id is null or k.paused then return jsonb_build_object('ok', false, 'error', 'This kiosk is paused or not paired.'); end if;
  m := public.att_kiosk_search_mode(k);
  if m = 'needs_mentor' then return jsonb_build_object('ok', false, 'error', 'Name search opens once a mentor is checked in. Scan the QR code instead.'); end if;
  if m not in ('on','pin') then return jsonb_build_object('ok', false, 'error', 'Name search is off. Scan the QR code instead.'); end if;
  if not exists (select 1 from public.profiles where id = p_member and status = 'active') or not public.att_can('use', p_member) then
    return jsonb_build_object('ok', false, 'error', 'Unknown member.');
  end if;
  if m = 'pin' then
    select * into f from public.att_prefs where member_id = p_member for update;
    if not found or f.pin_hash is null then
      return jsonb_build_object('ok', false, 'error', 'Set a 4-digit kiosk PIN in Attendance first, or scan the QR code.');
    end if;
    if f.pin_locked_until is not null and f.pin_locked_until > now() then
      return jsonb_build_object('ok', false, 'error', 'Too many wrong PINs. Try again in a few minutes or scan the QR code.');
    end if;
    if coalesce(p_pin, '') !~ '^\d{4}$' or extensions.crypt(p_pin, f.pin_hash) <> f.pin_hash then
      update public.att_prefs set pin_fails = pin_fails + 1,
             pin_locked_until = case when pin_fails + 1 >= 5 then now() + interval '10 minutes' else pin_locked_until end
       where member_id = p_member;
      return jsonb_build_object('ok', false, 'error', 'Wrong PIN.', 'bad_pin', true);
    end if;
    update public.att_prefs set pin_fails = 0, pin_locked_until = null where member_id = p_member;
  end if;
  return public.att_punch(p_member, p_action, 'kiosk_search', k.id, false, p_member);
end $$;

-- "Check everyone out" on the kiosk, behind the kiosk's staff PIN.
create or replace function public.att_kiosk_close_all(p_token text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.att_kiosks := public.att_kiosk_by_token(p_token); n int;
begin
  if k.id is null then return jsonb_build_object('ok', false, 'error', 'Not paired.'); end if;
  if k.staff_pin_hash is null then return jsonb_build_object('ok', false, 'error', 'Set a staff PIN for this kiosk in Attendance > Kiosks first.'); end if;
  if coalesce(p_pin, '') !~ '^\d{4,8}$' or extensions.crypt(p_pin, k.staff_pin_hash) <> k.staff_pin_hash then
    return jsonb_build_object('ok', false, 'error', 'Wrong staff PIN.');
  end if;
  delete from public.att_sessions where ended_at is null and started_at > now() - interval '2 minutes';
  update public.att_sessions set ended_at = now(), updated_at = now() where ended_at is null;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'count', n);
end $$;

create or replace function public.att_kiosk_set_staff_pin(p_id uuid, p_pin text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.att_can('run_kiosk') then raise exception 'You don''t have permission to manage kiosks.'; end if;
  if p_pin is not null and p_pin !~ '^\d{4,8}$' then raise exception 'The staff PIN is 4 to 8 digits.'; end if;
  update public.att_kiosks set staff_pin_hash = case when p_pin is null then null else extensions.crypt(p_pin, extensions.gen_salt('bf')) end
   where id = p_id;
end $$;

-- ============================================================
-- 8. Member preferences (kiosk PIN, leaderboard opt-out)
-- ============================================================
create or replace function public.att_set_pin(p_pin text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.att_can('use') then raise exception 'Not allowed.'; end if;
  if p_pin is not null and p_pin !~ '^\d{4}$' then raise exception 'Your kiosk PIN is 4 digits.'; end if;
  insert into public.att_prefs (member_id, pin_hash, pin_fails, pin_locked_until)
  values (auth.uid(), case when p_pin is null then null else extensions.crypt(p_pin, extensions.gen_salt('bf')) end, 0, null)
  on conflict (member_id) do update set pin_hash = excluded.pin_hash, pin_fails = 0, pin_locked_until = null, updated_at = now();
end $$;

create or replace function public.att_set_hidden(p_hide boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_hide and not public.att_can('hide_board') then raise exception 'Students always show on the leaderboard.'; end if;
  insert into public.att_prefs (member_id, hide_from_board) values (auth.uid(), p_hide)
  on conflict (member_id) do update set hide_from_board = excluded.hide_from_board, updated_at = now();
end $$;

-- ============================================================
-- 9. Time-fix requests
-- ============================================================
create or replace function public.att_check_times(uid uuid, p_skip uuid, a timestamptz, b timestamptz)
returns void language plpgsql stable security definer set search_path = public as $$
declare s public.att_settings := public.att_settings_row();
begin
  if a is null then raise exception 'Pick a check-in time.'; end if;
  if a > now() + interval '1 minute' or (b is not null and b > now() + interval '1 minute') then raise exception 'Times can''t be in the future.'; end if;
  if b is not null and b <= a then raise exception 'Check-out must be after check-in.'; end if;
  if b is not null and b - a > make_interval(hours => s.max_session_hours) then
    raise exception 'A session can be at most % hours.', s.max_session_hours;
  end if;
  if exists (select 1 from public.att_sessions x where x.member_id = uid and x.id is distinct from p_skip
              and tstzrange(x.started_at, coalesce(x.ended_at, now()), '[)') && tstzrange(a, coalesce(b, now()), '[)')) then
    raise exception 'That overlaps another session of yours.';
  end if;
end $$;

-- Apply a fix (used by approval and auto-approval).
create or replace function public.att_apply_fix(r public.att_fix_requests, a timestamptz, b timestamptz, actor uuid)
returns void language plpgsql security definer set search_path = public as $$
declare x public.att_sessions;
begin
  if r.kind = 'missing' or r.session_id is null then
    insert into public.att_sessions (member_id, started_at, ended_at, source, created_by)
    values (r.member_id, a, b, 'fix', actor) returning * into x;
    perform public.att_log(x.id, r.member_id, 'fix_added', null, null, a, b, actor, r.reason);
  else
    select * into x from public.att_sessions where id = r.session_id for update;
    if not found then raise exception 'That session no longer exists.'; end if;
    update public.att_sessions
       set started_at = coalesce(a, started_at),
           ended_at = case when r.kind = 'out' then b else ended_at end,
           auto_closed = case when r.kind = 'out' then false else auto_closed end,
           updated_at = now()
     where id = x.id;
    perform public.att_log(x.id, r.member_id, 'fix_' || r.kind, x.started_at, x.ended_at,
                           coalesce(a, x.started_at), case when r.kind = 'out' then b else x.ended_at end, actor, r.reason);
  end if;
end $$;
revoke execute on function public.att_apply_fix(public.att_fix_requests, timestamptz, timestamptz, uuid) from public, anon, authenticated;

create or replace function public.att_request_fix(p_session uuid, p_kind text, p_start timestamptz, p_end timestamptz, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.att_settings := public.att_settings_row();
  x public.att_sessions;
  r public.att_fix_requests;
  a timestamptz; b timestamptz; delta numeric;
begin
  if not public.att_can('use') then raise exception 'You can''t use Attendance.'; end if;
  if p_kind not in ('in','out','missing') then raise exception 'Unknown fix.'; end if;
  if length(trim(coalesce(p_reason, ''))) < 2 then raise exception 'Say briefly why (for example "phone died").'; end if;
  if p_kind = 'missing' then
    a := p_start; b := p_end;
    if b is null then raise exception 'Pick a check-out time.'; end if;
  else
    select * into x from public.att_sessions where id = p_session and member_id = uid;
    if not found then raise exception 'That isn''t one of your sessions.'; end if;
    if exists (select 1 from public.att_fix_requests f where f.session_id = x.id and f.status = 'pending') then
      raise exception 'There''s already a fix waiting for this session.';
    end if;
    a := case when p_kind = 'in' then p_start else x.started_at end;
    b := case when p_kind = 'out' then p_end else x.ended_at end;
    if p_kind = 'out' and b is null then raise exception 'Pick a check-out time.'; end if;
  end if;
  if a < now() - make_interval(days => s.fix_days) then
    raise exception 'Fixes can only go back % days. Ask a Lead to edit older sessions.', s.fix_days;
  end if;
  perform public.att_check_times(uid, x.id, a, b);

  insert into public.att_fix_requests (member_id, session_id, kind, want_started_at, want_ended_at, reason)
  values (uid, x.id, p_kind, a, b, left(trim(p_reason), 500)) returning * into r;

  -- Small fixes can approve themselves (Lead setting, off by default).
  delta := case p_kind
    when 'in' then abs(extract(epoch from a - x.started_at)) / 60
    when 'out' then abs(extract(epoch from b - coalesce(x.ended_at, now()))) / 60
    else extract(epoch from b - a) / 60 end;
  if s.auto_approve_minutes > 0 and delta <= s.auto_approve_minutes then
    perform public.att_apply_fix(r, a, b, null);
    update public.att_fix_requests set status = 'approved', decided_at = now(), decision_note = 'Auto-approved (small fix)' where id = r.id;
    return jsonb_build_object('id', r.id, 'auto', true);
  end if;
  return jsonb_build_object('id', r.id, 'auto', false);
end $$;

create or replace function public.att_decide_fix(p_id uuid, p_decision text, p_start timestamptz default null, p_end timestamptz default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.att_fix_requests; a timestamptz; b timestamptz;
begin
  if not public.att_can('approve') then raise exception 'You don''t have permission to approve fixes.'; end if;
  select * into r from public.att_fix_requests where id = p_id for update;
  if not found or r.status <> 'pending' then raise exception 'That request was already handled.'; end if;
  if r.member_id = auth.uid() then raise exception 'Someone else has to approve your own fix.'; end if;
  if p_decision = 'approve' then
    a := coalesce(p_start, r.want_started_at); b := coalesce(p_end, r.want_ended_at);
    perform public.att_check_times(r.member_id, r.session_id, a, case when r.kind = 'in' then (select ended_at from public.att_sessions where id = r.session_id) else b end);
    perform public.att_apply_fix(r, a, b, auth.uid());
    update public.att_fix_requests set status = 'approved', decided_by = auth.uid(), decided_at = now(),
           want_started_at = a, want_ended_at = b, decision_note = nullif(trim(coalesce(p_note, '')), '') where id = r.id;
  elsif p_decision = 'decline' then
    update public.att_fix_requests set status = 'declined', decided_by = auth.uid(), decided_at = now(),
           decision_note = nullif(trim(coalesce(p_note, '')), '') where id = r.id;
  else
    raise exception 'Unknown decision.';
  end if;
  return jsonb_build_object('ok', true, 'member_id', r.member_id);
end $$;

create or replace function public.att_cancel_fix(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.att_fix_requests set status = 'cancelled', decided_at = now()
   where id = p_id and member_id = auth.uid() and status = 'pending';
$$;

-- ============================================================
-- 10. Lead edits
-- ============================================================
create or replace function public.att_edit_session(p_id uuid, p_start timestamptz, p_end timestamptz, p_excluded boolean, p_reason text, p_delete boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare x public.att_sessions;
begin
  if not public.att_can('edit_sessions') then raise exception 'You don''t have permission to edit sessions.'; end if;
  select * into x from public.att_sessions where id = p_id for update;
  if not found then raise exception 'Session not found.'; end if;
  if p_delete then
    perform public.att_log(x.id, x.member_id, 'deleted', x.started_at, x.ended_at, null, null, auth.uid(), p_reason);
    delete from public.att_sessions where id = x.id;
    return;
  end if;
  if p_end is not null and p_end <= p_start then raise exception 'Check-out must be after check-in.'; end if;
  if exists (select 1 from public.att_sessions y where y.member_id = x.member_id and y.id <> x.id
              and tstzrange(y.started_at, coalesce(y.ended_at, now()), '[)') && tstzrange(p_start, coalesce(p_end, now()), '[)')) then
    raise exception 'That overlaps another session.';
  end if;
  update public.att_sessions set started_at = p_start, ended_at = p_end, excluded = coalesce(p_excluded, false),
         exclude_reason = case when p_excluded then nullif(trim(coalesce(p_reason, '')), '') end,
         auto_closed = case when p_end is distinct from x.ended_at then false else auto_closed end, updated_at = now()
   where id = x.id;
  perform public.att_log(x.id, x.member_id, 'edited', x.started_at, x.ended_at, p_start, p_end, auth.uid(), p_reason);
end $$;

create or replace function public.att_add_session(p_member uuid, p_start timestamptz, p_end timestamptz, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare x public.att_sessions;
begin
  if not public.att_can('edit_sessions') then raise exception 'You don''t have permission to add sessions.'; end if;
  perform public.att_check_times(p_member, null, p_start, p_end);
  insert into public.att_sessions (member_id, started_at, ended_at, source, created_by)
  values (p_member, p_start, p_end, 'lead', auth.uid()) returning * into x;
  perform public.att_log(x.id, p_member, 'added', null, null, p_start, p_end, auth.uid(), p_reason);
  return x.id;
end $$;

-- ============================================================
-- 11. Hours, leaderboard, metrics
-- ============================================================
-- Counted hours of one session (online sessions at the Lead's rate, open sessions up to now).
create or replace function public.att_hours(x public.att_sessions, rate numeric)
returns numeric language sql stable as $$
  select (extract(epoch from coalesce(x.ended_at, now()) - x.started_at) / 3600.0) * case when x.online then rate else 1 end;
$$;

create or replace function public.att_can_see_member(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select uid = auth.uid() or public.att_can('see_history') or public.att_can('metrics')
      or exists (select 1 from public.guardian_links g where g.parent_id = auth.uid() and g.student_id = uid);
$$;

create or replace function public.att_board(p_from date, p_to date, p_board text, p_subteam text default null)
returns table (member_id uuid, name text, role text, subteams text[], avatar_config jsonb, hours numeric, days bigint, live boolean)
language sql stable security definer set search_path = public as $$
  with s as (select * from public.att_settings_row()),
  x as (
    select x.member_id,
           sum(public.att_hours(x, (select online_rate from s))) filter (where x.ended_at is not null) as hours,
           count(distinct (x.started_at at time zone 'America/Chicago')::date) as days,
           bool_or(x.ended_at is null) as live
      from public.att_sessions x
     where not x.excluded
       and x.started_at >= (p_from::timestamp at time zone 'America/Chicago')
       and x.started_at < ((coalesce(p_to, current_date) + 1)::timestamp at time zone 'America/Chicago')
     group by x.member_id)
  select p.id, public.att_display_name(p), p.role, p.subteams, to_jsonb(p.avatar_config),
         round(coalesce(x.hours, 0), 1), x.days, coalesce(x.live, false)
    from x join public.profiles p on p.id = x.member_id
   where (public.is_active_member() or auth.role() = 'service_role') and p.status = 'active'
     and case when p_board = 'students' then p.role = 'student' else p.role <> 'student' end
     and (p_subteam is null or p_subteam = any(p.subteams))
     and (p.role = 'student' or not coalesce((select hide_from_board from public.att_prefs f where f.member_id = p.id), false)
          or not public.att_can('hide_board', p.id))
   order by 6 desc, 2;
$$;

-- Weekday x hour: average people in the shop (days with anyone there), total person-hours.
create or replace function public.att_heatmap(p_from date, p_to date, p_role text default null)
returns table (dow int, hour int, avg_people numeric, person_hours numeric, days bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.att_can('metrics') then raise exception 'You don''t have permission to see metrics.'; end if;
  return query
  with s as (select public.att_settings_row() as st),
  sess as (
    select x.*, (x.started_at at time zone 'America/Chicago') as a, (coalesce(x.ended_at, now()) at time zone 'America/Chicago') as b
      from public.att_sessions x join public.profiles p on p.id = x.member_id
     where not x.excluded
       and x.started_at >= (p_from::timestamp at time zone 'America/Chicago')
       and x.started_at < ((p_to + 1)::timestamp at time zone 'America/Chicago')
       and (p_role is null or (p_role = 'students' and p.role = 'student') or (p_role = 'adults' and p.role <> 'student'))),
  active_days as (
    select extract(isodow from d)::int - 1 as dw, count(*) as n
      from (select distinct a::date as d from sess) q group by 1),
  slices as (
    select extract(isodow from h)::int - 1 as dw, extract(hour from h)::int as hr,
           extract(epoch from least(b, h + interval '1 hour') - greatest(a, h)) / 3600.0 as ph
      from sess, generate_series(date_trunc('hour', a), b, interval '1 hour') h
     where least(b, h + interval '1 hour') > greatest(a, h))
  select sl.dw, sl.hr, round(sum(sl.ph) / greatest(max(ad.n), 1), 1), round(sum(sl.ph), 1), max(ad.n)
    from slices sl join active_days ad on ad.dw = sl.dw
   group by sl.dw, sl.hr order by 1, 2;
end $$;

-- Planned absences by weekday x hour (from away notices tied to meetings).
create or replace function public.att_away_heatmap(p_from date, p_to date)
returns table (dow int, hour int, notices bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.att_can('metrics') then raise exception 'You don''t have permission to see metrics.'; end if;
  return query
  select extract(isodow from t)::int - 1, extract(hour from t)::int, count(*)
    from (select a.occurrence_start at time zone 'America/Chicago' as t from public.att_away a
           where a.occurrence_start is not null and a.kind in ('away','late')
             and a.occurrence_start >= (p_from::timestamp at time zone 'America/Chicago')
             and a.occurrence_start < ((p_to + 1)::timestamp at time zone 'America/Chicago')) q
   group by 1, 2 order by 1, 2;
end $$;

-- One row per day: people and hours.
create or replace function public.att_daily(p_from date, p_to date)
returns table (day date, people bigint, hours numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.att_can('metrics') then raise exception 'You don''t have permission to see metrics.'; end if;
  return query
  select (x.started_at at time zone 'America/Chicago')::date, count(distinct x.member_id),
         round(sum(extract(epoch from coalesce(x.ended_at, now()) - x.started_at) / 3600.0), 1)
    from public.att_sessions x
   where not x.excluded
     and x.started_at >= (p_from::timestamp at time zone 'America/Chicago')
     and x.started_at < ((p_to + 1)::timestamp at time zone 'America/Chicago')
   group by 1 order by 1;
end $$;

-- Per person in a range.
create or replace function public.att_people_stats(p_from date, p_to date)
returns table (member_id uuid, name text, role text, subteams text[], hours numeric, days bigint, sessions bigint,
               avg_stay numeric, last_seen timestamptz, auto_closed bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.att_can('metrics') or public.att_can('see_history')) then raise exception 'You don''t have permission to see this.'; end if;
  return query
  select p.id, public.att_display_name(p), p.role, p.subteams,
         round(coalesce(sum(public.att_hours(x, (select online_rate from public.att_settings_row()))) filter (where x.id is not null and not x.excluded), 0), 1),
         count(distinct (x.started_at at time zone 'America/Chicago')::date),
         count(x.id),
         round(avg(extract(epoch from coalesce(x.ended_at, now()) - x.started_at) / 3600.0), 1),
         (select max(y.started_at) from public.att_sessions y where y.member_id = p.id),
         count(x.id) filter (where x.auto_closed)
    from public.profiles p
    left join public.att_sessions x on x.member_id = p.id
         and x.started_at >= (p_from::timestamp at time zone 'America/Chicago')
         and x.started_at < ((p_to + 1)::timestamp at time zone 'America/Chicago')
   where p.status = 'active' and (p.role <> 'parent' or x.id is not null)
   group by p.id order by 5 desc, 2;
end $$;

-- Away notices in a window, without notes (counts and names for any member; notes via RLS).
create or replace function public.att_away_between(p_from timestamptz, p_to timestamptz)
returns table (id uuid, member_id uuid, name text, event_id uuid, occurrence_start timestamptz,
               date_from date, date_to date, kind text, at_time time)
language sql stable security definer set search_path = public as $$
  select a.id, a.member_id, public.att_display_name(p), a.event_id, a.occurrence_start, a.date_from, a.date_to, a.kind, a.at_time
    from public.att_away a join public.profiles p on p.id = a.member_id
   where public.is_active_member()
     and ((a.occurrence_start >= p_from and a.occurrence_start < p_to)
       or (a.date_from is not null and a.date_from <= (p_to at time zone 'America/Chicago')::date
           and a.date_to >= (p_from at time zone 'America/Chicago')::date));
$$;

-- My own Attendance preferences (the PIN itself is never readable).
create or replace function public.att_my_prefs()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'hide_from_board', coalesce((select hide_from_board from public.att_prefs where member_id = auth.uid()), false),
    'has_pin', exists (select 1 from public.att_prefs where member_id = auth.uid() and pin_hash is not null),
    'locked_until', (select pin_locked_until from public.att_prefs where member_id = auth.uid() and pin_locked_until > now()));
$$;

-- Kiosks for the Kiosks page, with whether a staff PIN is set (hashes stay hidden).
create or replace function public.att_kiosk_list()
returns table (id uuid, name text, paired boolean, pair_code text, pair_expires timestamptz, search_mode text,
               has_staff_pin boolean, paused boolean, last_seen_at timestamptz, revoked_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.att_can('run_kiosk') then raise exception 'You don''t have permission to run kiosks.'; end if;
  return query
  select k.id, k.name, k.token_hash is not null, case when k.pair_expires > now() then k.pair_code end, k.pair_expires,
         k.search_mode, k.staff_pin_hash is not null, k.paused, k.last_seen_at, k.revoked_at, k.created_at
    from public.att_kiosks k order by k.revoked_at nulls first, k.created_at;
end $$;

-- ============================================================
-- 12. Nightly close (service role only; the cron route passes meeting end times)
-- ============================================================
drop function if exists public.att_autoclose(jsonb);
create or replace function public.att_autoclose(p_ends jsonb default '{}'::jsonb)
returns table (o_member uuid, o_session uuid, o_ended timestamptz)
language plpgsql security definer set search_path = public as $$
-- p_ends: {"<session id>": "<meeting end ISO>"} for sessions that overlapped a meeting.
declare s public.att_settings := public.att_settings_row(); x public.att_sessions; e timestamptz;
begin
  for x in select * from public.att_sessions y where y.ended_at is null for update loop
    e := coalesce((p_ends ->> x.id::text)::timestamptz, x.started_at + make_interval(hours => s.auto_close_hours));
    e := least(greatest(e, x.started_at + interval '2 minutes'), now());
    update public.att_sessions set ended_at = e, auto_closed = true, updated_at = now() where id = x.id;
    perform public.att_log(x.id, x.member_id, 'auto_closed', x.started_at, null, x.started_at, e, null, null);
    o_member := x.member_id; o_session := x.id; o_ended := e;
    return next;
  end loop;
end $$;
revoke execute on function public.att_autoclose(jsonb) from public, anon, authenticated;

-- ============================================================
-- 13. Row level security
-- ============================================================
alter table public.att_perms enable row level security;
alter table public.att_role_defaults enable row level security;
alter table public.att_perm_overrides enable row level security;
alter table public.att_settings enable row level security;
alter table public.att_seasons enable row level security;
alter table public.att_kiosks enable row level security;
alter table public.att_sessions enable row level security;
alter table public.att_session_log enable row level security;
alter table public.att_fix_requests enable row level security;
alter table public.att_away enable row level security;
alter table public.att_prefs enable row level security;

drop policy if exists "read perms" on public.att_perms;
create policy "read perms" on public.att_perms for select using (public.is_active_member());
drop policy if exists "read role defaults" on public.att_role_defaults;
create policy "read role defaults" on public.att_role_defaults for select using (public.is_active_member());
drop policy if exists "edit role defaults" on public.att_role_defaults;
create policy "edit role defaults" on public.att_role_defaults for all
  using (public.att_can('manage_permissions')) with check (public.att_can('manage_permissions'));
drop policy if exists "read overrides" on public.att_perm_overrides;
create policy "read overrides" on public.att_perm_overrides for select using (user_id = auth.uid() or public.att_can('manage_permissions'));
drop policy if exists "edit overrides" on public.att_perm_overrides;
create policy "edit overrides" on public.att_perm_overrides for all
  using (public.att_can('manage_permissions')) with check (public.att_can('manage_permissions'));

drop policy if exists "read settings" on public.att_settings;
create policy "read settings" on public.att_settings for select using (public.is_active_member());
drop policy if exists "edit settings" on public.att_settings;
create policy "edit settings" on public.att_settings for update using (public.att_can('settings')) with check (public.att_can('settings'));

drop policy if exists "read seasons" on public.att_seasons;
create policy "read seasons" on public.att_seasons for select using (public.is_active_member());
drop policy if exists "edit seasons" on public.att_seasons;
create policy "edit seasons" on public.att_seasons for all using (public.att_can('settings')) with check (public.att_can('settings'));

-- Kiosk secrets never leave the database through the API except via att_kiosk_pair/state.
drop policy if exists "read kiosks" on public.att_kiosks;
create policy "read kiosks" on public.att_kiosks for select using (public.att_can('run_kiosk'));
drop policy if exists "edit kiosks" on public.att_kiosks;
create policy "edit kiosks" on public.att_kiosks for update using (public.att_can('run_kiosk')) with check (public.att_can('run_kiosk'));
drop policy if exists "delete kiosks" on public.att_kiosks;
create policy "delete kiosks" on public.att_kiosks for delete using (public.att_can('run_kiosk'));

-- Sessions: own, or people you may see. Writes only through the functions above.
drop policy if exists "read sessions" on public.att_sessions;
create policy "read sessions" on public.att_sessions for select using (public.att_can_see_member(member_id));
drop policy if exists "read log" on public.att_session_log;
create policy "read log" on public.att_session_log for select using (public.att_can('edit_sessions') or public.att_can('see_history'));

drop policy if exists "read fixes" on public.att_fix_requests;
create policy "read fixes" on public.att_fix_requests for select
  using (member_id = auth.uid() or public.att_can('approve') or public.att_can('see_history'));

drop policy if exists "read away" on public.att_away;
create policy "read away" on public.att_away for select using (member_id = auth.uid() or public.att_can('see_history'));
drop policy if exists "add away" on public.att_away;
create policy "add away" on public.att_away for insert with check (member_id = auth.uid() and public.att_can('use'));
drop policy if exists "edit away" on public.att_away;
create policy "edit away" on public.att_away for update using (member_id = auth.uid()) with check (member_id = auth.uid());
drop policy if exists "delete away" on public.att_away;
create policy "delete away" on public.att_away for delete using (member_id = auth.uid());

drop policy if exists "read prefs" on public.att_prefs;
create policy "read prefs" on public.att_prefs for select using (member_id = auth.uid());

-- Supabase grants every table to anon/authenticated by default; RLS does the rest.
-- Kiosk secrets and PIN hashes are hidden at the column level, so take the table
-- grants back and hand out only the safe columns.
revoke all on public.att_kiosks, public.att_prefs, public.att_session_log from anon, authenticated;
revoke execute on function public.att_log(uuid, uuid, text, timestamptz, timestamptz, timestamptz, timestamptz, uuid, text),
  public.att_check_times(uuid, uuid, timestamptz, timestamptz), public.att_online_today(uuid) from public, anon, authenticated;

grant select on public.att_perms, public.att_role_defaults, public.att_settings, public.att_seasons, public.att_sessions,
  public.att_session_log, public.att_fix_requests, public.att_away to authenticated;
grant insert, update, delete on public.att_role_defaults, public.att_perm_overrides, public.att_seasons, public.att_away to authenticated;
grant select on public.att_perm_overrides to authenticated;
grant update on public.att_settings to authenticated;
grant select (id, name, paired_at, search_mode, paused, created_by, created_at, last_seen_at, revoked_at, pair_expires)
  on public.att_kiosks to authenticated;
grant update (name, search_mode, paused, revoked_at) on public.att_kiosks to authenticated;
grant delete on public.att_kiosks to authenticated;
grant select (member_id, hide_from_board, pin_fails, pin_locked_until, updated_at) on public.att_prefs to authenticated;

-- Kiosk screens are not signed in: only these functions are open to anon.
revoke execute on function public.att_kiosk_pair(text), public.att_kiosk_state(text), public.att_kiosk_people(text),
  public.att_kiosk_punch(text, uuid, text, text), public.att_kiosk_close_all(text, text) from public;
grant execute on function public.att_kiosk_pair(text), public.att_kiosk_state(text), public.att_kiosk_people(text),
  public.att_kiosk_punch(text, uuid, text, text), public.att_kiosk_close_all(text, text), public.att_kiosk_pass(text) to anon, authenticated;
