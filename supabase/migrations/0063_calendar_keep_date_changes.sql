-- Calendar: single-date changes survive a series-wide time change (2026-12-23).
-- Run after 0062. Safe to run more than once.
--
-- Everything tied to one date of a repeating event (its own title, time or place, a removed
-- date, RSVPs, away notices, check-ins, sign-up sheets) is stored under that date's regular start time.
-- Changing the series' time used to leave all of it behind. Now it moves along:
--   * "All dates in the series": a trigger, in the same transaction as the edit.
--   * "This and following dates": the app calls cal_split_dates() after making the new series.
-- A date moved to its own time keeps that time. A date still at the regular time follows the series.

-- ============================================================
-- 1. Moving isn't someone changing a date: don't log it or restamp RSVPs
-- ============================================================
create or replace function public.cal_is_moving()
returns boolean language sql stable as $$
  select coalesce(current_setting('cal.moving', true), '') = 'on';
$$;

create or replace function public.cal_log(eid uuid, title text, subject uuid, act text, det jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid();
begin
  if actor is null or public.cal_is_moving() then return; end if; -- server jobs and moves don't log
  insert into public.calendar_event_activity (event_id, event_title, actor_id, subject_id, by_parent, action, detail)
  values (eid, title, actor, subject,
          subject is not null and subject <> actor
            and exists (select 1 from public.guardian_links where parent_id = actor and student_id = subject),
          act, coalesce(det, '{}'::jsonb));
end$$;

create or replace function public.cal_stamp_actor()
returns trigger language plpgsql as $$
begin
  if public.cal_is_moving() then return new; end if;
  if tg_table_name = 'calendar_rsvps' then
    new.set_by := coalesce(auth.uid(), new.set_by);
    new.updated_at := now();
  elsif tg_table_name = 'calendar_comments' then
    if tg_op = 'INSERT' then
      new.posted_by := coalesce(auth.uid(), new.posted_by);
    elsif new.body is distinct from old.body then
      new.edited_at := now();
    end if;
    if new.deleted_at is not null and (tg_op = 'INSERT' or old.deleted_at is null) then
      new.deleted_by := coalesce(auth.uid(), new.deleted_by);
    end if;
  end if;
  return new;
end$$;

-- ============================================================
-- 2. Helpers
-- ============================================================
-- Text occurrence key ('2026-12-24T01:00:00.000Z') to an instant; null when it isn't one.
create or replace function public.cal_occ_at(k text)
returns timestamptz language plpgsql stable as $$
begin
  if k is null or k !~ '^\d{4}-\d{2}-\d{2}T' then return null; end if;
  return k::timestamptz;
exception when others then
  return null;
end$$;

-- The same text the app writes (JavaScript toISOString).
create or replace function public.cal_occ_text(t timestamptz)
returns text language sql stable as $$
  select to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$$;

-- Same Central date, new wall-clock time.
create or replace function public.cal_at_time(t timestamptz, wall time)
returns timestamptz language sql stable as $$
  select ((t at time zone 'America/Chicago')::date + wall) at time zone 'America/Chicago';
$$;

-- ============================================================
-- 3. The move
-- ============================================================
-- Moves what's stored under p_from's dates (from p_since on; null = all) to p_to's regular time.
create or replace function public.cal_move_dates(
  p_from uuid, p_to uuid, p_since timestamptz,
  p_old_start timestamptz, p_old_end timestamptz, p_old_all_day boolean,
  p_new_start timestamptz, p_new_end timestamptz, p_new_all_day boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  tz constant text := 'America/Chicago';
  ot time := (p_old_start at time zone tz)::time;
  nt time := (p_new_start at time zone tz)::time;
  od interval := p_old_end - p_old_start;
  nd interval := p_new_end - p_new_start;
  day_switch boolean := p_old_all_day is distinct from p_new_all_day;
begin
  perform set_config('cal.moving', 'on', true);

  -- Leftovers already sitting on a new key lose to the date's current values.
  delete from public.calendar_event_exceptions d
   using public.calendar_event_exceptions x
   where x.event_id = p_from and (x.original_start at time zone tz)::time = ot
     and (p_since is null or x.original_start >= p_since)
     and d.event_id = p_to and d.original_start = public.cal_at_time(x.original_start, nt)
     and (d.event_id, d.original_start) <> (x.event_id, x.original_start);

  update public.calendar_event_exceptions x
     set event_id = p_to,
         original_start = public.cal_at_time(x.original_start, nt),
         starts_at = case when f.follows then public.cal_at_time(x.starts_at, nt) else x.starts_at end,
         ends_at = case when f.follows then public.cal_at_time(x.starts_at, nt) + nd else x.ends_at end
    from (select e.event_id, e.original_start,
                 e.starts_at is not null and e.ends_at is not null
                   and (day_switch or (e.starts_at = e.original_start and e.ends_at = e.original_start + od)) as follows
            from public.calendar_event_exceptions e) f
   where f.event_id = x.event_id and f.original_start = x.original_start
     and x.event_id = p_from and (x.original_start at time zone tz)::time = ot
     and (p_since is null or x.original_start >= p_since);

  delete from public.calendar_rsvps d
   using public.calendar_rsvps x
   where x.event_id = p_from and (public.cal_occ_at(x.occurrence) at time zone tz)::time = ot
     and (p_since is null or public.cal_occ_at(x.occurrence) >= p_since)
     and d.event_id = p_to and d.user_id = x.user_id
     and d.occurrence = public.cal_occ_text(public.cal_at_time(public.cal_occ_at(x.occurrence), nt))
     and (d.event_id, d.occurrence) <> (x.event_id, x.occurrence);

  update public.calendar_rsvps x
     set event_id = p_to, occurrence = public.cal_occ_text(public.cal_at_time(public.cal_occ_at(x.occurrence), nt))
   where x.event_id = p_from and (public.cal_occ_at(x.occurrence) at time zone tz)::time = ot
     and (p_since is null or public.cal_occ_at(x.occurrence) >= p_since);

  delete from public.att_away d
   using public.att_away x
   where x.event_id = p_from and (x.occurrence_start at time zone tz)::time = ot
     and (p_since is null or x.occurrence_start >= p_since)
     and d.event_id = p_to and d.member_id = x.member_id
     and d.occurrence_start = public.cal_at_time(x.occurrence_start, nt) and d.id <> x.id;

  update public.att_away x
     set event_id = p_to, occurrence_start = public.cal_at_time(x.occurrence_start, nt)
   where x.event_id = p_from and (x.occurrence_start at time zone tz)::time = ot
     and (p_since is null or x.occurrence_start >= p_since);

  update public.att_fix_requests x
     set meeting_event_id = p_to, meeting_start = public.cal_at_time(x.meeting_start, nt)
   where x.meeting_event_id = p_from and (x.meeting_start at time zone tz)::time = ot
     and (p_since is null or x.meeting_start >= p_since);

  -- Check-ins keep pointing at their meeting (check-in and check-out times don't change).
  update public.att_sessions x
     set meeting_event_id = p_to, meeting_start = public.cal_at_time(x.meeting_start, nt)
   where x.meeting_event_id = p_from and (x.meeting_start at time zone tz)::time = ot
     and (p_since is null or x.meeting_start >= p_since);

  -- Sign-up sheets. One still at the regular time follows the series, with its default shift.
  with moved as (
    select e.id, e.occurrence as occ, public.cal_at_time(public.cal_occ_at(e.occurrence), nt) as new_key,
           e.status not in ('done','cancelled')
             and (day_switch or (e.starts_at = public.cal_occ_at(e.occurrence) and e.ends_at = public.cal_occ_at(e.occurrence) + od)) as follows
      from public.evt_events e
     where e.calendar_event_id = p_from and (public.cal_occ_at(e.occurrence) at time zone tz)::time = ot
       and (p_since is null or public.cal_occ_at(e.occurrence) >= p_since)
       -- never overwrite another live sheet
       and (e.status in ('declined','cancelled') or not exists (
             select 1 from public.evt_events o
              where o.calendar_event_id = p_to and o.id <> e.id and o.status not in ('declined','cancelled')
                and o.occurrence = public.cal_occ_text(public.cal_at_time(public.cal_occ_at(e.occurrence), nt))))
  ), sheets as (
    update public.evt_events e
       set calendar_event_id = p_to, occurrence = public.cal_occ_text(m.new_key),
           starts_at = case when m.follows then public.cal_at_time(e.starts_at, nt) else e.starts_at end,
           ends_at = case when m.follows then public.cal_at_time(e.starts_at, nt) + nd else e.ends_at end,
           all_day = case when m.follows then p_new_all_day else e.all_day end
      from moved m where m.id = e.id
    returning e.id, e.starts_at, e.ends_at, m.follows
  )
  update public.evt_shifts sh set starts_at = s.starts_at, ends_at = s.ends_at
    from sheets s where s.follows and sh.event_id = s.id and sh.is_default;

  perform set_config('cal.moving', '', true);
end$$;
revoke execute on function public.cal_move_dates(uuid, uuid, timestamptz, timestamptz, timestamptz, boolean, timestamptz, timestamptz, boolean)
  from public, anon, authenticated;

-- ============================================================
-- 4. "All dates in the series"
-- ============================================================
create or replace function public.cal_series_time_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.rrule is not null and new.rrule is not null
     and ((old.starts_at at time zone 'America/Chicago')::time <> (new.starts_at at time zone 'America/Chicago')::time
          or old.ends_at - old.starts_at <> new.ends_at - new.starts_at
          or old.all_day <> new.all_day) then
    perform public.cal_move_dates(new.id, new.id, null, old.starts_at, old.ends_at, old.all_day,
                                  new.starts_at, new.ends_at, new.all_day);
  end if;
  return null;
end$$;
drop trigger if exists cal_series_time_changed on public.calendar_events;
create trigger cal_series_time_changed after update on public.calendar_events
  for each row execute function public.cal_series_time_changed();

-- ============================================================
-- 5. "This and following dates": p_old was cut before p_since, p_new carries on
-- ============================================================
create or replace function public.cal_split_dates(p_old uuid, p_new uuid, p_since timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare o public.calendar_events; n public.calendar_events;
begin
  if p_since is null or p_old = p_new or not public.cal_can_edit(p_old) or not public.cal_can_edit(p_new) then
    raise exception 'You can''t change this event.';
  end if;
  select * into o from public.calendar_events where id = p_old;
  select * into n from public.calendar_events where id = p_new;
  if o.rrule is null or n.rrule is null then return; end if;
  perform public.cal_move_dates(p_old, p_new, p_since, o.starts_at, o.ends_at, o.all_day,
                                n.starts_at, n.ends_at, n.all_day);
end$$;
revoke execute on function public.cal_split_dates(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.cal_split_dates(uuid, uuid, timestamptz) to authenticated;

notify pgrst, 'reload schema';
