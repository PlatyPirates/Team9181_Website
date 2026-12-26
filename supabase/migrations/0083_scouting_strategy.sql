-- Competition, phases 2 and 3: official data by event code, shifts, match plans and the picklist.
-- Run after 0082. Safe to run twice. If 0075 is ever run again, run 0076 to 0083 again after it.

-- ============================================================
-- 1. Permissions
-- ============================================================
do $$
declare fresh boolean := not exists (select 1 from public.sct_perms where key = 'picklist');
begin
  insert into public.sct_perms (key, label, description, grp, sort) values
    ('shifts',   'Plan shifts', 'Decide who scouts which robot in each match', 'running', 32),
    ('picklist', 'Picklist',    'See and change the picklist, and mark teams taken during alliance selection', 'running', 34)
  on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;
  -- Only the first time, so running this again doesn't undo what a Lead changed.
  if fresh then
    insert into public.sct_role_defaults (role_key, perm)
    select r, p from unnest(array['team_captain','mentor','mentor_business','lead','lead_finance','team_admin']) r cross join unnest(array['shifts','picklist']) p
    on conflict do nothing;
  end if;
end $$;

-- ============================================================
-- 2. Tables. Like the others, the browser only reaches them through the functions below.
-- ============================================================
alter table public.sct_matches add column if not exists breakdown jsonb;           -- the official score, by part
alter table public.sct_matches add column if not exists typed_red int;             -- read off the screen by us, for when nobody publishes it
alter table public.sct_matches add column if not exists typed_blue int;
alter table public.sct_events add column if not exists crew uuid[] not null default '{}';
-- Judge robots by their share of the official score, instead of by our counts alone.
alter table public.sct_events add column if not exists use_official boolean not null default false;

-- What The Blue Alliance, FIRST and Statbotics said last, and when we asked.
create table if not exists public.sct_official (
  event_id uuid primary key references public.sct_events(id) on delete cascade,
  teams jsonb not null default '{}',   -- {"118": {"rank": 1, "rp": 3.2, "opr": 80, "epa": 75, …}}
  tags jsonb not null default '{}',    -- so an answer that hasn't changed isn't sent again
  source text,
  error text,
  asked_at timestamptz,
  got_at timestamptz
);

create table if not exists public.sct_shifts (
  event_id uuid not null references public.sct_events(id) on delete cascade,
  match_key text not null check (match_key ~ '^[pqe][0-9]{1,3}$'),
  scout_id uuid not null references public.profiles(id) on delete cascade,
  station text not null check (station in ('r1','r2','r3','b1','b2','b3')),
  primary key (event_id, match_key, scout_id)
);

create table if not exists public.sct_plans (
  event_id uuid not null references public.sct_events(id) on delete cascade,
  match_key text not null check (match_key ~ '^[pqe][0-9]{1,3}$'),
  data jsonb not null,
  version int not null default 1,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (event_id, match_key)
);

