-- 0102: auto check-in and check-out when a member scans the kiosk QR code, and Undo.
-- Run after 0101. Safe to run more than once, also over the first version of this file, which had it all off.
--
-- * Leads switch it on for the team and set the minutes (Attendance > Settings, on by default).
-- * Each member then chooses auto check-in and auto check-out for themselves (both on by default).
-- * A scan checks them in from auto_in_before minutes before a meeting starts until auto_in_after
--   minutes after, and out from auto_out_before minutes before it ends.
-- * Once their meeting has ended, a scan checks out anyone still checked in to it, whatever they chose.
-- * Any other scan shows the usual buttons. Tracked hours are never stopped by a scan alone,
--   except when a meeting check-in takes over from them, as the Check in button already does.
-- * For 10 minutes a member can undo their own last check-in or check-out.

alter table public.att_settings add column if not exists auto_scan boolean not null default true;
alter table public.att_settings add column if not exists auto_in_before int not null default 30;
alter table public.att_settings add column if not exists auto_in_after int not null default 15;
alter table public.att_settings add column if not exists auto_out_before int not null default 15;
alter table public.att_settings drop constraint if exists att_settings_auto_chk;
alter table public.att_settings add constraint att_settings_auto_chk
  check (auto_in_before between 0 and 180 and auto_in_after between 0 and 180 and auto_out_before between 0 and 180);

alter table public.att_prefs add column if not exists auto_in boolean not null default true;
alter table public.att_prefs add column if not exists auto_out boolean not null default true;
-- The last scan that did something by itself, so reloading the page doesn't do it again.
alter table public.att_prefs add column if not exists auto_pass text;
-- My last own check-in or check-out, for Undo: {what, id, closed (tracked session it ended), at}.
alter table public.att_prefs add column if not exists undo jsonb;

-- The first version of this file started everything off. Turn it on once, and leave later choices alone.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'att_settings'
               and column_name = 'auto_scan' and column_default = 'false') then
    alter table public.att_settings alter column auto_scan set default true;
    alter table public.att_prefs alter column auto_in set default true, alter column auto_out set default true;
    update public.att_settings set auto_scan = true;
    update public.att_prefs set auto_in = true, auto_out = true;
  end if;
end $$;

create or replace function public.att_my_prefs()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'hide_from_board', coalesce(p.hide_from_board, false),
    'has_pin', p.pin_hash is not null,
    'locked_until', case when p.pin_locked_until > now() then p.pin_locked_until end,
    'auto_in', coalesce(p.auto_in, true),
    'auto_out', coalesce(p.auto_out, true),
    'auto_scan', s.auto_scan)
    from public.att_settings_row() s left join public.att_prefs p on p.member_id = auth.uid();
$$;

