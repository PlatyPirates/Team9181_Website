-- Dashboards, part 2: live competition widgets, an event day page, TV screens, quick polls, shout-outs, countdowns from the
-- calendar, and weather with drive time. See DASHBOARD-SETUP.md. Run after 0097. Safe to run more than once.
-- If 0097 is ever run again, run this file again after it.
--
-- The event day page is saved inside the team page: layout.items holds the widgets of both pages, and
-- layout.day = {"on": true, "ids": [the ones on the event day page], "keys": [...]}. Publishing, versions, ticks, timers and
-- alerts therefore work on both without knowing about it.

do $$
begin
  if to_regprocedure('public.dash_alert_batch(boolean)') is null or to_regprocedure('public.sct_live_save(uuid,text,jsonb,boolean)') is null then
    raise exception 'Run the migrations up to 0097 first.';
  end if;
end $$;

-- ============================================================
-- 1. Tables
-- ============================================================
alter table public.calendar_events add column if not exists countdown boolean not null default false;   -- "Add a countdown" in the event form
create index if not exists calendar_events_countdown on public.calendar_events (starts_at) where countdown;

create table if not exists public.dash_polls (
  id uuid primary key default gen_random_uuid(),
  question text not null check (length(trim(question)) between 1 and 200),
  options text[] not null check (array_length(options, 1) between 2 and 8),
  multi boolean not null default false,       -- more than one answer each
  named boolean not null default false,       -- everyone sees who picked what
  closes_at timestamptz,
  closed_at timestamptz,
  by uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now()
);
create table if not exists public.dash_votes (
  poll_id uuid not null references public.dash_polls(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  picks int[] not null,                       -- positions in options, from 1
  at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

create table if not exists public.dash_shouts (
  id uuid primary key default gen_random_uuid(),
  by uuid not null references public.profiles(id) on delete cascade,
  to_ids uuid[] not null check (array_length(to_ids, 1) between 1 and 8),
  text text not null check (length(trim(text)) between 1 and 200),
  at timestamptz not null default now()
);
create index if not exists dash_shouts_at on public.dash_shouts (at desc);

-- TVs that show the Team Dashboard without anyone signed in. Paired with a code, like the shop TV in Tasks.
create table if not exists public.dash_screens (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  pair_code text,
  pair_expires timestamptz,
  token_hash text,
  last_seen_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.dash_settings (
  id boolean primary key default true check (id),
  shop_address text
);
insert into public.dash_settings (id) values (true) on conflict do nothing;

-- Where an address is, its forecast, and the drive there from the shop. Shared by everyone, so each place is looked up once.
create table if not exists public.dash_places (
  q text primary key check (length(q) <= 300),        -- the address as typed, lower case
  lat double precision, lon double precision,
  city text,                                          -- set when only the city was found, so times are rough
  tried_at timestamptz, busy_at timestamptz,
  weather jsonb, weather_at timestamptz,
  drive jsonb, drive_from text
);

-- Matches we've already told phones about.
create table if not exists public.dash_called (
  event_id uuid not null references public.sct_events(id) on delete cascade,
  match text not null,
  at timestamptz not null default now(),
  primary key (event_id, match)
);

-- ============================================================
-- 2. What the new widgets read
-- ============================================================
-- As in 0097, plus the kinds below.
create or replace function public.dash_src_ok(k text, uid uuid default auth.uid())
returns boolean language plpgsql stable security definer set search_path = public as $$
declare a text := split_part(k, '|', 1); b text := split_part(k, '|', 2);
begin
  if a in ('num','chart') then a := b; end if;
  return case
    when a in ('tasks','boards','help','tasks_due','tasks_late','tasks_open','help_open','tasks_blocked','team_tasks_late',
               'tasks_left','tasks_done','my_tasks_done','tasks_by_board','tasks_by_status') then public.tsk_can('view', uid)
    when a in ('training','training_open','my_training') then public.trn_can('take', uid)
    when a = 'training_done' then public.trn_can('progress', uid)
    when a in ('hours','hours_season','hours_week','my_hours') then public.att_can('use', uid)
    when a in ('team_hours','attendance','subteam_hours','team_hours_week') then public.att_can('metrics', uid)
    when a in ('buys','buys_open') then public.pur_can('open_app', uid)
    when a in ('low','parts_low') then public.inv_can('open_app', uid)
    when a in ('batteries_ready','sofar','scouted','batteries','our_scores') then public.sct_can('open_app', uid)
    when a = 'scouting_data' then public.sct_can('see_data', uid)
    when a in ('money','money_cats','spent_season') then public.fin_can('view_summary', uid)
    when a in ('polls','shouts') then public.dash_can('view_team', uid)
    -- Match day itself is open to every member in Competition too.
    when a in ('wait','meet','events','count','deck','on_deck','match','flagged','trip') then exists (select 1 from public.profiles where id = uid and status = 'active')
    else false end;
end $$;

-- p1, q14, e3 in the order they're played.
create or replace function public.dash_match_order(k text)
returns int language sql immutable as $$ select position(left(k, 1) in 'pqe') * 1000 + coalesce(nullif(regexp_replace(k, '\D', '', 'g'), '')::int, 0) $$;

-- Our scores at the current event: [[match, us, them], ...].
create or replace function public.dash_our_scores()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_array(key, case when red then r else b end, case when red then b else r end) order by public.dash_match_order(key)), '[]')
    from (select m.key, 9181 = any (m.teams[1:3]) as red, coalesce(m.red_score, m.typed_red) r, coalesce(m.blue_score, m.typed_blue) b
            from public.sct_matches m join public.sct_events e on e.id = m.event_id and e.active where 9181 = any (m.teams)) q
   where r is not null and b is not null;
$$;

create or replace function public.dash_sofar()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('name', e.name, 'us', o.teams -> '9181', 'at', o.got_at, 'n', (select count(*) from public.sct_teams t where t.event_id = e.id), 'm', public.dash_our_scores())
    from public.sct_events e left join public.sct_official o on o.event_id = e.id where e.active), '{}');
