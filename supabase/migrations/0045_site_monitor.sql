-- Uptime monitor (2026-12-16). Run after 0043 (0044 isn't needed). Safe to run more than once.
--
-- Supabase calls the website's /api/health every 2 minutes, so the check keeps
-- working when the NAS or the home internet is down. Two misses in a row open an
-- outage and email every active Lead; the first good answer closes it and emails
-- again. The emails go straight from here to Resend, not through the website.
-- History: Admin > Uptime & outages.
--
-- Needs pg_cron and pg_net (already on for 0033), and the Resend key in Vault, once:
--   select vault.create_secret('YOUR_RESEND_API_KEY', 'resend_api_key');

create table if not exists public.site_monitor (
  id boolean primary key default true check (id),
  url text not null default 'https://www.team9181.org/api/health',
  from_email text not null default 'Platy Pirates <join@team9181.org>',
  enabled boolean not null default true,
  alerts boolean not null default true,
  request_id bigint,          -- the check we're waiting on
  requested_at timestamptz,
  last_check_at timestamptz,
  last_ok boolean,
  fails int not null default 0,
  first_fail_at timestamptz,
  email_request_id bigint,    -- the last alert email, until Resend answers
  email_at timestamptz,
  email_status text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.site_monitor (id) values (true) on conflict (id) do nothing;

create table if not exists public.site_incidents (
  id bigint generated always as identity primary key,
  started_at timestamptz not null,
  ended_at timestamptz,
  reason text not null
);
create unique index if not exists site_incidents_one_open on public.site_incidents ((true)) where ended_at is null;
create index if not exists site_incidents_started on public.site_incidents (started_at desc);

create table if not exists public.site_check_days (
  day date primary key,       -- Central time
  checks int not null default 0,
  fails int not null default 0
);

alter table public.site_monitor enable row level security;
alter table public.site_incidents enable row level security;
alter table public.site_check_days enable row level security;
drop policy if exists "leads read site monitor" on public.site_monitor;
create policy "leads read site monitor" on public.site_monitor for select using (public.is_lead());
drop policy if exists "leads read site incidents" on public.site_incidents;
create policy "leads read site incidents" on public.site_incidents for select using (public.is_lead());
drop policy if exists "leads read site check days" on public.site_check_days;
create policy "leads read site check days" on public.site_check_days for select using (public.is_lead());

-- Plain-language cause, from what came back.
create or replace function public.site_fail_reason(p_status int, p_timed_out boolean, p_error text)
returns text language sql immutable as $$
  select case
    when p_status = 530 then 'Cloudflare can''t reach the NAS. The NAS, its internet or the cloudflared container is down.'
    when p_status in (502, 503, 504) then 'The connection works, but the website isn''t answering. Check the app container.'
    when p_status >= 520 then 'Cloudflare couldn''t get a proper answer from the website (error ' || p_status || ').'
    when p_status >= 500 then 'The website is running but gave an error (' || p_status || ').'
    when p_status is not null then 'The health page gave an unexpected answer (' || p_status || ').'
    when p_timed_out then 'The website took more than 15 seconds to answer.'
    else 'No answer: ' || left(coalesce(p_error, 'unknown error'), 200) end
$$;

-- Sends through Resend and notes the result on site_monitor. Never raises, so a
-- mail problem can't stop the checks.
create or replace function public.site_monitor_email(p_to text[], p_subject text, p_html text)
returns void language plpgsql security definer set search_path = public as $$
declare
  key text;
  rid bigint;
begin
  select decrypted_secret into key from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  if key is null or coalesce(array_length(p_to, 1), 0) = 0 then
    update public.site_monitor set email_request_id = null, email_at = now(),
      email_status = case when key is null then 'Not sent: no resend_api_key in Supabase Vault' else 'Not sent: no Lead has an email address' end
     where id;
    return;
  end if;
  rid := net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || key, 'Content-Type', 'application/json'),
    body := jsonb_build_object('from', (select from_email from public.site_monitor where id), 'to', to_jsonb(p_to),
                               'subject', p_subject, 'html', p_html),
    timeout_milliseconds := 20000);
  update public.site_monitor set email_request_id = rid, email_at = now(), email_status = 'Sending' where id;
exception when others then
  update public.site_monitor set email_request_id = null, email_at = now(), email_status = 'Not sent: ' || left(sqlerrm, 200) where id;
end $$;
revoke execute on function public.site_monitor_email(text[], text, text) from public, anon, authenticated;

