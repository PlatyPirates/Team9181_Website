-- Scouting app, phase 1 "Collect" (portal /portal/scouting, offline app /scout).
-- See design_Docs/Scouting App Design.md and SCOUTING-SETUP.md.
-- Run after 0074_tasks_dependencies.sql. Safe to run more than once.
--
-- The offline app keeps everything on the device and sends entries when it can: straight from a signed-in
-- phone, straight from a paired tablet on Wi-Fi, or carried by a "collector" phone that scanned the tablet's
-- QR code. The same entry can arrive all three ways; its id is made on the device, so it's kept once.
-- Entries are never edited: a correction is a new entry that names the one it replaces.
-- Tables are closed to the browser; everything goes through the functions below.

do $$
begin
  if to_regprocedure('public.evt_role_key(public.profiles)') is null or to_regclass('public.file_rules') is null
     or to_regprocedure('public.tsk_undepend(uuid)') is null then
    raise exception 'Run the migrations up to 0074 first.';
  end if;
end $$;

-- ============================================================
-- 1. Permissions (same shape as Tasks)
-- ============================================================
create table if not exists public.sct_perms (
  key text primary key,
  label text not null,
  description text not null,
  grp text not null check (grp in ('seeing','working','running')),
  sort int not null default 0
);

insert into public.sct_perms (key, label, description, grp, sort) values
  ('open_app',           'Scout',           'Open the app, scout robots and pits, and carry data from tablets. Without it, every other Scouting permission is off', 'working', 10),
  ('see_data',           'See the data',    'Read what scouts recorded about each team, including notes', 'seeing', 20),
  ('manage_event',       'Run the event',   'Set up events, teams and the match schedule, and remove bad entries', 'running', 30),
  ('packs',              'Season packs',    'Change the questions, scoring and match timing', 'running', 40),
  ('tablets',            'Pair tablets',    'Add team tablets and get their pairing codes', 'running', 50),
  ('manage_permissions', 'Permissions',     'Edit this permission grid and per-person overrides', 'running', 60)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

create table if not exists public.sct_role_defaults (
  role_key text not null check (role_key in ('student','student_leader','team_captain','mentor','mentor_business','parent','lead','lead_finance','team_admin')),
  perm text not null references public.sct_perms(key) on delete cascade,
  primary key (role_key, perm)
);

do $$
begin
  if not exists (select 1 from public.sct_role_defaults) then
    insert into public.sct_role_defaults (role_key, perm)
    select r, 'open_app' from (values ('student'), ('student_leader'), ('team_captain'), ('mentor'), ('mentor_business'), ('parent')) as rr(r);
    insert into public.sct_role_defaults (role_key, perm)
    select r, 'see_data' from (values ('student'), ('student_leader'), ('team_captain'), ('mentor'), ('mentor_business')) as rr(r);
    insert into public.sct_role_defaults (role_key, perm)
    select r, 'manage_event' from (values ('team_captain'), ('mentor'), ('mentor_business')) as rr(r);
    insert into public.sct_role_defaults (role_key, perm)
    select r.k, pp.key from (values ('lead'), ('lead_finance'), ('team_admin')) as r(k) cross join public.sct_perms pp;
  end if;
end $$;

create table if not exists public.sct_perm_overrides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  perm text not null references public.sct_perms(key) on delete cascade,
  allow boolean not null,
  note text,
  expires_on date,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, perm)
);

create or replace function public.sct_has(want text, p public.profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select o.allow from public.sct_perm_overrides o
      where o.user_id = p.id and o.perm = want and (o.expires_on is null or o.expires_on >= current_date)),
    exists (select 1 from public.sct_role_defaults d where d.role_key = public.evt_role_key(p) and d.perm = want));
$$;

create or replace function public.sct_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else public.sct_has('open_app', p) and (want = 'open_app' or public.sct_has(want, p))
    end from public.profiles p where p.id = uid), false);
$$;

