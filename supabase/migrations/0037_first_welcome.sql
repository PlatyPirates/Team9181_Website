-- First visit greeting (2026-12-11). Run after 0036. Safe to re-run.
-- The portal home says "Welcome, Name!" the first time someone opens it after
-- approval, then "Welcome back, Name!" from then on. welcomed_at marks that first visit.

alter table public.profiles add column if not exists welcomed_at timestamptz;

-- Everyone already active has been around before, so they keep "Welcome back".
update public.profiles set welcomed_at = now()
 where status = 'active' and welcomed_at is null;
