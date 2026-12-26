-- Documentation app, v1 (portal /portal/documentation).
-- See design_Docs/Documentation App Design.md and DOCUMENTATION-SETUP.md.
-- Run after 0083. Safe to run more than once. If 0044, 0066 or 0075 is ever run again, run this file again after it
-- (they redefine file_can()).
--
-- Files stay in Google Drive. doc_items is the index: one row per Drive file, portal page, web link, photo or video,
-- with its labels. doc_visible() is the one place that decides who sees what, and every function goes through it.
-- Tables are closed to the browser; everything goes through the functions below.

do $$
begin
  if to_regprocedure('public.evt_visible(uuid,uuid)') is null or to_regclass('public.file_rules') is null
     or to_regprocedure('public.sct_can(text,uuid)') is null then
    raise exception 'Run the migrations up to 0083 first.';
  end if;
end $$;

create extension if not exists pg_trgm with schema extensions;

-- ============================================================
-- 1. Permissions (same shape as Tasks and Competition)
-- ============================================================
create table if not exists public.doc_perms (
  key text primary key,
  label text not null,
  description text not null,
  grp text not null check (grp in ('seeing','working','running')),
  sort int not null default 0
);

insert into public.doc_perms (key, label, description, grp, sort) values
  ('open_app',           'Open Documentation', 'Search, read and star docs, photos and video. Without it, every other Documentation permission is off', 'seeing', 10),
  ('write',              'Write',              'Add pages, links, photos and albums, and edit their own', 'working', 20),
  ('check',              'Check',              'Mark a doc as checked, so people know it''s right', 'working', 30),
  ('organize_subteam',   'Organize own sub-teams', 'Edit the labels and pages of docs in their own sub-teams', 'working', 40),
  ('organize',           'Organize',           'Edit any doc''s labels, topics, pins and the Inbox', 'running', 50),
  ('folders',            'Folders and settings', 'Choose which Drive folders show, who sees them, and where copies go', 'running', 60),
  ('website',            'Approve for website', 'Mark items "Show on website", or take that back', 'running', 70),
  ('manage_permissions', 'Permissions',        'Edit this permission grid and per-person overrides', 'running', 80)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

create table if not exists public.doc_role_defaults (
  role_key text not null check (role_key in ('student','student_leader','team_captain','mentor','mentor_business','parent','lead','lead_finance','team_admin')),
  perm text not null references public.doc_perms(key) on delete cascade,
  primary key (role_key, perm)
);

do $$
begin
  if not exists (select 1 from public.doc_role_defaults) then
    insert into public.doc_role_defaults (role_key, perm)
    select r, p from unnest(array['student','student_leader','team_captain','mentor','mentor_business']) r cross join unnest(array['open_app','write']) p;
    insert into public.doc_role_defaults (role_key, perm) values ('student_leader', 'organize_subteam');
    insert into public.doc_role_defaults (role_key, perm)
    select r, p from unnest(array['team_captain','mentor','mentor_business']) r cross join unnest(array['check','organize_subteam','organize']) p;
    insert into public.doc_role_defaults (role_key, perm)
    select r, pp.key from unnest(array['lead','lead_finance','team_admin']) r cross join public.doc_perms pp;
  end if;
end $$;

create table if not exists public.doc_perm_overrides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  perm text not null references public.doc_perms(key) on delete cascade,
  allow boolean not null,
  note text,
  expires_on date,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, perm)
);

create or replace function public.doc_has(want text, p public.profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select o.allow from public.doc_perm_overrides o
      where o.user_id = p.id and o.perm = want and (o.expires_on is null or o.expires_on >= current_date)),
    exists (select 1 from public.doc_role_defaults d where d.role_key = public.evt_role_key(p) and d.perm = want));
$$;

create or replace function public.doc_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else public.doc_has('open_app', p) and (want = 'open_app' or public.doc_has(want, p))
    end from public.profiles p where p.id = uid), false);
$$;

