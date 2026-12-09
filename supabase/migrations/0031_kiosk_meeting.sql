-- 0031: today's meeting for the kiosk header ("Monday, Dec 7 · Build meeting 3:30–7:30 PM · Shop").
-- Run after 0030. The kiosk works without it (the header then shows only the date).

create or replace function public.att_kiosk_meeting(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k public.att_kiosks := public.att_kiosk_by_token(p_token);
  today date := (now() at time zone 'America/Chicago')::date;
  r jsonb;
begin
  if k.id is null then return null; end if;
  -- The meeting happening now, else the next one today, else the last one today.
  select jsonb_build_object('title', m.title, 'starts_at', m.starts_at, 'ends_at', m.ends_at, 'location', nullif(e.location, ''))
    into r
    from public.att_meetings m join public.calendar_events e on e.id = m.event_id
   where (m.starts_at at time zone 'America/Chicago')::date = today
   order by (m.ends_at < now()), case when m.ends_at >= now() then m.starts_at end, m.starts_at desc
   limit 1;
  return r;
end $$;

revoke execute on function public.att_kiosk_meeting(text) from public;
grant execute on function public.att_kiosk_meeting(text) to anon, authenticated;
