-- 0121: show or hide the Admiral sponsor level (Grants & Sponsors > Settings > Sponsor levels).
-- Run after 0120. Safe to run more than once. Hidden to start with: Flagship is then $5,000 and up.
-- Saved by anyone with the app's "settings" permission (the "edit settings" policy from 0011).

alter table public.funding_settings add column if not exists show_admiral boolean not null default false;

-- The public Sponsors pages read it without signing in. It shows nothing else from the settings.
create or replace function public.public_show_admiral()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select show_admiral from public.funding_settings limit 1), false);
$$;
revoke all on function public.public_show_admiral() from public;
grant execute on function public.public_show_admiral() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