create table if not exists public.sct_picklists (
  event_id uuid primary key references public.sct_events(id) on delete cascade,
  data jsonb not null,
  version int not null default 1,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.sct_official enable row level security;
alter table public.sct_shifts enable row level security;
alter table public.sct_plans enable row level security;
alter table public.sct_picklists enable row level security;
revoke all on public.sct_official, public.sct_shifts, public.sct_plans, public.sct_picklists from anon, authenticated;

drop trigger if exists sct_plans_ping on public.sct_plans;
create trigger sct_plans_ping after insert or update on public.sct_plans for each statement execute function public.sct_ping();
drop trigger if exists sct_picklists_ping on public.sct_picklists;
create trigger sct_picklists_ping after insert or update on public.sct_picklists for each statement execute function public.sct_ping();

-- ============================================================
-- 3. Official data. The website's server asks the other sites and hands the answers over with the service key.
-- ============================================================
-- Takes a turn at asking. Null when it isn't time: every 2 minutes during the event, or every 15 seconds for someone who pressed the button.
create or replace function public.sct_official_claim(p_event uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.sct_events; o public.sct_official;
begin
  if p_event is not null then select * into e from public.sct_events where id = p_event;
  else
    select * into e from public.sct_events where active and code is not null
      and (now() at time zone 'America/Chicago')::date between starts_on - 1 and coalesce(ends_on, starts_on) + 1;
  end if;
  if e.id is null or e.code is null then return null; end if;
  insert into public.sct_official (event_id) values (e.id) on conflict do nothing;
  update public.sct_official set asked_at = now()
    where event_id = e.id and (asked_at is null or asked_at < now() - case when p_event is null then interval '2 minutes' else interval '15 seconds' end)
    returning * into o;
  if o.event_id is null then return null; end if;
  return jsonb_build_object('id', e.id, 'code', e.code, 'year', extract(year from coalesce(e.starts_on, now()::date))::int, 'tags', o.tags, 'teams', o.teams,
    'names', (select count(*) from public.sct_teams t where t.event_id = e.id and t.name is not null),
    'matches', (select coalesce(jsonb_agg(jsonb_build_object('k', m.key, 't', m.time_label, 's', m.red_score is not null)), '[]') from public.sct_matches m where m.event_id = e.id));
end $$;

-- p: {teams: [[118, name, place, picture, logo]], matches: [[key, [6 teams], time, [red, blue] or null, breakdown or null]], stats, tags, source, error}
-- Only adds and updates, so nothing pasted in is lost when a site has less than we do.
create or replace function public.sct_official_save(p_event uuid, p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare changed int := 0; n int;
begin
  insert into public.sct_teams as s (event_id, team, name, place, photo_url, logo_url)
  select p_event, (t->>0)::int, max(nullif(trim(t->>1), '')), max(left(nullif(trim(t->>2), ''), 120)), max(public.sct_link(t->>3)),
    max(case when t->>4 ~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' and length(t->>4) < 20000 then t->>4 end)
  from jsonb_array_elements(coalesce(p->'teams', '[]')) t group by (t->>0)::int
  on conflict (event_id, team) do update set name = coalesce(excluded.name, s.name), place = coalesce(excluded.place, s.place),
    photo_url = coalesce(s.photo_url, excluded.photo_url), logo_url = coalesce(excluded.logo_url, s.logo_url)
  where (coalesce(excluded.name, s.name), coalesce(excluded.place, s.place), coalesce(s.photo_url, excluded.photo_url), coalesce(excluded.logo_url, s.logo_url))
    is distinct from (s.name, s.place, s.photo_url, s.logo_url);
  get diagnostics n = row_count; changed := changed + n;

  insert into public.sct_matches as s (event_id, key, teams, time_label, red_score, blue_score, breakdown)
  select p_event, x->>0, array(select v::int from jsonb_array_elements_text(x->1) with ordinality a(v, i) order by i), nullif(trim(x->>2), ''),
    (x->3->>0)::int, (x->3->>1)::int, nullif(x->4, 'null')
  from jsonb_array_elements(coalesce(p->'matches', '[]')) x where jsonb_array_length(x->1) = 6
  on conflict (event_id, key) do update set teams = excluded.teams, time_label = coalesce(excluded.time_label, s.time_label),
    red_score = coalesce(excluded.red_score, s.red_score), blue_score = coalesce(excluded.blue_score, s.blue_score), breakdown = coalesce(excluded.breakdown, s.breakdown)
  where (excluded.teams, coalesce(excluded.time_label, s.time_label), coalesce(excluded.red_score, s.red_score), coalesce(excluded.blue_score, s.blue_score), coalesce(excluded.breakdown, s.breakdown))
    is distinct from (s.teams, s.time_label, s.red_score, s.blue_score, s.breakdown);
  get diagnostics n = row_count; changed := changed + n;
  insert into public.sct_teams (event_id, team)
  select distinct p_event, unnest(m.teams) from public.sct_matches m where m.event_id = p_event on conflict do nothing;

  if p->'stats' is not null and exists (select 1 from public.sct_official where event_id = p_event and teams is distinct from p->'stats') then changed := changed + 1; end if;
  update public.sct_official set teams = coalesce(p->'stats', teams), tags = coalesce(p->'tags', tags), source = coalesce(p->>'source', source), error = p->>'error',
    got_at = case when p->>'source' is not null then now() else got_at end where event_id = p_event;
  -- Open pages load again only when something is new.
  if changed > 0 then
    begin perform realtime.send(jsonb_build_object('at', extract(epoch from now())), 'changed', 'scouting', false); exception when others then null; end;
  end if;
end $$;

-- The score as one of us read it off the screen. An official score always wins over it.
create or replace function public.sct_score_type(p_event uuid, p_match text, p_red int, p_blue int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('open_app');
  if least(p_red, p_blue) < 0 or greatest(p_red, p_blue) > 5000 then raise exception 'That score doesn''t look right.'; end if;
  update public.sct_matches set typed_red = p_red, typed_blue = p_blue where event_id = p_event and key = p_match;
  if not found then raise exception 'That match isn''t on the schedule.'; end if;
end $$;

create or replace function public.sct_use_official(p_event uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('manage_event');
  update public.sct_events set use_official = p_on where id = p_event;
end $$;

-- ============================================================
-- 4. Everything the dashboard, match plans and picklist work from. The scouting app keeps a copy for when there's no signal.
-- ============================================================
create or replace function public.sct_strategy(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.sct_need('see_data');
  return jsonb_build_object(
    'event', (select jsonb_build_object('id', e.id, 'name', e.name, 'code', e.code, 'starts', e.starts_on, 'useOfficial', e.use_official) from public.sct_events e where e.id = p_event),
    'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'match', e.match_key, 'team', e.team, 'station', e.station, 'name', e.scout_name,
        'pack', e.pack_id, 'packv', e.pack_version, 'data', e.data, 'at', e.made_at, 'removed', false, 'replaced', false) order by e.made_at), '[]')
      from public.sct_entries e where e.event_id = p_event and e.removed_at is null and not exists (select 1 from public.sct_entries n where n.replaces = e.id and n.removed_at is null)),
    'packs', (select coalesce(jsonb_object_agg(v.pack_id || ':' || v.version, v.data - 'field'), '{}') from public.sct_pack_versions v
      where exists (select 1 from public.sct_entries e where e.event_id = p_event and e.pack_id = v.pack_id and e.pack_version = v.version)),
    'pack', (select v.data from public.sct_events ev join public.sct_packs k on k.id = ev.pack_id
      join public.sct_pack_versions v on v.pack_id = k.id and v.version = k.version where ev.id = p_event),
    'teams', (select coalesce(jsonb_agg(jsonb_build_object('team', t.team, 'name', t.name, 'logo', t.logo_url) order by t.team), '[]') from public.sct_teams t where t.event_id = p_event),
    'matches', (select coalesce(jsonb_agg(jsonb_build_object('key', m.key, 'teams', to_jsonb(m.teams), 'time', m.time_label,
        'score', case when m.red_score is not null and m.blue_score is not null then jsonb_build_array(m.red_score, m.blue_score) end,
        'typed', case when m.typed_red is not null and m.typed_blue is not null then jsonb_build_array(m.typed_red, m.typed_blue) end, 'parts', m.breakdown)
        order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int), '[]') from public.sct_matches m where m.event_id = p_event),
    'official', (select jsonb_build_object('teams', o.teams, 'source', o.source, 'error', o.error, 'at', o.got_at) from public.sct_official o where o.event_id = p_event),
    'plans', (select coalesce(jsonb_object_agg(p.match_key, jsonb_build_object('data', p.data, 'version', p.version, 'by', public.sct_short_name(p.updated_by))), '{}') from public.sct_plans p where p.event_id = p_event),
    'picks', case when public.sct_can('picklist') then coalesce((select jsonb_build_object('data', l.data, 'version', l.version, 'by', public.sct_short_name(l.updated_by)) from public.sct_picklists l where l.event_id = p_event),
      jsonb_build_object('data', null, 'version', 0)) end);
end $$;

create or replace function public.sct_short_name(p uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(full_name), ''), username) from public.profiles where id = p;
$$;

-- Saves a plan or the picklist. p_have is the version the change was made on: if someone saved meanwhile, nothing is
-- overwritten and the newer one comes back, unless p_force.
create or replace function public.sct_doc_save(p_event uuid, p_match text, p_data jsonb, p_have int, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v int;
begin
  perform public.sct_need(case when p_match is null then 'picklist' else 'see_data' end);
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 400000 then raise exception 'That''s too big to save. Erase some of the drawing.'; end if;
  if p_match is null then
    insert into public.sct_picklists as s (event_id, data, updated_by) values (p_event, p_data, auth.uid())
    on conflict (event_id) do update set data = excluded.data, version = s.version + 1, updated_by = excluded.updated_by, updated_at = now() where p_force or s.version = p_have
    returning version into v;
    if v is null then return (select jsonb_build_object('newer', jsonb_build_object('data', data, 'version', version, 'by', public.sct_short_name(updated_by))) from public.sct_picklists where event_id = p_event); end if;
  else
    insert into public.sct_plans as s (event_id, match_key, data, updated_by) values (p_event, p_match, p_data, auth.uid())
    on conflict (event_id, match_key) do update set data = excluded.data, version = s.version + 1, updated_by = excluded.updated_by, updated_at = now() where p_force or s.version = p_have
    returning version into v;
    if v is null then return (select jsonb_build_object('newer', jsonb_build_object('data', data, 'version', version, 'by', public.sct_short_name(updated_by))) from public.sct_plans where event_id = p_event and match_key = p_match); end if;
  end if;
  return jsonb_build_object('version', v);
end $$;

-- As in 0078, plus what the other sites say about each team.
create or replace function public.sct_team_list(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.sct_need('see_data');
  return jsonb_build_object(
    'teams', (select coalesce(jsonb_agg(jsonb_build_object('team', t.team, 'name', t.name, 'place', t.place, 'photo', t.photo_url, 'logo', t.logo_url,
        'official', (select o.teams->(t.team::text) from public.sct_official o where o.event_id = p_event)) order by t.team), '[]') from public.sct_teams t where t.event_id = p_event),
    'matches', (select coalesce(jsonb_agg(jsonb_build_array(m.key, to_jsonb(m.teams), m.time_label, case when m.red_score is not null and m.blue_score is not null then jsonb_build_array(m.red_score, m.blue_score) end)
        order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int), '[]') from public.sct_matches m where m.event_id = p_event));
end $$;

-- ============================================================
-- 5. Shifts
-- ============================================================
create or replace function public.sct_shift_list(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.sct_need('open_app');
  return jsonb_build_object(
    'crew', (select to_jsonb(crew) from public.sct_events where id = p_event),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(trim(p.full_name), ''), p.username), 'role', p.role,
        'going', exists (select 1 from public.evt_signups s join public.sct_events e on e.id = p_event where s.event_id = e.portal_event_id and s.member_id = p.id and s.status = 'going'))
        order by coalesce(nullif(trim(p.full_name), ''), p.username)), '[]')
      from public.profiles p where p.status = 'active' and public.sct_can('open_app', p.id)),
    'shifts', (select coalesce(jsonb_agg(jsonb_build_array(s.match_key, s.station, s.scout_id)), '[]') from public.sct_shifts s where s.event_id = p_event));