create or replace function public.doc_need(want text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.doc_can(want) then raise exception 'You don''t have permission to do that.'; end if;
end $$;

-- ============================================================
-- 2. Tables
-- ============================================================
create table if not exists public.doc_topics (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.doc_topics(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  color text not null default '#6b1e2a' check (color ~ '^#[0-9a-f]{6}$'),
  sort int not null default 0
);
create unique index if not exists doc_topics_name on public.doc_topics (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

do $$
begin
  if not exists (select 1 from public.doc_topics) then
    insert into public.doc_topics (name, color, sort) values
      ('Programming', '#1e40af', 1), ('Mechanical', '#0f766e', 2), ('Electrical', '#7c3aed', 3), ('CAD', '#0891b2', 4), ('Safety', '#c2410c', 5),
      ('Competition', '#15803d', 6), ('Business', '#475569', 7), ('Outreach', '#be185d', 8), ('Brand', '#b45309', 9), ('Team info', '#6b1e2a', 10);
  end if;
end $$;

-- A Drive folder a Lead chose. Nothing in it shows until is_on. The nearest chosen folder above a file is its rule,
-- so a folder inside another one can have its own.
create table if not exists public.doc_folders (
  id uuid primary key default gen_random_uuid(),
  drive_id text not null unique,          -- the folder's id in Google Drive
  shared_drive text,                      -- the Shared drive it's in; null for My Drive
  name text not null,
  path text not null default '',
  is_on boolean not null default false,
  audience text not null default 'everyone' check (audience in ('everyone','staff','leads','people')),
  people uuid[] not null default '{}',    -- also let in, by name
  feeds text not null default 'docs' check (feeds in ('docs','media','logos')),
  topic_id uuid references public.doc_topics(id) on delete set null,
  type text,
  season int,                             -- 0 = every season
  season_from_name boolean not null default false,
  pin boolean not null default false,
  no_website boolean not null default false,  -- its files can never be approved for the public site
  added_by uuid references public.profiles(id) on delete set null,
  added_at timestamptz not null default now()
);

-- Every folder seen under a chosen one, so a changed file can be placed without asking Google again.
create table if not exists public.doc_dirs (
  id text primary key,
  parent text,
  name text not null,
  crawled_at timestamptz                  -- null = still to be read
);
create index if not exists doc_dirs_parent on public.doc_dirs (parent);

create table if not exists public.doc_items (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default lower(substr(translate(encode(extensions.gen_random_bytes(12), 'base64'), '+/=0OolI1', ''), 1, 6)),
  kind text not null check (kind in ('drive','page','link','media')),
  title text not null check (length(trim(title)) between 1 and 300),
  titled boolean not null default false,  -- someone gave it a title here, so Drive's name doesn't replace it
  summary text check (length(summary) <= 500),
  type text check (type in ('howto','reference','notebook','decision','notes','form')),
  season int check (season = 0 or season between 1992 and 2100),   -- 0 = every season, null = not set
  subteam text,
  tags text[] not null default '{}',
  aliases text[] not null default '{}',
  owner_id uuid references public.profiles(id) on delete set null,
  audience text check (audience in ('everyone','staff','leads','people')),   -- null = same as its folder
  people uuid[] not null default '{}',
  event_id uuid references public.evt_events(id) on delete set null,
  section text check (section in ('robot','competition','outreach','offseason','code','cad','notebook','other')),
  pinned boolean not null default false,
  hidden boolean not null default false,
  check_by date,
  checked_at timestamptz,
  checked_by uuid references public.profiles(id) on delete set null,
  replaced_by uuid references public.doc_items(id) on delete set null,
  url text check (url is null or url ~* '^https?://'),
  -- Drive files
  drive_id text unique,
  folder_id uuid references public.doc_folders(id) on delete cascade,
  parent text,
  path text,
  name text,
  mime text,
  size bigint,
  md5 text,
  gone_at timestamptz,
  text_state text not null default 'none' check (text_state in ('none','todo','done','failed')),
  text_tries int not null default 0,
  -- photos and video
  thumb text,
  thumb_state text not null default 'none' check (thumb_state in ('none','todo','done','failed')),
  thumb_tries int not null default 0,
  taken_at timestamp,
  width int, height int, seconds int,
  logo boolean not null default false,
  share_ok boolean not null default false,
  share_by uuid references public.profiles(id) on delete set null,
  -- the public site (built later); what was approved is remembered so later edits don't go public by themselves
  site_ok boolean not null default false,
  site_by uuid references public.profiles(id) on delete set null,
  site_at timestamptz,
  site_version text,
  copy_todo boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  changed_at timestamptz not null default now(),
  changed_by text,
  deleted_at timestamptz,
  deleted_by uuid references public.profiles(id) on delete set null
);
create index if not exists doc_items_folder on public.doc_items (folder_id);
create index if not exists doc_items_parent on public.doc_items (parent);
create index if not exists doc_items_changed on public.doc_items (changed_at desc);
create index if not exists doc_items_taken on public.doc_items (taken_at desc) where kind = 'media';
create index if not exists doc_items_md5 on public.doc_items (md5) where md5 is not null;
create index if not exists doc_items_event on public.doc_items (event_id) where event_id is not null;
create index if not exists doc_items_work on public.doc_items (id) where text_state = 'todo' or thumb_state = 'todo' or copy_todo;

create table if not exists public.doc_item_topics (
  item_id uuid not null references public.doc_items(id) on delete cascade,
  topic_id uuid not null references public.doc_topics(id) on delete cascade,
  primary key (item_id, topic_id)
);
create index if not exists doc_item_topics_topic on public.doc_item_topics (topic_id);

-- The words inside, kept apart so lists stay fast.
create table if not exists public.doc_text (
  item_id uuid primary key references public.doc_items(id) on delete cascade,
  body text not null default '' check (length(body) <= 60000),
  tsv tsvector not null default ''
);
create index if not exists doc_text_tsv on public.doc_text using gin (tsv);

create table if not exists public.doc_versions (
  item_id uuid not null references public.doc_items(id) on delete cascade,
  n int not null,
  body jsonb not null,
  saved_by uuid references public.profiles(id) on delete set null,
  saved_at timestamptz not null default now(),
  primary key (item_id, n)
);

create table if not exists public.doc_stars (
  user_id uuid not null references public.profiles(id) on delete cascade,
  item_id uuid not null references public.doc_items(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (user_id, item_id)
);

create table if not exists public.doc_albums (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.doc_album_items (
  album_id uuid not null references public.doc_albums(id) on delete cascade,
  item_id uuid not null references public.doc_items(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (album_id, item_id)
);

-- What people search for, once per person per day. Home shows a word only when three people searched for it.
create table if not exists public.doc_searches (
  day date not null default current_date,
  user_id uuid not null references public.profiles(id) on delete cascade,
  q text not null check (length(q) <= 60),
  primary key (day, user_id, q)
);

-- Access the app gave in Drive, so it only ever takes back its own.
create table if not exists public.doc_shares (
  item_id uuid not null references public.doc_items(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  drive_id text not null,
  email text not null,
  perm_id text not null,
  at timestamptz not null default now(),
  primary key (item_id, user_id)
);

-- Which Drive file holds each page's copy.
create table if not exists public.doc_copies (
  item_id uuid primary key references public.doc_items(id) on delete cascade,
  file_id text not null,
  root text not null,                     -- the copies folder it's under
  dir text not null,                      -- the folder it's in
  pics jsonb not null default '{}',       -- storage path -> Drive file id
  saved_at timestamptz not null default now(),
  deleted boolean not null default false
);

create table if not exists public.doc_settings (
  id boolean primary key default true check (id),
  copies_on boolean not null default false,
  copies_dir text, copies_path text,
  private_dir text, private_path text,
  check_months int not null default 12 check (check_months between 1 and 60),
  csv_file text, csv_at timestamptz,
  synced_at timestamptz, sync_error text,
  busy_until timestamptz
);
insert into public.doc_settings (id) values (true) on conflict do nothing;

-- Where the last "what changed?" question to Google stopped, per Shared drive ('user' = My Drive).
create table if not exists public.doc_drives (
  id text primary key,
  token text not null
);

-- ============================================================
-- 3. Who sees and edits what
-- ============================================================
create or replace function public.doc_aud(aud text, role text)
returns boolean language sql immutable as $$
  select case coalesce(aud, 'everyone') when 'everyone' then true when 'staff' then role in ('lead','mentor') when 'leads' then role = 'lead' else false end;
$$;

-- The one rule for reading. A doc can be stricter than its folder, never looser, except for people a Lead names on it.
-- Photos from an invite-only event follow the event.
create or replace function public.doc_visible(uid uuid default auth.uid(), only_id uuid default null)
returns setof uuid language sql stable security definer set search_path = public as $$
  select i.id
    from public.profiles p
    join public.doc_items i on (only_id is null or i.id = only_id)
    left join public.doc_folders f on f.id = i.folder_id
    left join public.evt_events e on e.id = i.event_id and i.kind = 'media'
   where p.id = uid and public.doc_can('open_app', uid)
     and i.deleted_at is null and i.gone_at is null and not i.hidden
     and (f.id is null or f.is_on)
     and (i.kind in ('page','link') and i.created_by = p.id
          or p.id = any (i.people)
          or public.doc_aud(i.audience, p.role) and (f.id is null or public.doc_aud(f.audience, p.role) or p.id = any (f.people)))
     and (e.id is null or e.signup_scope <> 'invite' or public.evt_visible(e.id, uid));
$$;

create or replace function public.doc_sees(p_id uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.doc_visible(uid, p_id));
$$;

create or replace function public.doc_edits(p_id uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.doc_sees(i.id, uid) and (
      public.doc_can('organize', uid)
      or (public.doc_can('organize_subteam', uid) and i.subteam = any (p.subteams))
      or (public.doc_can('write', uid) and (i.created_by = uid or i.owner_id = uid)))
    from public.doc_items i, public.profiles p where i.id = p_id and p.id = uid), false);
$$;

create or replace function public.doc_name(uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select public.att_display_name(p) from public.profiles p where p.id = uid;
$$;

-- An event's name, for people who may see the event.
create or replace function public.doc_event(e uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', x.id, 'title', x.title, 'at', x.starts_at, 'type', (select t.name from public.evt_types t where t.key = x.type_key))
    from public.evt_events x where x.id = e and (x.signup_scope <> 'invite' or public.evt_visible(x.id));
$$;

-- One line in a list.
create or replace function public.doc_row(i public.doc_items)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', i.id, 'code', i.code, 'kind', i.kind, 'mime', i.mime, 'title', i.title, 'name', i.name, 'summary', i.summary, 'type', i.type, 'season', i.season,
    'subteam', i.subteam, 'url', i.url, 'drive', i.drive_id, 'topics', coalesce((select jsonb_agg(t.topic_id) from public.doc_item_topics t where t.item_id = i.id), '[]'),
    'owner', public.doc_name(i.owner_id), 'changed', i.changed_at, 'by', i.changed_by, 'checked', i.checked_at, 'check_by', i.check_by, 'replaced', i.replaced_by is not null,
    'pinned', i.pinned, 'star', exists (select 1 from public.doc_stars s where s.item_id = i.id and s.user_id = auth.uid()));
$$;

-- One photo or video in a grid.
create or replace function public.doc_photo(i public.doc_items)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', i.id, 'code', i.code, 'title', i.title, 'name', i.name, 'mime', i.mime, 'thumb', i.thumb, 'taken', i.taken_at, 'seconds', i.seconds,
    'share', i.share_ok, 'site', i.site_ok, 'season', i.season, 'place', regexp_replace(coalesce(i.path, ''), '^.* / ', ''), 'event', public.doc_event(i.event_id));
$$;

-- ============================================================
-- 4. Search
-- ============================================================
create or replace function public.doc_words(t text)
returns text language sql immutable as $$ select regexp_replace(coalesce(t, ''), '[_./\\-]+', ' ', 'g') $$;

create or replace function public.doc_reindex(p_ids uuid[])
returns void language sql security definer set search_path = public as $$
  insert into public.doc_text (item_id, tsv)
  select i.id,
    setweight(to_tsvector('english', public.doc_words(i.title)), 'A')
    || setweight(to_tsvector('english', public.doc_words(concat_ws(' ', array_to_string(i.aliases, ' '), array_to_string(i.tags, ' '), i.subteam, nullif(i.season, 0),
         (select string_agg(concat_ws(' ', t.name, u.name), ' ') from public.doc_item_topics x join public.doc_topics t on t.id = x.topic_id left join public.doc_topics u on u.id = t.parent_id where x.item_id = i.id),
         (select e.title from public.evt_events e where e.id = i.event_id and (i.kind = 'media' or e.signup_scope <> 'invite'))))), 'B')
    || setweight(to_tsvector('english', public.doc_words(concat_ws(' ', i.summary, i.name, i.path, i.url))), 'C')
    || setweight(to_tsvector('english', coalesce((select left(x.body, 50000) from public.doc_text x where x.item_id = i.id), '')), 'D')
  from public.doc_items i where i.id = any (p_ids)
  on conflict (item_id) do update set tsv = excluded.tsv;
$$;

-- What a search finds among the docs this person may see. Tries every word first, then any of them.
create or replace function public.doc_match(p_q text)
returns table (item uuid, score real, loose boolean) language plpgsql stable security definer set search_path = public, extensions as $$
declare q text := left(trim(coalesce(p_q, '')), 200); tq tsquery; pre text; n int := 0;
begin
  tq := websearch_to_tsquery('english', q);
  if q !~ '["]|(^|\s)-|\mor\M' then
    -- The last letters typed count as the start of a word.
    select string_agg(w || ':*', ' & ') into pre from regexp_split_to_table(lower(regexp_replace(q, '[^[:alnum:]]+', ' ', 'g')), ' ') w where w <> '';
    if pre is not null then tq := tq || to_tsquery('english', pre); end if;
  end if;
  for pass in 1..2 loop
    return query
      select i.id, ((ts_rank_cd('{0.1,0.3,0.6,1}', t.tsv, tq, 1) + word_similarity(lower(q), lower(i.title)) + case when i.title ilike '%' || replace(replace(q, '%', ''), '_', ' ') || '%' then 0.6 else 0 end)
          * case when i.replaced_by is not null then 0.4 when i.check_by < current_date then 0.6 else 1 end)::real, pass = 2
        from public.doc_visible() v(id) join public.doc_items i on i.id = v.id join public.doc_text t on t.item_id = i.id
       where t.tsv @@ tq or (length(q) >= 4 and word_similarity(lower(q), lower(i.title)) >= 0.6);
    get diagnostics n = row_count;
    exit when n > 0 or tq::text !~ '&';
    tq := replace(tq::text, '&', '|')::tsquery;
  end loop;
end $$;

-- p: {q, topic, type, season, subteam, kind, checked, sort, limit, offset}. Photos and video have their own list.
create or replace function public.doc_list(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare q text := trim(coalesce(p->>'q', '')); lim int := least(greatest(coalesce((p->>'limit')::int, 30), 1), 100); off int := greatest(coalesce((p->>'offset')::int, 0), 0);
  res jsonb; hl tsquery;
begin
  if not public.doc_can('open_app') then return null; end if;
  hl := websearch_to_tsquery('english', regexp_replace(q, '["-]', ' ', 'g'));
  hl := replace(hl::text, '&', '|')::tsquery;
  with hit as materialized (
    select m.item as id, m.score, m.loose from public.doc_match(q) m where q <> ''
    union all select v.id, 0::real, false from public.doc_visible() v(id) where q = ''
  ), base as materialized (
    select i.*, h.score, h.loose, case when i.kind = 'drive' and i.mime like 'application/vnd.google-apps.%' then 'google' when i.kind = 'drive' then 'file' else i.kind end as what
      from hit h join public.doc_items i on i.id = h.id
     where i.kind <> 'media'
       and (p->>'topic' is null or exists (select 1 from public.doc_item_topics x join public.doc_topics t on t.id = x.topic_id where x.item_id = i.id and (p->>'topic')::uuid in (t.id, t.parent_id)))
  ), f as materialized (
    select * from base b
     where (p->>'type' is null or b.type = p->>'type') and (p->>'season' is null or b.season = (p->>'season')::int)
       and (p->>'subteam' is null or b.subteam = p->>'subteam') and (p->>'kind' is null or b.what = p->>'kind')
       and (not coalesce((p->>'checked')::boolean, false) or b.checked_at is not null)
  ), page as (
    select f.id, row_number() over (order by case when p->>'sort' = 'title' then lower(f.title) end, case when q <> '' and coalesce(p->>'sort', 'best') = 'best' then -f.score end, f.changed_at desc, f.id) as n from f
  )
  select jsonb_build_object(
    'total', (select count(*) from f), 'loose', coalesce((select bool_or(loose) from f), false),
    'rows', coalesce((select jsonb_agg(public.doc_row(i) || case when q = '' then '{}'::jsonb else jsonb_build_object('hit',
          case when to_tsvector('english', coalesce(x.body, '')) @@ hl
               then ts_headline('english', left(x.body, 50000), hl, 'StartSel=⟦, StopSel=⟧, MaxWords=32, MinWords=14, MaxFragments=1') else null end) end order by g.n)
        from page g join public.doc_items i on i.id = g.id left join public.doc_text x on x.item_id = i.id where g.n > off and g.n <= off + lim), '[]'),
    'facets', jsonb_build_object(
      'season', (select coalesce(jsonb_object_agg(k, c), '{}') from (select season as k, count(*) as c from base where season is not null group by 1) z),
      'type', (select coalesce(jsonb_object_agg(k, c), '{}') from (select type as k, count(*) as c from base where type is not null group by 1) z),
      'kind', (select coalesce(jsonb_object_agg(k, c), '{}') from (select what as k, count(*) as c from base group by 1) z),
      'subteam', (select coalesce(jsonb_object_agg(k, c), '{}') from (select subteam as k, count(*) as c from base where subteam is not null group by 1) z)),
    'photos', case when q = '' then 0 else (select count(*) from hit h join public.doc_items i on i.id = h.id where i.kind = 'media') end)
  into res;
  return res;
end $$;

create or replace function public.doc_log_search(p_q text)
returns void language sql security definer set search_path = public as $$
  insert into public.doc_searches (user_id, q) select auth.uid(), lower(trim(p_q)) where public.doc_can('open_app') and length(trim(p_q)) between 3 and 60 on conflict do nothing;
$$;

-- ============================================================
-- 5. The pages
-- ============================================================
create or replace function public.doc_tree()
returns jsonb language sql stable security definer set search_path = public as $$
  with seen as materialized (select v.id from public.doc_visible() v(id) join public.doc_items i on i.id = v.id where i.kind <> 'media')
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'parent', t.parent_id, 'name', t.name, 'color', coalesce(u.color, t.color), 'sort', t.sort,
      'n', (select count(distinct x.item_id) from public.doc_item_topics x join public.doc_topics y on y.id = x.topic_id join seen on seen.id = x.item_id where t.id in (y.id, y.parent_id)))
      order by t.sort, t.name), '[]')
    from public.doc_topics t left join public.doc_topics u on u.id = t.parent_id;
$$;

create or replace function public.doc_inbox_ids()
returns table (id uuid, why text) language sql stable security definer set search_path = public as $$
  -- A new Drive file nobody labeled, a page nobody checked, a doc past its date.
  select i.id, case when i.kind = 'drive' and not exists (select 1 from public.doc_item_topics t where t.item_id = i.id) then 'topic' else 'check' end
    from public.doc_visible() v(id) join public.doc_items i on i.id = v.id
   where i.kind <> 'media' and i.replaced_by is null
     and ((i.kind = 'drive' and not exists (select 1 from public.doc_item_topics t where t.item_id = i.id) and public.doc_edits(i.id))
       or (((i.kind = 'page' and i.checked_at is null) or i.check_by < current_date) and public.doc_can('check')));
$$;

create or replace function public.doc_inbox_count()
returns int language sql stable security definer set search_path = public as $$
  select case when public.doc_can('check') or public.doc_can('organize') or public.doc_can('organize_subteam') then (select count(*)::int from public.doc_inbox_ids()) else 0 end;
$$;

create or replace function public.doc_boot()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.doc_can('open_app') then jsonb_build_object(
    'me', auth.uid(),
    'perms', (select coalesce(jsonb_agg(key), '[]') from public.doc_perms where public.doc_can(key)),
    'share', public.evt_can('share_media'),
    'subteams', (select subteams from public.profiles where id = auth.uid()),
    'topics', public.doc_tree(),
    'total', (select count(*) from public.doc_visible() v(id) join public.doc_items i on i.id = v.id where i.kind <> 'media'),
    'seasons', (select coalesce(jsonb_agg(distinct i.season), '[]') from public.doc_visible() v(id) join public.doc_items i on i.id = v.id where i.season > 0),
    'tags', (select coalesce(jsonb_agg(t order by n desc), '[]') from (select unnest(i.tags) as t, count(*) as n from public.doc_visible() v(id) join public.doc_items i on i.id = v.id group by 1 order by 2 desc limit 200) z),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', public.att_display_name(p), 'role', p.role) order by public.att_display_name(p)), '[]')
                 from public.profiles p where p.status = 'active' and p.role <> 'parent'),
    'inbox', public.doc_inbox_count(),
    'watching', exists (select 1 from public.doc_folders where is_on)) end;
$$;

create or replace function public.doc_home()
returns jsonb language sql stable security definer set search_path = public as $$
  with seen as materialized (select v.id from public.doc_visible() v(id))
  select case when public.doc_can('open_app') then jsonb_build_object(
    'pinned', (select coalesce(jsonb_agg(public.doc_row(i) order by i.title), '[]') from (select i.* from public.doc_items i join seen using (id) where i.pinned order by i.title limit 20) i),
    'recent', (select coalesce(jsonb_agg(public.doc_row(i) order by i.changed_at desc), '[]') from (select i.* from public.doc_items i join seen using (id) where i.kind <> 'media' order by i.changed_at desc limit 8) i),
    'starred', (select coalesce(jsonb_agg(public.doc_row(i) order by s.at desc), '[]') from public.doc_stars s join seen on seen.id = s.item_id join public.doc_items i on i.id = s.item_id where s.user_id = auth.uid()),
    'popular', (select coalesce(jsonb_agg(q), '[]') from (select q from public.doc_searches where day > current_date - 7 group by q having count(distinct user_id) >= 3 order by count(distinct user_id) desc, q limit 5) z)) end;
$$;

create or replace function public.doc_get(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare i public.doc_items; ed boolean; f public.doc_folders;
begin
  select * into i from public.doc_items where code = lower(p_code);
  if not found or not public.doc_sees(i.id) then return null; end if;
  ed := public.doc_edits(i.id);
  select * into f from public.doc_folders where id = i.folder_id;
  return public.doc_row(i) || public.doc_photo(i) || jsonb_build_object(
    'tags', i.tags, 'aliases', i.aliases, 'owner_id', i.owner_id, 'audience', i.audience, 'people', case when ed then to_jsonb(i.people) else '[]'::jsonb end,
    'folder_audience', f.audience, 'folder', i.path, 'section', i.section, 'size', i.size, 'width', i.width, 'height', i.height,
    'checked_by', public.doc_name(i.checked_by), 'created', i.created_at, 'created_by', public.doc_name(i.created_by), 'mine', i.created_by = auth.uid(),
    'replaced_by', (select jsonb_build_object('code', r.code, 'title', r.title) from public.doc_items r where r.id = i.replaced_by and public.doc_sees(r.id)),
    'share_by', public.doc_name(i.share_by), 'site_by', public.doc_name(i.site_by), 'site_at', i.site_at,
    'site_blocked', coalesce(f.no_website, false) or coalesce(f.audience, 'everyone') <> 'everyone' or coalesce(i.audience, 'everyone') <> 'everyone',
    'albums', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name) order by a.name), '[]') from public.doc_album_items x join public.doc_albums a on a.id = x.album_id where x.item_id = i.id),
    'also', (select count(*) from public.doc_items d where i.md5 is not null and d.md5 = i.md5 and d.id <> i.id and public.doc_sees(d.id)),
    'has_text', exists (select 1 from public.doc_text t where t.item_id = i.id and t.body <> ''),
    'body', (select v.body from public.doc_versions v where v.item_id = i.id order by v.n desc limit 1),
    'version', (select max(v.n) from public.doc_versions v where v.item_id = i.id),
    'can', jsonb_build_object('edit', ed, 'check', public.doc_can('check'), 'site', public.doc_can('website'), 'share', i.kind = 'media' and public.evt_can('share_media'), 'people', public.doc_can('folders')));
