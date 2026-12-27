-- 0100: the picture on the portal's loading screen (Settings > App settings > Website). Run after 0099.
-- Safe to run more than once. Until it's run, or with nothing uploaded, the loading screen shows the mascot.

create table if not exists public.portal_loading (
  id boolean primary key default true check (id),   -- one row only
  path text check (path is null or path ~ '^[0-9a-f-]{36}\.(gif|webp|png|jpg|svg|avif|mp4|webm)$'),   -- null = the mascot
  size text not null default 'medium' check (size in ('small', 'medium', 'large')),
  sway boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
alter table public.portal_loading enable row level security;
-- The loading screen shows before we know who is signed in, so anyone may read which picture it is.
drop policy if exists "anyone reads the loading screen" on public.portal_loading;
create policy "anyone reads the loading screen" on public.portal_loading for select using (true);
drop policy if exists "leads add the loading screen" on public.portal_loading;
create policy "leads add the loading screen" on public.portal_loading for insert to authenticated with check (public.is_lead());
drop policy if exists "leads change the loading screen" on public.portal_loading;
create policy "leads change the loading screen" on public.portal_loading for update to authenticated using (public.is_lead()) with check (public.is_lead());
grant select on public.portal_loading to anon, authenticated;
grant insert, update on public.portal_loading to authenticated;

-- The picture itself. This bucket is public, unlike the others: anyone with the link can see what's in it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('portal-look', 'portal-look', true, 5242880,
  array['image/gif', 'image/webp', 'image/png', 'image/apng', 'image/jpeg', 'image/svg+xml', 'image/avif', 'video/mp4', 'video/webm'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "portal look leads read" on storage.objects;
create policy "portal look leads read" on storage.objects for select to authenticated using (bucket_id = 'portal-look' and public.is_lead());
drop policy if exists "portal look leads add" on storage.objects;
create policy "portal look leads add" on storage.objects for insert to authenticated with check (bucket_id = 'portal-look' and public.is_lead());
drop policy if exists "portal look leads delete" on storage.objects;
create policy "portal look leads delete" on storage.objects for delete to authenticated using (bucket_id = 'portal-look' and public.is_lead());
