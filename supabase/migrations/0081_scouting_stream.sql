-- Scouting: the event's live stream, for the pit screen (/pit).
-- Run after 0080. Safe to run twice. If 0075 is ever run again, run 0076 to 0081 again after it.

alter table public.sct_events add column if not exists stream_url text;
alter table public.sct_events drop constraint if exists sct_events_stream_url;
alter table public.sct_events add constraint sct_events_stream_url check (stream_url ~* '^https://([a-z]+\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be)/' and length(stream_url) <= 300);

-- As in 0080, plus the stream.
create or replace function public.sct_day(p_event uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'starts', s.starts_on, 'ends', s.ends_on, 'active', s.active, 'stream', s.stream_url,
    'matches', (select coalesce(jsonb_agg(jsonb_build_array(m.key, to_jsonb(m.teams), m.time_label) order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int), '[]')
      from public.sct_matches m where m.event_id = s.id and 9181 = any (m.teams)),
    'teams', (select coalesce(jsonb_object_agg(t.team, t.name), '{}') from public.sct_teams t where t.event_id = s.id and t.name is not null))
  from public.sct_events s where s.id = p_event;
$$;

-- Set from the pit screen, because some events have a new link each day. Only for the current event.
create or replace function public.sct_pit_stream(p_token text, p_event uuid, p_url text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.sct_pit_who(p_token) is null then raise exception 'You don''t have permission to do that.'; end if;
  update public.sct_events set stream_url = nullif(trim(p_url), '') where id = p_event and active;
exception when check_violation then raise exception 'That isn''t a YouTube link.';
end $$;

drop trigger if exists sct_events_stream_ping on public.sct_events;
create trigger sct_events_stream_ping after update of stream_url on public.sct_events for each statement execute function public.sct_ping();

revoke execute on function public.sct_day(uuid), public.sct_pit_stream(text, uuid, text) from public, anon, authenticated;
grant execute on function public.sct_pit_stream(text, uuid, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
