-- The public season pages (/seasons) and the Captain's Log. See DOCUMENTATION-SETUP.md, part 5g.
-- Run after 0090. Safe to run more than once. If 0084 or 0086 is ever run again, run this file again after it.
--
-- Nothing is public until two people-made choices agree: the season is published here, and the item (a log entry, photo,
-- video or doc) is approved with "Show on website". What visitors get is what was approved: a page's words are kept in
-- site_docs, and a photo, video or file is copied in Google Drive (site_copies). Later edits wait for the next approval.
-- Visitors reach only the three functions granted to anon at the end.

do $$
begin
  if to_regclass('public.app_files') is null then raise exception 'Run the migrations up to 0090 first.'; end if;
end $$;

drop function if exists public.site_wanted() cascade;

-- ============================================================
-- 1. Tables
-- ============================================================
alter table public.doc_items drop constraint if exists doc_items_type_check;
alter table public.doc_items add constraint doc_items_type_check check (type in ('howto','reference','notebook','decision','notes','form','log'));

create table if not exists public.site_seasons (
  year int primary key check (year between 1992 and 2100),
  draft jsonb not null default '{}',
  live jsonb,                              -- what visitors see; null = not published
  live_refs uuid[] not null default '{}',  -- the photos the published page points at
  live_at timestamptz,
  live_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
alter table public.site_seasons enable row level security;

-- What a page, photo or file said when it was approved.
create table if not exists public.site_docs (
  item_id uuid primary key references public.doc_items(id) on delete cascade,
  version text not null,
  title text not null,
  summary text,
  day date,
  subteam text,
  url text,
  body jsonb,
  refs uuid[] not null default '{}',       -- photos and videos in the body
  at timestamptz not null default now()
);
create index if not exists site_docs_refs on public.site_docs using gin (refs);
alter table public.site_docs enable row level security;

-- The website's own copies in Google Drive. key is 'i:<item>' for media and Drive files, or 'f:<file>' for a video on a page.
create table if not exists public.site_copies (
  key text primary key,
  version text not null,
  drive_id text,
  mime text,
  name text,
  shared boolean not null default false,   -- anyone with the link can watch it (videos only)
  tries int not null default 0,
  error text,
  at timestamptz not null default now()
);
alter table public.site_copies enable row level security;

-- ============================================================
-- 2. What counts as public
-- ============================================================
create or replace function public.site_year(i public.doc_items)
returns int language sql stable as $$ select case when i.type in ('log', 'notebook') then public.doc_nb_season(i) else nullif(i.season, 0) end $$;

create or replace function public.site_open(i public.doc_items)
returns boolean language sql stable security definer set search_path = public as $$
  select i.deleted_at is null and i.gone_at is null and coalesce(i.audience, 'everyone') = 'everyone'
     and not exists (select 1 from public.doc_folders f where f.id = i.folder_id and (not f.is_on or f.no_website or f.audience <> 'everyone'));
$$;

create or replace function public.site_ok(i public.doc_items)
returns boolean language sql stable security definer set search_path = public as $$
  select i.site_ok and public.site_open(i) and exists (select 1 from public.site_docs d where d.item_id = i.id);
$$;

create or replace function public.site_live(y int)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.site_seasons s where s.year = y and s.live is not null);
$$;

-- Can visitors reach it right now? On its season's page, as a published season's main photo, or on an approved page.
create or replace function public.site_out(i public.doc_items)
returns boolean language sql stable security definer set search_path = public as $$
  select public.site_ok(i) and (public.site_live(public.site_year(i)) or exists (select 1 from public.site_seasons s where s.live is not null and i.id = any (s.live_refs))
    or exists (select 1 from public.site_docs d join public.doc_items p on p.id = d.item_id where d.refs @> array[i.id] and public.site_ok(p) and public.site_live(public.site_year(p))));
$$;

-- Has it changed since it was approved?
create or replace function public.site_newer(i public.doc_items)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select case when i.kind = 'page' then d.version is distinct from (select max(v.n)::text from public.doc_versions v where v.item_id = i.id) or (d.title, d.summary, d.day, d.subteam) is distinct from (i.title, i.summary, i.day, i.subteam)
      when i.kind = 'link' then (d.title, d.summary, d.url) is distinct from (i.title, i.summary, i.url)
      when i.kind = 'media' then d.version is distinct from coalesce(i.md5, i.changed_at::text)
      else d.version is distinct from coalesce(i.md5, i.changed_at::text) or (d.title, d.summary) is distinct from (i.title, i.summary) end
    from public.site_docs d where d.item_id = i.id), true);
