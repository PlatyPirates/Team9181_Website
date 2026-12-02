-- Team stats: the student and mentor counts shown on the public home page
-- ("By the Numbers"). Each count comes live from active profiles unless a Lead
-- sets an override, and a Lead chooses whether each one shows on the website.
-- Edited on Portal > Crew Roster. Run after 0012_finance.sql. Safe to re-run.

create table if not exists public.team_stats (
  key         text primary key check (key in ('students', 'mentors')),
  override    integer check (override is null or override between 0 and 9999),
  show_public boolean not null default false,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null
);

comment on table public.team_stats is
  'Public-site member counts: live from active profiles unless override is set; shown on the home page only when show_public.';

-- Students start public (the home page already showed "Members"); mentors start hidden.
insert into public.team_stats (key, show_public) values
  ('students', true),
  ('mentors',  false)
on conflict (key) do nothing;

alter table public.team_stats enable row level security;

drop policy if exists "members read team stats" on public.team_stats;
create policy "members read team stats"
  on public.team_stats for select
  using (public.is_active_member());

drop policy if exists "leads update team stats" on public.team_stats;
create policy "leads update team stats"
  on public.team_stats for update
  using (public.is_lead()) with check (public.is_lead());

-- Live counts. Students = active students. Mentors = active mentors + Leads
-- (coaches are adults on the crew too). Parents are not counted.
create or replace function public.team_live_counts()
returns table (key text, live integer)
language sql stable security definer set search_path = public as $$
  select 'students'::text, count(*)::int from public.profiles where status = 'active' and role = 'student'
  union all
  select 'mentors'::text,  count(*)::int from public.profiles where status = 'active' and role in ('mentor', 'lead');
$$;

-- What the public site may show: only the stats a Lead marked public, with the
-- override if one is set. Callable without signing in; exposes nothing else.
create or replace function public.public_team_stats()
returns table (key text, value integer)
language sql stable security definer set search_path = public as $$
  select s.key, coalesce(s.override, c.live)
    from public.team_stats s
    join public.team_live_counts() c on c.key = s.key
   where s.show_public;
$$;

revoke all on function public.team_live_counts() from public, anon;
grant execute on function public.team_live_counts() to authenticated;
revoke all on function public.public_team_stats() from public;
grant execute on function public.public_team_stats() to anon, authenticated;