create or replace function public.site_monitor_alert(p_subject text, p_html text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (select alerts from public.site_monitor where id) then return; end if;
  perform public.site_monitor_email(
    array(select email from public.profiles where role = 'lead' and status = 'active' and coalesce(email, '') <> ''),
    p_subject, p_html);
end $$;
revoke execute on function public.site_monitor_alert(text, text) from public, anon, authenticated;

-- Called by pg_cron every 2 minutes: reads the last check's answer, then starts the next.
create or replace function public.site_monitor_tick()
returns text language plpgsql security definer set search_path = public as $$
declare
  m public.site_monitor;
  r record;
  inc public.site_incidents;
  good boolean;
  why text;
  mins int;
  result text := 'waiting';
begin
  select * into m from public.site_monitor where id for update;
  if not found then return 'no monitor row'; end if;

  if m.email_request_id is not null then
    select status_code, timed_out, error_msg into r from net._http_response where id = m.email_request_id;
    if found then
      update public.site_monitor set email_request_id = null,
        email_status = case when r.status_code between 200 and 299 then 'Sent'
                            else 'Failed: Resend said ' || coalesce(r.status_code::text, r.error_msg, 'nothing') end
       where id;
    elsif m.email_at < now() - interval '10 minutes' then
      update public.site_monitor set email_request_id = null, email_status = 'Unknown: no answer from Resend' where id;
    end if;
  end if;

  if not m.enabled then return 'paused'; end if;

  if m.request_id is not null then
    select status_code, timed_out, error_msg, content into r from net._http_response where id = m.request_id;
    -- No row at all means Supabase didn't finish the request, which says nothing about the site.
    if not found then
      result := 'unknown';
    else
      good := coalesce(r.status_code = 200 and r.content like '%"ok":true%', false);
      result := case when good then 'up' else 'miss' end;
      insert into public.site_check_days as d (day, checks, fails)
        values ((m.requested_at at time zone 'America/Chicago')::date, 1, case when good then 0 else 1 end)
        on conflict (day) do update set checks = d.checks + 1, fails = d.fails + excluded.fails;

      select * into inc from public.site_incidents where ended_at is null;
      if good then
        m.fails := 0;
        m.first_fail_at := null;
        if inc.id is not null then
          update public.site_incidents set ended_at = m.requested_at where id = inc.id;
          mins := greatest(1, round(extract(epoch from (m.requested_at - inc.started_at)) / 60))::int;
          perform public.site_monitor_alert('Website is back up (down about ' || mins || ' min)',
            '<p>The team website is <b>back up</b>. It was down for about <b>' || mins || ' minutes</b>.</p><p>Outage history: Admin, then Uptime &amp; outages.</p>');
          result := 'recovered';
        end if;
      else
        m.fails := m.fails + 1;
        if m.fails = 1 then m.first_fail_at := m.requested_at; end if;
        if m.fails >= 2 and inc.id is null then
          why := public.site_fail_reason(r.status_code, r.timed_out, r.error_msg);
          insert into public.site_incidents (started_at, reason) values (m.first_fail_at, why);
          perform public.site_monitor_alert('Website is DOWN',
            '<p>The team website has been <b>down</b> since ' || to_char(m.first_fail_at at time zone 'America/Chicago', 'FMHH12:MI AM')
            || ' Central.</p><p>' || replace(replace(replace(why, '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
            || '</p><p>You''ll get another email when it''s back.</p>');
          result := 'down';
        end if;
      end if;
      update public.site_monitor set last_check_at = m.requested_at, last_ok = good, fails = m.fails, first_fail_at = m.first_fail_at where id;
    end if;
  end if;

  update public.site_monitor
     set request_id = net.http_get(url := m.url, timeout_milliseconds := 15000), requested_at = now()
   where id;
  return result;
end $$;
revoke execute on function public.site_monitor_tick() from public, anon, authenticated;

create or replace function public.set_site_monitor(p_enabled boolean, p_alerts boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.is_lead(), false) then raise exception 'Only coaches and team admins can change the uptime monitor.'; end if;
  update public.site_monitor set enabled = p_enabled, alerts = p_alerts, updated_by = auth.uid(), updated_at = now() where id;
  if not p_enabled then
    update public.site_monitor set request_id = null, fails = 0, first_fail_at = null where id;
    update public.site_incidents set ended_at = now() where ended_at is null;
  end if;
end $$;
revoke execute on function public.set_site_monitor(boolean, boolean) from public, anon;
grant execute on function public.set_site_monitor(boolean, boolean) to authenticated;

-- Sends a test to the Lead who asks, at most once a minute.
create or replace function public.test_site_monitor_email()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.is_lead(), false) then raise exception 'Only coaches and team admins can send a test.'; end if;
  if exists (select 1 from public.site_monitor where id and email_at > now() - interval '1 minute') then
    raise exception 'Wait a minute before sending another test.';
  end if;
  perform public.site_monitor_email(
    array(select email from public.profiles where id = auth.uid() and coalesce(email, '') <> ''),
    'Test: website outage alerts work',
    '<p>This is a test. You''ll get an email like this if the team website goes down, and another when it''s back.</p>');
end $$;
revoke execute on function public.test_site_monitor_email() from public, anon;
grant execute on function public.test_site_monitor_email() to authenticated;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is off: turn it on (Database > Extensions), then run this file again.';
    return;
  end if;
  perform cron.schedule('site-monitor', '*/2 * * * *', 'select public.site_monitor_tick()');
  -- pg_cron logs every run and never clears the log; keep a week.
  perform cron.schedule('cron-log-cleanup', '30 9 * * *', $c$delete from cron.job_run_details where end_time < now() - interval '7 days'$c$);
end $$;

-- Check it (after about 5 minutes):
--   select last_check_at, last_ok, email_status from public.site_monitor;