create or replace function public.sct_need(want text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sct_can(want) then raise exception 'You don''t have permission to do that.'; end if;
end $$;

-- ============================================================
-- 2. Tables
-- ============================================================
-- A season pack is everything that changes when the game does. `draft` is what the editor changes;
-- publishing copies it to a numbered version, and every entry says which version it was filled in with.
create table if not exists public.sct_packs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  season int not null check (season between 2000 and 2100),
  draft jsonb not null,
  version int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.sct_pack_versions (
  pack_id uuid not null references public.sct_packs(id) on delete cascade,
  version int not null,
  data jsonb not null,
  published_by uuid references public.profiles(id) on delete set null,
  published_at timestamptz not null default now(),
  primary key (pack_id, version)
);

create table if not exists public.sct_events (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  code text,                       -- FIRST's event code, e.g. TXSPA
  starts_on date,
  ends_on date,
  pack_id uuid references public.sct_packs(id) on delete set null,
  active boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists sct_events_one_active on public.sct_events (active) where active;

create table if not exists public.sct_teams (
  event_id uuid not null references public.sct_events(id) on delete cascade,
  team int not null check (team between 1 and 99999),
  name text,
  primary key (event_id, team)
);

-- key: p1 (practice), q14 (qualification), e3 (playoff). teams: Red 1 to 3, then Blue 1 to 3.
create table if not exists public.sct_matches (
  event_id uuid not null references public.sct_events(id) on delete cascade,
  key text not null check (key ~ '^[pqe][0-9]{1,3}$'),
  teams int[] not null check (cardinality(teams) = 6),
  time_label text,
  primary key (event_id, key)
);

create table if not exists public.sct_devices (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 40),
  token_hash text unique,
  pair_code text,
  pair_expires timestamptz,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.sct_entries (
  id uuid primary key,             -- made on the device
  event_id uuid not null references public.sct_events(id) on delete cascade,
  kind text not null check (kind in ('match','pit','notes')),
  match_key text,
  team int,                        -- null for alliance notes
  station text check (station in ('r1','r2','r3','b1','b2','b3','r','b')),
  scout_id uuid references public.profiles(id) on delete set null,
  scout_name text not null,
  pack_id uuid references public.sct_packs(id) on delete set null,
  pack_version int,
  data jsonb not null,
  replaces uuid,                   -- no foreign key: the correction can arrive before the original
  device_id uuid references public.sct_devices(id) on delete set null,
  via text not null check (via in ('direct','tablet','qr')),
  carried_by uuid references public.profiles(id) on delete set null,
  made_at timestamptz not null,
  received_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references public.profiles(id) on delete set null
);
create index if not exists sct_entries_event on public.sct_entries (event_id, match_key);
create index if not exists sct_entries_team on public.sct_entries (event_id, team);
create index if not exists sct_entries_replaces on public.sct_entries (replaces) where replaces is not null;

create table if not exists public.sct_photos (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.sct_events(id) on delete cascade,
  team int not null,
  path text not null unique,
  added_by uuid references public.profiles(id) on delete set null,
  added_at timestamptz not null default now()
);

-- ============================================================
-- 3. What a device downloads before the event
-- ============================================================
-- No permission check in here; the two callers below do that. Names are first name + last initial.
create or replace function public.sct_bundle_data()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'event', jsonb_build_object('id', e.id, 'name', e.name, 'code', e.code, 'starts', e.starts_on, 'ends', e.ends_on),
    'teams', coalesce((select jsonb_agg(jsonb_build_array(t.team, t.name) order by t.team) from public.sct_teams t where t.event_id = e.id), '[]'),
    'matches', coalesce((select jsonb_agg(jsonb_build_array(m.key, to_jsonb(m.teams), m.time_label)
        order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int) from public.sct_matches m where m.event_id = e.id), '[]'),
    'pack', (select jsonb_build_object('id', v.pack_id, 'version', v.version, 'data', v.data)
        from public.sct_packs k join public.sct_pack_versions v on v.pack_id = k.id and v.version = k.version where k.id = e.pack_id),
    'scouts', coalesce((select jsonb_agg(jsonb_build_array(s.id, s.nm) order by s.nm) from (
        select p.id, split_part(n.nm, ' ', 1) || case when n.nm like '% %' then ' ' || left(regexp_replace(n.nm, '^.*\s', ''), 1) || '.' else '' end as nm
        from public.profiles p cross join lateral (select trim(coalesce(nullif(trim(p.full_name), ''), p.username)) as nm) n
        where p.status = 'active' and public.sct_can('open_app', p.id)) s), '[]'))
  from public.sct_events e where e.active;
$$;

create or replace function public.sct_wrap_bundle(p_have text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b jsonb := public.sct_bundle_data(); h text := md5(coalesce(b::text, ''));
begin
  if b is null then return jsonb_build_object('none', true); end if;
  if h = p_have then return jsonb_build_object('same', true); end if;
  return b || jsonb_build_object('hash', h);
end $$;

create or replace function public.sct_bundle(p_have text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.sct_need('open_app');
  return public.sct_wrap_bundle(p_have) || jsonb_build_object('me', (
    select jsonb_build_object('id', p.id, 'name', coalesce(nullif(trim(p.full_name), ''), p.username), 'perms',
      (select coalesce(jsonb_agg(key order by sort), '[]') from public.sct_perms where public.sct_can(key)))
    from public.profiles p where p.id = auth.uid()));
end $$;

-- ============================================================
-- 4. Sending entries
-- ============================================================
-- Which robots have at least one entry, for the matches just touched: {"q14": ["r1","b2"]}
create or replace function public.sct_coverage(p_event uuid, p_keys text[] default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.match_key, x.st), '{}') from (
    select e.match_key, jsonb_agg(distinct e.station) as st from public.sct_entries e
    where e.event_id = p_event and e.kind = 'match' and e.match_key is not null and e.station is not null and e.removed_at is null
      and (p_keys is null or e.match_key = any (p_keys))
      and not exists (select 1 from public.sct_entries n where n.replaces = e.id and n.removed_at is null)
    group by e.match_key) x;
$$;

-- Keeps one entry. Returns null, or why it can't be kept.
create or replace function public.sct_keep(e jsonb, p_via text, p_by uuid, p_device uuid)
returns text language plpgsql security definer set search_path = public as $$
declare ev uuid; pk uuid; sc uuid; made timestamptz;
begin
  if jsonb_typeof(e->'data') is distinct from 'object' or length(e->>'data') > 30000 then return 'This entry can''t be read.'; end if;
  ev := (e->>'event')::uuid; pk := (e->>'pack')::uuid; sc := (e->>'scout')::uuid;
  if not exists (select 1 from public.sct_events where id = ev) then return 'Its event was deleted.'; end if;
  if e->>'kind' in ('match', 'notes') and coalesce(e->>'match', '') !~ '^[pqe][0-9]{1,3}$' then return 'It has no match number.'; end if;
  if e->>'kind' in ('match', 'pit') and (e->>'team')::int is null then return 'It has no team number.'; end if;
  -- Tablet clocks can be wrong, so a time in the future becomes now.
  made := least(coalesce(to_timestamp((e->>'at')::double precision / 1000), now()), now());
  insert into public.sct_entries (id, event_id, kind, match_key, team, station, scout_id, scout_name, pack_id, pack_version, data, replaces, device_id, via, carried_by, made_at)
  values ((e->>'id')::uuid, ev, e->>'kind', e->>'match', (e->>'team')::int, e->>'station',
    (select id from public.profiles where id = sc), left(coalesce(nullif(trim(e->>'name'), ''), 'Unknown'), 60),
    (select id from public.sct_packs where id = pk), (e->>'packv')::int, e->'data', (e->>'replaces')::uuid, p_device, p_via, p_by, made)
  on conflict (id) do nothing;
  return null;
exception when others then
  return 'This entry can''t be read.';
end $$;

create or replace function public.sct_keep_all(p_entries jsonb, p_via text, p_by uuid, p_device uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e jsonb; why text; ok jsonb := '[]'; bad jsonb := '{}'; ev uuid; keys text[] := '{}';
begin
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) > 100 then raise exception 'Send up to 100 entries at a time.'; end if;
  for e in select * from jsonb_array_elements(p_entries) loop
    why := public.sct_keep(e, coalesce(p_via, case when e->>'qr' = 'true' then 'qr' else 'direct' end), p_by, p_device);
    if why is null then
      ok := ok || jsonb_build_array(e->>'id'); ev := (e->>'event')::uuid; keys := keys || (e->>'match');
    else bad := bad || jsonb_build_object(coalesce(e->>'id', '?'), why); end if;
  end loop;
  return jsonb_build_object('ok', ok, 'bad', bad, 'coverage', case when ev is null then '{}'::jsonb else public.sct_coverage(ev, keys) end);
end $$;

-- From a signed-in phone or laptop: its own entries, and the ones it carried from tablets (marked "qr": true).
create or replace function public.sct_submit(p_entries jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('open_app');
  return public.sct_keep_all(p_entries, null, auth.uid(), null);
end $$;

-- ============================================================
-- 5. Team tablets: not signed in as anyone, they hold a token from pairing
-- ============================================================
create or replace function public.sct_device_by_token(p_token text)
returns public.sct_devices language sql stable security definer set search_path = public as $$
  select * from public.sct_devices
  where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and revoked_at is null;
$$;

create or replace function public.sct_device_code(p_id uuid, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare code text := lpad((floor(random() * 1000000))::int::text, 6, '0'); d uuid;
begin
  perform public.sct_need('tablets');
  while exists (select 1 from public.sct_devices where pair_code = code and pair_expires > now()) loop
    code := lpad((floor(random() * 1000000))::int::text, 6, '0');
  end loop;
  if p_id is null then
    insert into public.sct_devices (name, pair_code, pair_expires, created_by) values (trim(p_name), code, now() + interval '30 minutes', auth.uid()) returning id into d;
  else
    -- The old pairing keeps working until the new code is used, so a tablet is never cut off by accident.
    update public.sct_devices set pair_code = code, pair_expires = now() + interval '30 minutes', revoked_at = null where id = p_id returning id into d;
  end if;
  return jsonb_build_object('id', d, 'code', code);
end $$;

create or replace function public.sct_device_pair(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.sct_devices; tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  perform pg_sleep(0.4);  -- slows down guessing
  select * into d from public.sct_devices where pair_code = p_code and pair_expires > now() and revoked_at is null for update;
  if d.id is null then return jsonb_build_object('error', 'That code is wrong or has expired. Ask a Lead for a new one.'); end if;
  update public.sct_devices set token_hash = encode(extensions.digest(tok, 'sha256'), 'hex'), pair_code = null, pair_expires = null, last_seen_at = now() where id = d.id;
  return jsonb_build_object('token', tok, 'name', d.name);
end $$;

create or replace function public.sct_device_bundle(p_token text, p_have text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.sct_devices := public.sct_device_by_token(p_token);
begin
  if d.id is null then return jsonb_build_object('unpaired', true); end if;
  update public.sct_devices set last_seen_at = now() where id = d.id;
  return public.sct_wrap_bundle(p_have) || jsonb_build_object('device', d.name);
end $$;

create or replace function public.sct_device_submit(p_token text, p_entries jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.sct_devices := public.sct_device_by_token(p_token);
begin
  if d.id is null then return jsonb_build_object('unpaired', true); end if;
  update public.sct_devices set last_seen_at = now() where id = d.id;
  return public.sct_keep_all(p_entries, 'tablet', null, d.id);
end $$;

create or replace function public.sct_device_remove(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('tablets');
  update public.sct_devices set revoked_at = now(), token_hash = null, pair_code = null where id = p_id;
end $$;

-- ============================================================
-- 6. The portal pages
-- ============================================================
create or replace function public.sct_boot()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sct_can('open_app') then return null; end if;
  return jsonb_build_object(
    'perms', (select coalesce(jsonb_agg(key order by sort), '[]') from public.sct_perms where public.sct_can(key)),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'code', e.code, 'starts', e.starts_on, 'ends', e.ends_on, 'pack', e.pack_id, 'active', e.active,
        'teams', (select count(*) from public.sct_teams t where t.event_id = e.id), 'matches', (select count(*) from public.sct_matches m where m.event_id = e.id),
        'entries', (select count(*) from public.sct_entries x where x.event_id = e.id and x.removed_at is null)) order by e.active desc, e.starts_on desc nulls last, e.created_at desc), '[]') from public.sct_events e),
    'packs', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'season', k.season, 'version', k.version, 'updated', k.updated_at,
        'changed', k.version = 0 or k.draft is distinct from (select v.data from public.sct_pack_versions v where v.pack_id = k.id and v.version = k.version)) order by k.season desc, k.name), '[]') from public.sct_packs k),
    'devices', case when public.sct_can('tablets') then (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'paired', d.token_hash is not null, 'seen', d.last_seen_at,
        'code', case when d.pair_expires > now() then d.pair_code end) order by d.name), '[]') from public.sct_devices d where d.revoked_at is null) end);
