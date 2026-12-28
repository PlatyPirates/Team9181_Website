-- 0105: extra leaderboards for Attendance / Hours
-- Seasons (att_seasons) stay as they are: they also drive My hours, People, Metrics and the dashboards.
-- These are leaderboards only: one stretch of dates, or a stretch that repeats every N days, weeks or months.
-- Run after 0104. Safe to run again.

create table if not exists public.att_boards (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  starts_on date not null,
  -- Dates only: the last day. Repeating: the day it stops (empty = keeps going).
  ends_on date,
  -- Empty = doesn't repeat.
  every int check (every between 1 and 365),
  unit text check (unit in ('day','week','month')),
  -- Shown on the Attendance home. Any number of them can be.
  on_home boolean not null default false,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  check ((every is null) = (unit is null)),
  check (every is not null or ends_on is not null)
);
-- An earlier copy of this file allowed only one on the home.
drop index if exists public.att_boards_one_home;

-- Whether the Attendance home shows the current season too.
alter table public.att_settings add column if not exists home_season boolean not null default true;

alter table public.att_boards enable row level security;
drop policy if exists "read boards" on public.att_boards;
create policy "read boards" on public.att_boards for select using (public.is_active_member());
drop policy if exists "edit boards" on public.att_boards;
create policy "edit boards" on public.att_boards for all using (public.att_can('settings')) with check (public.att_can('settings'));

revoke all on public.att_boards from anon;
grant select, insert, update, delete on public.att_boards to authenticated;
grant all on public.att_boards to service_role;
