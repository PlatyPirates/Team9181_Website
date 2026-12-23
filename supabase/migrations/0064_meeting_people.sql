-- Calendar: who attended a past meeting, and who's checked in to one happening now (2026-12-23). Run after 0063. Safe to run more than once.
-- Names and in person / online only, for anyone who can use Attendance (the same people who can
-- see who's on deck during the meeting). Times and hours stay behind "See others' hours".

-- p_occ: the date's regular start (the Calendar's occurrence key); null for a one-off event.
-- Returns {show, live, people: [{id, name, online}]}. live: check-in is open or the meeting is on,
-- and people are those checked in right now. Once it's over, people are everyone who came.
-- show is false when there's nothing to show here: check-in isn't open yet, not allowed, or not a team meeting and nobody checked in to it.
create or replace function public.att_meeting_people(p_event uuid, p_occ timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  tz constant text := 'America/Chicago';
  nothing constant jsonb := '{"show": false, "live": false, "people": []}';
  e public.calendar_events;
  x public.calendar_event_exceptions;
  s timestamptz; f timestamptz;
  is_meeting boolean;
  is_live boolean;
  people jsonb;
begin
  if auth.uid() is null or not public.att_can('use') or not public.cal_can_see_event(p_event, auth.uid()) then return nothing; end if;
  select * into e from public.calendar_events where id = p_event;
  if e.rrule is null then
    s := e.starts_at; f := e.ends_at;
  else
    if p_occ is null or (p_occ at time zone tz)::time <> (e.starts_at at time zone tz)::time then return nothing; end if;
    select * into x from public.calendar_event_exceptions where event_id = p_event and original_start = p_occ;
    if x.kind = 'cancelled' then return nothing; end if;
    s := coalesce(x.starts_at, p_occ);
    f := coalesce(x.ends_at, p_occ + (e.ends_at - e.starts_at));
  end if;
  if now() < s - make_interval(mins => coalesce((select checkin_before_minutes from public.att_settings), 30)) then return nothing; end if;
  is_live := now() < f;
  is_meeting := e.status = 'approved' and not e.all_day
    and coalesce(e.category_id = any (select unnest(meeting_categories) from public.att_settings), false);

  -- Checked in to this meeting. Check-ins with no meeting saved on them (older ones, or added by
  -- a Lead) count when they overlap it. Someone who was both online and there counts as in person.
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'online', q.online) order by q.name), '[]'::jsonb)
    into people
    from (select p.id, public.att_display_name(p) as name, bool_and(a.online) as online
            from public.att_sessions a join public.profiles p on p.id = a.member_id
           where a.kind = 'meeting' and public.att_counts(a) and (not is_live or a.ended_at is null)
             and ((a.meeting_event_id = p_event and (e.rrule is null or a.meeting_start = p_occ))
                  or (is_meeting and a.meeting_event_id is null and a.started_at < f and coalesce(a.ended_at, now()) > s))
           group by p.id) q;
  return jsonb_build_object('show', is_meeting or jsonb_array_length(people) > 0, 'live', is_live, 'people', people);
end$$;
revoke execute on function public.att_meeting_people(uuid, timestamptz) from public, anon;
grant execute on function public.att_meeting_people(uuid, timestamptz) to authenticated;

notify pgrst, 'reload schema';
