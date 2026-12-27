-- 0101: the icons of the website, the kiosk, the pit screen and the TVs (Settings > App settings > Website > App icons).
-- Run after 0100. Safe to run more than once, also over the first version of this file, which had one icon for everything.
-- A Lead's browser draws every size phones and browsers ask for, and they're kept here as PNGs.
-- An app with no row gets its standard icon, from public/.

create table if not exists public.app_icons (
  app text primary key check (app in ('tab', 'site', 'kiosk', 'pit', 'tasks-tv', 'team-tv')),
  version int not null default 1,
  choice text not null,
  background text not null check (background = 'none' or background ~ '^#[0-9a-f]{6}$'),   -- none = see-through, for the browser tab
  files jsonb not null,            -- { "icon-180": base64 PNG, "icon-192": ..., "icon-512": ..., "maskable-512": ... }; the tab has icon-48 and icon-192
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.app_icons enable row level security;   -- no policies: only the functions below reach it

-- The first version of this file kept its icon in site_icon. It becomes the icon phones install.
do $$ begin
  if to_regclass('public.site_icon') is not null then
    insert into public.app_icons (app, version, choice, background, files, updated_by, updated_at)
    select 'site', version, choice, background, files - 'icon-48', updated_by, updated_at from public.site_icon
    on conflict (app) do nothing;
    drop table public.site_icon;
  end if;
end $$;
drop function if exists public.site_icon_now(), public.site_icon_file(text), public.site_icon_save(text, text, jsonb);

-- Phones fetch the icons without signing in, so these two are open to everyone. They only ever show the icons.
create or replace function public.app_icons_now()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(app, jsonb_build_object('version', version, 'choice', choice, 'background', background)), '{}') from public.app_icons;
$$;

create or replace function public.app_icon_file(p_app text, p_name text)
returns text language sql stable security definer set search_path = public as $$
  select files ->> p_name from public.app_icons where app = p_app;
$$;

create or replace function public.app_icon_save(p_app text, p_choice text, p_background text, p_files jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare
  names text[] := case when p_app = 'tab' then array['icon-48','icon-192'] else array['icon-180','icon-192','icon-512','maskable-512'] end;
  n text; v int;
begin
  if not coalesce(public.is_lead(), false) then raise exception 'Only Leads can change the app icons.'; end if;
  foreach n in array names loop
    -- Every PNG starts with these bytes.
    if coalesce(p_files ->> n, '') !~ '^iVBORw0KGgo[A-Za-z0-9+/]+=*$' then raise exception 'That picture couldn''t be read. Try another one.'; end if;
    if length(p_files ->> n) > 1500000 then raise exception 'That picture is too large. Try a simpler one.'; end if;
  end loop;
  insert into public.app_icons (app, choice, background, files, updated_by)
  values (p_app, left(p_choice, 40), lower(p_background), (select jsonb_object_agg(k, p_files -> k) from unnest(names) k), auth.uid())
  on conflict (app) do update set version = app_icons.version + 1, choice = excluded.choice, background = excluded.background,
    files = excluded.files, updated_by = excluded.updated_by, updated_at = now()
  returning version into v;
  return v;
end $$;

revoke execute on function public.app_icons_now(), public.app_icon_file(text, text), public.app_icon_save(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.app_icons_now(), public.app_icon_file(text, text) to anon, authenticated, service_role;
grant execute on function public.app_icon_save(text, text, text, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
