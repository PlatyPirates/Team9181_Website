-- Deployment history for the NAS (2026-12-16). Run after 0045. Safe to run more than once.
--
-- Each site image knows which build it is (APP_TAG, e.g. main-<commit>). When it
-- starts, the website reports it here (lib/deployments.ts). A new row is added only
-- when the version changed, so restarts don't count. Rolling back adds a row too.
-- Shown under Admin > Deployments, with the tag to copy for a rollback.

create table if not exists public.site_deployments (
  id bigint generated always as identity primary key,
  env text not null check (env in ('live', 'preview')),
  tag text not null check (length(tag) <= 200),
  title text,                 -- first line of the commit message
  built_at timestamptz,
  live_at timestamptz not null default now()
);
create index if not exists site_deployments_env on public.site_deployments (env, id desc);

alter table public.site_deployments enable row level security;
drop policy if exists "leads read site deployments" on public.site_deployments;
create policy "leads read site deployments" on public.site_deployments for select using (public.is_lead());

create or replace function public.record_site_deployment(p_env text, p_tag text, p_title text, p_built_at timestamptz)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('site_deployments'));
  if (select tag from public.site_deployments where env = p_env order by id desc limit 1) = p_tag then return false; end if;
  insert into public.site_deployments (env, tag, title, built_at) values (p_env, p_tag, left(p_title, 200), p_built_at);
  return true;
end $$;
revoke execute on function public.record_site_deployment(text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_site_deployment(text, text, text, timestamptz) to service_role;
