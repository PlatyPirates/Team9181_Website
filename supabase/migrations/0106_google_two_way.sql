-- Two-way Google Calendar sync (2026-12-28). Run after 0105. Safe to run more than once.
--
-- Changes a member makes to their own "PlatyPirates" calendar in Google come back to the portal:
--   * an edit is saved if the member could make it in the portal; otherwise the portal's version is put back
--   * deleting their own personal event deletes it; deleting a team event only hides it from their Google calendar
--   * an event they add in Google becomes a personal event only they (and their parents) see
-- Everything here is called by the server's sync job only. Each function acts as the member, so the
-- calendar's own rules (who may edit, view-only, the history) apply the same as in the portal.

-- ============================================================
-- 1. What the sync remembers
-- ============================================================
alter table public.google_calendar_links
  add column if not exists claimed_until timestamptz not null default 'epoch',   -- one run at a time per member
  add column if not exists pushed_at timestamptz not null default 'epoch';       -- last time their whole calendar was compared

-- Per Google event we made: its etag and a short fingerprint of each field, as Google last returned
-- it. A field that no longer matches is one the member changed in Google.
alter table public.google_event_map
  add column if not exists pushed jsonb not null default '{}'::jsonb;
create unique index if not exists google_event_map_google_id_idx
  on public.google_event_map (user_id, google_event_id);

-- Hidden from one member's Google calendar: a whole event (''), or one Central date ('2027-01-12') of a
-- series. A date, not a start time, so it survives the series moving to another time.
alter table public.calendar_hidden_events
  add column if not exists on_date text not null default '';
do $$
begin
  if not exists (
    select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.conrelid = 'public.calendar_hidden_events'::regclass and c.contype = 'p' and a.attname = 'on_date'
  ) then
    alter table public.calendar_hidden_events drop constraint if exists calendar_hidden_events_pkey;
    alter table public.calendar_hidden_events add primary key (user_id, event_id, on_date);
  end if;
end $$;

-- A changed date's updated_at was only set when it was first changed.
create or replace function public.cal_stamp_exception()
returns trigger language plpgsql as $$
begin
  if not public.cal_is_moving() then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists cal_stamp_exception on public.calendar_event_exceptions;
create trigger cal_stamp_exception before update on public.calendar_event_exceptions
  for each row execute function public.cal_stamp_exception();