end $$;

create or replace function public.doc_words_in(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select t.body from public.doc_text t where t.item_id = p_id and public.doc_sees(p_id);
$$;

-- ============================================================
-- 6. Labels, checks, stars
-- ============================================================
create or replace function public.doc_tidy(a jsonb, max_n int default 30)
returns text[] language sql immutable as $$
  select coalesce(array_agg(t order by o), '{}') from (
    select min(o) as o, min(left(trim(x), 40)) as t from jsonb_array_elements_text(coalesce(a, '[]')) with ordinality e(x, o) where trim(x) <> '' group by lower(left(trim(x), 40)) order by 1 limit max_n) z;
$$;

-- p holds only what should change: {title, summary, type, season, subteam, topics, tags, add_tags, aliases, owner, check_by, audience, people, event, section, pinned, replaced_by}
create or replace function public.doc_label(p_ids uuid[], p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare x uuid; ev uuid;
begin
  if coalesce(cardinality(p_ids), 0) = 0 then return; end if;
  if cardinality(p_ids) > 500 then raise exception 'That''s too many at once. Pick 500 or fewer.'; end if;
  foreach x in array p_ids loop
    if not public.doc_edits(x) then raise exception 'You can''t change the labels on %.', coalesce((select '"' || title || '"' from public.doc_items where id = x and public.doc_sees(id)), 'that doc'); end if;
  end loop;
  if p ? 'pinned' then perform public.doc_need('organize'); end if;
  if p ? 'people' then perform public.doc_need('folders'); end if;
  if p ? 'title' and trim(coalesce(p->>'title', '')) = '' then raise exception 'Give it a title.'; end if;
  ev := nullif(p->>'event', '')::uuid;
  if ev is not null and public.doc_event(ev) is null then raise exception 'Pick an event from the list.'; end if;
  if nullif(p->>'replaced_by', '') is not null and ((p->>'replaced_by')::uuid = any (p_ids) or not public.doc_sees((p->>'replaced_by')::uuid)) then raise exception 'Pick a different doc as the replacement.'; end if;
  update public.doc_items i set
    title = case when p ? 'title' then left(trim(p->>'title'), 300) else i.title end, titled = i.titled or p ? 'title',
    summary = case when p ? 'summary' then nullif(left(trim(p->>'summary'), 500), '') else i.summary end,
    type = case when p ? 'type' then nullif(p->>'type', '') else i.type end,
    season = case when p ? 'season' then nullif(p->>'season', '')::int else i.season end,
    subteam = case when p ? 'subteam' then nullif(p->>'subteam', '') else i.subteam end,
    tags = case when p ? 'tags' then public.doc_tidy(p->'tags') when p ? 'add_tags' then public.doc_tidy(to_jsonb(i.tags) || (p->'add_tags')) else i.tags end,
    aliases = case when p ? 'aliases' then public.doc_tidy(p->'aliases') else i.aliases end,
    owner_id = case when p ? 'owner' then nullif(p->>'owner', '')::uuid else i.owner_id end,
    check_by = case when p ? 'check_by' then nullif(p->>'check_by', '')::date else i.check_by end,
    audience = case when p ? 'audience' then nullif(p->>'audience', '') else i.audience end,
    people = case when p ? 'people' then array(select jsonb_array_elements_text(p->'people')::uuid) else i.people end,
    event_id = case when p ? 'event' then ev else i.event_id end,
    section = case when p ? 'section' then nullif(p->>'section', '') else i.section end,
    pinned = case when p ? 'pinned' then (p->>'pinned')::boolean else i.pinned end,
    replaced_by = case when p ? 'replaced_by' then nullif(p->>'replaced_by', '')::uuid else i.replaced_by end,
    copy_todo = i.copy_todo or i.kind = 'page'
  where i.id = any (p_ids);
  -- Something only some people may see can't stay approved for the public site.
  update public.doc_items i set site_ok = false where i.id = any (p_ids) and i.site_ok and coalesce(i.audience, 'everyone') <> 'everyone';
  if p ? 'topics' then
    delete from public.doc_item_topics where item_id = any (p_ids);
    insert into public.doc_item_topics (item_id, topic_id) select a, t.id from unnest(p_ids) a cross join public.doc_topics t where t.id in (select jsonb_array_elements_text(p->'topics')::uuid);
  end if;
  perform public.doc_reindex(p_ids);
end $$;

create or replace function public.doc_star(p_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.doc_sees(p_id) then raise exception 'That doc isn''t here any more.'; end if;
  if p_on then insert into public.doc_stars (user_id, item_id) values (auth.uid(), p_id) on conflict do nothing;
  else delete from public.doc_stars where user_id = auth.uid() and item_id = p_id; end if;
end $$;

create or replace function public.doc_check(p_id uuid, p_on boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.doc_need('check');
  if not public.doc_sees(p_id) then raise exception 'That doc isn''t here any more.'; end if;
  update public.doc_items set checked_at = case when p_on then now() end, checked_by = case when p_on then auth.uid() end,
    check_by = case when p_on then (current_date + make_interval(months => (select check_months from public.doc_settings where id)))::date else check_by end, copy_todo = copy_todo or kind = 'page'
  where id = p_id;
end $$;

create or replace function public.doc_hide(p_ids uuid[], p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.doc_need('organize');
  -- A hidden file is out of sight for everyone, so bringing it back is for people who run the folders.
  if p_on then
    if exists (select 1 from unnest(p_ids) x where not public.doc_sees(x)) then raise exception 'You can''t hide that.'; end if;
  else perform public.doc_need('folders'); end if;
  update public.doc_items set hidden = p_on where id = any (p_ids) and kind in ('drive', 'media');
end $$;

-- ============================================================
-- 7. Pages and links written here
-- ============================================================
-- p: {id, base, title, summary, body, labels}. id is made in the browser, so pictures can be added before the first save.
-- base is the version the writer started from; saving over someone else's newer version is refused.
create or replace function public.doc_page_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x uuid := (p->>'id')::uuid; i public.doc_items; v public.doc_versions; n int; words text; fresh boolean := false;
begin
  perform public.doc_need('write');
  if jsonb_typeof(p->'body') is distinct from 'object' or length((p->'body')::text) > 400000 then raise exception 'That page is too long to save. Split it into two.'; end if;
  if trim(coalesce(p->>'title', '')) = '' then raise exception 'Give the page a title.'; end if;
  select * into i from public.doc_items where id = x for update;
  if not found then
    insert into public.doc_items (id, kind, title, titled, owner_id, created_by) values (x, 'page', left(trim(p->>'title'), 300), true, auth.uid(), auth.uid()) returning * into i;
    fresh := true;
  elsif i.kind <> 'page' or not public.doc_edits(x) then raise exception 'You can''t edit this page.';
  end if;
  select * into v from public.doc_versions where item_id = x order by doc_versions.n desc limit 1;
  if found and v.n <> coalesce((p->>'base')::int, 0) then
    raise exception 'Someone else saved this page while you were writing. Copy your text, reload the page, and add your changes to theirs.';
  end if;
  if v.n is null or v.body <> p->'body' then
    -- Saves by the same person within ten minutes stay one version.
    if v.saved_by = auth.uid() and v.saved_at > now() - interval '10 minutes' then
      n := v.n + 1;
      update public.doc_versions set body = p->'body', saved_at = now(), n = v.n + 1 where item_id = x and doc_versions.n = v.n;
    else
      n := coalesce(v.n, 0) + 1;
      insert into public.doc_versions (item_id, n, body, saved_by) values (x, n, p->'body', auth.uid());
    end if;
    select string_agg(t #>> '{}', ' ') into words from jsonb_path_query(p->'body', '$.**.text') t;
    insert into public.doc_text (item_id, body) values (x, left(coalesce(words, ''), 50000)) on conflict (item_id) do update set body = excluded.body;
    update public.doc_items set changed_at = now(), changed_by = public.doc_name(auth.uid()), copy_todo = true,
      checked_at = case when public.doc_can('check') then checked_at end, checked_by = case when public.doc_can('check') then checked_by end where id = x;
  else n := v.n; end if;
  update public.doc_items set title = left(trim(p->>'title'), 300), summary = nullif(left(trim(p->>'summary'), 500), '') where id = x;
  if p ? 'labels' then perform public.doc_label(array[x], p->'labels'); else perform public.doc_reindex(array[x]); end if;
  return jsonb_build_object('code', i.code, 'version', n, 'new', fresh);
end $$;

create or replace function public.doc_link_save(p jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare i public.doc_items; u text := trim(p->>'url'); dup public.doc_items;
begin
  perform public.doc_need('write');
  if u !~* '^https?://[^\s/]+\.[^\s]+$' or length(u) > 2000 then raise exception 'Paste the whole address, starting with https://'; end if;
  if trim(coalesce(p->>'title', '')) = '' then raise exception 'Give the link a title.'; end if;
  if p->>'id' is null then
    select d.* into dup from public.doc_items d where (lower(d.url) = lower(u) or (d.drive_id is not null and strpos(u, d.drive_id) > 0)) and d.deleted_at is null and public.doc_sees(d.id) limit 1;
    if found then raise exception 'That link is already here: "%".', dup.title; end if;
    insert into public.doc_items (kind, title, titled, url, owner_id, created_by, changed_by) values ('link', left(trim(p->>'title'), 300), true, u, auth.uid(), auth.uid(), public.doc_name(auth.uid())) returning * into i;
  else
    if not public.doc_edits((p->>'id')::uuid) then raise exception 'You can''t edit this link.'; end if;
    update public.doc_items set url = u, title = left(trim(p->>'title'), 300), changed_at = now(), changed_by = public.doc_name(auth.uid()) where id = (p->>'id')::uuid and kind = 'link' returning * into i;
  end if;
  perform public.doc_label(array[i.id], coalesce(p->'labels', '{}'));
  return i.code;
end $$;

create or replace function public.doc_history(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'at', v.saved_at, 'by', public.doc_name(v.saved_by)) order by v.n desc), '[]') from public.doc_versions v where v.item_id = p_id and public.doc_edits(p_id);
$$;
create or replace function public.doc_version(p_id uuid, p_n int)
returns jsonb language sql stable security definer set search_path = public as $$
  select v.body from public.doc_versions v where v.item_id = p_id and v.n = p_n and public.doc_edits(p_id);
$$;

-- Deleting keeps the row, so it can be put back. Drive files are never deleted from here.
create or replace function public.doc_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.doc_edits(p_id) then raise exception 'You can''t delete this.'; end if;
  update public.doc_items set deleted_at = now(), deleted_by = auth.uid(), site_ok = false, pinned = false, copy_todo = kind = 'page' where id = p_id and kind in ('page', 'link');
  if not found then raise exception 'Files are deleted in Google Drive, not here. You can hide it instead.'; end if;
end $$;

create or replace function public.doc_restore(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  update public.doc_items set deleted_at = null, deleted_by = null, copy_todo = kind = 'page'
   where id = p_id and deleted_at is not null and (public.doc_can('folders') or (public.doc_can('write') and created_by = auth.uid())) returning code into c;
  if c is null then raise exception 'You can''t put that back.'; end if;
  return c;
end $$;

-- ============================================================
-- 8. Topics and the Inbox
-- ============================================================
create or replace function public.doc_topic_save(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare x uuid := nullif(p->>'id', '')::uuid; up uuid := nullif(p->>'parent', '')::uuid;
begin
  perform public.doc_need('organize');
  if trim(coalesce(p->>'name', '')) = '' then raise exception 'Give the topic a name.'; end if;
  if up is not null and (up = x or exists (select 1 from public.doc_topics where id = up and parent_id is not null)) then raise exception 'Topics only go two deep.'; end if;
  if up is not null and exists (select 1 from public.doc_topics where parent_id = x) then raise exception 'That topic has topics inside it, so it has to stay at the top.'; end if;
  begin
    if x is null then
      insert into public.doc_topics (parent_id, name, color, sort) values (up, trim(p->>'name'), coalesce(p->>'color', '#6b1e2a'), coalesce((select max(sort) + 1 from public.doc_topics where parent_id is not distinct from up), 1)) returning id into x;
    else
      update public.doc_topics set parent_id = up, name = trim(p->>'name'), color = coalesce(p->>'color', color) where id = x;
    end if;
  exception when unique_violation then raise exception 'There''s already a topic called "%" there.', trim(p->>'name');
  end;
  perform public.doc_reindex(array(select t.item_id from public.doc_item_topics t join public.doc_topics d on d.id = t.topic_id where x in (d.id, d.parent_id)));
  return x;
end $$;

create or replace function public.doc_topic_move(p_id uuid, p_by int)
returns void language plpgsql security definer set search_path = public as $$
declare up uuid;
begin
  perform public.doc_need('organize');
  select parent_id into up from public.doc_topics where id = p_id;
  with o as (select id, row_number() over (order by sort, name) * 2 + case when id = p_id then sign(p_by) * 3 else 0 end as k from public.doc_topics where parent_id is not distinct from up),
  r as (select id, row_number() over (order by k) as n from o)
  update public.doc_topics t set sort = r.n from r where r.id = t.id;
end $$;

-- Docs keep their other topics; the ones left with none go to the Inbox. They can be moved to another topic instead.
create or replace function public.doc_topic_delete(p_id uuid, p_to uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  perform public.doc_need('organize');
  ids := array(select t.item_id from public.doc_item_topics t join public.doc_topics d on d.id = t.topic_id where p_id in (d.id, d.parent_id));
  if p_to is not null then
    insert into public.doc_item_topics (item_id, topic_id) select distinct i, p_to from unnest(ids) i on conflict do nothing;
  end if;
  delete from public.doc_topics where id = p_id;
  perform public.doc_reindex(ids);
end $$;

create or replace function public.doc_inbox()
returns jsonb language sql stable security definer set search_path = public as $$
  with w as materialized (select * from public.doc_inbox_ids())
  select jsonb_build_object(
    'topic', (select coalesce(jsonb_agg(public.doc_row(i) || jsonb_build_object('folder', i.path) order by i.changed_at desc), '[]') from (select i.* from public.doc_items i join w on w.id = i.id and w.why = 'topic' order by i.changed_at desc limit 100) i),
    'topic_n', (select count(*) from w where why = 'topic'),
    'check', (select coalesce(jsonb_agg(public.doc_row(i) order by i.check_by nulls last, i.changed_at), '[]') from (select i.* from public.doc_items i join w on w.id = i.id and w.why = 'check' order by i.check_by nulls last, i.changed_at limit 100) i),
    'check_n', (select count(*) from w where why = 'check'),
    -- Files that left Drive in the last month, for people who could see them there.
    'gone', case when public.doc_can('organize') then (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'mime', i.mime, 'kind', i.kind, 'name', i.name, 'folder', i.path, 'at', i.gone_at) order by i.gone_at desc), '[]')
        from (select i.* from public.doc_items i join public.doc_folders f on f.id = i.folder_id join public.profiles p on p.id = auth.uid()
               where i.gone_at > now() - interval '30 days' and not i.hidden and f.is_on and (public.doc_aud(f.audience, p.role) or p.id = any (f.people)) and public.doc_aud(i.audience, p.role) and i.kind <> 'media'
               order by i.gone_at desc limit 50) i) else '[]'::jsonb end);
$$;

-- ============================================================
-- 9. Photos and video
-- ============================================================
-- p: {q, season, event, what, tag, share, album, logos, site: 'on'|'todo', limit, offset}. The same picture saved twice shows once.
create or replace function public.doc_media(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q text := trim(coalesce(p->>'q', '')); lim int := least(greatest(coalesce((p->>'limit')::int, 60), 1), 200); off int := greatest(coalesce((p->>'offset')::int, 0), 0); res jsonb;
begin
  if not public.doc_can('open_app') then return null; end if;
  with hit as materialized (
    select m.item as id from public.doc_match(q) m where q <> '' union all select v.id from public.doc_visible() v(id) where q = ''
  ), every as materialized (
    select distinct on (coalesce(i.md5, i.id::text)) i.* from hit h join public.doc_items i on i.id = h.id where i.kind = 'media' and i.logo = coalesce((p->>'logos')::boolean, i.logo)
     order by coalesce(i.md5, i.id::text), (i.event_id is null), i.created_at
  ), f as materialized (
    select * from every i
     where (p->>'season' is null or i.season = (p->>'season')::int) and (p->>'event' is null or i.event_id = (p->>'event')::uuid)
       and (p->>'what' is null or i.mime like (p->>'what') || '/%') and (p->>'tag' is null or p->>'tag' = any (i.tags))
       and (not coalesce((p->>'share')::boolean, false) or i.share_ok)
       and (p->>'album' is null or exists (select 1 from public.doc_album_items a where a.album_id = (p->>'album')::uuid and a.item_id = i.id))
       and (p->>'site' is null or (p->>'site' = 'on' and i.site_ok) or (p->>'site' = 'todo' and i.share_ok and not i.site_ok))
  ), g as (
    -- Photos from one event stay together, newest event first.
    select f.id, row_number() over (order by coalesce(e.starts_at::timestamp, f.taken_at, f.created_at::timestamp)::date desc, f.event_id, f.parent, f.taken_at, f.name, f.id) as n
      from f left join public.evt_events e on e.id = f.event_id
  )
  select jsonb_build_object('total', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(public.doc_photo(i) order by g.n) from g join public.doc_items i on i.id = g.id where g.n > off and g.n <= off + lim), '[]'),
    'seasons', (select coalesce(jsonb_agg(distinct season), '[]') from every where season > 0),
    'tags', (select coalesce(jsonb_agg(t order by t), '[]') from (select distinct unnest(tags) as t from every) z),
    'events', (select coalesce(jsonb_agg(x.e order by x.e->>'at' desc), '[]') from (select public.doc_event(event_id) as e from every where event_id is not null group by event_id) x where x.e is not null))
  into res;
  return res;
end $$;

-- Events someone can label a photo or doc with.
create or replace function public.doc_events()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.doc_event(e.id) order by e.starts_at desc), '[]') from public.evt_events e
   where public.doc_can('write') and e.status not in ('pitch','declined','cancelled') and (e.signup_scope <> 'invite' or public.evt_visible(e.id));
$$;

create or replace function public.doc_albums_list()
returns jsonb language sql stable security definer set search_path = public as $$
  with seen as materialized (select v.id from public.doc_visible() v(id))
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'mine', a.created_by = auth.uid() or public.doc_can('organize'), 'by', public.doc_name(a.created_by),
      'n', (select count(*) from public.doc_album_items x join seen on seen.id = x.item_id where x.album_id = a.id),
      'thumbs', (select coalesce(jsonb_agg(t.thumb), '[]') from (select i.thumb from public.doc_album_items x join seen on seen.id = x.item_id join public.doc_items i on i.id = x.item_id where x.album_id = a.id and i.thumb is not null order by x.added_at limit 4) t)) order by a.name), '[]')
    from public.doc_albums a where public.doc_can('open_app');