$$;

-- How scouting is going: robots seen, matches with someone missing, pits left, and who's on now and next.
create or replace function public.dash_scouted()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ev public.sct_events; cov jsonb; upto int; nxt text[];
begin
  select * into ev from public.sct_events where active;
  if not found then return '{}'; end if;
  cov := public.sct_coverage(ev.id);
  select max(public.dash_match_order(key)) into upto from public.sct_matches where event_id = ev.id and (coalesce(red_score, typed_red) is not null or cov ? key);
  nxt := array(select key from public.sct_matches where event_id = ev.id and public.dash_match_order(key) > coalesce(upto, 0) order by public.dash_match_order(key) limit 2);
  return jsonb_build_object('name', ev.name,
    'seen', (select coalesce(sum(jsonb_array_length(v)), 0) from jsonb_each(cov) c(k, v)),
    'of', 6 * (select count(*) from public.sct_matches where event_id = ev.id and public.dash_match_order(key) <= upto),
    'missed', (select coalesce(jsonb_agg(jsonb_build_array(key, 6 - n) order by public.dash_match_order(key) desc), '[]') from (
        select key, coalesce(jsonb_array_length(cov -> key), 0) n from public.sct_matches
         where event_id = ev.id and public.dash_match_order(key) <= upto and coalesce(jsonb_array_length(cov -> key), 0) < 6 order by public.dash_match_order(key) desc limit 6) q),
    'teams', (select count(*) from public.sct_teams where event_id = ev.id),
    'pits', (select coalesce(jsonb_agg(t.team order by t.team), '[]') from public.sct_teams t where t.event_id = ev.id and t.team <> 9181
        and not exists (select 1 from public.sct_entries x where x.event_id = ev.id and x.kind = 'pit' and x.team = t.team and x.removed_at is null)),
    'on', (select coalesce(jsonb_agg(jsonb_build_object('k', n.k, 'who', (select coalesce(jsonb_agg(jsonb_build_array(s.station, public.dash_name(s.scout_id)) order by s.station desc), '[]')
        from public.sct_shifts s where s.event_id = ev.id and s.match_key = n.k)) order by n.o), '[]') from unnest(nxt) with ordinality n(k, o)));
end $$;

-- Batteries and what they ran in. The notes and names people wrote stay in Competition.
create or replace function public.dash_batteries()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'day', (select public.sct_day(id) from public.sct_events where active),
    'list', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'label', label, 'status', status, 'note', null) order by length(label), label), '[]') from public.sct_batteries where removed_at is null),
    'uses', (select coalesce(jsonb_agg(jsonb_build_object('event', u.event_id, 'match', u.match_key, 'battery', u.battery_id, 'trouble', to_jsonb(u.trouble))), '[]')
      from public.sct_battery_uses u join public.sct_batteries b on b.id = u.battery_id and b.removed_at is null where u.event_id = (select id from public.sct_events where active)));
$$;

-- Calendar events with "Add a countdown" ticked, for the next year. private: only on your own page.
create or replace function public.dash_flagged()
returns jsonb language sql stable security definer set search_path = public as $$
  with e as (select c.* from public.calendar_events c where c.countdown and c.status = 'approved'
      and c.id in (select public.calendar_visible_event_ids(auth.uid(), now() - interval '12 hours', now() + interval '400 days')) order by c.starts_at limit 40)
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'starts_at', starts_at, 'ends_at', ends_at, 'all_day', all_day, 'rrule', rrule, 'location', location, 'description', null, 'notes', null, 'private', is_private)) from e), '[]'),
    'ex', coalesce((select jsonb_agg(to_jsonb(x)) from public.calendar_event_exceptions x where x.event_id in (select id from e where rrule is not null) and coalesce(x.starts_at, x.original_start) > now() - interval '40 days'), '[]'));
