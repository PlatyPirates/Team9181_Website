-- Competition: estimated queue times when Nexus isn't there. They come from the schedule, moved by when a match really started.
-- Run after 0083. Safe to run twice. If 0075 is ever run again, run 0076 to 0083 and this one again after it.

-- {k: match, at: when it started, by: who said so}. Only the latest one is kept, because it's the one that says how late we're running.
alter table public.sct_events add column if not exists clock jsonb;

-- As in 0081, plus the planned time of every match (not only ours) and the clock.
create or replace function public.sct_day(p_event uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'starts', s.starts_on, 'ends', s.ends_on, 'active', s.active, 'stream', s.stream_url, 'clock', s.clock,
    'matches', (select coalesce(jsonb_agg(jsonb_build_array(m.key, to_jsonb(m.teams), m.time_label) order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int), '[]')
      from public.sct_matches m where m.event_id = s.id and 9181 = any (m.teams)),
    'times', (select coalesce(jsonb_agg(jsonb_build_array(m.key, m.time_label) order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int), '[]')
      from public.sct_matches m where m.event_id = s.id and m.time_label is not null),
    'teams', (select coalesce(jsonb_object_agg(t.team, t.name), '{}') from public.sct_teams t where t.event_id = s.id and t.name is not null))
  from public.sct_events s where s.id = p_event;
$$;

-- Set by anyone who can use the pit screen, for the current event. No match goes back to the schedule.
create or replace function public.sct_pit_clock(p_token text, p_event uuid, p_match text, p_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare who text := public.sct_pit_who(p_token);
begin
  if who is null then raise exception 'You don''t have permission to do that.'; end if;
  if p_match is null then update public.sct_events set clock = null where id = p_event and active; return; end if;
  if p_at is null or p_at > now() + interval '10 minutes' or p_at < now() - interval '1 day' then raise exception 'Pick a time earlier today.'; end if;
  if not exists (select 1 from public.sct_matches where event_id = p_event and key = p_match) then raise exception 'That match isn''t on the schedule.'; end if;
  update public.sct_events set clock = jsonb_build_object('k', p_match, 'at', (extract(epoch from p_at) * 1000)::bigint, 'by', who) where id = p_event and active;
end $$;

-- The same from The Blue Alliance, when it knows when a match started. The newest start wins, whoever it came from.
create or replace function public.sct_official_clock(p_event uuid, p_match text, p_at timestamptz)
returns void language sql security definer set search_path = public as $$
  update public.sct_events set clock = jsonb_build_object('k', p_match, 'at', (extract(epoch from p_at) * 1000)::bigint, 'by', 'The Blue Alliance')
  where id = p_event and p_at between now() - interval '1 day' and now() + interval '5 minutes'
    and coalesce((clock->>'at')::bigint, 0) < (extract(epoch from p_at) * 1000)::bigint;
$$;

drop trigger if exists sct_events_clock_ping on public.sct_events;
create trigger sct_events_clock_ping after update of clock on public.sct_events for each statement execute function public.sct_ping();

revoke execute on function public.sct_day(uuid), public.sct_pit_clock(text, uuid, text, timestamptz), public.sct_official_clock(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.sct_pit_clock(text, uuid, text, timestamptz) to anon, authenticated, service_role;
grant execute on function public.sct_official_clock(uuid, text, timestamptz) to service_role;

notify pgrst, 'reload schema';
