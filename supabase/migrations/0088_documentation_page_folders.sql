-- Documentation: each page gets its own folder in Drive, and people with the permission can pick where it goes.
-- Run after 0087. Safe to run twice.

do $$
begin
  -- Only the first time, so a later run doesn't undo what a Lead chose in Permissions.
  if not exists (select 1 from public.doc_perms where key = 'place') then
    insert into public.doc_perms (key, label, description, grp, sort) values ('place', 'Pick Drive folders', 'Choose where a page''s folder goes in Google Drive, on pages they can edit', 'working', 45);
    insert into public.doc_role_defaults (role_key, perm) select r, 'place' from unnest(array['student_leader','team_captain','mentor','mentor_business','lead','lead_finance','team_admin']) r on conflict do nothing;
  end if;
end $$;

-- The folder someone picked for a page. Empty = the portal sorts it.
alter table public.doc_items add column if not exists place_id text;
alter table public.doc_items add column if not exists place_path text;
alter table public.doc_items add column if not exists place_drive text;   -- the Shared drive it is in; empty for My Drive
-- What the page's own folder is inside of. Empty for copies saved before pages had their own folder.
alter table public.doc_copies add column if not exists loc text;

-- May this person use this Drive folder? People who run the folders may use any. Others only ones Documentation shows them.
create or replace function public.doc_place_ok(p_folder text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.doc_can('place') and (public.doc_can('folders') or exists (
    select 1 from public.doc_folders f, public.profiles p
     where p.id = auth.uid() and f.id = (public.doc_place(p_folder)).rule and f.is_on and (public.doc_aud(f.audience, p.role) or p.id = any (f.people))));
$$;

-- Folders to pick from, for people who don't run the folders: the ones Documentation shows them, and what's inside.
create or replace function public.doc_places(p_parent text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.name), '[]') from (
    select f.drive_id as id, f.name from public.doc_folders f where p_parent is null
    union all
    select d.id, d.name from public.doc_dirs d where d.parent = p_parent and not exists (select 1 from public.doc_copies c where c.dir = d.id and c.loc is not null)
  ) x where public.doc_place_ok(x.id);
$$;

-- What the editor shows about a page's folder. on = copies are being saved.
create or replace function public.doc_page_place(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', s.copies_on and s.copies_dir is not null, 'private', s.private_dir is not null,
      'path', case when i.id is not null and public.doc_edits(i.id) then i.place_path end,
      'folder', case when i.id is not null and public.doc_edits(i.id) then (select c.dir from public.doc_copies c where c.item_id = i.id and c.loc is not null) end)
    from public.doc_settings s left join public.doc_items i on i.id = p_id where s.id and public.doc_can('place');
$$;

-- Every page moves into its own folder the next time copies are saved.
update public.doc_items i set copy_todo = true where i.kind = 'page' and i.deleted_at is null and not exists (select 1 from public.doc_copies c where c.item_id = i.id and c.loc is not null);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('doc_place_ok','doc_places','doc_page_place') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role, authenticated', f.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