end $$;

create or replace function public.sct_event(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.sct_need('open_app');
  return jsonb_build_object(
    'teams', (select coalesce(jsonb_agg(jsonb_build_array(t.team, t.name) order by t.team), '[]') from public.sct_teams t where t.event_id = p_event),
    'matches', (select coalesce(jsonb_agg(jsonb_build_array(m.key, to_jsonb(m.teams), m.time_label) order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int), '[]') from public.sct_matches m where m.event_id = p_event),
    'coverage', public.sct_coverage(p_event),
    'pits', (select coalesce(jsonb_agg(distinct e.team), '[]') from public.sct_entries e where e.event_id = p_event and e.kind = 'pit' and e.removed_at is null));
end $$;

create or replace function public.sct_entry_list(p_event uuid, p_team int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.sct_need('see_data');
  return jsonb_build_object(
    'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'match', e.match_key, 'team', e.team, 'station', e.station, 'name', e.scout_name,
        'pack', e.pack_id, 'packv', e.pack_version, 'data', e.data, 'at', e.made_at, 'got', e.received_at, 'via', e.via, 'replaces', e.replaces, 'removed', e.removed_at is not null,
        'replaced', exists (select 1 from public.sct_entries n where n.replaces = e.id and n.removed_at is null),
        'tablet', (select d.name from public.sct_devices d where d.id = e.device_id),
        'carrier', (select coalesce(nullif(trim(p.full_name), ''), p.username) from public.profiles p where p.id = e.carried_by and e.via = 'qr')) order by e.received_at desc), '[]')
      from public.sct_entries e where e.event_id = p_event and (p_team is null or e.team = p_team or e.kind = 'notes')),
    'packs', (select coalesce(jsonb_object_agg(v.pack_id || ':' || v.version, v.data - 'field'), '{}') from public.sct_pack_versions v
      where exists (select 1 from public.sct_entries e where e.event_id = p_event and e.pack_id = v.pack_id and e.pack_version = v.version)),
    'field', (select v.data->'field' from public.sct_events ev join public.sct_packs k on k.id = ev.pack_id
      join public.sct_pack_versions v on v.pack_id = k.id and v.version = k.version where ev.id = p_event),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'team', p.team, 'path', p.path) order by p.added_at), '[]')
      from public.sct_photos p where p.event_id = p_event and (p_team is null or p.team = p_team)));
