-- Team inbox alerts: which alert emails go to the team address (RECRUITING_ALERT_EMAIL /
-- SIGNUP_ALERT_EMAIL). One shared row that any Lead can change from Profile → Alerts.
-- Each Lead's own email/phone alerts stay in notification_prefs.

create table if not exists public.team_alert_settings (
  id boolean primary key default true check (id),
  email_kinds text[] not null default array['student','mentor','sponsor','signups','lockouts'],
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

insert into public.team_alert_settings (id) values (true) on conflict (id) do nothing;

alter table public.team_alert_settings enable row level security;

drop policy if exists "leads read team alerts" on public.team_alert_settings;
create policy "leads read team alerts"
  on public.team_alert_settings for select using (public.is_lead());

drop policy if exists "leads update team alerts" on public.team_alert_settings;
create policy "leads update team alerts"
  on public.team_alert_settings for update using (public.is_lead()) with check (public.is_lead());
