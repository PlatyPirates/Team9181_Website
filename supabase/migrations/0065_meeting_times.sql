-- Calendar: times and hours on the meeting list, for Leads and chosen mentors (2026-12-23).
-- Run after 0064. Safe to run more than once.
--
-- New Attendance permission "Meeting times": on for Leads, off for everyone else. Turn it on for a
-- mentor under Attendance / Hours > Permissions > People. Without it, people still see names only.
do $$
begin
  -- Defaults go in only the first time, so a rerun doesn't undo a Lead's edits.
  if not exists (select 1 from public.att_perms where key = 'meeting_times') then
    insert into public.att_perms (key, label, description, grp, sort) values
      ('meeting_times', 'Meeting times', 'See check-in and check-out times and hours for each person on a meeting''s Calendar details', 'seeing', 32);
    insert into public.att_role_defaults (role_key, perm)
    select r, 'meeting_times' from unnest(array['lead','lead_finance','team_admin']) r
    on conflict do nothing;
  end if;
end $$;

-- p_occ: the date's regular start (the Calendar's occurrence key); null for a one-off event.
-- Returns {show, live, times, fmt, people: [{id, name, online}]}. With the permission above, times is
-- true and each person also has in, out (null while still in) and hours (as Attendance counts them). live: check-in is open or the meeting is on,
-- and people are those checked in right now. Once it's over, people are everyone who came.
-- show is false when there's nothing to show here: check-in isn't open yet, not allowed, or not a team meeting and nobody checked in to it.
create or replace function public.att_meeting_people(p_event uuid, p_occ timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  tz constant text := 'America/Chicago';
  nothing constant jsonb := '{"show": false, "live": false, "times": false, "people": []}';
  e public.calendar_events;
  x public.calendar_event_exceptions;
  s timestamptz; f timestamptz;
  is_meeting boolean;
  is_live boolean;
  people jsonb;
  cfg public.att_settings;
  can_times boolean := public.att_can('meeting_times');
begin
  if auth.uid() is null or not public.att_can('use') or not public.cal_can_see_event(p_event, auth.uid()) then return nothing; end if;
  select * into e from public.calendar_events where id = p_event;
  select * into cfg from public.att_settings limit 1;
  if e.rrule is null then
    s := e.starts_at; f := e.ends_at;
  else
    if p_occ is null or (p_occ at time zone tz)::time <> (e.starts_at at time zone tz)::time then return nothing; end if;
    select * into x from public.calendar_event_exceptions where event_id = p_event and original_start = p_occ;
    if x.kind = 'cancelled' then return nothing; end if;
    s := coalesce(x.starts_at, p_occ);
    f := coalesce(x.ends_at, p_occ + (e.ends_at - e.starts_at));
  end if;
  if now() < s - make_interval(mins => coalesce(cfg.checkin_before_minutes, 30)) then return nothing; end if;
  is_live := now() < f;
  is_meeting := e.status = 'approved' and not e.all_day
    and coalesce(e.category_id = any (cfg.meeting_categories), false);

  -- Checked in to this meeting. Check-ins with no meeting saved on them (older ones, or added by
  -- a Lead) count when they overlap it. Someone who was both online and there counts as in person.
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'online', q.online)
           || case when can_times then jsonb_build_object('in', q.first_in, 'out', q.last_out, 'hours', round(q.hrs, 4)) else '{}'::jsonb end
         order by q.name), '[]'::jsonb)
    into people
    from (select p.id, public.att_display_name(p) as name, bool_and(a.online) as online,
                 min(a.started_at) as first_in,
                 case when bool_or(a.ended_at is null) then null else max(a.ended_at) end as last_out,
                 sum(public.att_hours(a, coalesce(cfg.online_rate, 1))) as hrs
            from public.att_sessions a join public.profiles p on p.id = a.member_id
           where a.kind = 'meeting' and public.att_counts(a) and (not is_live or a.ended_at is null)
             and ((a.meeting_event_id = p_event and (e.rrule is null or a.meeting_start = p_occ))
                  or (is_meeting and a.meeting_event_id is null and a.started_at < f and coalesce(a.ended_at, now()) > s))
           group by p.id) q;
  return jsonb_build_object('show', is_meeting or jsonb_array_length(people) > 0, 'live', is_live, 'times', can_times,
    'fmt', case when cfg.hours_format = 'hm' then 'hm' else 'd' || least(3, greatest(0, coalesce(cfg.hours_decimals, 2))) end, 'people', people);
end$$;
revoke execute on function public.att_meeting_people(uuid, timestamptz) from public, anon;
grant execute on function public.att_meeting_people(uuid, timestamptz) to authenticated;

notify pgrst, 'reload schema';