$$;

-- The photos and videos a page's body points at.
create or replace function public.site_refs(p_body jsonb)
returns uuid[] language sql immutable as $$
  select coalesce(array_agg(distinct x::uuid), '{}') from (
    select jsonb_path_query(p_body, '$.**.attrs.media') #>> '{}' as x union all select jsonb_path_query(p_body, '$.**.attrs.file') #>> '{}') z
   where x ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
$$;

-- ============================================================
-- 3. Approving
-- ============================================================
create or replace function public.doc_site(p_ids uuid[], p_on boolean, p_release boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare i public.doc_items; media uuid[];
begin
  perform public.doc_need('website');
  if exists (select 1 from unnest(p_ids) x where not public.doc_sees(x)) then raise exception 'One of those isn''t here any more.'; end if;
  if not p_on then
    update public.doc_items set site_ok = false, site_by = auth.uid(), site_at = now() where id = any (p_ids);
    return;
  end if;
  for i in select * from public.doc_items where id = any (p_ids) for update loop
    if i.kind = 'training' then raise exception 'Training lessons can''t go on the website. "%" is one.', i.title; end if;
    if not public.site_open(i) then raise exception '"%" isn''t open to the whole team, so it can''t go on the website.', i.title; end if;
    if i.kind = 'drive' and i.mime like 'application/vnd.google-apps.%' and i.mime !~ '\.(document|spreadsheet|presentation|drawing)$' then raise exception '"%" is a kind of Google file that can''t be copied for the website. Add a web link to it instead.', i.title; end if;
    insert into public.site_docs (item_id, version, title, summary, day, subteam, url, body, refs)
      select i.id, coalesce(case when i.kind = 'page' then v.n::text end, i.md5, i.changed_at::text), i.title, i.summary, i.day, i.subteam, case when i.kind = 'link' then i.url end, v.body, coalesce(public.site_refs(v.body), '{}')
        from (select 1) one left join lateral (select n, body from public.doc_versions where item_id = i.id and i.kind = 'page' order by n desc limit 1) v on true
      on conflict (item_id) do update set version = excluded.version, title = excluded.title, summary = excluded.summary, day = excluded.day, subteam = excluded.subteam, url = excluded.url, body = excluded.body, refs = excluded.refs, at = now();
    if not coalesce(p_release, false) and (i.kind = 'media' or (select cardinality(refs) > 0 or jsonb_path_exists(body, '$.**.attrs.link ? (@ != null)') from public.site_docs where item_id = i.id)) then
      raise exception 'Confirm that everyone shown has a media release.';
    end if;
    -- Photos picked from Media are approved along with the page they're on.
    select array_agg(m.id) into media from public.site_docs d join public.doc_items m on m.id = any (d.refs) and m.kind = 'media' and not m.site_ok where d.item_id = i.id and i.kind = 'page';
    if media is not null then perform public.doc_site(media, true, true); end if;
  end loop;
  update public.doc_items x set site_ok = true, site_by = auth.uid(), site_at = now(), site_version = d.version,
    share_ok = x.share_ok or x.kind = 'media', share_by = case when x.kind = 'media' and not x.share_ok then auth.uid() else x.share_by end
    from public.site_docs d where d.item_id = x.id and x.id = any (p_ids);
  update public.evt_media m set share_ok = true, share_set_by = auth.uid() from public.doc_items x where x.id = any (p_ids) and x.drive_id = m.drive_file_id and not m.share_ok;
  -- A copy that failed gets another chance.
  update public.site_copies set tries = 0 where drive_id is null and key in (select 'i:' || x from unnest(p_ids) x);
end $$;

-- Approvals from before this file: words are kept as they were approved. A page with photos needs approving again, because
-- nobody was asked about media releases for those.
update public.doc_items i set site_ok = false where i.site_ok and i.kind in ('page', 'training') and not exists (select 1 from public.site_docs d where d.item_id = i.id)
   and (i.kind = 'training' or not exists (select 1 from public.doc_versions v where v.item_id = i.id and v.n::text = i.site_version and cardinality(public.site_refs(v.body)) = 0));
insert into public.site_docs (item_id, version, title, summary, day, subteam, url, body)
  select i.id, coalesce(i.site_version, i.md5, i.changed_at::text), i.title, i.summary, i.day, i.subteam, case when i.kind = 'link' then i.url end, (select v.body from public.doc_versions v where i.kind = 'page' and v.item_id = i.id and v.n::text = i.site_version)
    from public.doc_items i where i.site_ok on conflict do nothing;

create or replace function public.doc_site_docs()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.doc_row(i) || jsonb_build_object('site_by', public.doc_name(i.site_by), 'site_at', i.site_at, 'newer', public.site_newer(i), 'year', public.site_year(i),
      'live', public.site_ok(i) and public.site_live(public.site_year(i)), 'pics', (select cardinality(d.refs) > 0 or jsonb_path_exists(d.body, '$.**.attrs.link ? (@ != null)') from public.site_docs d where d.item_id = i.id)) order by i.site_at desc), '[]')
    from public.doc_visible() v(id) join public.doc_items i on i.id = v.id where i.site_ok and i.kind <> 'media' and public.doc_can('website');
