-- Daily CPU budget (2026-12-09). Run after 0034. Safe to run more than once.
--
-- The website measures its own server CPU time (lib/cpu-meter.ts) and adds it to
-- today's total here (Central-time days). Leads set a daily cap (default 4.5
-- minutes) under Team Calendar > Settings > Daily CPU budget. At the warning
-- level Leads get an email; at the cap the site goes into low-power mode until
-- midnight: scheduled background runs pause (the 11 PM run still happens),
-- Training autosave and time-on-task tracking pause. Browsing, signing in and
-- saving still work. It's an estimate: compare it with Vercel's Usage page.
-- Each instance reports every report_minutes (default 6 hours, Lead-set), when
-- it shuts down (best effort), or when a Lead presses "Measure now".

create table if not exists public.cpu_budget (
  id boolean primary key default true check (id),
  cap_seconds int not null default 270 check (cap_seconds between 30 and 3600),
  warn_pct int not null default 75 check (warn_pct between 10 and 100),
  enabled boolean not null default true,
  -- How often each server instance reports its CPU (minutes). Longer = fewer
  -- writes, but usage from instances that shut down before reporting is missed.
  report_minutes int not null default 360,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.cpu_budget (id) values (true) on conflict (id) do nothing;
alter table public.cpu_budget add column if not exists report_minutes int not null default 360;
alter table public.cpu_budget drop constraint if exists cpu_budget_report_minutes_check;
alter table public.cpu_budget add constraint cpu_budget_report_minutes_check check (report_minutes between 5 and 1440);

create table if not exists public.cpu_usage_days (
  day date primary key,
  cpu_ms bigint not null default 0,
  warned_at timestamptz,
  lean_at timestamptz
);

alter table public.cpu_budget enable row level security;
alter table public.cpu_usage_days enable row level security;
drop policy if exists "leads read cpu budget" on public.cpu_budget;
create policy "leads read cpu budget" on public.cpu_budget for select using (public.is_lead());
drop policy if exists "leads read cpu usage" on public.cpu_usage_days;
create policy "leads read cpu usage" on public.cpu_usage_days for select using (public.is_lead());

drop function if exists public.set_cpu_budget(int, int, boolean);
create or replace function public.set_cpu_budget(p_cap_seconds int, p_warn_pct int, p_enabled boolean, p_report_minutes int default 360)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_lead() then raise exception 'Only coaches and team admins can change the budget.'; end if;
  if p_cap_seconds not between 30 and 3600 then raise exception 'Pick a cap between 0.5 and 60 minutes.'; end if;
  if p_warn_pct not between 10 and 100 then raise exception 'Pick a warning level between 10%% and 100%%.'; end if;
  if p_report_minutes not between 5 and 1440 then raise exception 'Pick how often to measure from the list.'; end if;
  update public.cpu_budget set cap_seconds = p_cap_seconds, warn_pct = p_warn_pct, enabled = p_enabled, report_minutes = p_report_minutes,
         updated_by = auth.uid(), updated_at = now() where id;
end $$;
revoke execute on function public.set_cpu_budget(int, int, boolean, int) from public, anon;
grant execute on function public.set_cpu_budget(int, int, boolean, int) to authenticated;

create or replace function public.cpu_today() returns date language sql stable as $$
  select (now() at time zone 'America/Chicago')::date
$$;

-- Is today's total at or over the cap (and the budget switched on)?
create or replace function public.cpu_is_lean()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select b.enabled and u.cpu_ms >= b.cap_seconds * 1000::bigint
                     from public.cpu_budget b, public.cpu_usage_days u
                    where b.id and u.day = public.cpu_today()), false)
$$;
grant execute on function public.cpu_is_lean() to authenticated;

-- Called by the website (service role) with CPU milliseconds used since its last
-- report. Returns today's state; warn is true only the first time today's total
-- passes the warning level (the site then emails Leads once).
create or replace function public.cpu_meter_add(p_ms int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.cpu_budget;
  u public.cpu_usage_days;
  warn boolean := false;
  lean boolean := false;
begin
  select * into b from public.cpu_budget where id;
  insert into public.cpu_usage_days (day, cpu_ms) values (public.cpu_today(), greatest(p_ms, 0))
  on conflict (day) do update set cpu_ms = public.cpu_usage_days.cpu_ms + greatest(p_ms, 0)
  returning * into u;
  if b.enabled then
    lean := u.cpu_ms >= b.cap_seconds * 1000::bigint;
    if u.warned_at is null and u.cpu_ms >= b.cap_seconds * 10::bigint * b.warn_pct then
      update public.cpu_usage_days set warned_at = now() where day = u.day;
      warn := true;
    end if;
    if lean and u.lean_at is null then update public.cpu_usage_days set lean_at = now() where day = u.day; end if;
  end if;
  delete from public.cpu_usage_days where day < public.cpu_today() - 60;
  return jsonb_build_object('total_ms', u.cpu_ms, 'cap_ms', b.cap_seconds * 1000, 'lean', lean, 'warn', warn,
                            'report_minutes', b.report_minutes);
end $$;
revoke execute on function public.cpu_meter_add(int) from public, anon, authenticated;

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
  -- Over today's CPU budget (0035): only the nightly run goes through.
  if due and not nightly and public.cpu_is_lean() then return 'over budget'; end if;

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
