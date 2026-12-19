-- Seasonal themes on the public website (2026-12-19). Run after 0051. Safe to run more than once.
-- Adds a second Lead switch to each season under Admin > Seasonal themes:
-- show the season's decorations on the public website (team9181.org) too,
-- between the same dates. Off until a Lead turns it on.

alter table public.portal_seasons
  add column if not exists public_enabled boolean not null default false;
