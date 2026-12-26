-- Documentation: photos and videos added to a page live in Google Drive. Only the words stay in Supabase.
-- Run after 0086. Safe to run twice. If 0084 or 0086 is ever run again, run this file again after it.

-- ============================================================
-- 1. Which Drive file each photo or video on a page is
-- ============================================================
-- item_id has no foreign key, because pictures are added before a new page is saved for the first time.
create table if not exists public.doc_files (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null,
  drive_id text not null unique,
  name text not null,
  mime text not null,
  size bigint,
  root text not null,       -- the "Portal copies" folder it is under, or 'root' for My Drive
  dir text not null,        -- the folder it is in now
  old_path text unique,     -- where it was in Supabase, for pictures that were moved
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists doc_files_item on public.doc_files (item_id);
alter table public.doc_files enable row level security;

-- May this person add files to this page? A page that isn't saved yet has no row.
create or replace function public.doc_page_writes(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.doc_can('write') and (not exists (select 1 from public.doc_items where id = p_id) or public.doc_edits(p_id));
$$;

-- The Drive file behind a picture on a page (p_file) or one picked from Media (p_media), for people who may see it.
create or replace function public.doc_drive_of(p_file uuid default null, p_media uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('drive', f.drive_id, 'mime', f.mime, 'item', f.item_id) from public.doc_files f
   where f.id = p_file and (public.doc_sees(f.item_id) or (f.created_by = auth.uid() and public.doc_can('write') and not exists (select 1 from public.doc_items where id = f.item_id)))
  union all
  select jsonb_build_object('drive', i.drive_id, 'mime', i.mime, 'item', i.id) from public.doc_items i
   where p_file is null and i.id = p_media and i.kind = 'media' and public.doc_sees(i.id)
  limit 1;
$$;

-- Files whose page became private (or open to everyone), so they are in the wrong place.
create or replace function public.doc_files_misplaced(p_open text, p_some text)
returns table (id uuid, drive_id text, dir text, root text) language sql stable security definer set search_path = public as $$
  select f.id, f.drive_id, f.dir, w.root from public.doc_files f join public.doc_items i on i.id = f.item_id,
    lateral (select case when coalesce(i.audience, 'everyone') = 'everyone' then p_open else p_some end as root) w
   where f.root <> w.root and i.deleted_at is null order by (coalesce(i.audience, 'everyone') = 'everyone'), f.created_at limit 20;
$$;

-- One page may now have several files shared with the same person.
alter table public.doc_shares drop constraint if exists doc_shares_pkey;
alter table public.doc_shares add primary key (item_id, user_id, drive_id);

-- ============================================================
-- 2. Moving what is already in Supabase
-- ============================================================
-- A page saved from an old tab or draft can still point at a picture's old place, so every save is checked.
create or replace function public.doc_body_fix()
returns trigger language plpgsql security definer set search_path = public as $$
declare f record; t text := new.body::text;
begin
  if strpos(t, '"path": "pages/') = 0 then return new; end if;
  for f in select id, old_path from public.doc_files where item_id = new.item_id and old_path is not null loop
    t := replace(t, '"path": ' || to_jsonb(f.old_path)::text, '"path": null, "file": "' || f.id || '"');
  end loop;
  new.body := t::jsonb;
  return new;
end $$;
drop trigger if exists doc_body_fix on public.doc_versions;
create trigger doc_body_fix before insert or update of body on public.doc_versions for each row execute function public.doc_body_fix();

create or replace function public.doc_file_swap(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.doc_versions v set body = v.body from public.doc_files f where f.id = p_id and v.item_id = f.item_id and strpos(v.body::text, f.old_path) > 0;
  update public.doc_items i set copy_todo = true from public.doc_files f where f.id = p_id and i.id = f.item_id and i.kind = 'page';
$$;

-- What Documentation still has in Supabase's file storage.
create or replace function public.doc_old_files(p_limit int)
returns setof text language sql stable security definer set search_path = public as $$
  select o.name from storage.objects o where o.bucket_id = 'documentation'
     and (o.name like 'thumbs/%' or (o.name like 'pages/%' and exists (select 1 from public.doc_items i where i.id = public.funding_path_id(o.name, 'pages'))))
   order by o.name limit p_limit;
$$;

-- ============================================================
-- 3. Small pictures in Media come straight from Drive
-- ============================================================
create or replace function public.doc_item_thumb()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'media' then
    new.thumb := '/api/documentation/media/' || new.id || '?s=400&v=' || left(coalesce(new.md5, 'x'), 8);
    new.thumb_state := 'done';
    -- A page's own picture follows the page, so it never shows in Media by itself.
    if exists (select 1 from public.doc_files f where f.drive_id = new.drive_id) then new.hidden := true; end if;
  end if;
  return new;
end $$;
drop trigger if exists doc_item_thumb on public.doc_items;
create trigger doc_item_thumb before insert or update of kind, md5, thumb_state on public.doc_items for each row execute function public.doc_item_thumb();
update public.doc_items set thumb_state = 'done' where kind = 'media' and thumb is distinct from '/api/documentation/media/' || id || '?s=400&v=' || left(coalesce(md5, 'x'), 8);

-- Notebook copies move to their own folder the next time copies are saved.
update public.doc_items set copy_todo = true where kind = 'page' and type = 'notebook' and deleted_at is null;

-- ============================================================
-- 4. Who may call what
-- ============================================================
do $$
declare f record;
  member_fns text[] := array['doc_page_writes','doc_drive_of'];
  server_fns text[] := array['doc_files_misplaced','doc_body_fix','doc_file_swap','doc_old_files','doc_item_thumb'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any (member_fns || server_fns) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (member_fns) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