$$;

-- ============================================================
-- 4. Copies in Google Drive (the server makes them)
-- ============================================================
create or replace function public.site_wanted()
returns table (key text, src text, mime text, name text, version text, changed boolean, at timestamptz, open boolean) language sql stable security definer set search_path = public as $$
  select 'i:' || i.id, i.drive_id, i.mime, coalesce(i.name, i.title), i.site_version, coalesce(i.md5, i.changed_at::text) is distinct from i.site_version, i.site_at, i.mime like 'video/%' and public.site_out(i)
    from public.doc_items i where i.site_ok and i.kind in ('media', 'drive') and public.site_ok(i)
  union all
  select 'f:' || f.id, f.drive_id, f.mime, f.name, '1', false, i.site_at, public.site_live(public.site_year(i))
    from public.site_docs d join public.doc_items i on i.id = d.item_id and i.site_ok join public.doc_files f on f.id = any (d.refs) and f.item_id = i.id
   where f.mime like 'video/%' and public.site_ok(i);
$$;

-- Copies are made right after someone approves. The background job (p_wait) only picks up what that missed.
create or replace function public.site_copy_todo(p_limit int, p_wait boolean)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'make', (select coalesce(jsonb_agg(x), '[]') from (select w.*, case when c.version = w.version then c.drive_id end as had, case when c.version is distinct from w.version then c.drive_id end as old, coalesce(c.version = w.version and c.shared, false) as shared, case when c.version = w.version then c.tries else 0 end as tries
        from public.site_wanted() w left join public.site_copies c on c.key = w.key
       where (not p_wait or w.at < now() - interval '3 minutes') and (c.key is null or c.version <> w.version or (c.tries < 3 and (c.drive_id is null or (w.open and not c.shared))) or (c.shared and not w.open)) order by c.tries nulls first, w.key limit p_limit) x),
    'drop', (select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'drive_id', c.drive_id, 'shared', c.shared)), '[]') from (select * from public.site_copies c where not exists (select 1 from public.site_wanted() w where w.key = c.key) limit p_limit) c));
$$;

create or replace function public.site_copy_errors()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.doc_can('website') then (select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'error', c.error, 'code', i.code) order by c.at desc), '[]')
    from public.site_copies c left join public.doc_files f on c.key = 'f:' || f.id left join public.doc_items i on i.id = f.item_id or c.key = 'i:' || i.id where c.error is not null) end;
$$;
create or replace function public.site_copy_retry()
returns void language plpgsql security definer set search_path = public as $$ begin perform public.doc_need('website'); update public.site_copies set tries = 0 where error is not null; end $$;