end $$;

-- Replaces the shifts of the matches in p_keys. p_shifts: [["q14", "r1", scout id], …]
create or replace function public.sct_shifts_save(p_event uuid, p_crew uuid[], p_keys text[], p_shifts jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('shifts');
  update public.sct_events set crew = coalesce(p_crew, crew) where id = p_event;
  delete from public.sct_shifts where event_id = p_event and match_key = any (p_keys);
  insert into public.sct_shifts (event_id, match_key, station, scout_id)
  select p_event, x->>0, x->>1, (x->>2)::uuid from jsonb_array_elements(p_shifts) x where x->>0 = any (p_keys);
exception when unique_violation then raise exception 'Someone is down for two robots in the same match.';
end $$;

-- As in 0075, plus the shifts, squeezed so they fit in a few QR codes: "crew" lists the scouts, and "shifts" says
-- for each match who has which robot, as pairs of robot (0 to 5) and place in the crew list: {"q14": "0:3 1:7"}
create or replace function public.sct_bundle_data()
returns jsonb language sql stable security definer set search_path = public as $$
  with sh as (select s.match_key, s.station, dense_rank() over (order by s.scout_id) - 1 as n, s.scout_id
    from public.sct_shifts s join public.sct_events e on e.id = s.event_id and e.active)
  select jsonb_build_object(
    'event', jsonb_build_object('id', e.id, 'name', e.name, 'code', e.code, 'starts', e.starts_on, 'ends', e.ends_on),
    'teams', coalesce((select jsonb_agg(jsonb_build_array(t.team, t.name) order by t.team) from public.sct_teams t where t.event_id = e.id), '[]'),
    'matches', coalesce((select jsonb_agg(jsonb_build_array(m.key, to_jsonb(m.teams), m.time_label)
        order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int) from public.sct_matches m where m.event_id = e.id), '[]'),
    'pack', (select jsonb_build_object('id', v.pack_id, 'version', v.version, 'data', v.data)
        from public.sct_packs k join public.sct_pack_versions v on v.pack_id = k.id and v.version = k.version where k.id = e.pack_id),
    'crew', coalesce((select jsonb_agg(c.scout_id order by c.n) from (select distinct scout_id, n from sh) c), '[]'),
    'shifts', coalesce((select jsonb_object_agg(g.match_key, g.s) from (
        select match_key, string_agg((array_position(array['r1','r2','r3','b1','b2','b3'], station) - 1) || ':' || n, ' ' order by station, n) as s from sh group by match_key) g), '{}'),
    'scouts', coalesce((select jsonb_agg(jsonb_build_array(s.id, s.nm) order by s.nm) from (
        select p.id, split_part(n.nm, ' ', 1) || case when n.nm like '% %' then ' ' || left(regexp_replace(n.nm, '^.*\s', ''), 1) || '.' else '' end as nm
        from public.profiles p cross join lateral (select trim(coalesce(nullif(trim(p.full_name), ''), p.username)) as nm) n
        where p.status = 'active' and public.sct_can('open_app', p.id)) s), '[]'))
  from public.sct_events e where e.active;
$$;

revoke execute on function public.sct_official_claim(uuid), public.sct_official_save(uuid, jsonb), public.sct_score_type(uuid, text, int, int), public.sct_use_official(uuid, boolean), public.sct_strategy(uuid),
  public.sct_short_name(uuid), public.sct_doc_save(uuid, text, jsonb, int, boolean), public.sct_shift_list(uuid), public.sct_shifts_save(uuid, uuid[], text[], jsonb), public.sct_bundle_data() from public, anon, authenticated;
grant execute on function public.sct_official_claim(uuid), public.sct_official_save(uuid, jsonb) to service_role;
grant execute on function public.sct_score_type(uuid, text, int, int), public.sct_use_official(uuid, boolean), public.sct_strategy(uuid), public.sct_doc_save(uuid, text, jsonb, int, boolean),
  public.sct_shift_list(uuid), public.sct_shifts_save(uuid, uuid[], text[], jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
