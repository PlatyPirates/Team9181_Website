-- 0030_attendance_tracking.sql
-- Attendance: meeting check-in windows + "track hours" outside meetings.
--
-- * The home button is "Start tracking hours" by default. From N minutes before a
--   team meeting (Lead setting, default 30) until the meeting ends (students: until
--   5 minutes before the end, Lead setting) it becomes "Check in", and that session
--   counts toward the meeting.
-- * A session started outside a meeting window is "tracked": the member writes a
--   short note of what they did (and a photo when the Lead turns that on or makes
--   it required). Its hours count only after someone with approve_hours approves it:
--   Sub-Team Leads for their subteam's students and mentors, Team Captains for any
--   student or mentor, mentors and Leads for anyone (att_hours_scope).
-- * Meeting times come from the Calendar. Recurring events are expanded by the app
--   into att_meetings (cron hourly, and right after a calendar or settings save),
--   so the database can check the window on every check-in.
--
-- Run after 0029. Safe to run again.

-- ============================================================
-- 1. Settings, permission, columns
-- ============================================================
alter table public.att_settings add column if not exists checkin_before_minutes int not null default 30;
alter table public.att_settings add column if not exists student_cutoff_minutes int not null default 5;
alter table public.att_settings add column if not exists track_photo text not null default 'optional';
alter table public.att_settings add column if not exists meetings_synced_at timestamptz;
do $$ begin
  alter table public.att_settings add constraint att_settings_before_chk check (checkin_before_minutes between 0 and 180);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.att_settings add constraint att_settings_cutoff_chk check (student_cutoff_minutes between 0 and 60);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.att_settings add constraint att_settings_photo_chk check (track_photo in ('off','optional','required'));
exception when duplicate_object then null; end $$;

insert into public.att_perms (key, label, description, grp, sort) values
  ('approve_hours', 'Approve tracked hours', 'Approve hours tracked outside meetings. Sub-Team Leads: their subteam''s students and mentors. Captains: any student or mentor. Mentors and Leads: anyone. Never their own.', 'working', 35)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;
insert into public.att_role_defaults (role_key, perm)
select r, 'approve_hours' from unnest(array['student_leader','mentor','mentor_business','lead','lead_finance','team_admin']) r
on conflict do nothing;

alter table public.att_sessions add column if not exists kind text not null default 'meeting';
alter table public.att_sessions add column if not exists meeting_event_id uuid references public.calendar_events(id) on delete set null;
alter table public.att_sessions add column if not exists meeting_start timestamptz;
alter table public.att_sessions add column if not exists note text;
alter table public.att_sessions add column if not exists photo_path text;
alter table public.att_sessions add column if not exists review text;
alter table public.att_sessions add column if not exists reviewed_by uuid references public.profiles(id) on delete set null;
alter table public.att_sessions add column if not exists reviewed_at timestamptz;
alter table public.att_sessions add column if not exists review_note text;
do $$ begin
  alter table public.att_sessions add constraint att_sessions_kind_chk check (kind in ('meeting','tracked'));