-- The Drive file behind one address on the public site, or nothing. p_kind: 'item' or 'file'. `first` is the original, used
-- for a photo until its copy has a picture, and only while it is still what was approved.
create or replace function public.site_file(p_kind text, p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('drive', c.drive_id, 'mime', coalesce(c.mime, i.mime), 'name', coalesce(c.name, i.name, i.title), 'kind', i.kind,
      'first', case when i.kind = 'media' and i.md5 is not distinct from i.site_version then i.drive_id end)
    from public.doc_items i left join public.site_copies c on c.key = 'i:' || i.id and c.version = i.site_version
   where p_kind = 'item' and i.id = p_id and i.kind in ('media', 'drive') and public.site_out(i)
  union all
  select jsonb_build_object('drive', f.drive_id, 'mime', f.mime, 'name', f.name, 'kind', 'file')
    from public.doc_files f join public.doc_items p on p.id = f.item_id join public.site_docs d on d.item_id = p.id and f.id = any (d.refs)
   where p_kind = 'file' and f.id = p_id and public.site_ok(p) and public.site_live(public.site_year(p))
  limit 1;
$$;

-- ============================================================
-- 5. What the pages show
-- ============================================================
-- One line for each photo or video: where it comes from, and the video's shared copy. `draft` ones only show in a preview.
create or replace function public.site_media(p_refs uuid[], p_page uuid, p_preview boolean)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.id, x.o), '{}') from (
    select i.id, jsonb_build_object('k', 'item', 'v', left(coalesce(i.site_version, i.md5, 'x'), 8), 'video', i.mime like 'video/%', 'play', case when public.site_ok(i) and c.shared then c.drive_id end, 'draft', p_preview) as o
      from public.doc_items i left join public.site_copies c on c.key = 'i:' || i.id and c.version = i.site_version
     where i.id = any (p_refs) and i.kind = 'media' and (public.site_ok(i) and (p_preview or i.mime not like 'video/%' or c.shared) or p_preview and public.doc_sees(i.id))
    union all
    select f.id, jsonb_build_object('k', 'file', 'v', '1', 'video', f.mime like 'video/%', 'play', case when c.shared then c.drive_id end, 'draft', p_preview)
      from public.doc_files f left join public.site_copies c on c.key = 'f:' || f.id
     where f.id = any (p_refs) and f.item_id = p_page and (p_preview or f.mime not like 'video/%' or c.shared)) x;
$$;

create or replace function public.site_item(i public.doc_items, d public.site_docs)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', i.id, 'code', i.code, 'kind', i.kind, 'type', i.type, 'section', i.section, 'title', d.title, 'summary', d.summary, 'day', case when i.type in ('log', 'notebook') then coalesce(d.day, public.doc_day(i)) end,
    'subteam', d.subteam, 'url', d.url, 'mime', i.mime, 'name', i.name, 'seconds', i.seconds, 'titled', i.titled, 'v', left(coalesce(d.version, 'x'), 8),
    'event', (select e.title from public.evt_events e where e.id = i.event_id and e.signup_scope <> 'invite'));
$$;

create or replace function public.site_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('year', s.year, 'page', s.live, 'media', public.site_media(s.live_refs, null, false)) order by s.year desc), '[]') from public.site_seasons s where s.live is not null;
$$;