end $$;

create or replace function public.sct_entry_remove(p_id uuid, p_removed boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('manage_event');
  update public.sct_entries set removed_at = case when p_removed then now() end, removed_by = case when p_removed then auth.uid() end where id = p_id;
end $$;

create or replace function public.sct_event_save(p_id uuid, p_name text, p_code text, p_starts date, p_ends date, p_pack uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare r uuid;
begin
  perform public.sct_need('manage_event');
  if p_id is null then
    insert into public.sct_events (name, code, starts_on, ends_on, pack_id, active)
    values (trim(p_name), nullif(upper(trim(p_code)), ''), p_starts, p_ends, p_pack, not exists (select 1 from public.sct_events where active)) returning id into r;
  else
    update public.sct_events set name = trim(p_name), code = nullif(upper(trim(p_code)), ''), starts_on = p_starts, ends_on = p_ends, pack_id = p_pack where id = p_id returning id into r;
  end if;
  return r;
end $$;

create or replace function public.sct_event_activate(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('manage_event');
  update public.sct_events set active = false where active and id <> p_id;
  update public.sct_events set active = true where id = p_id;
end $$;

-- Only an event with nothing scouted can be deleted.
create or replace function public.sct_event_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('manage_event');
  if exists (select 1 from public.sct_entries where event_id = p_id) or exists (select 1 from public.sct_photos where event_id = p_id) then
    raise exception 'This event has scouting data, so it can''t be deleted.';
  end if;
  delete from public.sct_events where id = p_id;
end $$;

-- p_teams: [[9181, "Platy Pirates"], …]; replaces the list.
create or replace function public.sct_teams_save(p_event uuid, p_teams jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('manage_event');
  delete from public.sct_teams where event_id = p_event;
  insert into public.sct_teams (event_id, team, name)
  select p_event, (t->>0)::int, max(nullif(trim(t->>1), '')) from jsonb_array_elements(p_teams) t group by (t->>0)::int;
end $$;

-- p_matches: [["q14", [r1,r2,r3,b1,b2,b3], "Fri 9:00 AM"], …]. Adds and updates; p_clear drops the matches that aren't in the list.
create or replace function public.sct_matches_save(p_event uuid, p_matches jsonb, p_clear boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('manage_event');
  if p_clear then
    delete from public.sct_matches m where m.event_id = p_event and not exists (select 1 from jsonb_array_elements(p_matches) x where x->>0 = m.key);
  end if;
  insert into public.sct_matches (event_id, key, teams, time_label)
  select p_event, x->>0, array(select v::int from jsonb_array_elements_text(x->1) with ordinality a(v, n) order by n), nullif(trim(x->>2), '') from jsonb_array_elements(p_matches) x
  on conflict (event_id, key) do update set teams = excluded.teams, time_label = excluded.time_label;
  insert into public.sct_teams (event_id, team)
  select distinct p_event, unnest(m.teams) from public.sct_matches m where m.event_id = p_event
  on conflict do nothing;
end $$;

create or replace function public.sct_pack(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.sct_need('packs');
  return (select jsonb_build_object('id', k.id, 'name', k.name, 'season', k.season, 'version', k.version, 'draft', k.draft) from public.sct_packs k where k.id = p_id);
end $$;

create or replace function public.sct_pack_save(p_id uuid, p_name text, p_season int, p_draft jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare r uuid;
begin
  perform public.sct_need('packs');
  if jsonb_typeof(p_draft->'match') is distinct from 'object' or jsonb_typeof(p_draft->'pit') is distinct from 'array' or jsonb_typeof(p_draft->'timing') is distinct from 'array' then
    raise exception 'That season pack is missing something.';
  end if;
  if length(p_draft::text) > 700000 then raise exception 'That season pack is too big. Use a smaller field picture.'; end if;
  if p_id is null then
    insert into public.sct_packs (name, season, draft, created_by) values (trim(p_name), p_season, p_draft, auth.uid()) returning id into r;
  else
    update public.sct_packs set name = trim(p_name), season = p_season, draft = p_draft, updated_at = now() where id = p_id returning id into r;
  end if;
  return r;
end $$;

create or replace function public.sct_pack_publish(p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  perform public.sct_need('packs');
  update public.sct_packs set version = version + 1 where id = p_id returning version into v;
  insert into public.sct_pack_versions (pack_id, version, data, published_by) select id, version, draft, auth.uid() from public.sct_packs where id = p_id;
  return v;
end $$;

create or replace function public.sct_pack_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('packs');
  if exists (select 1 from public.sct_events where pack_id = p_id) or exists (select 1 from public.sct_entries where pack_id = p_id) then
    raise exception 'An event uses this season pack, so it can''t be deleted.';
  end if;
  delete from public.sct_packs where id = p_id;
end $$;

-- ============================================================
-- 7. Robot photos (private bucket 'scouting': events/{event_id}/{team}/{uuid}.jpg)
-- ============================================================
create or replace function public.sct_photo_add(p_event uuid, p_team int, p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('open_app');
  if p_path not like 'events/' || p_event || '/' || p_team || '/%' then raise exception 'That photo is in the wrong place.'; end if;
  insert into public.sct_photos (event_id, team, path, added_by) values (p_event, p_team, p_path, auth.uid()) on conflict (path) do nothing;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('scouting', 'scouting', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "scouting read" on storage.objects;
create policy "scouting read" on storage.objects for select to authenticated using (bucket_id = 'scouting' and public.sct_can('see_data'));
drop policy if exists "scouting upload" on storage.objects;
create policy "scouting upload" on storage.objects for insert to authenticated with check (bucket_id = 'scouting' and public.sct_can('open_app') and public.funding_path_id(name, 'events') is not null);

insert into public.file_rules (bucket, max_bytes, mime_types) values ('scouting', 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (bucket) do update set max_bytes = excluded.max_bytes, mime_types = excluded.mime_types;

-- 0066's file_can(), plus the 'scouting' bucket. If 0044 or 0066 is ever run again, run this file again after it.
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

    when 'scouting' then case p_op
      when 'select' then public.sct_can('see_data')
      when 'insert' then public.sct_can('open_app') and public.funding_path_id(p_name, 'events') is not null
      else false end

    else false end, false);
$$;

-- ============================================================
-- 8. Live updates (a ping with no data in it) and who may call what
-- ============================================================
create or replace function public.sct_ping()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    perform realtime.send(jsonb_build_object('at', extract(epoch from now())), 'changed', 'scouting', false);
  exception when others then null;
  end;
  return null;
end $$;
drop trigger if exists sct_entries_ping on public.sct_entries;
create trigger sct_entries_ping after insert or update on public.sct_entries for each statement execute function public.sct_ping();

do $$
declare t text;
begin
  foreach t in array array['sct_perms','sct_role_defaults','sct_perm_overrides','sct_packs','sct_pack_versions','sct_events','sct_teams','sct_matches','sct_devices','sct_entries','sct_photos'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
drop policy if exists "read perms" on public.sct_perms;
create policy "read perms" on public.sct_perms for select using (public.is_active_member());
drop policy if exists "read role defaults" on public.sct_role_defaults;
create policy "read role defaults" on public.sct_role_defaults for select using (public.is_active_member());
drop policy if exists "edit role defaults" on public.sct_role_defaults;
create policy "edit role defaults" on public.sct_role_defaults for all
  using (public.sct_can('manage_permissions') and role_key <> 'team_admin') with check (public.sct_can('manage_permissions') and role_key <> 'team_admin');
drop policy if exists "read overrides" on public.sct_perm_overrides;
create policy "read overrides" on public.sct_perm_overrides for select using (user_id = auth.uid() or public.sct_can('manage_permissions'));
drop policy if exists "edit overrides" on public.sct_perm_overrides;
create policy "edit overrides" on public.sct_perm_overrides for all
  using (public.sct_can('manage_permissions')) with check (public.sct_can('manage_permissions'));

do $$
declare f record;
  member_fns text[] := array['sct_can','sct_boot','sct_bundle','sct_submit','sct_event','sct_entry_list','sct_entry_remove','sct_event_save','sct_event_activate','sct_event_delete',
    'sct_teams_save','sct_matches_save','sct_pack','sct_pack_save','sct_pack_publish','sct_pack_delete','sct_photo_add','sct_device_code','sct_device_remove'];
  tablet_fns text[] := array['sct_device_pair','sct_device_bundle','sct_device_submit'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'sct\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (member_fns) then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.proname = any (tablet_fns) then execute format('grant execute on function %s to anon, authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