create or replace function public.att_set_auto(p_in boolean, p_out boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.att_can('use') then raise exception 'You can''t use Attendance.'; end if;
  insert into public.att_prefs (member_id, auto_in, auto_out) values (auth.uid(), coalesce(p_in, false), coalesce(p_out, false))
  on conflict (member_id) do update set auto_in = excluded.auto_in, auto_out = excluded.auto_out, updated_at = now();
end $$;

-- ---------------------------------------------------- Undo
create or replace function public.att_remember(uid uuid, p_what text, res jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.att_prefs as p (member_id, undo)
  select uid, case when res ? 'session' and not coalesce((res->>'already')::boolean, false) then
    jsonb_build_object('what', p_what, 'id', res->'session'->>'id', 'closed', res->'closed_tracked'->>'id', 'at', now()) end
  on conflict (member_id) do update set undo = excluded.undo;
$$;

-- What can be undone right now, or null. It has to be just as they left it.
create or replace function public.att_undo_now(uid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select p.undo from public.att_prefs p join public.att_sessions x on x.id = (p.undo->>'id')::uuid and x.member_id = uid
   where p.member_id = uid and (p.undo->>'at')::timestamptz > now() - interval '10 minutes'
     and case p.undo->>'what'
       when 'in' then x.ended_at is null
       else x.ended_at = (p.undo->>'at')::timestamptz and x.review is distinct from 'approved'
            and not exists (select 1 from public.att_sessions o where o.member_id = uid and o.ended_at is null) end;
$$;

-- Undoing a check-in removes it (and carries on the tracked hours it ended); undoing a check-out
-- carries on as if it never happened. Returns {what, session: what's running now, or null}.
create or replace function public.att_undo(p_what text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); u jsonb; x public.att_sessions; o public.att_sessions;
begin
  perform 1 from public.att_prefs where member_id = uid for update;
  u := public.att_undo_now(uid);
  if u is null or u->>'what' is distinct from p_what then raise exception 'It''s too late to undo that. Use Fix a time instead.'; end if;
  select * into x from public.att_sessions where id = (u->>'id')::uuid for update;
  if p_what = 'in' then
    update public.att_fix_requests set status = 'cancelled', decided_at = now(), decision_note = 'Check-in undone'
     where session_id = x.id and status = 'pending';
    perform public.att_log(x.id, uid, 'undone', x.started_at, null, null, null, uid, 'Check-in undone by the member');
    delete from public.att_sessions where id = x.id;
    update public.att_sessions set ended_at = null, updated_at = now()
     where id = (u->>'closed')::uuid and member_id = uid and ended_at = (u->>'at')::timestamptz and review = 'needs_note';
  else
    perform public.att_log(x.id, uid, 'undone', x.started_at, x.ended_at, x.started_at, null, uid, 'Check-out undone by the member');
    update public.att_sessions set ended_at = null, updated_at = now(), review = case when kind = 'tracked' then 'needs_note' else review end where id = x.id;
  end if;
  update public.att_prefs set undo = null where member_id = uid;
  select * into o from public.att_sessions where member_id = uid and ended_at is null;
  return jsonb_build_object('what', p_what, 'session', case when o.id is not null then public.att_session_json(o) end);
end $$;

-- For the check-in screens: {undo: 'in' | 'out' | null, missed: a meeting on now, or over for less than
-- 3 hours, that I never checked in to and haven't asked for}. Not shown while auto check-in still covers it.
create or replace function public.att_scan_info()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('undo', public.att_undo_now(auth.uid())->>'what', 'missed', (
    select jsonb_build_object('event_id', m.event_id, 'occ', m.occ_start, 'title', m.title)
      from public.att_meetings m, public.att_settings_row() s
     where public.att_can('use') and now() > m.starts_at + make_interval(mins => s.auto_in_after) and now() < m.ends_at + interval '3 hours'
       and not exists (select 1 from public.att_sessions x where x.member_id = auth.uid() and x.kind <> 'tracked'
                         and x.started_at < m.ends_at and coalesce(x.ended_at, now()) > m.starts_at)
       and not exists (select 1 from public.att_fix_requests f where f.member_id = auth.uid() and f.kind = 'missing' and f.status = 'pending'
                         and f.want_started_at < m.ends_at and f.want_ended_at > m.starts_at)
     order by m.starts_at desc limit 1));
$$;

-- As in 0030, and remembers it for Undo.
create or replace function public.att_check(p_action text, p_online boolean default false, p_pass text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  p public.profiles;
  s public.att_settings := public.att_settings_row();
  kiosk uuid := public.att_pass_kiosk(p_pass);
  online boolean := coalesce(p_online, false);
  m public.att_meetings;
  res jsonb;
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
  res := public.att_punch(uid, p_action, case when kiosk is not null then 'kiosk' else 'app' end, kiosk, online, uid);
  perform public.att_remember(uid, p_action, res);
  return res;
end $$;

-- Called by the phone right after a scan. Returns {action: 'in' | 'out' | 'none'} plus what att_check
-- returns, and closed: {started_at, ended_at} when an old check-in had to be closed first.
create or replace function public.att_auto_scan(p_pass text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.att_settings := public.att_settings_row();
  kiosk uuid := public.att_pass_kiosk(p_pass);
  mine public.att_prefs;
  open_s public.att_sessions;
  m public.att_meetings;
  act text := 'none';
  ended boolean := false;
  e timestamptz;
  closed jsonb;
  res jsonb := '{}'::jsonb;
begin
  if uid is null or kiosk is null or not s.auto_scan or not public.att_can('use', uid) then
    return jsonb_build_object('action', 'none');
  end if;
  insert into public.att_prefs (member_id) values (uid) on conflict (member_id) do nothing;
  select * into mine from public.att_prefs where member_id = uid for update;
  if mine.auto_pass = p_pass then return jsonb_build_object('action', 'none'); end if;

  select * into open_s from public.att_sessions where member_id = uid and ended_at is null for update;
  if open_s.id is not null and open_s.kind = 'meeting' then
    select * into m from public.att_meetings where event_id = open_s.meeting_event_id and occ_start = open_s.meeting_start;
    ended := coalesce(now() >= m.ends_at, false);
    if ended and now() > m.ends_at + make_interval(hours => s.auto_close_hours) then
      -- Left over from an earlier meeting: close it at that meeting's end, like the nightly job, then go on.
      e := greatest(m.ends_at, open_s.started_at + interval '2 minutes');
      update public.att_sessions set ended_at = e, auto_closed = true, updated_at = now() where id = open_s.id;
      perform public.att_log(open_s.id, uid, 'auto_closed', open_s.started_at, null, open_s.started_at, e, null, null);
      closed := jsonb_build_object('started_at', open_s.started_at, 'ended_at', e);
      open_s := null;
    elsif ended or (mine.auto_out and now() >= m.ends_at - make_interval(mins => s.auto_out_before)
                    -- a second scan right after checking in isn't someone leaving
                    and open_s.started_at < now() - interval '5 minutes') then
      act := 'out';
    end if;
  end if;

  if act = 'none' and mine.auto_in and (open_s.id is null or open_s.kind = 'tracked') then
    -- The same meeting the Check in button would use, so never before check-in opens.
    m := public.att_meeting_window(uid, now());
    if m.event_id is not null
       and now() between m.starts_at - make_interval(mins => s.auto_in_before) and m.starts_at + make_interval(mins => s.auto_in_after)
       -- a second scan right after checking out isn't someone coming back
       and not exists (select 1 from public.att_sessions x where x.member_id = uid and x.meeting_event_id = m.event_id
                         and x.meeting_start = m.occ_start and x.ended_at > now() - interval '5 minutes') then
      act := 'in';
    end if;
  end if;

  if act <> 'none' then
    res := public.att_punch(uid, act, 'kiosk', kiosk, false, uid);
    perform public.att_remember(uid, act, res);
  end if;
  if act <> 'none' or closed is not null then
    update public.att_prefs set auto_pass = p_pass where member_id = uid;
  end if;
  return res || jsonb_build_object('action', act, 'after_end', ended and act = 'out', 'closed', closed);
end $$;

revoke execute on function public.att_remember(uuid, text, jsonb), public.att_undo_now(uuid) from public, anon, authenticated;
revoke execute on function public.att_set_auto(boolean, boolean), public.att_auto_scan(text), public.att_undo(text), public.att_scan_info() from public, anon;
grant execute on function public.att_set_auto(boolean, boolean), public.att_auto_scan(text), public.att_undo(text), public.att_scan_info() to authenticated;

notify pgrst, 'reload schema';
