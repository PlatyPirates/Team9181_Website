-- Training and Grants & Sponsors: uploaded files live in Google Drive, and Training shows up in Documentation's search.
-- Run after 0088. Safe to run twice. If 0084 or 0086 is ever run again, run 0087, 0088 and this file again after it.

-- ============================================================
-- 1. Which Drive file each upload is
-- ============================================================
-- The apps keep the path they always had ("modules/…", "items/…"). A path listed here is in Drive; any other is still
-- in Supabase. Who may open a file is still decided by file_can(), the same rule as before.
create table if not exists public.app_files (
  id uuid primary key default gen_random_uuid(),
  bucket text not null check (bucket in ('training','funding')),
  path text not null,
  grp text not null,            -- files that share a folder
  drive_id text not null unique,
  name text not null,
  mime text not null,
  size bigint,
  root text not null,           -- the folder from Documentation's settings it is under, or 'root' for the team account's My Drive
  dir text not null,            -- the folder it is in now
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (bucket, path)
);
create index if not exists app_files_grp on public.app_files (grp);
alter table public.app_files enable row level security;

-- Where a file belongs. who: 'open' = the whole team's folder, 'some' = the private folder, 'team' = only the team's own
-- Google account. Null when what it was added to is gone.
create or replace function public.app_file_place(p_bucket text, p_path text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case
    when p_bucket = 'training' and p_path like 'modules/%' then
      (select jsonb_build_object('who', 'open', 'grp', 'training/' || m.id, 'dirs', jsonb_build_array('Training', m.title)) from public.trn_modules m where m.id = public.funding_path_id(p_path, 'modules'))
    when p_bucket = 'training' and p_path like 'evidence/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'training/evidence', 'dirs', jsonb_build_array('Training', 'Hands-on task photos')) from public.trn_modules m where m.id = public.funding_path_id(p_path, 'evidence'))
    when p_bucket = 'funding' and p_path like 'items/%' then
      -- The private folder is open to more people than a confidential record is.
      (select jsonb_build_object('who', case when i.confidential then 'team' else 'some' end, 'grp', 'funding/' || i.id, 'dirs', jsonb_build_array('Grants & Sponsors', i.season, f.name || ' - ' || i.title))
         from public.funding_items i join public.funders f on f.id = i.funder_id where i.id = public.funding_path_id(p_path, 'items'))
    when p_bucket = 'funding' and p_path like 'funders/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'funding/logos', 'dirs', jsonb_build_array('Grants & Sponsors', 'Logos')) from public.funders f where f.id = public.funding_path_id(p_path, 'funders'))
  end;
$$;

-- May this person add this file? Null when they may, or what's wrong.
create or replace function public.app_file_check(p_bucket text, p_path text, p_mime text, p_size bigint)
returns text language sql stable security definer set search_path = public as $$
  select case
    when p_bucket not in ('training','funding') or p_path ~ '\.\.' or length(p_path) > 400 or not public.file_can(p_bucket, p_path, 'insert') then 'You can''t add files here.'
    when p_size <= 0 then 'That file is empty.'
    when p_size > r.max_bytes then 'That file is too big. The limit is ' || r.max_bytes / 1048576 || ' MB.'
    when cardinality(r.mime_types) > 0 and not p_mime = any (r.mime_types) then 'That kind of file can''t be added here.'
  end from (select 1) one left join public.file_rules r on r.bucket = p_bucket;
$$;

-- The ones of these that are in Drive and this person may open.
create or replace function public.app_file_ids(p_bucket text, p_paths text[])
returns table (path text, id uuid) language sql stable security definer set search_path = public as $$
  select f.path, f.id from public.app_files f where f.bucket = p_bucket and f.path = any (p_paths) and (auth.role() = 'service_role' or public.file_can(f.bucket, f.path, 'select'));
$$;

create or replace function public.app_file_get(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('drive', f.drive_id, 'mime', f.mime, 'name', f.name) from public.app_files f where f.id = p_id and public.file_can(f.bucket, f.path, 'select');
$$;

-- Files in the wrong place: a new pick in Documentation's settings, or a record that became confidential.
create or replace function public.app_files_misplaced(p_open text, p_some text)
returns table (id uuid, bucket text, path text, drive_id text, dir text) language sql stable security definer set search_path = public as $$
  select f.id, f.bucket, f.path, f.drive_id, f.dir from public.app_files f, lateral (select public.app_file_place(f.bucket, f.path)->>'who' as who) w
   where w.who is not null and f.root <> case w.who when 'open' then p_open when 'some' then p_some else 'root' end
   order by (w.who = 'open'), f.created_at limit 20;
$$;

-- What these apps still have in Supabase. A file waits two hours first, so a page that is showing it keeps working.
create or replace function public.app_old_files(p_skip text[], p_limit int)
returns table (bucket text, path text) language sql stable security definer set search_path = public as $$
  select o.bucket_id, o.name from storage.objects o
   where o.bucket_id in ('training','funding') and o.created_at < now() - interval '2 hours' and not (o.bucket_id || '/' || o.name) = any (p_skip)
     and public.app_file_place(o.bucket_id, o.name) is not null
   order by o.created_at limit p_limit;
$$;

-- ============================================================
-- 2. A copy in Drive of what's written on a grant or sponsorship
-- ============================================================
create table if not exists public.funding_copies (
  item_id uuid primary key references public.funding_items(id) on delete cascade,
  todo boolean not null default true,
  file_id text unique,
  root text,
  dir text,
  saved_at timestamptz
);
alter table public.funding_copies enable row level security;

create or replace function public.funding_copy_mark()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'funding_items' then
    update public.funding_copies set todo = true where item_id = new.id;
  elsif tg_op = 'DELETE' then
    update public.funding_copies set todo = true where item_id = old.item_id;
  else
    insert into public.funding_copies (item_id) values (new.item_id) on conflict (item_id) do update set todo = true;
  end if;
  return null;
end $$;
drop trigger if exists funding_copy_mark on public.funding_responses;
create trigger funding_copy_mark after insert or update or delete on public.funding_responses for each row execute function public.funding_copy_mark();
drop trigger if exists funding_copy_mark on public.funding_submissions;
create trigger funding_copy_mark after insert or update or delete on public.funding_submissions for each row execute function public.funding_copy_mark();
drop trigger if exists funding_copy_mark on public.funding_retros;
create trigger funding_copy_mark after insert or update or delete on public.funding_retros for each row execute function public.funding_copy_mark();
drop trigger if exists funding_copy_mark on public.funding_items;
create trigger funding_copy_mark after update of title, season, status, confidential on public.funding_items for each row execute function public.funding_copy_mark();

insert into public.funding_copies (item_id)
select item_id from public.funding_responses union select item_id from public.funding_submissions union select item_id from public.funding_retros
on conflict do nothing;

-- ============================================================
-- 3. Training in Documentation's search
-- ============================================================
alter table public.doc_items drop constraint if exists doc_items_kind_check;
alter table public.doc_items add constraint doc_items_kind_check check (kind in ('drive','page','link','media','training'));
alter table public.doc_items add column if not exists trn_module uuid references public.trn_modules(id) on delete cascade;
alter table public.doc_items add column if not exists trn_path text;   -- null = the lesson itself, else one of its files
create unique index if not exists doc_items_trn on public.doc_items (trn_module, coalesce(trn_path, '')) where trn_module is not null;

-- The words of a lesson, in reading order. Quizzes and checks are left out, so a search can't
-- show their questions, and so are the names of picture files.
create or replace function public.doc_training_words(c jsonb)
returns text language sql immutable set search_path = public as $$
  select left(string_agg(w.t, ' ' order by s.i, b.j, e.k), 50000)
    from jsonb_array_elements(case when jsonb_typeof(c->'sections') = 'array' then c->'sections' else '[]' end) with ordinality s(v, i),
      lateral (select jsonb_build_object('title', s.v->'title') as v, 0::bigint as j
               union all select x.v, x.j from jsonb_array_elements(case when jsonb_typeof(s.v->'blocks') = 'array' then s.v->'blocks' else '[]' end) with ordinality x(v, j)
                where coalesce(x.v->>'type', '') not in ('quiz','check','embed')) b,
      lateral jsonb_path_query(b.v, 'strict $.**') with ordinality e(v, k),
      lateral (select nullif(concat_ws(' ', e.v->>'title', e.v->>'text', e.v->>'caption', e.v->>'alt', e.v->>'name', e.v->>'note', e.v->>'code'), '') as t where jsonb_typeof(e.v) = 'object' and coalesce(e.v->>'kind', '') <> 'upload') w
   where w.t is not null;
$$;

-- Puts one lesson and its files in the index, or takes them out when it isn't published.
create or replace function public.doc_training_sync(p_mod uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.trn_modules; c jsonb; who text; x uuid; r record; ids uuid[] := '{}'; keep text[] := '{}';
begin
  select * into m from public.trn_modules where id = p_mod;
  if not found then return; end if;
  if m.status = 'published' then select content into c from public.trn_module_versions where id = m.published_version_id; end if;
  if c is null then
    update public.doc_items set gone_at = coalesce(gone_at, now()) where trn_module = p_mod;
    return;
  end if;
  who := left(public.doc_name(m.published_by), 100);
  insert into public.doc_items as d (kind, title, summary, tags, trn_module, changed_at, changed_by)
  values ('training', left(coalesce(nullif(trim(m.title), ''), 'Untitled'), 300), left(m.summary, 500), m.tags, p_mod, coalesce(m.published_at, now()), who)
  on conflict (trn_module, coalesce(trn_path, '')) where trn_module is not null do update set
    title = case when d.titled then d.title else excluded.title end, summary = excluded.summary, changed_at = excluded.changed_at, changed_by = excluded.changed_by, gone_at = null
  returning d.id into x;
  ids := ids || x;
  insert into public.doc_text (item_id, body) values (x, coalesce(public.doc_training_words(c), '')) on conflict (item_id) do update set body = excluded.body;
  for r in select distinct on (f->>'path') f->>'path' as path, left(coalesce(nullif(trim(f->>'name'), ''), 'File'), 300) as name, case when jsonb_typeof(f->'size') = 'number' then (f->>'size')::numeric::bigint end as size
             from jsonb_path_query(c, 'strict $.** ? (@.type == "file")') f where f->>'path' like 'modules/%' loop
    insert into public.doc_items as d (kind, title, summary, name, size, trn_module, trn_path, text_state, changed_at, changed_by)
    values ('training', coalesce(nullif(regexp_replace(r.name, '\.[A-Za-z0-9]{1,5}$', ''), ''), 'File'), left('A file in the lesson ' || m.title, 500), r.name, r.size, p_mod, r.path,
      case when public.doc_readable('', r.name, r.size) then 'todo' else 'none' end, coalesce(m.published_at, now()), who)
    on conflict (trn_module, coalesce(trn_path, '')) where trn_module is not null do update set
      title = case when d.titled then d.title else excluded.title end, name = excluded.name, gone_at = null,
      summary = case when d.summary is null or d.summary like 'A file in the lesson %' then excluded.summary else d.summary end
    returning d.id into x;
    ids := ids || x; keep := keep || r.path;
  end loop;
  update public.doc_items set gone_at = coalesce(gone_at, now()) where trn_module = p_mod and trn_path is not null and not trn_path = any (keep);
  perform public.doc_reindex(ids);
end $$;

create or replace function public.doc_training_watch()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.doc_training_sync(new.id);
  return null;
exception when others then
  -- A lesson can still be published when the search can't be updated.
  raise warning 'Documentation could not index lesson %: %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists doc_training_watch on public.trn_modules;
create trigger doc_training_watch after insert or update of title, summary, status, published_version_id on public.trn_modules for each row execute function public.doc_training_watch();

select public.doc_training_sync(id) from public.trn_modules where status = 'published';

-- Lesson files whose words are still to be read. One that is still in Supabase waits until it's in Drive.
create or replace function public.doc_training_unread(p_limit int)
returns table (id uuid, drive_id text, mime text, name text, text_tries int) language sql stable security definer set search_path = public as $$
  select i.id, f.drive_id, f.mime, i.name, i.text_tries from public.doc_items i join public.app_files f on f.bucket = 'training' and f.path = i.trn_path
   where i.kind = 'training' and i.text_state = 'todo' and i.gone_at is null order by i.text_tries limit p_limit;
$$;

-- As in 0086, plus where a lesson or its file opens.
create or replace function public.doc_row(i public.doc_items)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', i.id, 'code', i.code, 'kind', i.kind, 'mime', i.mime, 'title', i.title, 'name', i.name, 'summary', i.summary, 'type', i.type, 'season', i.season,
    'subteam', i.subteam, 'url', i.url, 'drive', i.drive_id, 'topics', coalesce((select jsonb_agg(t.topic_id) from public.doc_item_topics t where t.item_id = i.id), '[]'),
    'owner', public.doc_name(i.owner_id), 'changed', i.changed_at, 'by', i.changed_by, 'checked', i.checked_at, 'check_by', i.check_by, 'replaced', i.replaced_by is not null,
    'pinned', i.pinned, 'day', i.day, 'star', exists (select 1 from public.doc_stars s where s.item_id = i.id and s.user_id = auth.uid()))
    || case when i.kind = 'training' then jsonb_build_object('lesson', (select jsonb_build_object('slug', m.slug, 'title', m.title, 'path', i.trn_path,
      'file', (select f.id from public.app_files f where f.bucket = 'training' and f.path = i.trn_path)) from public.trn_modules m where m.id = i.trn_module)) else '{}' end;
$$;

-- ============================================================
-- 4. Who may call what
-- ============================================================
do $$
declare f record;
  member_fns text[] := array['app_file_check','app_file_ids','app_file_get'];
  server_fns text[] := array['app_file_place','app_files_misplaced','app_old_files','funding_copy_mark','doc_training_words','doc_training_sync','doc_training_watch','doc_training_unread','doc_row'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any (member_fns || server_fns) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (member_fns) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
