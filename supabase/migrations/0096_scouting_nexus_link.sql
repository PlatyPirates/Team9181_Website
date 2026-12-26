-- Competition: link an event to Nexus by scanning our team's Nexus QR code, and keep that code with the event so members
-- can scan it to get Nexus's own alerts.
-- Run after 0095. Safe to run twice. If 0094 is ever run again, run this one again after it.

-- The code works like a password for our team in Nexus, so the browser can't read this table. sct_nexus_code gives it to
-- signed-in members who can open Competition, and never to a paired screen.
create table if not exists public.sct_nexus_codes (
  event_id uuid primary key references public.sct_events(id) on delete cascade,
  key text not null,
  code text not null,
  added_by text,
  added_at timestamptz not null default now()
);
alter table public.sct_nexus_codes enable row level security;
revoke all on public.sct_nexus_codes from public, anon, authenticated;

/* The event's name in Nexus, like 2026txcle or demo1234. */
create or replace function public.sct_nexus_key(p_event uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when code ~* '^demo' then lower(code) else extract(year from starts_on)::int || lower(code) end from public.sct_events where id = p_event;
$$;

-- As in 0094, plus whether it's linked to Nexus and whether our code is kept.
create or replace function public.sct_day(p_event uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'starts', s.starts_on, 'ends', s.ends_on, 'active', s.active, 'stream', s.stream_url, 'clock', s.clock,
    'linked', s.code is not null, 'handout', exists (select 1 from public.sct_nexus_codes c where c.event_id = s.id and c.key = public.sct_nexus_key(s.id)),
    'matches', (select coalesce(jsonb_agg(jsonb_build_array(m.key, to_jsonb(m.teams), m.time_label) order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int), '[]')
      from public.sct_matches m where m.event_id = s.id and 9181 = any (m.teams)),
    'times', (select coalesce(jsonb_agg(jsonb_build_array(m.key, m.time_label) order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int), '[]')
      from public.sct_matches m where m.event_id = s.id and m.time_label is not null),
    'teams', (select coalesce(jsonb_object_agg(t.team, t.name), '{}') from public.sct_teams t where t.event_id = s.id and t.name is not null))
  from public.sct_events s where s.id = p_event;
$$;

-- Anyone who can use Match day or the pit screen may link the current event while it has no event code. Changing a code
-- that's there stays with the people who manage events.
create or replace function public.sct_nexus_link(p_token text, p_event uuid, p_key text, p_team int, p_code text)
returns void language plpgsql security definer set search_path = public as $$
declare who text := public.sct_pit_who(p_token); ev public.sct_events; k text := lower(trim(p_key)); other text;
begin
  if who is null then raise exception 'You don''t have permission to do that.'; end if;
  select * into ev from public.sct_events where id = p_event for update;
  if ev.id is null or not (ev.active or (p_token is null and public.sct_can('manage_event'))) then raise exception 'That isn''t the current event anymore. Reload the page.'; end if;
  if k is null or k !~ '^(demo[0-9]{1,8}|[0-9]{4}[a-z][a-z0-9]{1,11})$' then raise exception 'That isn''t a Nexus team code.'; end if;
  if ev.code is null then
    if k !~ '^demo' then
      if ev.starts_on is null then raise exception 'Give this event its first and last day in Admin > Events, then scan again.'; end if;
      if extract(year from ev.starts_on)::int::text <> left(k, 4) then raise exception 'That code is for a % event, and % is in %.', left(k, 4), ev.name, extract(year from ev.starts_on)::int; end if;
    end if;
    select name into other from public.sct_events where id <> ev.id and public.sct_nexus_key(id) = k limit 1;
    if other is not null then raise exception 'That code is for %. Make it the current event in Admin > Events.', other; end if;
    update public.sct_events set code = case when k ~ '^demo' then k else upper(substr(k, 5)) end where id = ev.id;
  elsif public.sct_nexus_key(ev.id) is distinct from k then
    raise exception 'That code is for another event (%). % is %.', upper(k), ev.name, coalesce(upper(public.sct_nexus_key(ev.id)), ev.code);
  end if;
  -- Another team's code can name the event, but it's theirs, so it isn't kept.
  if p_team = 9181 and p_code ~ '^[A-Za-z0-9_-]{8,200}$' then
    insert into public.sct_nexus_codes as c (event_id, key, code, added_by) values (ev.id, k, p_code, who)
    on conflict (event_id) do update set key = excluded.key, code = excluded.code, added_by = excluded.added_by, added_at = now();
    perform public.sct_ping_now();
  end if;
end $$;

create or replace function public.sct_nexus_code(p_event uuid)
returns text language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sct_can('open_app') then raise exception 'You don''t have permission to do that.'; end if;
  return (select 'https://frc.nexus/' || c.key || '/9181?key=' || c.code from public.sct_nexus_codes c where c.event_id = p_event and c.key = public.sct_nexus_key(p_event));
end $$;

create or replace function public.sct_nexus_forget(p_event uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('manage_event');
  delete from public.sct_nexus_codes where event_id = p_event;
  perform public.sct_ping_now();
end $$;

-- The same ping as sct_ping, for functions.
create or replace function public.sct_ping_now()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform realtime.send(jsonb_build_object('at', extract(epoch from now())), 'changed', 'scouting', false);
exception when others then null;
end $$;

drop trigger if exists sct_events_code_ping on public.sct_events;
create trigger sct_events_code_ping after update of code on public.sct_events for each statement execute function public.sct_ping();

revoke execute on function public.sct_nexus_key(uuid), public.sct_day(uuid), public.sct_nexus_link(text, uuid, text, int, text), public.sct_nexus_code(uuid), public.sct_nexus_forget(uuid), public.sct_ping_now() from public, anon, authenticated;
grant execute on function public.sct_nexus_link(text, uuid, text, int, text) to anon, authenticated, service_role;
grant execute on function public.sct_nexus_code(uuid), public.sct_nexus_forget(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