$$;

create or replace function public.dash_poll_list(p_tv boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'q', q.question, 'o', to_jsonb(q.options), 'multi', q.multi, 'named', q.named, 'at', q.at, 'closes', q.closes_at, 'over', q.over,
      'by', public.dash_name(q.by), 'mine', case when p_tv then null else to_jsonb(q.mine) end, 'run', not p_tv and (q.by = auth.uid() and public.dash_can('edit_team') or public.dash_can('edit_team')),
      'people', (select count(*) from public.dash_votes v where v.poll_id = q.id),
      -- Counts come after your own vote, so nobody is swayed by them.
      'n', case when q.see then (select jsonb_agg((select count(*) from public.dash_votes v where v.poll_id = q.id and i = any (v.picks)) order by i) from generate_series(1, array_length(q.options, 1)) i) end,
      'who', case when q.see and q.named and not p_tv then (select jsonb_agg((select coalesce(jsonb_agg(public.dash_name(v.user_id) order by public.dash_name(v.user_id)), '[]') from public.dash_votes v where v.poll_id = q.id and i = any (v.picks)) order by i) from generate_series(1, array_length(q.options, 1)) i) end)
    order by q.over, q.at desc), '[]')
  from (select p.*, m.picks as mine, o.over, (p_tv or m.picks is not null or o.over or public.dash_can('edit_team')) as see
          from public.dash_polls p
          left join public.dash_votes m on m.poll_id = p.id and m.user_id = auth.uid()
          cross join lateral (select p.closed_at is not null or coalesce(p.closes_at <= now(), false) as over) o
         where not o.over or coalesce(p.closed_at, p.closes_at) > now() - interval '2 days'
         order by o.over, p.at desc limit 6) q;
$$;

create or replace function public.dash_shout_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'by', public.dash_name(s.by), 'to', (select jsonb_agg(public.dash_name(u)) from unnest(s.to_ids) u where public.dash_name(u) is not null), 'text', s.text, 'at', s.at,
      'del', s.by = auth.uid() or auth.uid() = any (s.to_ids) or public.dash_can('edit_team')) order by s.at desc), '[]')
    from (select * from public.dash_shouts where at > now() - interval '45 days' order by at desc limit 20) s;
$$;

