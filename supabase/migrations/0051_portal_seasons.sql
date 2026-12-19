-- Seasonal portal themes (2026-12-19). Run after 0050. Safe to run more than once.
-- The seasons themselves (name, default dates, colors, icon) live in code:
-- lib/portal-seasons.ts. This table only holds what Leads change under
-- Admin > Seasonal themes: whether members may use a season, and its dates.
-- A season with no row here counts as on, with the dates from code.

create table if not exists public.portal_seasons (
  key text primary key,
  enabled boolean not null default true,
  -- "MM-DD", inclusive. Null = use the date from code. Start after end wraps the new year.
  start_md text check (start_md is null or start_md ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  end_md text check (end_md is null or end_md ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.portal_seasons enable row level security;

-- The portal layout reads this (cached) for every member.
drop policy if exists "anyone reads portal seasons" on public.portal_seasons;
create policy "anyone reads portal seasons"
  on public.portal_seasons for select using (true);

drop policy if exists "leads insert portal seasons" on public.portal_seasons;
create policy "leads insert portal seasons"
  on public.portal_seasons for insert with check (public.is_lead());

drop policy if exists "leads update portal seasons" on public.portal_seasons;
create policy "leads update portal seasons"
  on public.portal_seasons for update using (public.is_lead()) with check (public.is_lead());

grant select on public.portal_seasons to anon, authenticated;
grant insert, update on public.portal_seasons to authenticated;
