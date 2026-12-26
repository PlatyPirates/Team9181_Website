-- Scouting: the pit screen (/pit) and batteries.
-- Run after 0079. Safe to run twice. If 0075 is ever run again, run 0076 to 0080 again after it.
--
-- The pit screen is either signed in as a member with Scouting, or paired like a team tablet (Scouting > Tablets).

create table if not exists public.sct_batteries (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(trim(label)) between 1 and 20),
  status text not null default 'ok' check (status in ('ok', 'watch', 'out')),
  note text check (length(note) <= 500),
  removed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists sct_batteries_label on public.sct_batteries (lower(trim(label))) where removed_at is null;

-- Which battery ran in which match, and how it did. match_key is sct_matches' key; a replay adds an r (q14r).
create table if not exists public.sct_battery_uses (
  event_id uuid not null references public.sct_events(id) on delete cascade,
  match_key text not null check (match_key ~ '^[pqe][0-9]{1,3}r?$'),
  battery_id uuid not null references public.sct_batteries(id) on delete cascade,
  volts_before numeric(4,2) check (volts_before between 0 and 20),
  volts_after numeric(4,2) check (volts_after between 0 and 20),
  trouble text[] not null default '{}' check (cardinality(trouble) <= 10 and length(trouble::text) <= 500),
  note text check (length(note) <= 500),
  by_name text,
  updated_at timestamptz not null default now(),
  primary key (event_id, match_key)
);
create index if not exists sct_battery_uses_battery on public.sct_battery_uses (battery_id);
alter table public.sct_batteries enable row level security;
alter table public.sct_battery_uses enable row level security;
revoke all on public.sct_batteries, public.sct_battery_uses from anon, authenticated;

-- One event with only our matches. No permission check in here; the callers do that.
create or replace function public.sct_day(p_event uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'starts', s.starts_on, 'ends', s.ends_on, 'active', s.active,
    'matches', (select coalesce(jsonb_agg(jsonb_build_array(m.key, to_jsonb(m.teams), m.time_label) order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int), '[]')
      from public.sct_matches m where m.event_id = s.id and 9181 = any (m.teams)),
    'teams', (select coalesce(jsonb_object_agg(t.team, t.name), '{}') from public.sct_teams t where t.event_id = s.id and t.name is not null))
  from public.sct_events s where s.id = p_event;
$$;

create or replace function public.sct_match_day(p_portal uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ev uuid;
begin
  if not public.is_active_member() then raise exception 'You don''t have permission to do that.'; end if;
  if p_portal is null then select id into ev from public.sct_events where active;
  elsif public.evt_visible(p_portal, auth.uid()) then ev := public.sct_event_for(p_portal); end if;
  return public.sct_day(ev);
end $$;

-- Who is at the pit screen: the paired screen's name, or the member's. Null means neither.
create or replace function public.sct_pit_who(p_token text)
returns text language plpgsql stable security definer set search_path = public as $$
begin
  if p_token is not null then return (public.sct_device_by_token(p_token)).name; end if;
  if not public.sct_can('open_app') then return null; end if;
  return (select coalesce(nullif(trim(p.full_name), ''), p.username) from public.profiles p where p.id = auth.uid());
end $$;

create or replace function public.sct_pit(p_token text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare who text := public.sct_pit_who(p_token);
begin
  if who is null then return null; end if;
  return jsonb_build_object('who', who, 'day', (select public.sct_day(id) from public.sct_events where active),
    'batteries', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'label', b.label, 'status', b.status, 'note', b.note) order by length(b.label), b.label), '[]') from public.sct_batteries b where b.removed_at is null),
    'uses', (select coalesce(jsonb_agg(jsonb_build_object('event', u.event_id, 'eventName', u.name, 'match', u.match_key, 'battery', u.battery_id, 'before', u.volts_before, 'after', u.volts_after,
        'trouble', to_jsonb(u.trouble), 'note', u.note, 'by', u.by_name, 'at', u.updated_at) order by u.updated_at desc), '[]')
      from (select x.*, e.name from public.sct_battery_uses x join public.sct_events e on e.id = x.event_id join public.sct_batteries b on b.id = x.battery_id and b.removed_at is null order by x.updated_at desc limit 500) u));
end $$;

create or replace function public.sct_pit_battery(p_token text, p_id uuid, p_label text, p_status text, p_note text, p_remove boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.sct_pit_who(p_token) is null then raise exception 'You don''t have permission to do that.'; end if;
  if p_id is null then
    insert into public.sct_batteries (label, status, note) values (trim(p_label), p_status, nullif(trim(p_note), ''));
  else
    update public.sct_batteries set label = trim(p_label), status = p_status, note = nullif(trim(p_note), ''), removed_at = case when p_remove then now() end where id = p_id;
  end if;
exception when unique_violation then raise exception 'There''s already a battery called that.';
end $$;

-- Saves which battery a match gets and how it did; no battery clears the match.
create or replace function public.sct_pit_use(p_token text, p_event uuid, p_match text, p_battery uuid, p_before numeric, p_after numeric, p_trouble text[], p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare who text := public.sct_pit_who(p_token);
begin
  if who is null then raise exception 'You don''t have permission to do that.'; end if;
  if p_battery is null then delete from public.sct_battery_uses where event_id = p_event and match_key = p_match; return; end if;
  insert into public.sct_battery_uses (event_id, match_key, battery_id, volts_before, volts_after, trouble, note, by_name)
  values (p_event, p_match, p_battery, p_before, p_after, coalesce(p_trouble, '{}'), nullif(trim(p_note), ''), who)
  on conflict (event_id, match_key) do update set battery_id = excluded.battery_id, volts_before = excluded.volts_before, volts_after = excluded.volts_after,
    trouble = excluded.trouble, note = excluded.note, by_name = excluded.by_name, updated_at = now();
end $$;

-- Every open screen hears about a change (0075's ping, with no data in it).
drop trigger if exists sct_batteries_ping on public.sct_batteries;
create trigger sct_batteries_ping after insert or update on public.sct_batteries for each statement execute function public.sct_ping();
drop trigger if exists sct_battery_uses_ping on public.sct_battery_uses;
create trigger sct_battery_uses_ping after insert or update or delete on public.sct_battery_uses for each statement execute function public.sct_ping();

revoke execute on function public.sct_day(uuid), public.sct_match_day(uuid), public.sct_pit_who(text), public.sct_pit(text), public.sct_pit_battery(text, uuid, text, text, text, boolean),
  public.sct_pit_use(text, uuid, text, uuid, numeric, numeric, text[], text) from public, anon, authenticated;
grant execute on function public.sct_match_day(uuid) to authenticated, service_role;
grant execute on function public.sct_pit(text), public.sct_pit_battery(text, uuid, text, text, text, boolean), public.sct_pit_use(text, uuid, text, uuid, numeric, numeric, text[], text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