create or replace function public.dash_place_key(p text)
returns text language sql immutable as $$ select left(lower(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g')), 300) $$;

-- Weather and the drive for one event. b: a calendar event, or "next" for the next Team Events outing. Personal events are
-- never looked up: their address would go to the weather and map services.
create or replace function public.dash_trip(p_what text, p_occ timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e record; w public.dash_places; shop text; sk text; away boolean; near boolean; ev jsonb;
begin
  select shop_address into shop from public.dash_settings;
  sk := public.dash_place_key(shop);
  if p_what = 'next' then
    select x.title, x.location, x.starts_at, x.ends_at, x.all_day, '/portal/events/' || x.id as href into e from public.evt_events x
     where x.status in ('open','closed') and x.signup_scope <> 'invite' and x.ends_at > now() and trim(coalesce(x.location, '')) <> '' and public.dash_place_key(x.location) <> sk and public.evt_visible(x.id, auth.uid())
     order by x.starts_at limit 1;
    if not found then
      -- Nothing in Team Events: the next one-time team event on the calendar with a street number in its place.
      select c.title, c.location, c.starts_at, c.ends_at, c.all_day, '/portal/calendar' as href into e from public.calendar_events c
       where c.rrule is null and not c.is_private and c.status = 'approved' and c.ends_at > now() and c.location ~ '\d' and public.dash_place_key(c.location) <> sk
         and public.cal_can_see_event(c.id, auth.uid()) order by c.starts_at limit 1;
    end if;
  else
    ev := public.dash_event_at(p_what::uuid, p_occ, auth.uid());
    if ev is null or ev ->> 'at' is null then return jsonb_build_object('gone', true, 'shop', sk <> '', 'from', shop); end if;
    select ev ->> 'title' as title, coalesce(x.location, c.location) as location, (ev ->> 'at')::timestamptz as starts_at,
           coalesce(x.ends_at, (ev ->> 'at')::timestamptz + (c.ends_at - c.starts_at)) as ends_at, c.all_day, '/portal/calendar' as href, c.is_private into e
      from public.calendar_events c left join public.calendar_event_exceptions x on x.event_id = c.id and x.original_start = p_occ where c.id = p_what::uuid;
    if e.is_private then return jsonb_build_object('private', true, 'shop', sk <> '', 'from', shop); end if;
  end if;
  if e is null then return jsonb_build_object('none', true, 'shop', sk <> '', 'from', shop); end if;
  ev := jsonb_build_object('title', e.title, 'place', nullif(trim(coalesce(e.location, '')), ''), 'at', e.starts_at, 'end', e.ends_at, 'all_day', e.all_day, 'href', e.href, 'shop', sk <> '', 'from', shop);
  if ev ->> 'place' is null then return ev; end if;
  select * into w from public.dash_places where q = public.dash_place_key(e.location);
  away := sk <> '' and sk <> public.dash_place_key(e.location);
  near := e.starts_at < now() + interval '15 days' and e.ends_at > now();
  return ev || jsonb_build_object('q', public.dash_place_key(e.location), 'found', w.lat is not null, 'tried', w.tried_at is not null, 'city', w.city,
    'weather', case when near then w.weather end, 'drive', case when away and w.drive_from = sk then w.drive end,
    'stale', w.q is null or (w.lat is null and w.tried_at < now() - interval '1 day')
      or (w.lat is not null and ((near and coalesce(w.weather_at, '-infinity') < now() - interval '3 hours') or (away and w.drive_from is distinct from sk))));
end $$;

create or replace function public.dash_live_src(k text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a text := split_part(k, '|', 1); b text := split_part(k, '|', 2);
begin
  if not public.dash_src_ok(k, auth.uid()) then return null; end if;
  case a
    when 'match' then return jsonb_build_object('day', public.sct_match_day(null));
    when 'sofar' then return public.dash_sofar();
    when 'scouted' then return public.dash_scouted();
    when 'batteries' then return public.dash_batteries();
    when 'scouting_data' then return coalesce((select jsonb_build_object('id', id, 'name', name) from public.sct_events where active), '{}');
    when 'flagged' then return public.dash_flagged();
    when 'polls' then return public.dash_poll_list();
    when 'shouts' then return public.dash_shout_list();
    when 'trip' then return public.dash_trip(b, nullif(split_part(k, '|', 3), '')::timestamptz);
    when 'chart' then
      return (select jsonb_build_object('kind', 'match', 'x', coalesce(jsonb_agg(m ->> 0), '[]'), 's', jsonb_build_array(jsonb_build_object('n', 'Us', 'v', coalesce(jsonb_agg(m -> 1), '[]')), jsonb_build_object('n', 'Them', 'v', coalesce(jsonb_agg(m -> 2), '[]'))))
        from jsonb_array_elements(public.dash_our_scores()) m);
    else return null;
  end case;
end $$;

-- As in 0097, plus the new kinds.
create or replace function public.dash_data(p_keys text[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare k text; r jsonb := '{}'; v jsonb;
begin
  if not public.is_active_member() then return '{}'; end if;
  foreach k in array coalesce(p_keys[1:120], '{}') loop
    if k is null or length(k) > 120 or r ? k then continue; end if;
    begin
      v := case when split_part(k, '|', 1) in ('match','sofar','scouted','batteries','scouting_data','flagged','polls','shouts','trip') or k like 'chart|our_scores%' then public.dash_live_src(k) else public.dash_src(k) end;
    exception when others then v := null; end;
    r := r || jsonb_build_object(k, v);
  end loop;
  return r;
end $$;

-- ============================================================
-- 3. The page, and the event day page inside it
-- ============================================================
-- The current event in Competition, and whether it's on today.
create or replace function public.dash_event_day()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'name', name, 'starts', starts_on, 'ends', coalesce(ends_on, starts_on), 'code', code,
    'today', coalesce(public.tsk_today() between starts_on and coalesce(ends_on, starts_on), false)) from public.sct_events where active;
$$;

-- dash_load() from 0097, plus the event, the countdowns, and what the event day page shows while it's up.
create or replace function public.dash_open(p_team boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb := public.dash_load(p_team); ev jsonb := public.dash_event_day(); keys text[] := array['flagged']; d jsonb;
begin
  if r is null then return null; end if;
  d := r -> 'page' -> 'layout' -> 'day';
  if p_team and (r -> 'can' ->> 'view')::boolean and (ev ->> 'today')::boolean and coalesce(d ->> 'on', 'true') = 'true' and jsonb_typeof(d -> 'keys') = 'array' then
    keys := keys || array(select jsonb_array_elements_text(d -> 'keys'));
  end if;
  return r || jsonb_build_object('event', ev, 'ok', coalesce(r -> 'ok', '[]') || case when public.dash_src_ok('scouting_data') then '["scouting_data"]'::jsonb else '[]' end || case when public.dash_can('view_team') then '["team_page"]'::jsonb else '[]' end,
    'data', (r -> 'data') || public.dash_data(array(select k from unnest(keys) k where not (r -> 'data') ? k)));
end $$;

-- As in 0097, but a team page holds the widgets of two pages.
create or replace function public.dash_check(p jsonb)
returns void language plpgsql immutable as $$
declare i jsonb; n int; d int := 0;
begin
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_typeof(p -> 'keys') is distinct from 'array' then raise exception 'That page can''t be saved. Reload and try again.'; end if;
  if p ? 'day' then
    if jsonb_typeof(p -> 'day' -> 'keys') is distinct from 'array' or jsonb_typeof(p -> 'day' -> 'on') is distinct from 'boolean' or (p -> 'day' ? 'ids' and jsonb_typeof(p -> 'day' -> 'ids') is distinct from 'array') then raise exception 'That page can''t be saved. Reload and try again.'; end if;
    d := coalesce(jsonb_array_length(p -> 'day' -> 'ids'), 0);
  end if;
  n := jsonb_array_length(p -> 'items');
  if n - d > 30 or d > 30 then raise exception 'A page holds up to 30 widgets. Remove one first.'; end if;
  if length(p::text) > 200000 then raise exception 'This page has too much on it to save.'; end if;
  for i in select * from jsonb_array_elements(p -> 'items') loop
    if coalesce(i ->> 'id', '') !~ '^[a-z0-9]{1,40}$' or coalesce(i ->> 'type', '') !~ '^[a-z]{1,20}$' then raise exception 'That page can''t be saved. Reload and try again.'; end if;
    if jsonb_typeof(i -> 'cfg' -> 'blocks') = 'array' and jsonb_array_length(i -> 'cfg' -> 'blocks') > 8 then raise exception 'A widget holds up to 8 blocks.'; end if;
  end loop;
  if (select count(distinct x ->> 'id') from jsonb_array_elements(p -> 'items') x) <> n then raise exception 'That page can''t be saved. Reload and try again.'; end if;
end $$;

-- ============================================================
-- 4. Polls and shout-outs
-- ============================================================
-- A message for phones: to = people, or null for everyone who gets the team page's alerts.
create or replace function public.dash_say(p_to uuid[], p_title text, p_message text, p_tag text, p_hash text default '')
returns void language sql security definer set search_path = public as $$
  insert into public.dash_outbox (msg) values (jsonb_build_object('kind', 'say', 'to', to_jsonb(p_to), 'title', p_title, 'message', p_message, 'tag', p_tag, 'hash', p_hash));
$$;

create or replace function public.dash_poll_new(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare o text[]; v uuid; q text := left(trim(coalesce(p ->> 'q', '')), 200); c timestamptz := public.dash_time(p ->> 'closes');
begin
  perform public.dash_need('edit_team');
  if q = '' then raise exception 'Write the question first.'; end if;
  o := array(select left(trim(x), 80) from jsonb_array_elements_text(p -> 'o') with ordinality e(x, n) where trim(x) <> '' order by n);
  if coalesce(array_length(o, 1), 0) not between 2 and 8 then raise exception 'Give 2 to 8 answers to pick from.'; end if;
  if c is not null and c <= now() then raise exception 'Pick a closing time that''s still ahead.'; end if;
  if (select count(*) from public.dash_polls where closed_at is null and coalesce(closes_at > now(), true)) >= 5 then raise exception 'There are 5 polls open already. Close one first.'; end if;
  insert into public.dash_polls (question, options, multi, named, closes_at, by) values (q, o, coalesce((p ->> 'multi')::boolean, false), coalesce((p ->> 'named')::boolean, false), c, auth.uid()) returning id into v;
  if (p ->> 'phone')::boolean then perform public.dash_say(null, 'Quick poll: ' || q, array_to_string(o, ' / '), 'ballot_box', '#team'); end if;
  return v;
end $$;

-- Voting again changes your answer; an empty list takes it back.
create or replace function public.dash_vote(p_poll uuid, p_picks int[])
returns void language plpgsql security definer set search_path = public as $$
declare q public.dash_polls; k int[] := array(select distinct x from unnest(p_picks) x order by x);
begin
  perform public.dash_need('view_team');
  select * into q from public.dash_polls where id = p_poll;
  if q.id is null then raise exception 'That poll was removed.'; end if;
  if q.closed_at is not null or q.closes_at <= now() then raise exception 'This poll has closed.'; end if;
  if coalesce(array_length(k, 1), 0) = 0 then delete from public.dash_votes where poll_id = p_poll and user_id = auth.uid(); return; end if;
  if (not q.multi and array_length(k, 1) > 1) or k[1] < 1 or k[array_length(k, 1)] > array_length(q.options, 1) then raise exception 'Pick one of the answers.'; end if;
  insert into public.dash_votes (poll_id, user_id, picks) values (p_poll, auth.uid(), k) on conflict (poll_id, user_id) do update set picks = excluded.picks, at = now();
end $$;

-- p_do: close, open (again) or delete.
create or replace function public.dash_poll_set(p_poll uuid, p_do text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.dash_need('edit_team');
  if p_do = 'delete' then delete from public.dash_polls where id = p_poll;
  elsif p_do = 'close' then update public.dash_polls set closed_at = now() where id = p_poll and closed_at is null;
  elsif p_do = 'open' then update public.dash_polls set closed_at = null, closes_at = null where id = p_poll; end if;
end $$;

-- Everyone who can be thanked.
create or replace function public.dash_people()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.dash_can('view_team') then (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'n', public.att_display_name(p)) order by public.att_display_name(p)), '[]') from public.profiles p where p.status = 'active' and p.id <> auth.uid()) end;
$$;

create or replace function public.dash_shout(p_to uuid[], p_text text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid[]; v uuid; m text := left(trim(coalesce(p_text, '')), 200);
begin
  perform public.dash_need('view_team');
  t := array(select id from public.profiles where id = any (p_to) and status = 'active' and id <> auth.uid());
  if coalesce(array_length(t, 1), 0) not between 1 and 8 then raise exception 'Pick 1 to 8 people to thank.'; end if;
  if m = '' then raise exception 'Say what they did.'; end if;
  if (select count(*) from public.dash_shouts where by = auth.uid() and at > now() - interval '1 day') >= 10 then raise exception 'That''s 10 shout-outs today. Save some for tomorrow.'; end if;
  insert into public.dash_shouts (by, to_ids, text) values (auth.uid(), t, m) returning id into v;
  perform public.dash_say(t, public.dash_name(auth.uid()) || ' gave you a shout-out', m, 'clap', '#team');
  return v;
end $$;

create or replace function public.dash_unshout(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.dash_shouts where id = p_id and (by = auth.uid() or auth.uid() = any (to_ids) or public.dash_can('edit_team'));
  if not found then raise exception 'Only the people in it, or someone who edits the team page, can take it down.'; end if;
end $$;

-- Tells open dashboards that a vote or a shout-out came in. No data in it, and separate from "changed" so nothing else reloads.
create or replace function public.dash_bits_ping()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin perform realtime.send(jsonb_build_object('at', extract(epoch from now())), case tg_table_name when 'dash_shouts' then 'shouts' else 'polls' end, 'dashboard', false); exception when others then null; end;
  return null;
end $$;
drop trigger if exists dash_ping on public.dash_polls;
create trigger dash_ping after insert or update or delete on public.dash_polls for each statement execute function public.dash_bits_ping();
drop trigger if exists dash_ping on public.dash_votes;
create trigger dash_ping after insert or update or delete on public.dash_votes for each statement execute function public.dash_bits_ping();
drop trigger if exists dash_ping on public.dash_shouts;
create trigger dash_ping after insert or update or delete on public.dash_shouts for each statement execute function public.dash_bits_ping();

-- ============================================================
-- 5. "We're called": a phone message when Nexus queues one of our matches
-- ============================================================
create or replace function public.dash_live_call()
returns trigger language plpgsql security definer set search_path = public as $$
declare m jsonb; g public.dash_pages; ids uuid[];
begin
  begin
    for m in select x from jsonb_array_elements(case when jsonb_typeof(new.live -> 'ours') = 'array' then new.live -> 'ours' else '[]' end) x where x ->> 'state' in ('queue','deck') loop
      insert into public.dash_called (event_id, match) values (new.event_id, coalesce(m ->> 'key', m ->> 'name')) on conflict do nothing;
      continue when not found;
      -- Everyone whose Next match widget has its phone alert on, once each.
      ids := '{}';
      for g in select * from public.dash_pages where layout @? '$.items[*] ? (@.type == "match" && @.cfg.phone == true)' loop
        ids := ids || array(select jsonb_array_elements_text(public.dash_to(g))::uuid);
      end loop;
      ids := array(select distinct u from unnest(ids) u);
      if array_length(ids, 1) > 0 then
        perform public.dash_say(ids, (m ->> 'name') || case m ->> 'state' when 'deck' then ': on deck now' else ': go to the queue' end,
          case when (m -> 'red') @> '9181' then 'We''re red.' else 'We''re blue.' end, 'rotating_light', '#team');
      end if;
    end loop;
  exception when others then raise warning 'dash_live_call: %', sqlerrm;   -- never in the way of saving queue times
  end;
  return null;
end $$;
drop trigger if exists dash_live_call on public.sct_live;
create trigger dash_live_call after insert or update of live on public.sct_live for each row execute function public.dash_live_call();

-- What the website sends: the messages above, then everything dash_alert_batch() from 0097 has.
create or replace function public.dash_send_batch(p_numbers boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o record; r jsonb := '[]'; g public.dash_pages;
begin
  perform pg_advisory_xact_lock(9181097);
  select * into g from public.dash_pages where is_team;
  for o in with d as (delete from public.dash_outbox where msg ->> 'kind' = 'say' returning *) select * from d order by id loop
    continue when o.at < now() - interval '30 minutes';   -- "go to the queue" is no use later
    r := r || jsonb_build_object('to', case when jsonb_typeof(o.msg -> 'to') = 'array' then o.msg -> 'to' else public.dash_to(g) end,
      'title', o.msg ->> 'title', 'message', o.msg ->> 'message', 'tag', o.msg ->> 'tag', 'hash', o.msg ->> 'hash', 'phone', true);
  end loop;
  return r || public.dash_alert_batch(p_numbers);
end $$;

-- ============================================================
-- 6. Countdowns from the calendar
-- ============================================================
create or replace function public.cal_countdown(p_event uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select countdown from public.calendar_events where id = p_event and public.cal_can_see_event(id, auth.uid())), false);
$$;
create or replace function public.cal_set_countdown(p_event uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.cal_can_edit(p_event) then raise exception 'You can''t change this event.'; end if;
  update public.calendar_events set countdown = p_on where id = p_event and countdown <> p_on;
end $$;

-- ============================================================
-- 7. Weather and drive time
-- ============================================================
create or replace function public.dash_shop(p_address text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.dash_need('edit_team');
  update public.dash_settings set shop_address = nullif(left(trim(p_address), 300), '') where id;
end $$;

-- One lookup at a time for a place, however many people have it on screen. Null when someone else is on it.
create or replace function public.dash_place_claim(p_q text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare w public.dash_places;
begin
  insert into public.dash_places as p (q, busy_at) values (p_q, now()) on conflict (q) do update set busy_at = now() where p.busy_at is null or p.busy_at < now() - interval '1 minute' returning * into w;
  return to_jsonb(w);
end $$;

-- ============================================================
-- 8. TV screens
-- ============================================================
create or replace function public.dash_screens_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.dash_can('edit_team') then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'paired', token_hash is not null, 'seen', last_seen_at) order by created_at), '[]') from public.dash_screens) end;
$$;
-- Adds a screen, or a new code for one there already (which disconnects the TV that used it).
create or replace function public.dash_screen_code(p_id uuid, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare code text; v uuid := p_id;
begin
  perform public.dash_need('edit_team');
  if v is null then
    if (select count(*) from public.dash_screens) >= 20 then raise exception 'There are 20 screens already. Remove one first.'; end if;
    insert into public.dash_screens (name, created_by) values (left(coalesce(nullif(trim(p_name), ''), 'TV'), 60), auth.uid()) returning id into v;
  end if;
  loop
    code := lpad((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000)::text, 6, '0');
    exit when not exists (select 1 from public.dash_screens where pair_code = code and pair_expires > now());
  end loop;
  update public.dash_screens set pair_code = code, pair_expires = now() + interval '15 minutes', token_hash = null, created_by = auth.uid() where id = v;
  if not found then raise exception 'That screen was removed.'; end if;
  return jsonb_build_object('id', v, 'code', code);
end $$;
create or replace function public.dash_screen_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.dash_need('edit_team');
  delete from public.dash_screens where id = p_id;
end $$;
-- Not signed in: the TV trades its code for a token.
create or replace function public.dash_screen_pair(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.dash_screens; tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  select * into s from public.dash_screens where pair_code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g') and pair_expires > now() for update;
  if s.id is null then return jsonb_build_object('ok', false, 'error', 'That code is wrong or has expired. Make a new one on the Team Dashboard, under TV.'); end if;
  update public.dash_screens set token_hash = encode(extensions.digest(convert_to(tok, 'UTF8'), 'sha256'), 'hex'), pair_code = null, pair_expires = null, last_seen_at = now() where id = s.id;
  return jsonb_build_object('ok', true, 'token', tok);
end $$;

-- An event anyone walking past may read: for the whole team or public, never a personal one or one for a smaller group.
create or replace function public.dash_tv_event(p_event uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.calendar_events e join public.calendar_event_groups x on x.event_id = e.id join public.calendar_groups g on g.id = x.group_id
                  where e.id = p_event and not e.is_private and e.status = 'approved' and g.kind in ('all_members','public'));
$$;

-- What a TV may show. Anyone walking past can read it, so no money, no one's own numbers, and no scouting on other teams.
create or replace function public.dash_tv_data(p_keys text[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ks text[]; r jsonb; k text;
begin
  ks := array(select x from unnest(p_keys[1:120]) x where split_part(x, '|', 1) in ('boards','help','deck','low','events','count','match','sofar','scouted','batteries','flagged','polls','shouts')
    or x = 'trip|next' or x like 'num|%' and public.dash_team_num(split_part(x, '|', 2)) and x <> 'num|spent_season'
    or split_part(x, '|', 1) = 'chart' and split_part(x, '|', 2) in ('tasks_done','attendance','team_hours','subteam_hours','training_done','our_scores')
    or split_part(x, '|', 1) = 'trip' and x ~ '^trip\|[0-9a-f-]{36}' and public.dash_tv_event(split_part(x, '|', 2)::uuid));
  r := public.dash_data(ks);
  foreach k in array ks loop
    case split_part(k, '|', 1)
      when 'polls' then r := r || jsonb_build_object(k, public.dash_poll_list(true));
      when 'boards' then
        r := r || jsonb_build_object(k, (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(nullif(r -> k, 'null')) x where not exists (select 1 from public.tsk_boards b where b.id = (x ->> 'id')::uuid and b.staff_only)));
      when 'help' then
        r := r || jsonb_build_object(k, (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(nullif(r -> k, 'null')) x
          where not exists (select 1 from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id where t.number::text = regexp_replace(x ->> 'href', '^.*/', '') and b.staff_only)));
      when 'events', 'flagged' then
        r := r || jsonb_build_object(k, jsonb_build_object('ex', r -> k -> 'ex', 'rows', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(r -> k -> 'rows') x where public.dash_tv_event((x ->> 'id')::uuid))));
      when 'count' then if not public.dash_tv_event(split_part(k, '|', 2)::uuid) then r := r - k; end if;
      else null;
    end case;
  end loop;
  return jsonb_strip_nulls(r);
end $$;

-- The Team Dashboard for a TV: with a token from pairing, or for someone signed in. p_keys: what the page needs when it
-- hasn't been published yet, which only the browser knows.
create or replace function public.dash_tv(p_token text default null, p_keys text[] default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.dash_screens; g public.dash_pages; me uuid := auth.uid(); ev jsonb; keys text[]; l jsonb;
begin
  if p_token is null then
    if me is null or not public.dash_can('view_team') then return jsonb_build_object('ok', false); end if;
  else
    select * into s from public.dash_screens where token_hash = encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex');
    if s.id is null then return jsonb_build_object('ok', false); end if;
    if s.last_seen_at is null or s.last_seen_at < now() - interval '5 minutes' then update public.dash_screens set last_seen_at = now() where id = s.id; end if;
    -- It reads as whoever paired it. If they've left, as a Lead, so the TV doesn't go dark.
    me := case when public.dash_can('edit_team', s.created_by) then s.created_by else (select id from public.profiles where status = 'active' and role = 'lead' order by is_team_admin desc nulls last, created_at limit 1) end;
    if me is null then return jsonb_build_object('ok', false); end if;
    perform public.dash_as(me);
  end if;
  select * into g from public.dash_pages where is_team;
  l := g.layout; ev := public.dash_event_day();
  keys := coalesce(p_keys, array(select jsonb_array_elements_text(case when (ev ->> 'today')::boolean and coalesce(l -> 'day' ->> 'on', 'true') = 'true' then coalesce(l -> 'day' -> 'keys', '[]') else coalesce(l -> 'keys', '[]') end)));
  return jsonb_build_object('ok', true, 'now', now(), 'name', s.name, 'layout', l, 'version', g.version, 'event', ev,
    'state', (select coalesce(jsonb_agg(jsonb_build_object('w', x.widget, 'k', x.key, 'v', x.value)), '[]') from public.dash_state x where x.page_id = g.id),
    'data', public.dash_tv_data(keys));
end $$;

-- ============================================================
-- 9. Who may read and call what
-- ============================================================
do $$
declare t text; f record;
  mine text[] := array['dash_open','dash_data','dash_poll_new','dash_vote','dash_poll_set','dash_people','dash_shout','dash_unshout','dash_shop','dash_screens_list','dash_screen_code','dash_screen_delete','cal_countdown','cal_set_countdown'];
  anyone text[] := array['dash_screen_pair','dash_tv'];
begin
  foreach t in array array['dash_polls','dash_votes','dash_shouts','dash_screens','dash_settings','dash_places','dash_called'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
      and p.proname = any (mine || anyone || array['dash_src_ok','dash_match_order','dash_our_scores','dash_sofar','dash_scouted','dash_batteries','dash_flagged','dash_poll_list','dash_shout_list','dash_place_key','dash_trip',
        'dash_live_src','dash_event_day','dash_check','dash_say','dash_bits_ping','dash_live_call','dash_send_batch','dash_place_claim','dash_tv_event','dash_tv_data']) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (mine || anyone) then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.proname = any (anyone) then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;