-- ============================================================
-- 2. History says when a change came from Google (0063's cal_log, plus "via")
-- ============================================================
create or replace function public.cal_log(eid uuid, title text, subject uuid, act text, det jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid();
begin
  if actor is null or public.cal_is_moving() then return; end if; -- server jobs and moves don't log
  insert into public.calendar_event_activity (event_id, event_title, actor_id, subject_id, by_parent, action, detail)
  values (eid, title, actor, subject,
          subject is not null and subject <> actor
            and exists (select 1 from public.guardian_links where parent_id = actor and student_id = subject),
          act,
          coalesce(det, '{}'::jsonb)
            || case when current_setting('cal.via', true) = 'google' then '{"via":"google"}'::jsonb else '{}'::jsonb end);
end$$;

-- ============================================================
-- 3. "This and following dates" also carries hidden dates over (0063's, plus the last two statements)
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
  insert into public.calendar_hidden_events (user_id, event_id, on_date)
    select user_id, p_new, on_date from public.calendar_hidden_events
     where event_id = p_old
       and (on_date = '' or on_date >= to_char(p_since at time zone 'America/Chicago', 'YYYY-MM-DD'))
  on conflict do nothing;
  delete from public.calendar_hidden_events
   where event_id = p_old and on_date <> '' and on_date >= to_char(p_since at time zone 'America/Chicago', 'YYYY-MM-DD');
end$$;

-- ============================================================
-- 4. Changes from Google
-- ============================================================
-- The rest of this transaction runs as this member: auth.uid(), the permission checks and the history.
create or replace function public.cal_google_as(p_uid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = p_uid and status = 'active') then
    raise exception 'That account isn''t active.';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('cal.via', 'google', true);
end $$;

-- Is this the member's own personal event? (Deleting it in Google really deletes it.)
create or replace function public.cal_google_own(e public.calendar_events, p_uid uuid)
returns boolean language sql immutable as $$
  select e.is_private and (coalesce(e.on_behalf_of, e.created_by) = p_uid);
$$;

-- The whole event or series. p_set holds only the fields changed in Google.
-- Answers: applied, gone, denied (not theirs to edit), stale (changed in the portal since).
create or replace function public.cal_google_edit_event(p_uid uuid, p_event uuid, p_set jsonb, p_at timestamptz)
returns text language plpgsql security definer set search_path = public as $$
declare e public.calendar_events;
begin
  perform public.cal_google_as(p_uid);
  select * into e from public.calendar_events where id = p_event for update;
  if not found then return 'gone'; end if;
  if e.status <> 'approved' or not public.cal_can_edit(p_event) then return 'denied'; end if;
  if e.updated_at > p_at then return 'stale'; end if;
  update public.calendar_events set
    title       = case when p_set ? 'title' then p_set->>'title' else title end,
    description = case when p_set ? 'description' then nullif(p_set->>'description', '') else description end,
    notes       = case when p_set ? 'notes' then nullif(p_set->>'notes', '') else notes end,
    location    = case when p_set ? 'location' then nullif(p_set->>'location', '') else location end,
    starts_at   = case when p_set ? 'starts_at' then (p_set->>'starts_at')::timestamptz else starts_at end,
    ends_at     = case when p_set ? 'ends_at' then (p_set->>'ends_at')::timestamptz else ends_at end,
    all_day     = case when p_set ? 'all_day' then (p_set->>'all_day')::boolean else all_day end,
    rrule       = case when p_set ? 'rrule' then p_set->>'rrule' else rrule end,
    rrule_until = case when p_set ? 'rrule_until' then (p_set->>'rrule_until')::timestamptz else rrule_until end
  where id = p_event;
  return 'applied';
end $$;

-- One date of a series. An empty string clears a field for that date; a field left out stays as it was.
create or replace function public.cal_google_edit_date(p_uid uuid, p_event uuid, p_start timestamptz, p_set jsonb, p_at timestamptz)
returns text language plpgsql security definer set search_path = public as $$
declare e public.calendar_events; x public.calendar_event_exceptions; s timestamptz;
begin
  perform public.cal_google_as(p_uid);
  select * into e from public.calendar_events where id = p_event for update;
  if not found or e.rrule is null then return 'gone'; end if;
  if e.status <> 'approved' or not public.cal_can_edit(p_event) then return 'denied'; end if;
  select * into x from public.calendar_event_exceptions where event_id = p_event and original_start = p_start;
  if x.kind = 'cancelled' or x.updated_at > p_at then return 'stale'; end if;
  s := coalesce((p_set->>'starts_at')::timestamptz, x.starts_at, p_start);
  insert into public.calendar_event_exceptions
    (event_id, original_start, kind, starts_at, ends_at, title, location, description, notes, updated_by)
  values (p_event, p_start, 'modified', s,
          coalesce((p_set->>'ends_at')::timestamptz, x.ends_at, s + (e.ends_at - e.starts_at)),
          coalesce(p_set->>'title', x.title, e.title),
          case when p_set ? 'location' then p_set->>'location' else x.location end,
          case when p_set ? 'description' then p_set->>'description' else x.description end,
          case when p_set ? 'notes' then p_set->>'notes' else x.notes end,
          p_uid)
  on conflict (event_id, original_start) do update set
    kind = 'modified', starts_at = excluded.starts_at, ends_at = excluded.ends_at, title = excluded.title,
    location = excluded.location, description = excluded.description, notes = excluded.notes, updated_by = excluded.updated_by;
  return 'applied';
end $$;

-- Deleted in Google: the whole event (p_start null) or one date.
-- Answers: deleted (their own personal event), hidden (a team event, for them only), gone, stale.
create or replace function public.cal_google_remove(p_uid uuid, p_event uuid, p_start timestamptz, p_at timestamptz)
returns text language plpgsql security definer set search_path = public as $$
declare e public.calendar_events;
begin
  perform public.cal_google_as(p_uid);
  select * into e from public.calendar_events where id = p_event for update;
  if not found then return 'gone'; end if;
  if public.cal_google_own(e, p_uid) and public.cal_can_delete(p_event) then
    if p_start is null then
      if e.updated_at > p_at then return 'stale'; end if;
      delete from public.calendar_events where id = p_event;
    else
      insert into public.calendar_event_exceptions (event_id, original_start, kind, updated_by)
      values (p_event, p_start, 'cancelled', p_uid)
      on conflict (event_id, original_start) do update set kind = 'cancelled', updated_by = excluded.updated_by;
    end if;
    return 'deleted';
  end if;
  insert into public.calendar_hidden_events (user_id, event_id, on_date)
  values (p_uid, p_event, case when p_start is null then '' else to_char(p_start at time zone 'America/Chicago', 'YYYY-MM-DD') end)
  on conflict do nothing;
  return 'hidden';
end $$;

-- Added in Google: a personal event. Null when they may not add one, or it's in already.
create or replace function public.cal_google_import(p_uid uuid, p_google_id text, p_set jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  perform public.cal_google_as(p_uid);
  if not public.cal_can_insert(p_uid, null, 'approved', true)
     or exists (select 1 from public.google_event_map where user_id = p_uid and google_event_id = p_google_id) then
    return null;
  end if;
  insert into public.calendar_events (title, description, location, starts_at, ends_at, all_day, rrule, rrule_until, is_private, status, created_by)
  values (p_set->>'title', nullif(p_set->>'description', ''), nullif(p_set->>'location', ''),
          (p_set->>'starts_at')::timestamptz, (p_set->>'ends_at')::timestamptz, (p_set->>'all_day')::boolean,
          p_set->>'rrule', (p_set->>'rrule_until')::timestamptz, true, 'approved', p_uid)
  returning id into new_id;
  insert into public.google_event_map (user_id, event_id, google_event_id, content_hash) values (p_uid, new_id, p_google_id, '');
  return new_id;
end $$;

-- "This and following events" in Google cuts the old series and starts a new one. Do the same here:
-- the new series keeps the old one's groups, category and so on. Null when it isn't theirs to change.
create or replace function public.cal_google_split(p_uid uuid, p_parent uuid, p_google_id text, p_since timestamptz, p_set jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare e public.calendar_events; new_id uuid;
begin
  perform public.cal_google_as(p_uid);
  select * into e from public.calendar_events where id = p_parent for update;
  if not found or e.rrule is null or e.status <> 'approved' or not public.cal_can_edit(p_parent)
     or not public.cal_can_insert(p_uid, e.on_behalf_of, 'approved', e.is_private)
     or (not public.has_cal_perm('mark_public') and exists (
           select 1 from public.calendar_event_groups eg join public.calendar_groups g on g.id = eg.group_id
            where eg.event_id = p_parent and g.kind = 'public'))
     or exists (select 1 from public.google_event_map where user_id = p_uid and google_event_id = p_google_id) then
    return null;
  end if;
  insert into public.calendar_events (title, description, notes, location, link_url, custom_label, category_id, tags,
                                      starts_at, ends_at, all_day, rrule, rrule_until, is_private, status, created_by, on_behalf_of)
  values (p_set->>'title', nullif(p_set->>'description', ''), nullif(p_set->>'notes', ''), nullif(p_set->>'location', ''),
          e.link_url, e.custom_label, e.category_id, e.tags,
          (p_set->>'starts_at')::timestamptz, (p_set->>'ends_at')::timestamptz, (p_set->>'all_day')::boolean,
          p_set->>'rrule', (p_set->>'rrule_until')::timestamptz, e.is_private, 'approved', p_uid, e.on_behalf_of)
  returning id into new_id;
  insert into public.calendar_event_groups (event_id, group_id)
    select new_id, group_id from public.calendar_event_groups where event_id = p_parent;
  perform public.cal_split_dates(p_parent, new_id, p_since);
  insert into public.google_event_map (user_id, event_id, google_event_id, content_hash) values (p_uid, new_id, p_google_id, '');
  return new_id;
end $$;

-- Only the sync job (service role) may call these: they act as whoever they're told to.
do $$
declare f text;
begin
  foreach f in array array[
    'cal_google_as(uuid)', 'cal_google_own(public.calendar_events, uuid)',
    'cal_google_edit_event(uuid, uuid, jsonb, timestamptz)', 'cal_google_edit_date(uuid, uuid, timestamptz, jsonb, timestamptz)',
    'cal_google_remove(uuid, uuid, timestamptz, timestamptz)', 'cal_google_import(uuid, text, jsonb)',
    'cal_google_split(uuid, uuid, text, timestamptz, jsonb)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ============================================================
-- 5. How often each direction runs (Team Calendar > Settings > Google Calendar sync, Leads only)
-- ============================================================
-- null = together with the background job, on its schedule. 0 = only with "Sync now".
alter table public.cron_schedule
  add column if not exists google_push_minutes int check (google_push_minutes in (0, 5, 10, 15, 20, 30, 60, 120, 240)),
  add column if not exists google_pull_minutes int check (google_pull_minutes in (0, 5, 10, 15, 20, 30, 60, 120, 240)),
  add column if not exists google_push_at timestamptz,
  add column if not exists google_pull_at timestamptz;

create or replace function public.set_google_schedule(p_push int, p_pull int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_lead() then raise exception 'Only coaches and team admins can change the schedule.'; end if;
  update public.cron_schedule
     set google_push_minutes = p_push, google_pull_minutes = p_pull, updated_by = auth.uid(), updated_at = now()
   where id;
end $$;
revoke execute on function public.set_google_schedule(int, int) from public, anon;
grant execute on function public.set_google_schedule(int, int) to authenticated;

-- 0035's cron_tick, plus the two Google directions. They keep to the background schedule's hours. When one has
-- its own interval, a small call goes out for it alone, and only if there's something to do: a push needs a
-- change waiting, a look needs somebody on two-way sync.
create or replace function public.cron_tick()
returns text language plpgsql security definer set search_path = public as $$
declare
  s public.cron_schedule;
  local_now timestamp := now() at time zone 'America/Chicago';
  h int := extract(hour from local_now);
  in_window boolean;
  due boolean;
  nightly boolean;
  push boolean;
  pull boolean;
  secret text;
begin
  select * into s from public.cron_schedule where id;
  if not found then return 'no schedule row'; end if;
  in_window := case when s.start_hour < s.end_hour then h >= s.start_hour and h < s.end_hour
                    else h >= s.start_hour or h < s.end_hour end;   -- e.g. 20 to 2 wraps past midnight
  -- 2 minutes of slack so a 5-minute tick doesn't slip a whole period.
  due := s.every_minutes > 0 and in_window and (s.last_call_at is null or now() - s.last_call_at >= make_interval(mins => s.every_minutes - 2));
  -- One run after 11 PM every night, even outside the window (Attendance auto-close).
  nightly := h = 23 and (s.last_call_at is null
                         or (s.last_call_at at time zone 'America/Chicago') < date_trunc('hour', local_now));
  push := case when s.google_push_minutes is null then due or nightly
               else s.google_push_minutes > 0 and in_window
                    and (s.google_push_at is null or now() - s.google_push_at >= make_interval(mins => s.google_push_minutes - 2)) end;
  pull := case when s.google_pull_minutes is null then due or nightly
               else s.google_pull_minutes > 0 and in_window
                    and (s.google_pull_at is null or now() - s.google_pull_at >= make_interval(mins => s.google_pull_minutes - 2)) end;
  if not (due or nightly) then
    push := push and exists (select 1 from public.google_calendar_links where status = 'active' and dirty);
    pull := pull and exists (select 1 from public.google_calendar_links where status = 'active' and mode = 'two_way');
    if not (push or pull) then return 'skip'; end if;
  end if;
  -- Over today's CPU budget (0035): only the nightly run goes through.
  if not nightly and public.cpu_is_lean() then return 'over budget'; end if;

  select decrypted_secret into secret from vault.decrypted_secrets where name = 'calendar_cron_secret' limit 1;
  if secret is null then return 'no secret in vault'; end if;

  update public.cron_schedule set
    last_call_at = case when due or nightly then now() else last_call_at end,
    google_push_at = case when push then now() else google_push_at end,
    google_pull_at = case when pull then now() else google_pull_at end
  where id;
  perform net.http_post(
    url := s.url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    body := jsonb_build_object('minutes', greatest(s.every_minutes, 30), 'google_push', push, 'google_pull', pull,
                               'only_google', not (due or nightly)),
    timeout_milliseconds := 60000);
  return case when due or nightly then 'called' else 'called for google' end;
end $$;
revoke execute on function public.cron_tick() from public, anon, authenticated;

notify pgrst, 'reload schema';