$$;

create or replace function public.doc_album_save(p_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare x uuid;
begin
  perform public.doc_need('write');
  if trim(coalesce(p_name, '')) = '' then raise exception 'Give the album a name.'; end if;
  if p_id is null then insert into public.doc_albums (name, created_by) values (left(trim(p_name), 80), auth.uid()) returning id into x;
  else update public.doc_albums set name = left(trim(p_name), 80) where id = p_id and (created_by = auth.uid() or public.doc_can('organize')) returning id into x; end if;
  if x is null then raise exception 'You can''t rename that album.'; end if;
  return x;
end $$;

create or replace function public.doc_album_put(p_id uuid, p_items uuid[], p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.doc_need('write');
  if not exists (select 1 from public.doc_albums where id = p_id and (p_on or created_by = auth.uid() or public.doc_can('organize'))) then raise exception 'You can''t change that album.'; end if;
  if p_on then insert into public.doc_album_items (album_id, item_id) select p_id, i.id from public.doc_items i where i.id = any (p_items) and i.kind = 'media' and public.doc_sees(i.id) on conflict do nothing;
  else delete from public.doc_album_items where album_id = p_id and item_id = any (p_items); end if;
end $$;

create or replace function public.doc_album_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.doc_need('write');
  delete from public.doc_albums where id = p_id and (created_by = auth.uid() or public.doc_can('organize'));
  if not found then raise exception 'You can''t delete that album.'; end if;
end $$;

-- "OK to share" is the mark Team Events already uses, so both apps always agree.
create or replace function public.doc_share(p_ids uuid[], p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.evt_can('share_media') or not public.doc_can('open_app') then raise exception 'Only mentors and Leads can mark media OK to share.'; end if;
  if exists (select 1 from unnest(p_ids) x where not public.doc_sees(x)) then raise exception 'That photo isn''t here any more.'; end if;
  update public.doc_items set share_ok = p_on, share_by = auth.uid(), site_ok = site_ok and p_on where id = any (p_ids) and kind = 'media';
  update public.evt_media m set share_ok = p_on, share_set_by = auth.uid() from public.doc_items i where i.id = any (p_ids) and i.drive_id = m.drive_file_id and m.share_ok is distinct from p_on;
end $$;

create or replace function public.doc_from_evt()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.doc_items set share_ok = new.share_ok, share_by = new.share_set_by, event_id = coalesce(event_id, new.event_id), site_ok = site_ok and new.share_ok
   where drive_id = new.drive_file_id and (share_ok, event_id) is distinct from (new.share_ok, coalesce(event_id, new.event_id));
  return null;
end $$;
drop trigger if exists doc_from_evt on public.evt_media;
create trigger doc_from_evt after insert or update of share_ok on public.evt_media for each row execute function public.doc_from_evt();

-- Approving for the public site. Photos and video need p_release: everyone shown has a media release.
create or replace function public.doc_site(p_ids uuid[], p_on boolean, p_release boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare bad text;
begin
  perform public.doc_need('website');
  if exists (select 1 from unnest(p_ids) x where not public.doc_sees(x)) then raise exception 'One of those isn''t here any more.'; end if;
  if p_on then
    select i.title into bad from public.doc_items i left join public.doc_folders f on f.id = i.folder_id where i.id = any (p_ids)
      and (coalesce(f.no_website, false) or coalesce(f.audience, 'everyone') <> 'everyone' or coalesce(i.audience, 'everyone') <> 'everyone') limit 1;
    if bad is not null then raise exception '"%" isn''t open to the whole team, so it can''t go on the website.', bad; end if;
    if not p_release and exists (select 1 from public.doc_items where id = any (p_ids) and kind = 'media') then raise exception 'Confirm that everyone shown has a media release.'; end if;
  end if;
  update public.doc_items i set site_ok = p_on, site_by = auth.uid(), site_at = now(),
    share_ok = i.share_ok or (p_on and i.kind = 'media'), share_by = case when p_on and i.kind = 'media' and not i.share_ok then auth.uid() else i.share_by end,
    site_version = case when p_on then coalesce((select max(v.n)::text from public.doc_versions v where v.item_id = i.id), i.md5, i.changed_at::text) end
  where i.id = any (p_ids);
  if p_on then update public.evt_media m set share_ok = true, share_set_by = auth.uid() from public.doc_items i where i.id = any (p_ids) and i.drive_id = m.drive_file_id and not m.share_ok; end if;
end $$;

create or replace function public.doc_site_docs()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.doc_row(i) || jsonb_build_object('site_by', public.doc_name(i.site_by), 'site_at', i.site_at,
      'newer', i.site_version is distinct from coalesce((select max(v.n)::text from public.doc_versions v where v.item_id = i.id), i.md5, i.changed_at::text)) order by i.site_at desc), '[]')
    from public.doc_visible() v(id) join public.doc_items i on i.id = v.id where i.site_ok and i.kind <> 'media' and public.doc_can('website');
$$;

-- ============================================================
-- 10. Folders and settings
-- ============================================================
create or replace function public.doc_admin()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.doc_need('folders');
  return (select jsonb_build_object(
    'folders', (select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object('files', (select count(*) from public.doc_items i where i.folder_id = f.id and i.gone_at is null),
        'hidden', (select count(*) from public.doc_items i where i.folder_id = f.id and i.gone_at is null and i.hidden),
        'reading', exists (select 1 from public.doc_dirs d where d.crawled_at is null and (public.doc_place(d.id)).rule = f.id)) order by f.path), '[]') from public.doc_folders f),
    'drive', (select jsonb_build_object('connected', d.refresh_token_enc is not null, 'error', d.last_error) from public.evt_drive d limit 1),
    'settings', to_jsonb(s) - 'id' - 'busy_until' - 'csv_file',
    'todo', jsonb_build_object('folders', (select count(*) from public.doc_dirs where crawled_at is null),
      'text', (select count(*) from public.doc_items i join public.doc_folders f on f.id = i.folder_id where f.is_on and i.text_state = 'todo' and i.gone_at is null),
      'thumbs', (select count(*) from public.doc_items i join public.doc_folders f on f.id = i.folder_id where f.is_on and i.thumb_state = 'todo' and i.gone_at is null),
      'copies', case when s.copies_on then (select count(*) from public.doc_items where copy_todo) else 0 end),
    'bytes', (select sum(pg_total_relation_size(c.oid)) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'doc\_%'),
    'deleted', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'kind', i.kind, 'at', i.deleted_at, 'by', public.doc_name(i.deleted_by)) order by i.deleted_at desc), '[]') from (select * from public.doc_items where deleted_at is not null order by deleted_at desc limit 100) i))
    from public.doc_settings s where s.id);