exception when duplicate_object then null; end $$;
do $$ begin
  -- needs_note: tracked, waiting for the member's write-up; pending: waiting for approval.
  alter table public.att_sessions add constraint att_sessions_review_chk
    check (review is null or review in ('needs_note','pending','approved','declined'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.att_sessions add constraint att_sessions_note_chk check (note is null or length(note) <= 1000);
exception when duplicate_object then null; end $$;
create index if not exists att_sessions_review_idx on public.att_sessions (review) where review in ('needs_note','pending');

-- ============================================================
-- 2. Meetings (filled by the app from the Calendar)
-- ============================================================
create table if not exists public.att_meetings (
  event_id uuid not null references public.calendar_events(id) on delete cascade,
  occ_start timestamptz not null,          -- occurrence key (original start), same as away notices
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  primary key (event_id, occ_start)
);
create index if not exists att_meetings_time_idx on public.att_meetings (starts_at, ends_at);
alter table public.att_meetings enable row level security;
drop policy if exists "read meetings" on public.att_meetings;
create policy "read meetings" on public.att_meetings for select using (public.is_active_member());
grant select on public.att_meetings to authenticated;

-- Replace the stored meetings in [p_from, p_to) with p_rows (service role only).
create or replace function public.att_sync_meetings(p_from timestamptz, p_to timestamptz, p_rows jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.att_meetings where starts_at >= p_from and starts_at < p_to;
  insert into public.att_meetings (event_id, occ_start, title, starts_at, ends_at)
  select (r->>'event_id')::uuid, (r->>'occ_start')::timestamptz, left(coalesce(r->>'title', 'Meeting'), 200),
         (r->>'starts_at')::timestamptz, (r->>'ends_at')::timestamptz
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
   where exists (select 1 from public.calendar_events e where e.id = (r->>'event_id')::uuid)
  on conflict (event_id, occ_start) do update set title = excluded.title, starts_at = excluded.starts_at, ends_at = excluded.ends_at;
  get diagnostics n = row_count;
  update public.att_settings set meetings_synced_at = now() where id;
  return n;
end $$;
revoke execute on function public.att_sync_meetings(timestamptz, timestamptz, jsonb) from public, anon, authenticated;

-- The meeting whose check-in window is open for this member at time t (null if none).
create or replace function public.att_meeting_window(uid uuid, t timestamptz default now())
returns public.att_meetings language sql stable security definer set search_path = public as $$
  select m.* from public.att_meetings m, public.att_settings_row() s
   where t >= m.starts_at - make_interval(mins => s.checkin_before_minutes)
     and t <= m.ends_at - case when (select role from public.profiles where id = uid) = 'student'
                               then make_interval(mins => s.student_cutoff_minutes) else interval '0' end
   order by m.starts_at limit 1;
$$;
revoke execute on function public.att_meeting_window(uuid, timestamptz) from public, anon, authenticated;

-- My open window or the next one today, for the home button and the portal tile.
-- {open: bool, title, starts_at, ends_at, opens_at, closes_at} or null.
create or replace function public.att_my_window()
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select * from public.att_settings_row()),
  me as (select role from public.profiles where id = auth.uid()),
  m as (
    select m.*, m.starts_at - make_interval(mins => s.checkin_before_minutes) as opens_at,
           m.ends_at - case when (select role from me) = 'student' then make_interval(mins => s.student_cutoff_minutes) else interval '0' end as closes_at
      from public.att_meetings m, s
     where m.ends_at > now() and m.starts_at < now() + interval '18 hours')
  select jsonb_build_object('open', m.opens_at <= now() and now() <= m.closes_at, 'event_id', m.event_id, 'title', m.title,
           'starts_at', m.starts_at, 'ends_at', m.ends_at, 'opens_at', m.opens_at, 'closes_at', m.closes_at)
    from m where m.closes_at >= now() and public.is_active_member()
   order by m.starts_at limit 1;
$$;

-- ============================================================
-- 3. What counts
-- ============================================================
create or replace function public.att_counts(x public.att_sessions)
returns boolean language sql immutable as $$
  select not x.excluded and (x.kind = 'meeting' or x.review = 'approved');
$$;

create or replace function public.att_hours(x public.att_sessions, rate numeric)
returns numeric language sql stable as $$
  select case when public.att_counts(x)
    then (extract(epoch from coalesce(x.ended_at, now()) - x.started_at) / 3600.0) * case when x.online then rate else 1 end
    else 0 end;
$$;

create or replace function public.att_session_json(x public.att_sessions)
returns jsonb language sql stable as $$
  select jsonb_build_object('id', x.id, 'member_id', x.member_id, 'started_at', x.started_at, 'ended_at', x.ended_at,
    'source', x.source, 'online', x.online, 'auto_closed', x.auto_closed, 'kind', x.kind, 'review', x.review);
$$;

-- ============================================================
-- 4. Check in / track
-- ============================================================
create or replace function public.att_punch(uid uuid, p_action text, p_source text, p_kiosk uuid, p_online boolean, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare open_s public.att_sessions; mins numeric; m public.att_meetings; closed jsonb;
begin
  select * into open_s from public.att_sessions where member_id = uid and ended_at is null for update;
  if p_action = 'in' then
    m := public.att_meeting_window(uid, now());
    if open_s.id is not null then
      -- Already in. A tracked session running when a meeting opens is ended so the
      -- meeting check-in can start; the member still writes up the tracked part.
      if open_s.kind = 'tracked' and m.event_id is not null then
        mins := extract(epoch from now() - open_s.started_at) / 60;
        if mins < 2 then
          delete from public.att_sessions where id = open_s.id;
        else
          update public.att_sessions set ended_at = now(), updated_at = now() where id = open_s.id returning * into open_s;
          closed := public.att_session_json(open_s);
        end if;
      else
        return jsonb_build_object('ok', true, 'already', true, 'session', public.att_session_json(open_s));
      end if;
    end if;
    if m.event_id is not null then
      insert into public.att_sessions (member_id, source, kiosk_id, online, created_by, kind, meeting_event_id, meeting_start)
      values (uid, p_source, p_kiosk, coalesce(p_online, false), p_actor, 'meeting', m.event_id, m.occ_start)
      returning * into open_s;
    else
      -- Outside meeting time: tracked hours. Started by a mentor/Lead for someone
      -- else, it is approved by them; otherwise it waits for a write-up.
      insert into public.att_sessions (member_id, source, kiosk_id, online, created_by, kind, review, reviewed_by, reviewed_at)
      values (uid, p_source, p_kiosk, coalesce(p_online, false), p_actor, 'tracked',
              case when p_actor is distinct from uid then 'approved' else 'needs_note' end,
              case when p_actor is distinct from uid then p_actor end,
              case when p_actor is distinct from uid then now() end)
      returning * into open_s;
    end if;
    return jsonb_build_object('ok', true, 'kind', open_s.kind, 'session', public.att_session_json(open_s), 'closed_tracked', closed,
                              'meeting', case when m.event_id is not null then m.title end);
  elsif p_action = 'out' then
    if not found then return jsonb_build_object('ok', true, 'already', true); end if;
    mins := extract(epoch from now() - open_s.started_at) / 60;
    if mins < 2 then
      delete from public.att_sessions where id = open_s.id;
      return jsonb_build_object('ok', true, 'dropped', true, 'kind', open_s.kind, 'minutes', round(mins, 1));
    end if;
    update public.att_sessions set ended_at = now(), updated_at = now() where id = open_s.id returning * into open_s;
    if p_actor is distinct from uid then
      perform public.att_log(open_s.id, uid, 'checked_out_by', null, null, open_s.started_at, open_s.ended_at, p_actor, null);
    end if;
    return jsonb_build_object('ok', true, 'kind', open_s.kind, 'review', open_s.review, 'minutes', round(mins), 'session', public.att_session_json(open_s));
  end if;
  raise exception 'Unknown action.';
end $$;
revoke execute on function public.att_punch(uuid, text, text, uuid, boolean, uuid) from public, anon, authenticated;

-- Signed-in member checks themself in or out. "Students check in at the kiosk"
-- applies to meeting check-ins only; tracking hours works from anywhere.
create or replace function public.att_check(p_action text, p_online boolean default false, p_pass text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  p public.profiles;
  s public.att_settings := public.att_settings_row();
  kiosk uuid := public.att_pass_kiosk(p_pass);
  online boolean := coalesce(p_online, false);
  m public.att_meetings;
begin
  select * into p from public.profiles where id = uid;
  if not found or not public.att_can('use', uid) then raise exception 'You can''t use Attendance.'; end if;
  if p_action = 'in' and kiosk is null and p.role = 'student' and s.student_kiosk_only and not online then
    m := public.att_meeting_window(uid, now());
    if m.event_id is not null and not public.att_online_today(uid) then
      raise exception 'Students check in to meetings by scanning the kiosk QR code.';
    end if;
  end if;
  if kiosk is not null then online := false; end if;
  return public.att_punch(uid, p_action, case when kiosk is not null then 'kiosk' else 'app' end, kiosk, online, uid);
end $$;

-- The write-up for a tracked session (what was done, optional photo). Sends it for approval.
create or replace function public.att_track_note(p_session uuid, p_note text, p_photo text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.att_sessions; s public.att_settings := public.att_settings_row(); ph text := nullif(trim(coalesce(p_photo, '')), '');
begin
  select * into x from public.att_sessions where id = p_session and member_id = auth.uid() for update;
  if not found or x.kind <> 'tracked' then raise exception 'That isn''t one of your tracked sessions.'; end if;
  if x.ended_at is null then raise exception 'Stop tracking first.'; end if;
  if x.review = 'approved' then raise exception 'Those hours are already approved.'; end if;
  if length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Write a few words about what you did.'; end if;
  if ph is not null and ph !~ ('^' || auth.uid()::text || '/') then raise exception 'Bad photo.'; end if;
  if s.track_photo = 'off' then ph := null; end if;
  if s.track_photo = 'required' and coalesce(ph, x.photo_path) is null then raise exception 'Add a photo of what you worked on.'; end if;
  update public.att_sessions set note = left(trim(p_note), 1000), photo_path = coalesce(ph, photo_path),
         review = 'pending', review_note = null, updated_at = now()
   where id = x.id returning * into x;
  return jsonb_build_object('ok', true, 'id', x.id);
end $$;

-- Whose tracked hours an approver may decide (besides holding approve_hours):
--   Team Captain: any student or mentor (not Leads).
--   Sub-Team Lead (and any other student with the permission): students on their
--     subteams, and mentors of those subteams (shared subteam, or mentor area = subteam).
--   Mentors and Leads: anyone. Nobody decides their own.
create or replace function public.att_hours_scope(approver uuid, member uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select approver <> member and case
    when a.role <> 'student' then true
    when a.student_title = 'team_captain' then m.role in ('student','mentor')
    else (m.role = 'student' and m.subteams && a.subteams)
      or (m.role = 'mentor' and (
            exists (select 1 from unnest(m.subteams) x, unnest(a.subteams) y where lower(x) = lower(y))
         or exists (select 1 from unnest(a.subteams) y where lower(y) = lower(coalesce(m.mentor_title, '')))))
    end
    from public.profiles a, public.profiles m
   where a.id = approver and m.id = member;
$$;
revoke execute on function public.att_hours_scope(uuid, uuid) from public, anon, authenticated;

-- Tracked sessions waiting for approval that I may decide.
create or replace function public.att_track_queue()
returns table (id uuid, member_id uuid, name text, role text, subteams text[], started_at timestamptz, ended_at timestamptz,
               online boolean, note text, photo_path text, source text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.att_can('approve_hours') then raise exception 'You don''t have permission to approve hours.'; end if;
  return query
  select x.id, x.member_id, public.att_display_name(p), p.role, p.subteams, x.started_at, x.ended_at, x.online, x.note, x.photo_path, x.source
    from public.att_sessions x join public.profiles p on p.id = x.member_id
   where x.kind = 'tracked' and x.review = 'pending' and x.ended_at is not null
     and coalesce(public.att_hours_scope(auth.uid(), x.member_id), false)
   order by x.started_at;
end $$;

create or replace function public.att_track_pending_count()
returns int language sql stable security definer set search_path = public as $$
  select case when public.att_can('approve_hours') then
    (select count(*)::int from public.att_sessions x where x.kind = 'tracked' and x.review = 'pending' and x.ended_at is not null
       and coalesce(public.att_hours_scope(auth.uid(), x.member_id), false))
  else 0 end;
$$;

create or replace function public.att_review_hours(p_id uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.att_sessions;
begin
  if not public.att_can('approve_hours') then raise exception 'You don''t have permission to approve hours.'; end if;
  if p_decision not in ('approve','decline') then raise exception 'Unknown decision.'; end if;
  select * into x from public.att_sessions where id = p_id for update;
  if not found or x.kind <> 'tracked' then raise exception 'Unknown session.'; end if;
  if x.member_id = auth.uid() then raise exception 'Someone else has to approve your own hours.'; end if;
  if not coalesce(public.att_hours_scope(auth.uid(), x.member_id), false) then
    raise exception 'You can''t approve this person''s hours (Sub-Team Leads: their subteam; Captains: students and mentors).';
  end if;
  if x.review not in ('pending','needs_note','declined') then raise exception 'Already decided.'; end if;
  if p_decision = 'decline' and length(trim(coalesce(p_note, ''))) < 2 then raise exception 'Add a short note so they know why.'; end if;
  update public.att_sessions set review = case when p_decision = 'approve' then 'approved' else 'declined' end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(left(trim(coalesce(p_note, '')), 300), ''), updated_at = now()
   where id = x.id;
  perform public.att_log(x.id, x.member_id, case when p_decision = 'approve' then 'hours_approved' else 'hours_declined' end,
                         null, null, x.started_at, x.ended_at, auth.uid(), nullif(trim(coalesce(p_note, '')), ''));
  return jsonb_build_object('ok', true, 'member_id', x.member_id);
end $$;

-- On deck now, with the kind of session.
drop function if exists public.att_on_deck();
create or replace function public.att_on_deck()
returns table (session_id uuid, member_id uuid, name text, short_name text, role text, subteams text[],
               avatar_config jsonb, started_at timestamptz, online boolean, source text, kind text)
language sql stable security definer set search_path = public as $$
  select s.id, p.id, public.att_display_name(p), public.att_short_name(p), p.role, p.subteams,
         to_jsonb(p.avatar_config), s.started_at, s.online, s.source, s.kind
    from public.att_sessions s join public.profiles p on p.id = s.member_id
   where s.ended_at is null and public.is_active_member()
   order by s.started_at;
$$;

-- ============================================================
-- 5. Photos for tracked hours (private bucket; approvers see them through signed links)
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attendance', 'attendance', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif','image/gif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "attendance own upload" on storage.objects;
create policy "attendance own upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'attendance' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "attendance own read" on storage.objects;
create policy "attendance own read" on storage.objects for select to authenticated using (
  bucket_id = 'attendance' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "attendance own delete" on storage.objects;
create policy "attendance own delete" on storage.objects for delete to authenticated using (
  bucket_id = 'attendance' and (storage.foldername(name))[1] = auth.uid()::text);

grant execute on function public.att_my_window(), public.att_track_note(uuid, text, text), public.att_track_queue(),
  public.att_track_pending_count(), public.att_review_hours(uuid, text, text), public.att_on_deck() to authenticated;

-- ============================================================
-- 6. Reports count only approved tracked hours
-- ============================================================
create or replace function public.att_board(p_from date, p_to date, p_board text, p_subteam text default null)
returns table (member_id uuid, name text, role text, subteams text[], avatar_config jsonb, hours numeric, days bigint, live boolean)
language sql stable security definer set search_path = public as $$
  with s as (select * from public.att_settings_row()),
  x as (
    select x.member_id,
           sum(public.att_hours(x, (select online_rate from s))) filter (where x.ended_at is not null) as hours,
           count(distinct (x.started_at at time zone 'America/Chicago')::date) as days,
           bool_or(x.ended_at is null) as live
      from public.att_sessions x
     where public.att_counts(x)
       and x.started_at >= (p_from::timestamp at time zone 'America/Chicago')
       and x.started_at < ((coalesce(p_to, current_date) + 1)::timestamp at time zone 'America/Chicago')
     group by x.member_id)
  select p.id, public.att_display_name(p), p.role, p.subteams, to_jsonb(p.avatar_config),
         round(coalesce(x.hours, 0), 1), x.days, coalesce(x.live, false)
    from x join public.profiles p on p.id = x.member_id
   where (public.is_active_member() or auth.role() = 'service_role') and p.status = 'active'
     and case when p_board = 'students' then p.role = 'student' else p.role <> 'student' end
     and (p_subteam is null or p_subteam = any(p.subteams))
     and (p.role = 'student' or not coalesce((select hide_from_board from public.att_prefs f where f.member_id = p.id), false)
          or not public.att_can('hide_board', p.id))
   order by 6 desc, 2;
$$;

create or replace function public.att_heatmap(p_from date, p_to date, p_role text default null)
returns table (dow int, hour int, avg_people numeric, person_hours numeric, days bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.att_can('metrics') then raise exception 'You don''t have permission to see metrics.'; end if;
  return query
  with s as (select public.att_settings_row() as st),
  sess as (
    select x.*, (x.started_at at time zone 'America/Chicago') as a, (coalesce(x.ended_at, now()) at time zone 'America/Chicago') as b
      from public.att_sessions x join public.profiles p on p.id = x.member_id
     where public.att_counts(x)
       and x.started_at >= (p_from::timestamp at time zone 'America/Chicago')
       and x.started_at < ((p_to + 1)::timestamp at time zone 'America/Chicago')
       and (p_role is null or (p_role = 'students' and p.role = 'student') or (p_role = 'adults' and p.role <> 'student'))),
  active_days as (
    select extract(isodow from d)::int - 1 as dw, count(*) as n
      from (select distinct a::date as d from sess) q group by 1),
  slices as (
    select extract(isodow from h)::int - 1 as dw, extract(hour from h)::int as hr,
           extract(epoch from least(b, h + interval '1 hour') - greatest(a, h)) / 3600.0 as ph
      from sess, generate_series(date_trunc('hour', a), b, interval '1 hour') h
     where least(b, h + interval '1 hour') > greatest(a, h))
  select sl.dw, sl.hr, round(sum(sl.ph) / greatest(max(ad.n), 1), 1), round(sum(sl.ph), 1), max(ad.n)
    from slices sl join active_days ad on ad.dw = sl.dw
   group by sl.dw, sl.hr order by 1, 2;
end $$;

create or replace function public.att_daily(p_from date, p_to date)
returns table (day date, people bigint, hours numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.att_can('metrics') then raise exception 'You don''t have permission to see metrics.'; end if;
  return query
  select (x.started_at at time zone 'America/Chicago')::date, count(distinct x.member_id),
         round(sum(extract(epoch from coalesce(x.ended_at, now()) - x.started_at) / 3600.0), 1)
    from public.att_sessions x
   where public.att_counts(x)
     and x.started_at >= (p_from::timestamp at time zone 'America/Chicago')
     and x.started_at < ((p_to + 1)::timestamp at time zone 'America/Chicago')
   group by 1 order by 1;
end $$;

create or replace function public.att_people_stats(p_from date, p_to date)
returns table (member_id uuid, name text, role text, subteams text[], hours numeric, days bigint, sessions bigint,
               avg_stay numeric, last_seen timestamptz, auto_closed bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.att_can('metrics') or public.att_can('see_history')) then raise exception 'You don''t have permission to see this.'; end if;
  return query
  select p.id, public.att_display_name(p), p.role, p.subteams,
         round(coalesce(sum(public.att_hours(x, (select online_rate from public.att_settings_row()))) filter (where x.id is not null and public.att_counts(x)), 0), 1),
         count(distinct (x.started_at at time zone 'America/Chicago')::date),
         count(x.id),
         round(avg(extract(epoch from coalesce(x.ended_at, now()) - x.started_at) / 3600.0), 1),
         (select max(y.started_at) from public.att_sessions y where y.member_id = p.id),
         count(x.id) filter (where x.auto_closed)
    from public.profiles p
    left join public.att_sessions x on x.member_id = p.id
         and x.started_at >= (p_from::timestamp at time zone 'America/Chicago')
         and x.started_at < ((p_to + 1)::timestamp at time zone 'America/Chicago')
   where p.status = 'active' and (p.role <> 'parent' or x.id is not null)
   group by p.id order by 5 desc, 2;
end $$;
