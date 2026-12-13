-- How long Vercel's network keeps a copy of the public calendar data (2026-12-09).
-- Run after 0033. Safe to run more than once. Leads change it under
-- Team Calendar > Settings > Public calendar refresh. Shorter = new events show
-- sooner on the public page, but the site rebuilds the list more often.
alter table public.calendar_settings
  add column if not exists public_cache_seconds int not null default 300;
alter table public.calendar_settings drop constraint if exists calendar_settings_public_cache_seconds_check;
alter table public.calendar_settings add constraint calendar_settings_public_cache_seconds_check
  check (public_cache_seconds between 30 and 3600);