-- One season with everything approved for it. p_preview shows the draft to people who may publish.
create or replace function public.site_season(p_year int, p_preview boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.site_seasons; pg jsonb; rf uuid[]; pre boolean := coalesce(p_preview, false);
begin
  if pre and not public.doc_can('website') then return null; end if;
  select * into s from public.site_seasons where year = p_year;
  pg := case when pre then s.draft else s.live end;
  if pg is null then return null; end if;
  rf := case when pre then public.site_refs(jsonb_build_object('attrs', pg->'hero')) else s.live_refs end;
  return (with here as materialized (
      select i.id, i.kind, i.type, i.section, i.md5, coalesce(e.starts_at::timestamp, i.taken_at, i.created_at::timestamp)::date as at, i.event_id, i.taken_at, public.site_item(i, d) as o,
          case when i.kind = 'page' then (select r from unnest(d.refs) r join public.doc_items m on m.id = r and m.kind = 'media' and m.mime like 'image/%' limit 1) end as pic_item,
          case when i.kind = 'page' then (select r from unnest(d.refs) r join public.doc_files m on m.id = r and m.mime like 'image/%' limit 1) end as pic_file
        from public.doc_items i join public.site_docs d on d.item_id = i.id left join public.evt_events e on e.id = i.event_id
       where i.site_ok and public.site_ok(i) and public.site_year(i) = p_year
         and (i.kind <> 'drive' or pre or exists (select 1 from public.site_copies c where c.key = 'i:' || i.id and c.drive_id is not null and c.version = i.site_version))
    ), shots as (select distinct on (coalesce(md5, id::text)) * from here where kind = 'media' order by coalesce(md5, id::text), id
    ), shown as materialized (select * from shots order by at desc, event_id, taken_at, id limit 400)
    select jsonb_build_object('year', p_year, 'page', pg,
      'log', (select coalesce(jsonb_agg(o || jsonb_build_object('pic', coalesce(pic_item, pic_file)) order by o->>'day', id), '[]') from here where type = 'log' and kind = 'page'),
      'photos', (select coalesce(jsonb_agg(o order by at desc, event_id, taken_at, id), '[]') from shown),
      'docs', (select coalesce(jsonb_agg(o order by o->>'title'), '[]') from here where kind <> 'media' and type is distinct from 'log'),
      'media', public.site_media(rf || array(select id from shown) || array(select pic_item from here where pic_item is not null), null, pre)
         || coalesce((select jsonb_object_agg(pic_file, jsonb_build_object('k', 'file', 'v', '1', 'video', false, 'play', null, 'draft', pre)) from here where pic_file is not null), '{}'),
      'others', (select coalesce(jsonb_agg(jsonb_build_object('year', x.year, 'game', x.live->>'game') order by x.year), '[]') from public.site_seasons x where x.live is not null and x.year <> p_year)));
end $$;

-- Pages with their words: every log entry of a season, or the one page with this code.
drop function if exists public.site_pages(int, text);
create or replace function public.site_pages(p_year int, p_code text default null, p_preview boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.site_item(i, d) || jsonb_build_object('body', d.body, 'media', public.site_media(d.refs, i.id, coalesce(p_preview, false) and public.doc_can('website'))) order by coalesce(d.day, public.doc_day(i)), i.id), '[]')
    from public.doc_items i join public.site_docs d on d.item_id = i.id
   where i.site_ok and i.kind = 'page' and public.site_ok(i) and public.site_year(i) = p_year and (public.site_live(p_year) or p_preview and public.doc_can('website')) and case when p_code is null then i.type = 'log' else i.code = lower(p_code) end;
$$;

-- A page as it would look now, for people who may publish.
create or replace function public.site_draft_page(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', i.id, 'code', i.code, 'kind', i.kind, 'type', i.type, 'section', i.section, 'title', i.title, 'summary', i.summary, 'day', case when i.type in ('log', 'notebook') then public.doc_day(i) end, 'subteam', i.subteam,
      'year', public.site_year(i), 'body', v.body, 'media', public.site_media(public.site_refs(v.body), i.id, true), 'approved', public.site_ok(i) and not public.site_newer(i))
    from public.doc_items i, lateral (select body from public.doc_versions where item_id = i.id order by n desc limit 1) v
   where i.code = lower(p_code) and i.kind = 'page' and public.doc_can('website') and public.doc_sees(i.id);
$$;

-- ============================================================
-- 6. Editing a season (Documentation, Admin, Website)
-- ============================================================
create or replace function public.site_admin()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.doc_can('website') then (select coalesce(jsonb_agg(jsonb_build_object('year', s.year, 'game', s.draft->>'game', 'robot', s.draft->>'robot', 'live', s.live is not null, 'live_at', s.live_at, 'live_by', public.doc_name(s.live_by),
      'changed', s.live is not null and s.live <> s.draft, 'log', (select count(*) from public.doc_items i where i.type = 'log' and i.kind = 'page' and i.deleted_at is null and public.site_year(i) = s.year),
      'log_on', (select count(*) from public.doc_items i where i.type = 'log' and i.kind = 'page' and i.site_ok and public.site_ok(i) and public.site_year(i) = s.year)) order by s.year desc), '[]') from public.site_seasons s) end;
$$;

