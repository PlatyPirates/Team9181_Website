-- Lead-controlled schedule for the background job (2026-12-09).
-- Run after 0032. Safe to run more than once.
--
-- Before: pg_cron called https://www.team9181.org/api/calendar/cron every 10
-- minutes, day and night (144 Vercel calls a day). Now pg_cron ticks every
-- 5 minutes INSIDE the database (no Vercel cost), and cron_tick() only calls
-- Vercel when the Lead's schedule says so: every N minutes between a start and
-- end hour (Central time), plus one nightly run after 11 PM that Attendance's
-- auto-close needs. Default: every 30 minutes, 5 AM to midnight (about 40 a day).
-- Leads change it under Team Calendar > Settings > Background schedule.
--
-- The cron secret is kept in Supabase Vault as 'calendar_cron_secret'. This file
-- copies it from the old 'team-calendar' job if it can. If it can't (no old job),
-- run once, with your real CALENDAR_CRON_SECRET:
--   select vault.create_secret('YOUR_CALENDAR_CRON_SECRET', 'calendar_cron_secret');
-- Needs the pg_cron and pg_net extensions (Database > Extensions), as before.

create table if not exists public.cron_schedule (
  id boolean primary key default true check (id),
  every_minutes int not null default 30 check (every_minutes in (0, 10, 15, 20, 30, 60, 120)),
  start_hour int not null default 5 check (start_hour between 0 and 23),
  end_hour int not null default 24 check (end_hour between 1 and 24),
  url text not null default 'https://www.team9181.org/api/calendar/cron',
  last_call_at timestamptz,
  last_manual_at timestamptz,
  last_manual_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.cron_schedule (id) values (true) on conflict (id) do nothing;
-- 0 = paused: only the nightly 11 PM run (Attendance) happens.
alter table public.cron_schedule drop constraint if exists cron_schedule_every_minutes_check;
alter table public.cron_schedule add constraint cron_schedule_every_minutes_check check (every_minutes in (0, 10, 15, 20, 30, 60, 120));
alter table public.cron_schedule
  add column if not exists last_manual_at timestamptz,
  add column if not exists last_manual_by uuid references public.profiles(id) on delete set null;

alter table public.cron_schedule enable row level security;
drop policy if exists "leads read cron schedule" on public.cron_schedule;
create policy "leads read cron schedule" on public.cron_schedule for select using (public.is_lead());
-- No update policy: Leads change it through set_cron_schedule (which can't touch the URL).

create or replace function public.set_cron_schedule(p_every int, p_start int, p_end int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_lead() then raise exception 'Only coaches and team admins can change the schedule.'; end if;
  if p_every not in (0, 10, 15, 20, 30, 60, 120) then raise exception 'Pick how often from the list.'; end if;
  if p_start not between 0 and 23 or p_end not between 1 and 24 or p_start = p_end then
    raise exception 'Pick a start and end time that are different.';
  end if;
  update public.cron_schedule
     set every_minutes = p_every, start_hour = p_start, end_hour = p_end, updated_by = auth.uid(), updated_at = now()
   where id;
end $$;
revoke execute on function public.set_cron_schedule(int, int, int) from public, anon;
grant execute on function public.set_cron_schedule(int, int, int) to authenticated;

-- "Run it now" button: a Lead may start a manual run at most once every 5
-- minutes (whoever asks). Returns null when allowed, else seconds to wait.
create or replace function public.claim_manual_run()
returns int language plpgsql security definer set search_path = public as $$
declare s public.cron_schedule;
begin
  if not public.is_lead() then raise exception 'Only coaches and team admins can run it.'; end if;
  select * into s from public.cron_schedule where id for update;
  if s.last_manual_at is not null and s.last_manual_at > now() - interval '5 minutes' then
    return ceil(extract(epoch from (s.last_manual_at + interval '5 minutes' - now())))::int;
  end if;
  update public.cron_schedule set last_manual_at = now(), last_manual_by = auth.uid() where id;
  return null;
end $$;
revoke execute on function public.claim_manual_run() from public, anon;
grant execute on function public.claim_manual_run() to authenticated;

-- Called by pg_cron every 5 minutes. Decides whether to call Vercel now.
create or replace function public.cron_tick()
returns text language plpgsql security definer set search_path = public as $$
declare
  s public.cron_schedule;
  local_now timestamp := now() at time zone 'America/Chicago';
  h int := extract(hour from local_now);
  in_window boolean;
  due boolean;
  nightly boolean;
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
  if not (due or nightly) then return 'skip'; end if;

  select decrypted_secret into secret from vault.decrypted_secrets where name = 'calendar_cron_secret' limit 1;
  if secret is null then return 'no secret in vault'; end if;

  update public.cron_schedule set last_call_at = now() where id;
  perform net.http_post(
    url := s.url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    body := jsonb_build_object('minutes', greatest(s.every_minutes, 30)),
    timeout_milliseconds := 60000);
  return 'called';
end $$;
revoke execute on function public.cron_tick() from public, anon, authenticated;

-- Move the secret into Vault and swap the old 10-minute job for the 5-minute tick.
do $$
declare
  old_cmd text;
  old_secret text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is off: turn it on (Database > Extensions), then run this file again.';
    return;
  end if;
  select command into old_cmd from cron.job where jobname = 'team-calendar' limit 1;
  old_secret := (regexp_match(coalesce(old_cmd, ''), 'Bearer ([^'' ]+)'))[1];
  if old_secret is not null and old_secret <> 'YOUR_CALENDAR_CRON_SECRET'
     and not exists (select 1 from vault.secrets where name = 'calendar_cron_secret') then
    perform vault.create_secret(old_secret, 'calendar_cron_secret', 'Bearer secret for /api/calendar/cron');
  end if;
  if old_cmd is not null then perform cron.unschedule('team-calendar'); end if;
  perform cron.schedule('team-calendar', '*/5 * * * *', 'select public.cron_tick()');
end $$;

-- Check it:
--   select jobname, schedule, command from cron.job;            -- 'team-calendar', */5, cron_tick()
--   select name from vault.secrets;                              -- should list calendar_cron_secret
--   select public.cron_tick();                                    -- 'skip', 'called' or a reason
--   select * from net._http_response order by created desc limit 5;  -- Vercel's answers