end $$;

create or replace function public.doc_folder_save(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare x uuid := nullif(p->>'id', '')::uuid; was public.doc_folders;
begin
  perform public.doc_need('folders');
  if x is null then
    if p->>'drive_id' in (select unnest(array[copies_dir, private_dir]) from public.doc_settings where id) then raise exception 'That''s where the portal saves its copies, so it can''t be shown here too.'; end if;
    insert into public.doc_folders (drive_id, shared_drive, name, path, added_by) values (p->>'drive_id', nullif(p->>'shared_drive', ''), left(p->>'name', 200), left(p->>'path', 500), auth.uid())
      on conflict (drive_id) do nothing returning id into x;
    if x is null then raise exception 'That folder is already on the list.'; end if;
    insert into public.doc_dirs (id, name) values (p->>'drive_id', left(p->>'name', 200)) on conflict (id) do update set crawled_at = null;
  end if;
  select * into was from public.doc_folders where id = x for update;
  if not found then raise exception 'That folder isn''t on the list any more.'; end if;
  update public.doc_folders f set
    is_on = coalesce((p->>'is_on')::boolean, f.is_on), audience = coalesce(p->>'audience', f.audience),
    people = case when p ? 'people' then array(select jsonb_array_elements_text(p->'people')::uuid) else f.people end,
    feeds = coalesce(p->>'feeds', f.feeds), topic_id = case when p ? 'topic_id' then nullif(p->>'topic_id', '')::uuid else f.topic_id end,
    type = case when p ? 'type' then nullif(p->>'type', '') else f.type end, season = case when p ? 'season' then nullif(p->>'season', '')::int else f.season end,
    season_from_name = coalesce((p->>'season_from_name')::boolean, f.season_from_name), pin = coalesce((p->>'pin')::boolean, f.pin), no_website = coalesce((p->>'no_website')::boolean, f.no_website)
  where f.id = x;
  perform public.doc_refile(x);
  -- Take back website approvals the new rule doesn't allow.
  update public.doc_items i set site_ok = false from public.doc_folders f where f.id = x and i.folder_id = x and i.site_ok and (f.no_website or f.audience <> 'everyone' or not f.is_on);
  return x;
end $$;

-- Fill in what the folder's rule says, only where nobody has labeled the file yet.
create or replace function public.doc_refile(p_folder uuid)
returns void language plpgsql security definer set search_path = public as $$
declare f public.doc_folders; ids uuid[];
begin
  select * into f from public.doc_folders where id = p_folder;
  ids := array(select id from public.doc_items where folder_id = p_folder);
  if f.topic_id is not null then
    insert into public.doc_item_topics (item_id, topic_id) select i.id, f.topic_id from public.doc_items i where i.folder_id = f.id and i.kind = 'drive' and not exists (select 1 from public.doc_item_topics t where t.item_id = i.id) on conflict do nothing;
  end if;
  update public.doc_items i set type = coalesce(i.type, case when i.kind = 'drive' then f.type end),
    season = coalesce(i.season, case when f.season_from_name then public.doc_year(concat_ws(' / ', i.path, i.name)) end, f.season),
    pinned = i.pinned or (f.pin and i.kind = 'drive'), logo = f.feeds = 'logos' and i.kind = 'media'
  where i.folder_id = f.id;
  perform public.doc_reindex(ids);
end $$;

create or replace function public.doc_folder_remove(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.doc_need('folders');
  delete from public.doc_folders where id = p_id;
  perform public.doc_relocate();
end $$;

-- What a folder holds, on or off, so a Lead can look before turning it on.
create or replace function public.doc_folder_files(p_id uuid, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.doc_need('folders');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'name', i.name, 'mime', i.mime, 'kind', i.kind, 'path', i.path, 'hidden', i.hidden, 'url', i.url) order by i.hidden desc, i.path, i.title), '[]')
    from (select * from public.doc_items where folder_id = p_id and gone_at is null order by hidden desc, path, title limit 200 offset p_offset) i);