create or replace function public.site_get(p_year int)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('year', s.year, 'draft', s.draft, 'live', s.live is not null, 'changed', s.live is not null and s.live <> s.draft, 'live_at', s.live_at, 'live_by', public.doc_name(s.live_by), 'at', s.updated_at, 'by', public.doc_name(s.updated_by),
      'log', (select coalesce(jsonb_agg(public.doc_row(i) || jsonb_build_object('on', public.doc_day(i), 'site', public.site_ok(i), 'newer', public.site_ok(i) and public.site_newer(i),
            'pics', jsonb_path_exists(v.body, '$.**.attrs ? (@.media != null || @.file != null || @.link != null)')) order by public.doc_day(i), i.id), '[]')
          from public.doc_items i, lateral (select body from public.doc_versions where item_id = i.id order by n desc limit 1) v where i.type = 'log' and i.kind = 'page' and public.doc_sees(i.id) and public.site_year(i) = s.year),
      'counts', (select jsonb_build_object('photos', count(*) filter (where i.kind = 'media'), 'outreach', count(*) filter (where i.kind <> 'media' and i.section = 'outreach'), 'offseason', count(*) filter (where i.kind <> 'media' and i.section = 'offseason'),
            'docs', count(*) filter (where i.kind <> 'media' and coalesce(i.section, '') not in ('outreach', 'offseason') and i.type is distinct from 'log')) from public.doc_items i where i.site_ok and public.site_ok(i) and public.site_year(i) = s.year))
    from public.site_seasons s where s.year = p_year and public.doc_can('website');
$$;

-- For the "Public website" card on a doc or photo.
create or replace function public.site_state(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('newer', i.site_ok and public.site_newer(i), 'year', public.site_year(i), 'live', public.site_live(public.site_year(i)),
      'pics', i.kind = 'media' or exists (select 1 from (select body from public.doc_versions where item_id = i.id order by n desc limit 1) v where jsonb_path_exists(v.body, '$.**.attrs ? (@.media != null || @.file != null || @.link != null)')),
      'error', (select c.error from public.site_copies c where c.error is not null and (c.key = 'i:' || i.id or c.key in (select 'f:' || f.id from public.doc_files f where f.item_id = i.id)) limit 1))
    from public.doc_items i where i.id = p_id and public.doc_can('website') and public.doc_sees(i.id);
$$;

create or replace function public.site_new(p_year int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.doc_need('website');
  if p_year not between 2000 and extract(year from now())::int + 2 then raise exception 'Pick a season year.'; end if;
  insert into public.site_seasons (year, updated_by) values (p_year, auth.uid()) on conflict do nothing;
  if not found then raise exception '% is already on the list.', p_year; end if;
end $$;

create or replace function public.site_save(p_year int, p_draft jsonb, p_base timestamptz)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare s public.site_seasons; t timestamptz := clock_timestamp();
begin
  perform public.doc_need('website');
  if jsonb_typeof(p_draft) is distinct from 'object' or length(p_draft::text) > 60000 then raise exception 'That''s too much for one season page. Move some of it into log entries.'; end if;
  select * into s from public.site_seasons where year = p_year for update;
  if not found then raise exception 'That season isn''t on the list any more.'; end if;
  if s.updated_at is distinct from p_base then raise exception 'Someone else saved this season while you were writing. Copy your changes, reload the page, and add them to theirs.'; end if;
  if s.draft = p_draft then return s.updated_at; end if;
  update public.site_seasons set draft = p_draft, updated_at = t, updated_by = auth.uid() where year = p_year;
  return t;
end $$;

create or replace function public.site_publish(p_year int, p_on boolean, p_release boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare s public.site_seasons; rf uuid[]; todo uuid[];
begin
  perform public.doc_need('website');
  select * into s from public.site_seasons where year = p_year for update;
  if not found then raise exception 'That season isn''t on the list any more.'; end if;
  if not p_on then update public.site_seasons set live = null, live_refs = '{}', live_at = now(), live_by = auth.uid() where year = p_year; return; end if;
  if trim(coalesce(s.draft->>'game', '')) = '' then raise exception 'Give the season its game''s name first.'; end if;
  rf := public.site_refs(jsonb_build_object('attrs', s.draft->'hero'));
  select array_agg(i.id) into todo from public.doc_items i where i.id = any (rf) and not public.site_ok(i);
  if todo is not null then perform public.doc_site(todo, true, p_release); end if;
  update public.site_seasons set live = draft, live_refs = rf, live_at = now(), live_by = auth.uid() where year = p_year;
end $$;

-- Team Events from this season and the summer and fall after it, to copy into the voyage, outreach or offseason lists.
create or replace function public.site_events(p_year int)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'type', t.name, 'date', (e.starts_at at time zone 'America/Chicago')::date, 'end', (e.ends_at at time zone 'America/Chicago')::date) order by e.starts_at), '[]')
    from public.evt_events e join public.evt_types t on t.key = e.type_key
   where public.doc_can('website') and e.status not in ('pitch', 'declined', 'draft', 'cancelled') and e.signup_scope <> 'invite'
     and e.starts_at >= make_date(p_year - 1, 8, 1) and e.starts_at < make_date(p_year + 1, 1, 1);
