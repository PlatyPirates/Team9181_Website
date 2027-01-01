-- 0120: when forgotten check-outs are closed, separately for students and for mentors.
-- Run after 0119, before deploying. Safe to run more than once.
--
-- * Before, everyone still checked in was checked out at 11 PM. Both times start at 11 PM, so nothing
--   changes until a Lead picks other ones (Attendance > Settings > Forgotten check-outs).
-- * Times run from 8 PM to 6 AM the next day. Mentors, Leads and parents share one, which can be off.
-- * The hours counted are still up to the meeting's end, or auto_close_hours without a meeting.

alter table public.att_settings add column if not exists close_students smallint not null default 23;  -- hours after midnight of the day it started
alter table public.att_settings add column if not exists close_adults smallint default 23;              -- null = never
alter table public.att_settings drop constraint if exists att_settings_close_chk;
alter table public.att_settings add constraint att_settings_close_chk
  check (close_students between 20 and 30 and close_adults between 20 and 30);
alter table public.cron_schedule add column if not exists att_close_at timestamptz;  -- last time cron_tick asked for it

-- When a session started at p_start gets closed. Before 4 AM still belongs to the evening before.
create or replace function public.att_close_time(p_start timestamptz, p_hour int)
returns timestamptz language sql stable set search_path = public as $$
  select case when c > l then c else c + interval '1 day' end at time zone 'America/Chicago'
    from (select l, date_trunc('day', l - interval '4 hours') + make_interval(hours => p_hour) as c
            from (select p_start at time zone 'America/Chicago' as l) a) b;
$$;

-- Everyone past their time (service role only).
create or replace function public.att_close_due()
returns table (id uuid, member_id uuid, kind text, started_at timestamptz)
language sql stable security definer set search_path = public as $$
  select x.id, x.member_id, x.kind, x.started_at
    from public.att_sessions x join public.profiles p on p.id = x.member_id, public.att_settings_row() s
   where x.ended_at is null
     and public.att_close_time(x.started_at, case when p.role = 'student' then s.close_students else s.close_adults end) <= now();
$$;
create or replace function public.att_close_waiting()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.att_close_due());
$$;

-- As in 0029, but only for people past their time.
create or replace function public.att_autoclose(p_ends jsonb default '{}'::jsonb)
returns table (o_member uuid, o_session uuid, o_ended timestamptz)
language plpgsql security definer set search_path = public as $$
-- p_ends: {"<session id>": "<meeting end ISO>"} for sessions that overlapped a meeting.
declare s public.att_settings := public.att_settings_row(); x public.att_sessions; e timestamptz;
begin
  for x in select * from public.att_sessions y where y.ended_at is null and y.id in (select d.id from public.att_close_due() d) for update loop
    e := coalesce((p_ends ->> x.id::text)::timestamptz, x.started_at + make_interval(hours => s.auto_close_hours));
    e := least(greatest(e, x.started_at + interval '2 minutes'), now());
    update public.att_sessions set ended_at = e, auto_closed = true, updated_at = now() where id = x.id;
    perform public.att_log(x.id, x.member_id, 'auto_closed', x.started_at, null, x.started_at, e, null, null);
    o_member := x.member_id; o_session := x.id; o_ended := e;
    return next;
  end loop;
end $$;
revoke execute on function public.att_close_time(timestamptz, int), public.att_close_due(), public.att_close_waiting(), public.att_autoclose(jsonb)
  from public, anon, authenticated;

-- As in 0111, plus one small call to the website when someone is past their check-out time, which can be after midnight.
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
  -- One run after 11 PM every night, even outside the window.
  nightly := h = 23 and (s.last_call_at is null
                         or (s.last_call_at at time zone 'America/Chicago') < date_trunc('hour', local_now));
  push := case when s.google_push_minutes is null then due or nightly
               else s.google_push_minutes > 0 and in_window
                    and (s.google_push_at is null or now() - s.google_push_at >= make_interval(mins => s.google_push_minutes - 2)) end;
  pull := case when s.google_pull_minutes is null then due or nightly
               else s.google_pull_minutes > 0 and in_window
                    and (s.google_pull_at is null or now() - s.google_pull_at >= make_interval(mins => s.google_pull_minutes - 2)) end;
  -- A poll is about to close: the website sends that reminder and nothing else. A full run sends it too, so it isn't asked twice.
  if public.dash_nudge_due() and not nightly and (not due or public.cpu_is_lean()) then
    select decrypted_secret into secret from vault.decrypted_secrets where name = 'calendar_cron_secret' limit 1;
    if secret is not null then
      perform net.http_post(url := s.url, headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
        body := jsonb_build_object('only_dash', true), timeout_milliseconds := 60000);
    end if;
  end if;
  -- Someone is past their check-out time. A full run closes them too; otherwise this asks for that alone, at any hour
  -- and over budget too, and again after 15 minutes if it didn't work.
  if public.att_close_waiting() and not nightly and (not due or public.cpu_is_lean())
     and (s.att_close_at is null or now() - s.att_close_at >= interval '14 minutes') then
    select decrypted_secret into secret from vault.decrypted_secrets where name = 'calendar_cron_secret' limit 1;
    if secret is not null then
      update public.cron_schedule set att_close_at = now() where id;
      perform net.http_post(url := s.url, headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
        body := jsonb_build_object('only_attendance', true), timeout_milliseconds := 60000);
    end if;
  end if;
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

grant execute on function public.att_close_due(), public.att_autoclose(jsonb) to service_role;
notify pgrst, 'reload schema';