end $$;

create or replace function public.doc_settings_save(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.doc_need('folders');
  update public.doc_settings set copies_on = coalesce((p->>'copies_on')::boolean, copies_on), check_months = coalesce((p->>'check_months')::int, check_months) where id;
end $$;

-- ============================================================
-- 11. Only for the server: what the Drive check found
-- ============================================================
create or replace function public.doc_year(t text)
returns int language sql immutable as $$ select nullif(substring(t from '(?:^|[^0-9])(20[0-9]{2})(?:[^0-9]|$)'), '')::int $$;

-- The rule a Drive folder falls under (the nearest chosen folder at or above it) and its path below that folder.
do $$
begin
  if to_regtype('public.doc_spot') is null then create type public.doc_spot as (rule uuid, path text); end if;
end $$;
create or replace function public.doc_place(p_dir text)
returns public.doc_spot language sql stable security definer set search_path = public as $$
  with recursive up as (
    select d.id, d.parent, d.name, 1 as n, d.name as path from public.doc_dirs d where d.id = p_dir
    union all
    select d.id, d.parent, d.name, up.n + 1, d.name || ' / ' || up.path from up join public.doc_dirs d on d.id = up.parent
     where up.n < 25 and not exists (select 1 from public.doc_folders f where f.drive_id = up.id)
  )
  select row(f.id, left(up.path, 500))::public.doc_spot from up join public.doc_folders f on f.drive_id = up.id
   where not exists (select 1 from up u join public.doc_settings s on s.id where u.id in (s.copies_dir, s.private_dir))
   order by up.n limit 1;
$$;

-- p: [{id, name, mime, size, parent, md5, link, taken, width, height, seconds, created, modified, who}]. Returns how many are in the index.
create or replace function public.doc_ingest(p jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare x record; spot public.doc_spot; f public.doc_folders; k text; i public.doc_items; m public.evt_media; ev uuid; n int := 0; readable boolean; touched uuid[] := '{}';
begin
  for x in select * from jsonb_to_recordset(p) as r(id text, name text, mime text, size bigint, parent text, md5 text, link text, taken timestamp, width int, height int, seconds int, created timestamptz, modified timestamptz, who text) loop
    spot := public.doc_place(x.parent);
    select * into f from public.doc_folders where id = (spot).rule;
    k := case when x.mime ~ '^(image|video)/' then 'media' else 'drive' end;
    if f.id is null or (f.feeds = 'media' and k = 'drive') or x.mime in ('application/vnd.google-apps.shortcut', 'application/vnd.google-apps.folder')
       or x.name ~* '^(~\$|\.|desktop\.ini$|thumbs\.db$)' then
      update public.doc_items set gone_at = coalesce(gone_at, now()) where drive_id = x.id;
      continue;
    end if;
    readable := x.mime in ('application/vnd.google-apps.document', 'application/vnd.google-apps.spreadsheet', 'application/vnd.google-apps.presentation');
    select * into m from public.evt_media where drive_file_id = x.id;
    ev := m.event_id;
    if ev is null then select e.id into ev from public.evt_events e where e.drive_folder_id = x.parent and k = 'media' order by e.starts_at desc limit 1; end if;
    insert into public.doc_items as d (kind, title, name, mime, size, md5, drive_id, folder_id, parent, path, url, type, season, pinned, logo, event_id, share_ok, share_by, taken_at, width, height, seconds,
        text_state, thumb_state, created_at, changed_at, changed_by)
    values (k, left(coalesce(nullif(trim(case when k = 'media' or x.mime not like 'application/vnd.google-apps.%' then regexp_replace(x.name, '\.[A-Za-z0-9]{1,5}$', '') else x.name end), ''), 'Untitled'), 300), left(x.name, 300), x.mime, x.size, x.md5, x.id, f.id, x.parent, (spot).path, x.link,
        case when k = 'drive' then f.type end, coalesce(case when f.season_from_name then public.doc_year(concat_ws(' / ', (spot).path, x.name)) end, f.season), f.pin and k = 'drive', f.feeds = 'logos' and k = 'media',
        ev, coalesce(m.share_ok, false), m.share_set_by, coalesce(x.taken, x.created at time zone 'America/Chicago'), x.width, x.height, x.seconds,
        case when readable then 'todo' else 'none' end, case when k = 'media' then 'todo' else 'none' end, coalesce(x.created, now()), coalesce(x.modified, now()), left(x.who, 100))
    on conflict (drive_id) do update set
        title = case when d.titled then d.title else excluded.title end, name = excluded.name, mime = excluded.mime, kind = excluded.kind, size = excluded.size, md5 = excluded.md5, folder_id = excluded.folder_id, parent = excluded.parent, path = excluded.path, url = excluded.url,
        season = coalesce(d.season, excluded.season), logo = excluded.logo, event_id = coalesce(d.event_id, excluded.event_id), width = excluded.width, height = excluded.height, seconds = excluded.seconds, gone_at = null,
        text_state = case when excluded.text_state = 'todo' and (d.changed_at <> excluded.changed_at or d.text_state = 'none') then 'todo' else d.text_state end, text_tries = case when d.changed_at <> excluded.changed_at then 0 else d.text_tries end,
        thumb_state = case when excluded.thumb_state = 'todo' and (d.md5 is distinct from excluded.md5 or d.thumb_state = 'none') then 'todo' else d.thumb_state end, thumb_tries = case when d.md5 is distinct from excluded.md5 then 0 else d.thumb_tries end,
        changed_at = excluded.changed_at, changed_by = excluded.changed_by
    returning * into i;
    if k = 'drive' and f.topic_id is not null and not exists (select 1 from public.doc_item_topics where item_id = i.id) then
      insert into public.doc_item_topics (item_id, topic_id) values (i.id, f.topic_id) on conflict do nothing;
    end if;
    touched := touched || i.id; n := n + 1;
  end loop;
  perform public.doc_reindex(touched);
  return n;
end $$;

-- After a folder was renamed, moved or dropped from the list, place everything again.
create or replace function public.doc_relocate()
returns void language plpgsql security definer set search_path = public as $$
begin
  with d as (select z.parent, public.doc_place(z.parent) as s from (select distinct parent from public.doc_items where parent is not null) z)
  update public.doc_items i set folder_id = coalesce((d.s).rule, i.folder_id), path = coalesce((d.s).path, i.path), gone_at = case when (d.s).rule is null then coalesce(i.gone_at, now()) else i.gone_at end
    from d where d.parent = i.parent and ((d.s).rule is distinct from i.folder_id or (d.s).path is distinct from i.path);
  delete from public.doc_dirs where (public.doc_place(id)).rule is null;
end $$;

-- A folder was read: p_dirs = [{id, name}] inside it, p_seen = the ids of its files. Anything else it used to hold has left.
create or replace function public.doc_dir_read(p_dir text, p_dirs jsonb, p_seen text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.doc_dirs (id, parent, name) select x.id, p_dir, left(x.name, 200) from jsonb_to_recordset(p_dirs) as x(id text, name text)
   where not exists (select 1 from public.doc_settings s where s.id and x.id in (s.copies_dir, s.private_dir))
  on conflict (id) do update set parent = excluded.parent, name = excluded.name;
  update public.doc_items set gone_at = now() where parent = p_dir and gone_at is null and drive_id <> all (p_seen);
  update public.doc_dirs set crawled_at = now() where id = p_dir;
end $$;

create or replace function public.doc_put_text(p_id uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.doc_text (item_id, body) values (p_id, left(coalesce(p_body, ''), 50000)) on conflict (item_id) do update set body = excluded.body;
  update public.doc_items set text_state = 'done' where id = p_id;
  perform public.doc_reindex(array[p_id]);
end $$;

-- One Drive check at a time.
create or replace function public.doc_lock(p_seconds int)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.doc_settings set busy_until = case when p_seconds > 0 then now() + make_interval(secs => p_seconds) end where id and (p_seconds <= 0 or busy_until is null or busy_until < now());
  return found;
end $$;

-- Drive access the app gave to people who may no longer see the doc.
create or replace function public.doc_stale_shares()
returns setof public.doc_shares language sql stable security definer set search_path = public as $$
  select s.* from public.doc_shares s where not public.doc_sees(s.item_id, s.user_id) limit 50;
$$;

-- ============================================================
-- 12. Pictures (private bucket 'documentation': pages/{doc}/{uuid}.jpg, thumbs/{doc}/{hash}.jpg)
-- ============================================================
create or replace function public.doc_file_can(p_name text, p_op text)
returns boolean language sql stable security definer set search_path = public as $$
  select case p_op
    when 'select' then public.doc_sees(public.funding_path_id(p_name, 'thumbs')) or public.doc_sees(public.funding_path_id(p_name, 'pages'))
      or (public.doc_can('write') and public.funding_path_id(p_name, 'pages') is not null and not exists (select 1 from public.doc_items where id = public.funding_path_id(p_name, 'pages')))
    when 'insert' then public.doc_can('write') and public.funding_path_id(p_name, 'pages') is not null
      and (public.doc_edits(public.funding_path_id(p_name, 'pages')) or not exists (select 1 from public.doc_items where id = public.funding_path_id(p_name, 'pages')))
    else false end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('documentation', 'documentation', false, 5242880, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "documentation read" on storage.objects;
create policy "documentation read" on storage.objects for select to authenticated using (bucket_id = 'documentation' and public.doc_file_can(name, 'select'));
drop policy if exists "documentation upload" on storage.objects;
create policy "documentation upload" on storage.objects for insert to authenticated with check (bucket_id = 'documentation' and public.doc_file_can(name, 'insert'));

insert into public.file_rules (bucket, max_bytes, mime_types) values ('documentation', 5242880, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (bucket) do update set max_bytes = excluded.max_bytes, mime_types = excluded.mime_types;

-- 0075's file_can(), plus the 'documentation' bucket. If 0044, 0066 or 0075 is ever run again, run this file again after it.
create or replace function public.file_can(p_bucket text, p_name text, p_op text)
returns boolean language sql stable security invoker set search_path = public as $$
  select coalesce(p_op in ('select', 'insert', 'delete') and case p_bucket
    when 'avatars' then public.can_edit_profile(public.avatar_owner(p_name))

    when 'funding' then case p_op
      when 'select' then public.funding_can_view_item(public.funding_path_id(p_name, 'items'))
        or (public.funding_path_id(p_name, 'funders') is not null and public.funding_can('view'))
      when 'insert' then public.funding_can_edit_item(public.funding_path_id(p_name, 'items'))
        or (public.funding_path_id(p_name, 'funders') is not null and public.funding_can('manage_funders'))
      else public.funding_can('delete') end

    when 'finance' then case p_op
      when 'select' then public.fin_can_see_expense(public.funding_path_id(p_name, 'receipts'))
      else public.fin_can_attach_expense(public.funding_path_id(p_name, 'receipts')) end

    when 'purchases' then case p_op
      when 'select' then public.pur_can_see(public.funding_path_id(p_name, 'requests'))
        or (public.funding_path_id(p_name, 'orders') is not null and (public.pur_can('order') or public.pur_can('view_all')))
        or (public.funding_path_id(p_name, 'vendors') is not null and (public.pur_can('order') or public.pur_can('manage_vendors')))
      else public.pur_can_attach(public.funding_path_id(p_name, 'requests'))
        or (public.funding_path_id(p_name, 'orders') is not null and public.pur_can('order'))
        or (public.funding_path_id(p_name, 'vendors') is not null and public.pur_can('manage_vendors')) end

    when 'training' then case p_op
      when 'select' then (split_part(p_name, '/', 1) <> 'evidence' and public.is_active_member())
        or public.trn_evidence_ok(p_name, false)
      when 'insert' then public.trn_can_edit(public.funding_path_id(p_name, 'modules'))
        or public.trn_evidence_ok(p_name, true)
      else public.trn_can_edit(public.funding_path_id(p_name, 'modules')) end

    when 'attendance' then (storage.foldername(p_name))[1] = auth.uid()::text

    when 'inventory' then case p_op
      when 'select' then public.inv_can('open_app')
      when 'insert' then public.inv_can('edit_parts') or public.inv_can('request_edits') or public.inv_can('add_parts')
      else public.inv_can('edit_parts') end

    when 'tasks' then case p_op
      when 'select' then public.tsk_sees_task(public.funding_path_id(p_name, 'tasks'))
      when 'insert' then public.tsk_works(public.funding_path_id(p_name, 'tasks'))
      else false end

    when 'scouting' then case p_op
      when 'select' then public.sct_can('see_data')
      when 'insert' then public.sct_can('open_app') and public.funding_path_id(p_name, 'events') is not null
      else false end

    when 'documentation' then public.doc_file_can(p_name, p_op)

    else false end, false);
$$;

-- ============================================================
-- 13. Who may call what
-- ============================================================
do $$
declare t text;
begin
  foreach t in array array['doc_perms','doc_role_defaults','doc_perm_overrides','doc_topics','doc_folders','doc_dirs','doc_items','doc_item_topics','doc_text','doc_versions','doc_stars','doc_albums','doc_album_items',
    'doc_searches','doc_shares','doc_copies','doc_settings','doc_drives'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
drop policy if exists "read perms" on public.doc_perms;
create policy "read perms" on public.doc_perms for select using (public.is_active_member());
drop policy if exists "read role defaults" on public.doc_role_defaults;
create policy "read role defaults" on public.doc_role_defaults for select using (public.is_active_member());
drop policy if exists "edit role defaults" on public.doc_role_defaults;
create policy "edit role defaults" on public.doc_role_defaults for all
  using (public.doc_can('manage_permissions') and role_key <> 'team_admin') with check (public.doc_can('manage_permissions') and role_key <> 'team_admin');
drop policy if exists "read overrides" on public.doc_perm_overrides;
create policy "read overrides" on public.doc_perm_overrides for select using (user_id = auth.uid() or public.doc_can('manage_permissions'));
drop policy if exists "edit overrides" on public.doc_perm_overrides;
create policy "edit overrides" on public.doc_perm_overrides for all
  using (public.doc_can('manage_permissions')) with check (public.doc_can('manage_permissions'));

do $$
declare f record;
  member_fns text[] := array['doc_can','doc_sees','doc_edits','doc_file_can','doc_boot','doc_home','doc_list','doc_log_search','doc_get','doc_words_in','doc_label','doc_star','doc_check','doc_hide','doc_page_save','doc_link_save',
    'doc_history','doc_version','doc_delete','doc_restore','doc_topic_save','doc_topic_move','doc_topic_delete','doc_inbox','doc_inbox_count','doc_media','doc_events','doc_albums_list','doc_album_save','doc_album_put',
    'doc_album_delete','doc_share','doc_site','doc_site_docs','doc_admin','doc_folder_save','doc_folder_remove','doc_folder_files','doc_settings_save'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'doc\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (member_fns) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