$$;

-- ============================================================
-- 7. The seasons so far, as drafts. Results and awards are from FIRST's event pages.
-- ============================================================
insert into public.site_seasons (year, draft) values
(2026, $j${"robot":"Theseus","game":"Rebuilt","tag":"2 awards","card":"Imagery Award and Team Spirit Award","blurb":"","hero":null,"stats":[{"n":"8-15-1","label":"qualification record"},{"n":"2","label":"awards"}],"awards":["Imagery Award","Team Spirit Award"],"links":[{"label":"Match results","url":"https://www.thebluealliance.com/team/9181/2026"}],"stops":[],"off":[]}$j$),
(2025, $j${"robot":"Amaryllis","game":"Reefscape","tag":"3 awards","card":"Two Imagery Awards, plus Team Spirit at State","blurb":"","hero":null,"stats":[{"n":"15-20-1","label":"qualification record"},{"n":"3","label":"awards"}],"awards":["Imagery Award","Imagery Award","Team Spirit Award, State"],"links":[{"label":"Match results","url":"https://www.thebluealliance.com/team/9181/2025"}],"stops":[],"off":[]}$j$),
(2024, $j${"robot":"Siren Song","game":"Crescendo","tag":"5 awards","card":"First in Texas to score the triple trap","blurb":"First robot in Texas, and second in the US, to score the triple trap. She carried a pirate ship the whole way.","hero":{"src":"/Crescendo_Robot_Iso.jpg"},"stats":[{"n":"14-22","label":"qualification record"},{"n":"16 of 31","label":"best rank"},{"n":"5","label":"awards"},{"n":"State","label":"Apollo division"}],"awards":["Imagery Award, State","Creativity Award, Houston","Team Spirit Award, San Antonio","Dean's List Finalist, State","Dean's List Semi-Finalist, Houston"],"links":[{"label":"Match results","url":"https://www.thebluealliance.com/team/9181/2024"}],"stops":[{"name":"Kickoff","when":"January","date":"2024-01-06","note":"Crescendo revealed"},{"name":"San Antonio","when":"March 14 to 16","date":"2024-03-14","note":"Team Spirit Award"},{"name":"Houston","when":"March 22 to 24","date":"2024-03-22","note":"Alliance 6, Creativity Award"},{"name":"State","when":"April 3 to 6","date":"2024-04-03","note":"Imagery Award"},{"name":"Offseason","when":"Summer and fall","date":"","note":"Mock Kickoff"}],"game_text":"Robots scored foam rings, called notes, into a speaker and an amp. At the end they climbed a chain, and could score one last note in the trap.","off":[]}$j$),
(2023, $j${"robot":"Dancing Molly","game":"Charged Up","tag":"Went to State","card":"Our very first robot, and an alliance captain","blurb":"Our very first robot, and an alliance captain.","hero":null,"stats":[{"n":"14-21-1","label":"qualification record"},{"n":"State","label":"reached"}],"awards":[],"links":[{"label":"Match results","url":"https://www.thebluealliance.com/team/9181/2023"}],"stops":[],"off":[]}$j$)
on conflict (year) do nothing;

-- ============================================================
-- 8. Who may call what
-- ============================================================
do $$
declare f record;
  public_fns text[] := array['site_list','site_season','site_pages'];
  member_fns text[] := array['doc_site','doc_site_docs','site_draft_page','site_admin','site_get','site_state','site_new','site_save','site_publish','site_events','site_copy_errors','site_copy_retry'];
  server_fns text[] := array['site_year','site_open','site_ok','site_live','site_out','site_newer','site_refs','site_wanted','site_copy_todo','site_file','site_media','site_item'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any (public_fns || member_fns || server_fns) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (public_fns || member_fns) then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.proname = any (public_fns) then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
