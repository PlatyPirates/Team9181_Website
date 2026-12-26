-- Scouting: the icon a phone or tablet shows when /scout is added to its Home Screen.
-- Run after 0075. Safe to run twice. If 0075 is ever run again, run this again after it (0075 resets who can call sct_* functions).
--
-- A Lead picks the picture on Scouting > Tablets. Their browser draws the sizes Android and iPad ask for, and they're
-- kept here as PNGs. With no row, the icons in public/scout-*.png are used.

create table if not exists public.sct_icon (
  id int primary key default 1 check (id = 1),
  version int not null default 1,
  choice text not null,
  background text not null check (background ~ '^#[0-9a-f]{6}$'),
  files jsonb not null,            -- { "icon-180": base64 PNG, "icon-192": ..., "icon-512": ..., "maskable-512": ... }
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.sct_icon enable row level security;

-- Phones fetch the icon without signing in, so these two are open to everyone. They only ever show the icon.
create or replace function public.sct_icon_now()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('version', version, 'choice', choice, 'background', background) from public.sct_icon where id = 1;
$$;

create or replace function public.sct_icon_file(p_name text)
returns text language sql stable security definer set search_path = public as $$
  select files ->> p_name from public.sct_icon where id = 1;
$$;

create or replace function public.sct_icon_save(p_choice text, p_background text, p_files jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n text; v int;
begin
  perform public.sct_need('tablets');
  foreach n in array array['icon-180','icon-192','icon-512','maskable-512'] loop
    -- Every PNG starts with these bytes.
    if coalesce(p_files ->> n, '') !~ '^iVBORw0KGgo[A-Za-z0-9+/]+=*$' then raise exception 'That picture couldn''t be read. Try another one.'; end if;
    if length(p_files ->> n) > 1500000 then raise exception 'That picture is too large. Try a simpler one.'; end if;
  end loop;
  insert into public.sct_icon (id, choice, background, files, updated_by)
  values (1, left(p_choice, 40), lower(p_background), (select jsonb_object_agg(k, p_files -> k) from unnest(array['icon-180','icon-192','icon-512','maskable-512']) k), auth.uid())
  on conflict (id) do update set version = sct_icon.version + 1, choice = excluded.choice, background = excluded.background,
    files = excluded.files, updated_by = excluded.updated_by, updated_at = now()
  returning version into v;
  return v;
end $$;

revoke execute on function public.sct_icon_now(), public.sct_icon_file(text), public.sct_icon_save(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.sct_icon_now(), public.sct_icon_file(text) to anon, authenticated, service_role;
grant execute on function public.sct_icon_save(text, text, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
