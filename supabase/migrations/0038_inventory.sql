-- Inventory app (portal /portal/inventory). See design_Docs/Inventory App Design.md.
-- Run after 0028_job_schedule.sql (0029 is reserved for Attendance). Safe to run more than once.
--
-- Vercel CPU: the Inventory pages are thin shells, and the browser reads and writes through
-- the functions below with the signed-in Supabase client. Every stock change goes through a
-- security definer function (inv_move, inv_transfer, inv_cut, inv_build_assembly, ...) that
-- checks permissions and writes the inv_moves ledger, so the rules can't be skipped from the
-- browser and no Next.js server action sits in the stock, search or scan path.

do $$
begin
  if to_regclass('public.pur_lines') is null or to_regprocedure('public.claim_daily_job(text,integer)') is null then
    raise exception 'Run 0014_purchases.sql and 0028_job_schedule.sql first.';
  end if;
end $$;

create extension if not exists pg_trgm;

-- ============================================================
-- 1. Permissions (same shape as Purchases; open_app gates the rest)
-- ============================================================
create table if not exists public.inv_perms (
  key text primary key,
  label text not null,
  description text not null,
  grp text not null check (grp in ('seeing','working','running')),
  sort int not null default 0
);

insert into public.inv_perms (key, label, description, grp, sort) values
  ('open_app',          'Open app',          'See Inventory in the app list, search, scan and check stock. Without it, every other Inventory permission is off', 'seeing', 5),
  ('move_stock',        'Add and take',      'Add, take, cut, move and recount stock', 'working', 10),
  ('allocate',          'Allocate',          'Reserve stock for builds, use and release allocations, create builds', 'working', 20),
  ('request_edits',     'Ask for edits',     'Send part detail changes and new-part suggestions for approval', 'working', 30),
  ('edit_parts',        'Edit parts',        'Change part details directly, without approval', 'working', 40),
  ('add_parts',         'Add parts',         'Create new parts', 'working', 50),
  ('delete_parts',      'Delete parts',      'Archive parts (history is kept)', 'working', 60),
  ('approve_edits',     'Approve edits',     'Approve student edit requests (student leaders: their own subteam''s parts only)', 'working', 70),
  ('manage_locations',  'Locations',         'Add and edit locations, colors and labels', 'working', 80),
  ('undo_moves',        'Undo any change',   'Reverse anyone''s stock change from History', 'running', 90),
  ('export',            'Export',            'Download CSV of parts and history', 'running', 100),
  ('manage_categories', 'Categories',        'Edit categories and their spec columns, and edit Locked parts', 'running', 110),
  ('settings',          'Settings',          'Low-stock rule, alerts, cut stock settings, default dashboard', 'running', 120),
  ('manage_permissions','Permissions',       'Edit this permission grid and per-person overrides', 'running', 130)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

create table if not exists public.inv_role_defaults (
  role_key text not null check (role_key in ('student','student_leader','mentor','mentor_business','parent','lead','lead_finance','team_admin')),
  perm text not null references public.inv_perms(key) on delete cascade,
  primary key (role_key, perm)
);

insert into public.inv_role_defaults (role_key, perm)
select r, p from (values
  ('parent','open_app'),
  ('student','open_app'), ('student','move_stock'), ('student','allocate'), ('student','request_edits'),
  ('student_leader','open_app'), ('student_leader','move_stock'), ('student_leader','allocate'), ('student_leader','request_edits'),
  ('student_leader','edit_parts'), ('student_leader','add_parts'), ('student_leader','delete_parts'), ('student_leader','approve_edits'),
  ('student_leader','export')
) as v(r, p)
on conflict do nothing;

-- Mentors: everything a student leader has, plus locations. Leads: everything but permissions.
insert into public.inv_role_defaults (role_key, perm)
select r.k, pp.key from (values ('mentor'), ('mentor_business')) as r(k)
cross join public.inv_perms pp
where pp.key in ('open_app','move_stock','allocate','request_edits','edit_parts','add_parts','delete_parts','approve_edits','export','manage_locations')
on conflict do nothing;

insert into public.inv_role_defaults (role_key, perm)
select r.k, pp.key from (values ('lead'), ('lead_finance'), ('team_admin')) as r(k)
cross join public.inv_perms pp
where pp.key <> 'manage_permissions' or r.k in ('lead','team_admin')
on conflict do nothing;

create table if not exists public.inv_perm_overrides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  perm text not null references public.inv_perms(key) on delete cascade,
  allow boolean not null,
  note text,
  expires_on date,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, perm)
);

create or replace function public.inv_has(want text, p public.profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select o.allow from public.inv_perm_overrides o
      where o.user_id = p.id and o.perm = want
        and (o.expires_on is null or o.expires_on >= current_date)),
    exists (select 1 from public.inv_role_defaults d
             where d.role_key = public.funding_role_key(p) and d.perm = want));
$$;

create or replace function public.inv_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else public.inv_has('open_app', p) and public.inv_has(want, p)
    end
    from public.profiles p where p.id = uid
  ), false);
$$;

create or replace function public.inv_my_perms(uid uuid default auth.uid())
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(pp.key order by pp.sort), '{}')
  from public.inv_perms pp
  where public.inv_can(pp.key, uid);
$$;

-- ============================================================
-- 2. Settings
-- ============================================================
create table if not exists public.inv_settings (
  id boolean primary key default true check (id),
  buffer_pct numeric(5,2) not null default 20 check (buffer_pct between 0 and 100),
  buffer_min numeric(10,2) not null default 1 check (buffer_min >= 0),
  kerf numeric(8,4) not null default 0.125 check (kerf >= 0 and kerf <= 1),
  scrap_len numeric(8,3) not null default 6 check (scrap_len >= 0),
  scrap_side numeric(8,3) not null default 6 check (scrap_side >= 0),
  alerts_frequent boolean not null default false,
  require_approval boolean not null default true,
  default_dashboard jsonb not null default '[{"type":"recent","size":"compact"},{"type":"low_stock","size":"tall"},{"type":"active_pos","size":"compact"},{"type":"fav_parts","size":"compact"}]',
  catalog_version int not null default 1,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.inv_settings (id) values (true) on conflict do nothing;

alter table public.notification_prefs add column if not exists inv_email boolean not null default true;
alter table public.notification_prefs add column if not exists inv_push boolean not null default true;

-- ============================================================
-- 3. Categories, locations, parts
-- ============================================================
create table if not exists public.inv_categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.inv_categories(id) on delete restrict,
  name text not null check (length(name) between 1 and 80),
  icon text,
  sort int not null default 0,
  default_shape text not null default 'none'
    check (default_shape in ('none','sheet','bar','round','fastener','spacer','gear','linear')),
  -- Ordered spec columns: [{key, label, type: text|number|choice|bool, unit, choices: [], in_table: bool}]
  fields jsonb not null default '[]' check (jsonb_typeof(fields) = 'array'),
  subteam text,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists inv_categories_parent on public.inv_categories(parent_id);

create table if not exists public.inv_locations (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.inv_locations(id) on delete restrict,
  code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,15}$'),
  name text not null check (length(name) between 1 and 80),
  color text check (color is null or color in ('blue','purple','green','red','orange','yellow','teal','pink','gray','black')),
  sort int not null default 0,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists inv_locations_code on public.inv_locations (upper(code));
create index if not exists inv_locations_parent on public.inv_locations(parent_id);

create table if not exists public.inv_parts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (length(name) between 1 and 120),
  description text,
  category_id uuid not null references public.inv_categories(id) on delete restrict,
  shape text not null default 'none' check (shape in ('none','sheet','bar','round','fastener','spacer','gear','linear')),
  size jsonb not null default '{}' check (jsonb_typeof(size) = 'object'),
  size_a numeric, size_b numeric, size_c numeric,       -- numeric copies of the size for filters (inches)
  specs jsonb not null default '{}' check (jsonb_typeof(specs) = 'object'),
  part_no text,
  vendor_id uuid references public.pur_vendors(id) on delete set null,
  vendor2_id uuid references public.pur_vendors(id) on delete set null,
  url text,
  unit text not null default 'each',
  pack_qty int check (pack_qty is null or pack_qty > 0),
  price numeric(12,2) check (price is null or price >= 0),
  price_on date,
  links jsonb not null default '[]' check (jsonb_typeof(links) = 'array'),   -- [{label, url}]
  default_location_id uuid references public.inv_locations(id) on delete set null,
  min_qty numeric(12,2) check (min_qty is null or min_qty >= 0),
  track_pieces boolean not null default false,
  keep_uncut boolean not null default false,
  is_component boolean not null default true,
  is_assembly boolean not null default false,
  is_virtual boolean not null default false,
  purchasable boolean not null default true,
  made_in_house boolean not null default false,
  consumable boolean not null default false,
  locked boolean not null default false,
  subteam text,
  tags text[] not null default '{}',
  notes text,
  photos text[] not null default '{}',                  -- storage paths in the 'inventory' bucket, max 4
  on_hand numeric(14,3) not null default 0,             -- kept by inv_refresh_part (full sheets/lengths for pieces)
  allocated numeric(14,3) not null default 0,
  available numeric(14,3) generated always as (on_hand - allocated) stored,
  low_level text not null default 'ok' check (low_level in ('ok','low','below','out')),
  uncut_left int,                                       -- full pieces left (track_pieces parts)
  search_text text not null default '',
  archived_at timestamptz,
  archive_reason text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists inv_parts_category on public.inv_parts(category_id) where archived_at is null;
create index if not exists inv_parts_low on public.inv_parts(low_level) where archived_at is null and low_level <> 'ok';
create index if not exists inv_parts_search on public.inv_parts using gin (search_text gin_trgm_ops);
create index if not exists inv_parts_specs on public.inv_parts using gin (specs);

create table if not exists public.inv_part_stock (
  part_id uuid not null references public.inv_parts(id) on delete cascade,
  location_id uuid not null references public.inv_locations(id) on delete restrict,
  qty numeric(14,3) not null default 0 check (qty >= 0),
  primary key (part_id, location_id)
);
create index if not exists inv_part_stock_location on public.inv_part_stock(location_id);

create sequence if not exists public.inv_piece_seq;

create table if not exists public.inv_pieces (
  id uuid primary key default gen_random_uuid(),
  part_id uuid not null references public.inv_parts(id) on delete cascade,
  code text not null unique default ('C-' || nextval('public.inv_piece_seq')),
  location_id uuid references public.inv_locations(id) on delete set null,
  len numeric(10,4) not null check (len > 0),            -- long stock length, or sheet H (inches)
  width numeric(10,4) check (width is null or width > 0),-- sheet W; null for long stock
  full_size boolean not null default false,
  parent_id uuid references public.inv_pieces(id) on delete set null,
  status text not null default 'stock' check (status in ('stock','allocated','scrap','used')),
  build_id uuid,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists inv_pieces_fit on public.inv_pieces(part_id, status, len, width);

create table if not exists public.inv_builds (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 100),
  subteam text,
  due_on date,
  status text not null default 'open' check (status in ('open','done')),
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.inv_pieces drop constraint if exists inv_pieces_build_fk;
alter table public.inv_pieces add constraint inv_pieces_build_fk foreign key (build_id) references public.inv_builds(id) on delete set null;

create table if not exists public.inv_allocations (
  id uuid primary key default gen_random_uuid(),
  build_id uuid not null references public.inv_builds(id) on delete cascade,
  part_id uuid not null references public.inv_parts(id) on delete cascade,
  qty numeric(14,3) not null check (qty > 0),
  used_qty numeric(14,3) not null default 0 check (used_qty >= 0),
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists inv_allocations_part on public.inv_allocations(part_id);
create index if not exists inv_allocations_build on public.inv_allocations(build_id);

create table if not exists public.inv_moves (
  id bigint generated always as identity primary key,
  part_id uuid not null references public.inv_parts(id) on delete cascade,
  location_id uuid references public.inv_locations(id) on delete set null,
  qty numeric(14,3) not null,                            -- signed change (full sheets/lengths for pieces)
  after_qty numeric(14,3),                               -- part's on hand after the change
  kind text not null check (kind in ('add','take','count','move','receive','use','cut','build','undo')),
  reason text,
  note text,
  build_id uuid references public.inv_builds(id) on delete set null,
  piece_id uuid references public.inv_pieces(id) on delete set null,
  pur_line_id uuid references public.pur_lines(id) on delete set null,
  undoes_id bigint references public.inv_moves(id) on delete set null,
  undone boolean not null default false,
  actor_id uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists inv_moves_part on public.inv_moves(part_id, id desc);
create index if not exists inv_moves_at on public.inv_moves(id desc);
create index if not exists inv_moves_actor on public.inv_moves(actor_id, id desc);

create table if not exists public.inv_assembly_items (
  assembly_id uuid not null references public.inv_parts(id) on delete cascade,
  part_id uuid not null references public.inv_parts(id) on delete restrict,
  qty numeric(12,3) not null check (qty > 0),
  note text,
  primary key (assembly_id, part_id),
  check (assembly_id <> part_id)
);

create table if not exists public.inv_edit_requests (
  id uuid primary key default gen_random_uuid(),
  part_id uuid references public.inv_parts(id) on delete cascade,   -- null = new part suggestion
  changes jsonb not null check (jsonb_typeof(changes) = 'object'),
  base jsonb not null default '{}',
  note text,
  status text not null default 'pending' check (status in ('pending','approved','declined','withdrawn')),
  requested_by uuid not null references public.profiles(id) on delete cascade,
  requested_at timestamptz not null default now(),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  decision_note text
);
create unique index if not exists inv_edit_requests_one_open on public.inv_edit_requests(part_id, requested_by)
  where status = 'pending' and part_id is not null;
create index if not exists inv_edit_requests_pending on public.inv_edit_requests(status, requested_at);

create table if not exists public.inv_part_log (
  id bigint generated always as identity primary key,
  part_id uuid not null references public.inv_parts(id) on delete cascade,
  action text not null,
  changes jsonb,
  actor_id uuid references public.profiles(id) on delete set null,
  request_id uuid references public.inv_edit_requests(id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists inv_part_log_part on public.inv_part_log(part_id, id desc);

create table if not exists public.inv_favorites (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete cascade,
  part_id uuid references public.inv_parts(id) on delete cascade,
  category_id uuid references public.inv_categories(id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((part_id is null) <> (category_id is null))
);
create unique index if not exists inv_favorites_part on public.inv_favorites(member_id, part_id) where part_id is not null;
create unique index if not exists inv_favorites_category on public.inv_favorites(member_id, category_id) where category_id is not null;

create table if not exists public.inv_recent (
  member_id uuid not null references public.profiles(id) on delete cascade,
  part_id uuid not null references public.inv_parts(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (member_id, part_id)
);

create table if not exists public.inv_dashboards (
  member_id uuid primary key references public.profiles(id) on delete cascade,
  cards jsonb not null check (jsonb_typeof(cards) = 'array'),
  updated_at timestamptz not null default now()
);

-- Low-stock alert queue: written by Postgres when a part's level gets worse, sent by the cron.
create table if not exists public.inv_alerts (
  id bigint generated always as identity primary key,
  part_id uuid not null references public.inv_parts(id) on delete cascade,
  level text not null,
  at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists inv_alerts_unsent on public.inv_alerts(id) where sent_at is null;

-- pur_lines.inventory_item_id (reserved in 0014) now points at a part.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pur_lines_inventory_item_fk') then
    update public.pur_lines set inventory_item_id = null
     where inventory_item_id is not null and inventory_item_id not in (select id from public.inv_parts);
    alter table public.pur_lines add constraint pur_lines_inventory_item_fk
      foreign key (inventory_item_id) references public.inv_parts(id) on delete set null;
  end if;
end $$;
create index if not exists pur_lines_inventory_item on public.pur_lines(inventory_item_id) where inventory_item_id is not null;

-- ============================================================
-- 4. Helpers
-- ============================================================
create or replace function public.inv_low_threshold(p_min numeric)
returns numeric language sql stable security definer set search_path = public as $$
  select case when p_min is null then null
    else p_min + greatest(s.buffer_min, ceil(s.buffer_pct / 100.0 * p_min)) end
  from public.inv_settings s limit 1;
$$;

create or replace function public.inv_num(t text)
returns numeric language sql immutable as $$
  select case when t ~ '^\s*-?[0-9]*\.?[0-9]+\s*$' then trim(t)::numeric end;
$$;

create or replace function public.inv_frac(n numeric)
returns text language sql immutable as $$
  -- 0.5 -> 1/2, 1.25 -> 1 1/4, 0.3125 -> 5/16; other values stay decimal.
  select case
    when n is null then null
    when n = trunc(n) then trunc(n)::text
    when (n * 16) = trunc(n * 16) then
      (case when trunc(n) > 0 then trunc(n)::text || ' ' else '' end) ||
      (((n - trunc(n)) * 16)::int / gcd(((n - trunc(n)) * 16)::int, 16))::text || '/' ||
      (16 / gcd(((n - trunc(n)) * 16)::int, 16))::text
    else trim(trailing '.' from trim(trailing '0' from round(n, 4)::text))
  end;
$$;

-- One readable size line, e.g. "24 × 48 × 1/8 in." (same rules as sizeLine() in lib/inventory.ts).
create or replace function public.inv_size_line(p_shape text, s jsonb)
returns text language sql immutable as $$
  select nullif(trim(case p_shape
    when 'sheet' then concat_ws(' × ', public.inv_frac(public.inv_num(s->>'w')), public.inv_frac(public.inv_num(s->>'h')), public.inv_frac(public.inv_num(s->>'t'))) || ' in.'
    when 'bar' then concat_ws(' × ', public.inv_frac(public.inv_num(s->>'w')), public.inv_frac(public.inv_num(s->>'h')), public.inv_frac(public.inv_num(s->>'len'))) || ' in.'
      || coalesce(', ' || public.inv_frac(public.inv_num(s->>'wall')) || ' wall', '')
    when 'round' then concat_ws(' × ', public.inv_frac(public.inv_num(s->>'od')) || coalesce(' ' || nullif(s->>'profile', ''), ''),
      public.inv_frac(public.inv_num(s->>'len'))) || ' in.' || coalesce(', ' || public.inv_frac(public.inv_num(s->>'wall')) || ' wall', '')
    when 'fastener' then concat_ws(' × ', nullif(s->>'thread', ''), public.inv_frac(public.inv_num(s->>'len')) || ' in.')
      || coalesce(' ' || nullif(s->>'head', ''), '')
    when 'spacer' then concat_ws(' × ', coalesce(nullif(s->>'id_text', ''), public.inv_frac(public.inv_num(s->>'id'))),
      public.inv_frac(public.inv_num(s->>'od')), public.inv_frac(public.inv_num(s->>'t'))) || ' in.'
    when 'gear' then concat_ws(' × ', (s->>'teeth') || ' T', nullif(s->>'pitch', ''), nullif(s->>'bore', ''))
    when 'linear' then concat_ws(' × ', nullif(s->>'gauge', ''), (s->>'len') || ' ' || coalesce(nullif(s->>'len_unit', ''), 'ft'))
    else ''
  end), 'in.');
$$;

create or replace function public.inv_new_code(prefix text)
returns text language plpgsql volatile set search_path = public as $$
declare alphabet text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; c text; i int;
begin
  loop
    c := prefix;
    for i in 1..4 loop c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
    exit when not exists (select 1 from public.inv_parts where code = c);
  end loop;
  return c;
end $$;

create or replace function public.inv_category_path(cat uuid)
returns text language sql stable security definer set search_path = public as $$
  with recursive up as (
    select id, parent_id, name, 0 as depth from public.inv_categories where id = cat
    union all select c.id, c.parent_id, c.name, up.depth + 1 from public.inv_categories c join up on c.id = up.parent_id where up.depth < 6
  ) select string_agg(name, ' › ' order by depth desc) from up;
$$;

create or replace function public.inv_location_path(loc uuid)
returns text language sql stable security definer set search_path = public as $$
  with recursive up as (
    select id, parent_id, name, 0 as depth from public.inv_locations where id = loc
    union all select l.id, l.parent_id, l.name, up.depth + 1 from public.inv_locations l join up on l.id = up.parent_id where up.depth < 8
  ) select string_agg(name, ' › ' order by depth desc) from up;
$$;

-- A location's color, inherited from the nearest parent that has one.
create or replace function public.inv_location_color(loc uuid)
returns text language sql stable security definer set search_path = public as $$
  with recursive up as (
    select id, parent_id, color, 0 as depth from public.inv_locations where id = loc
    union all select l.id, l.parent_id, l.color, up.depth + 1 from public.inv_locations l join up on l.id = up.parent_id where up.depth < 8
  ) select color from up where color is not null order by depth limit 1;
$$;

create or replace function public.inv_category_subtree(cat uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  with recursive down as (
    select id, 0 as depth from public.inv_categories where id = cat
    union all select c.id, down.depth + 1 from public.inv_categories c join down on c.parent_id = down.id where down.depth < 6
  ) select id from down;
$$;

-- Part row before insert/update: numeric size copies, search text, defaults.
create or replace function public.inv_part_before()
returns trigger language plpgsql security definer set search_path = public as $$
declare s jsonb := coalesce(new.size, '{}');
begin
  new.size_a := case new.shape
    when 'sheet' then public.inv_num(s->>'w') when 'bar' then public.inv_num(s->>'w') when 'round' then public.inv_num(s->>'od')
    when 'fastener' then public.inv_num(s->>'len') when 'spacer' then public.inv_num(s->>'id') when 'gear' then public.inv_num(s->>'teeth')
    else null end;
  new.size_b := case new.shape when 'sheet' then public.inv_num(s->>'h') when 'bar' then public.inv_num(s->>'h') when 'spacer' then public.inv_num(s->>'od') else null end;
  new.size_c := case new.shape
    when 'sheet' then public.inv_num(s->>'t') when 'bar' then public.inv_num(s->>'len') when 'round' then public.inv_num(s->>'len')
    when 'spacer' then public.inv_num(s->>'t') when 'linear' then public.inv_num(s->>'len') else null end;
  if new.shape not in ('sheet','bar','round') then new.track_pieces := false; end if;
  if new.is_virtual then new.default_location_id := null; end if;
  if array_length(new.photos, 1) > 4 then new.photos := new.photos[1:4]; end if;
  new.tags := coalesce((select array_agg(distinct lower(trim(t))) from unnest(new.tags) t where trim(t) <> ''), '{}');
  new.search_text := lower(concat_ws(' ',
    new.code, new.name, new.description, new.part_no, array_to_string(new.tags, ' '),
    public.inv_size_line(new.shape, s),
    -- decimal forms too, so "0.5" and "1/2" both match
    s->>'w', s->>'h', s->>'t', s->>'len', s->>'od', s->>'id', s->>'thread', s->>'profile',
    (select string_agg(value, ' ') from jsonb_each_text(coalesce(new.specs, '{}'))),
    public.inv_category_path(new.category_id),
    (select v.name from public.pur_vendors v where v.id = new.vendor_id),
    (select string_agg(l.code || ' ' || l.name, ' ') from public.inv_locations l
      where l.id = new.default_location_id or l.id in (select ps.location_id from public.inv_part_stock ps where ps.part_id = new.id and ps.qty > 0))
  ));
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists inv_part_before on public.inv_parts;
create trigger inv_part_before before insert or update on public.inv_parts
  for each row execute function public.inv_part_before();

-- Recompute a part's totals and low level; queue an alert when the level gets worse.
create or replace function public.inv_refresh_part(pid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare p public.inv_parts; total numeric; alloc numeric; full_area numeric; lvl text; thr numeric; uncut int;
begin
  select * into p from public.inv_parts where id = pid for update;
  if not found then return; end if;
  if p.track_pieces then
    if p.shape = 'sheet' then
      full_area := nullif(p.size_a * p.size_b, 0);
      select coalesce(sum(len * coalesce(width, 0)), 0) / coalesce(full_area, 1) into total
        from public.inv_pieces where part_id = pid and status in ('stock','allocated');
    else
      select coalesce(sum(len), 0) / coalesce(nullif(p.size_c, 0), 1) into total
        from public.inv_pieces where part_id = pid and status in ('stock','allocated');
    end if;
    select count(*) into uncut from public.inv_pieces where part_id = pid and status = 'stock' and full_size;
    total := round(total, 3);
  else
    select coalesce(sum(qty), 0) into total from public.inv_part_stock where part_id = pid;
    uncut := null;
  end if;
  select coalesce(sum(a.qty - a.used_qty), 0) into alloc
    from public.inv_allocations a join public.inv_builds b on b.id = a.build_id
   where a.part_id = pid and b.status = 'open' and a.qty > a.used_qty;
  thr := public.inv_low_threshold(p.min_qty);
  lvl := case
    when p.min_qty is null and not (p.keep_uncut and p.track_pieces) then 'ok'
    when total - alloc <= 0 and (p.min_qty is not null) then 'out'
    when p.min_qty is not null and total - alloc < p.min_qty then 'below'
    when p.min_qty is not null and total - alloc <= thr then 'low'
    when p.keep_uncut and p.track_pieces and coalesce(uncut, 0) = 0 then 'low'
    else 'ok' end;
  update public.inv_parts set on_hand = total, allocated = alloc, low_level = lvl, uncut_left = uncut where id = pid;
  if p.archived_at is null and array_position(array['ok','low','below','out'], lvl) > array_position(array['ok','low','below','out'], p.low_level)
     and p.low_level = 'ok' and exists (select 1 from public.inv_moves where part_id = pid) then
    insert into public.inv_alerts (part_id, level) values (pid, lvl);
  end if;
end $$;

-- Ledger row + totals in one place. Internal: callers check permissions first.
create or replace function public.inv_log_move(p_part uuid, p_location uuid, p_qty numeric, p_kind text, p_reason text,
  p_note text, p_build uuid default null, p_piece uuid default null, p_line uuid default null, p_undoes bigint default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare mid bigint; total numeric;
begin
  perform public.inv_refresh_part(p_part);
  select on_hand into total from public.inv_parts where id = p_part;
  insert into public.inv_moves (part_id, location_id, qty, after_qty, kind, reason, note, build_id, piece_id, pur_line_id, undoes_id, actor_id)
  values (p_part, p_location, p_qty, total, p_kind, nullif(trim(p_reason), ''), nullif(trim(p_note), ''), p_build, p_piece, p_line, p_undoes, auth.uid())
  returning id into mid;
  return mid;
end $$;

-- Change the count at one location by delta (no permission check; internal).
create or replace function public.inv_bump(p_part uuid, p_location uuid, p_delta numeric)
returns numeric language plpgsql security definer set search_path = public as $$
declare q numeric;
begin
  insert into public.inv_part_stock (part_id, location_id, qty) values (p_part, p_location, 0)
  on conflict (part_id, location_id) do nothing;
  select qty into q from public.inv_part_stock where part_id = p_part and location_id = p_location for update;
  if q + p_delta < 0 then
    raise exception 'Only % there.', trim(trailing '.' from trim(trailing '0' from q::text));
  end if;
  update public.inv_part_stock set qty = q + p_delta where part_id = p_part and location_id = p_location;
  if q + p_delta = 0 then
    delete from public.inv_part_stock where part_id = p_part and location_id = p_location;
  end if;
  return q + p_delta;
end $$;

revoke execute on function public.inv_refresh_part(uuid) from public, anon, authenticated;
revoke execute on function public.inv_log_move(uuid, uuid, numeric, text, text, text, uuid, uuid, uuid, bigint) from public, anon, authenticated;
revoke execute on function public.inv_bump(uuid, uuid, numeric) from public, anon, authenticated;

create or replace function public.inv_part_reply(pid uuid, mid bigint default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('move_id', mid, 'on_hand', p.on_hand, 'allocated', p.allocated, 'available', p.available,
    'low_level', p.low_level, 'uncut_left', p.uncut_left,
    'stock', coalesce((select jsonb_agg(jsonb_build_object('location_id', s.location_id, 'qty', s.qty) order by s.qty desc)
                         from public.inv_part_stock s where s.part_id = pid), '[]'))
  from public.inv_parts p where p.id = pid;
$$;
revoke execute on function public.inv_part_reply(uuid, bigint) from public, anon, authenticated;
revoke execute on function public.inv_has(text, public.profiles) from public, anon, authenticated;

-- ============================================================
-- 5. Stock changes (called from the browser)
-- ============================================================
-- kind: add | take | count (p_qty = the real count at that location) | use
create or replace function public.inv_move(p_part uuid, p_location uuid, p_qty numeric, p_kind text,
  p_reason text default null, p_build uuid default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.inv_parts; loc uuid; cur numeric; delta numeric; mid bigint;
begin
  if not public.inv_can('move_stock') then raise exception 'You can''t change stock.'; end if;
  select * into p from public.inv_parts where id = p_part;
  if not found or p.archived_at is not null then raise exception 'Part not found.'; end if;
  if p.track_pieces then raise exception 'This part is tracked as pieces: use Cut or Add piece.'; end if;
  if p_kind not in ('add','take','count') then raise exception 'Unknown change.'; end if;
  if p_qty is null or p_qty < 0 or p_qty > 1000000 then raise exception 'Enter a number.'; end if;
  if p_kind <> 'count' and p_qty = 0 then raise exception 'Enter a number above 0.'; end if;
  loc := coalesce(p_location, p.default_location_id,
                  (select location_id from public.inv_part_stock where part_id = p_part order by qty desc limit 1));
  if loc is null and not p.is_virtual then raise exception 'Pick a location first.'; end if;
  if loc is null then
    -- Virtual parts keep their count on a hidden "virtual" location.
    select id into loc from public.inv_locations where upper(code) = 'VIRTUAL';
    if loc is null then
      insert into public.inv_locations (code, name, color, notes) values ('VIRTUAL', 'Virtual items', 'gray', 'Licenses, vouchers and other non-physical items')
      returning id into loc;
    end if;
  end if;
  select coalesce((select qty from public.inv_part_stock where part_id = p_part and location_id = loc), 0) into cur;
  delta := case p_kind when 'add' then p_qty when 'take' then -p_qty else p_qty - cur end;
  if delta = 0 then return public.inv_part_reply(p_part, null); end if;
  perform public.inv_bump(p_part, loc, delta);
  mid := public.inv_log_move(p_part, loc, delta, p_kind,
           coalesce(p_reason, case p_kind when 'count' then 'Count fix' end), p_note, p_build);
  return public.inv_part_reply(p_part, mid);
end $$;

create or replace function public.inv_transfer(p_part uuid, p_from uuid, p_to uuid, p_qty numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare mid bigint;
begin
  if not public.inv_can('move_stock') then raise exception 'You can''t change stock.'; end if;
  if p_from = p_to then raise exception 'Pick a different location.'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Enter a number above 0.'; end if;
  if not exists (select 1 from public.inv_locations where id = p_to and archived_at is null) then raise exception 'Unknown location.'; end if;
  perform public.inv_bump(p_part, p_from, -p_qty);
  perform public.inv_bump(p_part, p_to, p_qty);
  mid := public.inv_log_move(p_part, p_to, 0, 'move',
           format('Moved %s from %s', trim(trailing '.' from trim(trailing '0' from p_qty::text)),
                  (select code from public.inv_locations where id = p_from)), p_note);
  return public.inv_part_reply(p_part, mid);
end $$;

-- Undo: anyone with undo_moves, or the person who made the change within 10 minutes (the Undo toast).
create or replace function public.inv_undo(p_move bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m public.inv_moves; mid bigint;
begin
  select * into m from public.inv_moves where id = p_move for update;
  if not found then raise exception 'Not found.'; end if;
  if m.undone or m.kind in ('undo') then raise exception 'Already undone.'; end if;
  if not (public.inv_can('undo_moves') or (m.actor_id = auth.uid() and m.at > now() - interval '10 minutes' and public.inv_can('move_stock'))) then
    raise exception 'You can''t undo this change.';
  end if;
  if m.kind in ('cut','build','move') or m.piece_id is not null then
    raise exception 'Cuts, moves and builds can''t be undone here. Fix the pieces or counts by hand.';
  end if;
  if m.qty <> 0 then perform public.inv_bump(m.part_id, m.location_id, -m.qty); end if;
  update public.inv_moves set undone = true where id = p_move;
  mid := public.inv_log_move(m.part_id, m.location_id, -m.qty, 'undo', 'Undo', null, m.build_id, null, null, p_move);
  if m.kind = 'use' and m.build_id is not null then
    update public.inv_allocations set used_qty = greatest(0, used_qty + m.qty)
     where id = (select id from public.inv_allocations where build_id = m.build_id and part_id = m.part_id order by created_at desc limit 1);
    perform public.inv_refresh_part(m.part_id);
  end if;
  return public.inv_part_reply(m.part_id, mid);
end $$;

-- ---------------------------------------------------------------- cut stock
-- Add full (or measured) pieces. p_len is the sheet H or the stick length; p_width the sheet W.
create or replace function public.inv_add_pieces(p_part uuid, p_location uuid, p_count int, p_len numeric default null,
  p_width numeric default null, p_reason text default null, p_line uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.inv_parts; l numeric; w numeric; full_ boolean; codes text[] := '{}'; c text; i int; mid bigint; loc uuid;
begin
  -- p_line is only honoured from the Purchases receiving trigger (inv.sys), never from the browser.
  if coalesce(current_setting('inv.sys', true), '') <> 'on' then
    p_line := null;
    if not public.inv_can('move_stock') then raise exception 'You can''t change stock.'; end if;
  end if;
  select * into p from public.inv_parts where id = p_part;
  if not found or not p.track_pieces then raise exception 'This part isn''t tracked as pieces.'; end if;
  if p_count is null or p_count < 1 or p_count > 200 then raise exception 'Enter how many pieces.'; end if;
  loc := coalesce(p_location, p.default_location_id);
  if p.shape = 'sheet' then
    l := coalesce(p_len, p.size_b); w := coalesce(p_width, p.size_a);
    if l is null or w is null then raise exception 'Set the full sheet size on the part first.'; end if;
    full_ := l = p.size_b and w = p.size_a;
  else
    l := coalesce(p_len, p.size_c); w := null;
    if l is null then raise exception 'Set the full length on the part first.'; end if;
    full_ := l = p.size_c;
  end if;
  for i in 1..p_count loop
    insert into public.inv_pieces (part_id, location_id, len, width, full_size, created_by)
    values (p_part, loc, l, w, full_, auth.uid()) returning code into c;
    codes := codes || c;
  end loop;
  perform public.inv_refresh_part(p_part);
  mid := public.inv_log_move(p_part, loc,
           round(p_count * case when p.shape = 'sheet' then (l * w) / nullif(p.size_a * p.size_b, 0) else l / nullif(p.size_c, 0) end, 3),
           case when p_line is null then 'add' else 'receive' end,
           coalesce(p_reason, case when full_ then null else 'Offcut added' end),
           array_to_string(codes, ', '), null, null, p_line);
  return public.inv_part_reply(p_part, mid) || jsonb_build_object('codes', to_jsonb(codes));
end $$;

-- Cut from one piece. p_keep = leftovers to keep as new pieces: [{"len": 26, "width": 34}, ...];
-- anything else is scrap. The used piece is marked 'used'.
create or replace function public.inv_cut(p_piece uuid, p_cut_len numeric, p_cut_width numeric, p_keep jsonb,
  p_build uuid default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pc public.inv_pieces; p public.inv_parts; k jsonb; codes text[] := '{}'; c text; mid bigint; before_amt numeric; after_amt numeric;
  full_amt numeric;
begin
  if not public.inv_can('move_stock') then raise exception 'You can''t change stock.'; end if;
  select * into pc from public.inv_pieces where id = p_piece for update;
  if not found or pc.status not in ('stock','allocated') then raise exception 'That piece is gone.'; end if;
  select * into p from public.inv_parts where id = pc.part_id;
  if p_cut_len is null or p_cut_len <= 0 or p_cut_len > pc.len + 0.0001 then raise exception 'The cut is longer than the piece.'; end if;
  if p.shape = 'sheet' and (p_cut_width is null or p_cut_width <= 0
      or not ((p_cut_len <= pc.len and p_cut_width <= pc.width) or (p_cut_len <= pc.width and p_cut_width <= pc.len))) then
    raise exception 'The cut doesn''t fit on that piece.';
  end if;
  full_amt := case when p.shape = 'sheet' then nullif(p.size_a * p.size_b, 0) else nullif(p.size_c, 0) end;
  before_amt := case when p.shape = 'sheet' then pc.len * pc.width else pc.len end;
  after_amt := 0;
  for k in select * from jsonb_array_elements(coalesce(p_keep, '[]')) loop
    if (k->>'len')::numeric > 0 and (p.shape <> 'sheet' or (k->>'width')::numeric > 0) then
      insert into public.inv_pieces (part_id, location_id, len, width, parent_id, created_by)
      values (pc.part_id, pc.location_id, (k->>'len')::numeric,
              case when p.shape = 'sheet' then (k->>'width')::numeric end, pc.id, auth.uid())
      returning code into c;
      codes := codes || c;
      after_amt := after_amt + case when p.shape = 'sheet' then (k->>'len')::numeric * (k->>'width')::numeric else (k->>'len')::numeric end;
    end if;
  end loop;
  if after_amt > before_amt + 0.001 then raise exception 'The leftovers are bigger than the piece.'; end if;
  update public.inv_pieces set status = 'used', build_id = coalesce(p_build, build_id) where id = pc.id;
  perform public.inv_refresh_part(pc.part_id);
  mid := public.inv_log_move(pc.part_id, pc.location_id, -round((before_amt - after_amt) / coalesce(full_amt, 1), 3), 'cut',
           case when p.shape = 'sheet' then format('Cut %s × %s in. from %s', public.inv_frac(p_cut_width), public.inv_frac(p_cut_len), pc.code)
                else format('Cut %s in. from %s', public.inv_frac(p_cut_len), pc.code) end,
           coalesce(nullif(trim(p_note), '') || ' · ', '') || case when cardinality(codes) > 0 then 'Kept ' || array_to_string(codes, ', ') else 'No leftovers kept' end,
           p_build, pc.id);
  return public.inv_part_reply(pc.part_id, mid) || jsonb_build_object('codes', to_jsonb(codes));
end $$;

create or replace function public.inv_piece_update(p_piece uuid, p_status text, p_location uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pc public.inv_pieces; p public.inv_parts; mid bigint; amt numeric;
begin
  if not public.inv_can('move_stock') then raise exception 'You can''t change stock.'; end if;
  select * into pc from public.inv_pieces where id = p_piece for update;
  if not found then raise exception 'Not found.'; end if;
  select * into p from public.inv_parts where id = pc.part_id;
  amt := round(case when p.shape = 'sheet' then pc.len * pc.width / nullif(p.size_a * p.size_b, 0) else pc.len / nullif(p.size_c, 0) end, 3);
  if p_status = 'scrap' and pc.status in ('stock','allocated') then
    update public.inv_pieces set status = 'scrap' where id = pc.id;
    perform public.inv_refresh_part(pc.part_id);
    mid := public.inv_log_move(pc.part_id, pc.location_id, -amt, 'take', 'Broken / scrap', pc.code, null, pc.id);
  elsif p_status = 'move' and p_location is not null then
    update public.inv_pieces set location_id = p_location where id = pc.id;
    mid := public.inv_log_move(pc.part_id, p_location, 0, 'move',
             format('Moved %s from %s', pc.code, coalesce((select code from public.inv_locations where id = pc.location_id), 'nowhere')), null, null, pc.id);
  else
    raise exception 'Unknown change.';
  end if;
  return public.inv_part_reply(pc.part_id, mid);
end $$;

-- Pieces that fit a cut, smallest first (best fit). Sheets may be rotated.
create or replace function public.inv_fit_pieces(p_part uuid, p_len numeric, p_width numeric default null)
returns table (id uuid, code text, len numeric, width numeric, full_size boolean, location_id uuid, area numeric)
language sql stable security definer set search_path = public as $$
  select pc.id, pc.code, pc.len, pc.width, pc.full_size, pc.location_id, pc.len * coalesce(pc.width, 1)
    from public.inv_pieces pc
   where public.inv_can('open_app') and pc.part_id = p_part and pc.status = 'stock'
     and (case when p_width is null then pc.len >= p_len
               else (pc.len >= p_len and pc.width >= p_width) or (pc.len >= p_width and pc.width >= p_len) end)
   order by pc.len * coalesce(pc.width, 1), pc.code
   limit 20;
$$;

-- ---------------------------------------------------------------- builds and allocations
create or replace function public.inv_save_build(p_id uuid, p_name text, p_subteam text, p_due date, p_status text default 'open', p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare bid uuid; pid uuid;
begin
  if not public.inv_can('allocate') then raise exception 'You can''t manage builds.'; end if;
  if p_status not in ('open','done') then raise exception 'Unknown status.'; end if;
  if p_id is null then
    insert into public.inv_builds (name, subteam, due_on, notes, created_by)
    values (trim(p_name), nullif(trim(p_subteam), ''), p_due, nullif(trim(p_notes), ''), auth.uid()) returning id into bid;
  else
    update public.inv_builds set name = trim(p_name), subteam = nullif(trim(p_subteam), ''), due_on = p_due, status = p_status,
           notes = nullif(trim(p_notes), '') where id = p_id returning id into bid;
    for pid in select distinct part_id from public.inv_allocations where build_id = p_id loop
      perform public.inv_refresh_part(pid);
    end loop;
  end if;
  return bid;
end $$;

create or replace function public.inv_allocate(p_build uuid, p_part uuid, p_qty numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.inv_can('allocate') then raise exception 'You can''t allocate stock.'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Enter a number above 0.'; end if;
  if not exists (select 1 from public.inv_builds where id = p_build and status = 'open') then raise exception 'Pick an open build.'; end if;
  if not exists (select 1 from public.inv_parts where id = p_part and archived_at is null and is_component) then
    raise exception 'This part can''t be allocated.';
  end if;
  insert into public.inv_allocations (build_id, part_id, qty, note, created_by) values (p_build, p_part, p_qty, nullif(trim(p_note), ''), auth.uid());
  perform public.inv_refresh_part(p_part);
  return public.inv_part_reply(p_part, null);
end $$;

-- Use part or all of an allocation: a Take tied to the build.
create or replace function public.inv_use_allocation(p_id uuid, p_qty numeric default null, p_location uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.inv_allocations; p public.inv_parts; n numeric; loc uuid; mid bigint;
begin
  if not (public.inv_can('allocate') and public.inv_can('move_stock')) then raise exception 'You can''t use allocations.'; end if;
  select * into a from public.inv_allocations where id = p_id for update;
  if not found then raise exception 'Not found.'; end if;
  select * into p from public.inv_parts where id = a.part_id;
  if p.track_pieces then raise exception 'For cut stock, use Cut and pick this build.'; end if;
  n := coalesce(p_qty, a.qty - a.used_qty);
  if n <= 0 or n > a.qty - a.used_qty then raise exception 'Enter up to %.', a.qty - a.used_qty; end if;
  loc := coalesce(p_location, p.default_location_id,
                  (select location_id from public.inv_part_stock where part_id = a.part_id order by qty desc limit 1));
  if loc is null then raise exception 'There is none in stock.'; end if;
  perform public.inv_bump(a.part_id, loc, -n);
  update public.inv_allocations set used_qty = used_qty + n where id = p_id;
  mid := public.inv_log_move(a.part_id, loc, -n, 'use', 'Used in build', null, a.build_id);
  return public.inv_part_reply(a.part_id, mid);
end $$;

create or replace function public.inv_release_allocation(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.inv_allocations;
begin
  if not public.inv_can('allocate') then raise exception 'You can''t change allocations.'; end if;
  select * into a from public.inv_allocations where id = p_id;
  if not found then raise exception 'Not found.'; end if;
  if a.used_qty > 0 then update public.inv_allocations set qty = used_qty where id = p_id;
  else delete from public.inv_allocations where id = p_id; end if;
  perform public.inv_refresh_part(a.part_id);
  return public.inv_part_reply(a.part_id, null);
end $$;

-- ---------------------------------------------------------------- assemblies
create or replace function public.inv_set_assembly_items(p_part uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare it jsonb;
begin
  if not public.inv_can('edit_parts') then raise exception 'You can''t edit parts lists.'; end if;
  if not exists (select 1 from public.inv_parts where id = p_part and is_assembly) then raise exception 'Turn on Assembly for this part first.'; end if;
  delete from public.inv_assembly_items where assembly_id = p_part;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    if (it->>'qty')::numeric > 0 and (it->>'part_id')::uuid <> p_part then
      insert into public.inv_assembly_items (assembly_id, part_id, qty, note)
      values (p_part, (it->>'part_id')::uuid, (it->>'qty')::numeric, nullif(trim(it->>'note'), ''))
      on conflict (assembly_id, part_id) do update set qty = excluded.qty, note = excluded.note;
    end if;
  end loop;
  insert into public.inv_part_log (part_id, action, actor_id) values (p_part, 'Parts list changed', auth.uid());
end $$;

-- Build one (or n) assemblies: take every line from stock, add the assembly. All or nothing.
create or replace function public.inv_build_assembly(p_part uuid, p_qty int default 1, p_location uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.inv_parts; it record; loc uuid; need numeric; mid bigint; left_ numeric; take numeric; s record;
begin
  if not public.inv_can('move_stock') then raise exception 'You can''t change stock.'; end if;
  select * into p from public.inv_parts where id = p_part and is_assembly;
  if not found then raise exception 'Not an assembly.'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 50 then raise exception 'Build 1 to 50 at a time.'; end if;
  if not exists (select 1 from public.inv_assembly_items where assembly_id = p_part) then raise exception 'Add a parts list first.'; end if;
  for it in select ai.part_id, ai.qty, ip.name, ip.track_pieces from public.inv_assembly_items ai join public.inv_parts ip on ip.id = ai.part_id
             where ai.assembly_id = p_part loop
    if it.track_pieces then raise exception '% is cut stock: cut it first, then take it off the list.', it.name; end if;
    need := it.qty * p_qty;
    if (select coalesce(sum(qty), 0) from public.inv_part_stock where part_id = it.part_id) < need then
      raise exception 'Not enough %: need %.', it.name, need;
    end if;
    left_ := need;
    for s in select location_id, qty from public.inv_part_stock where part_id = it.part_id and qty > 0 order by qty desc loop
      exit when left_ <= 0;
      take := least(left_, s.qty);
      perform public.inv_bump(it.part_id, s.location_id, -take);
      perform public.inv_log_move(it.part_id, s.location_id, -take, 'build', 'Used in assembly', p.name);
      left_ := left_ - take;
    end loop;
  end loop;
  loc := coalesce(p_location, p.default_location_id);
  if loc is null then raise exception 'Set a default location for the assembly first.'; end if;
  perform public.inv_bump(p_part, loc, p_qty);
  mid := public.inv_log_move(p_part, loc, p_qty, 'build', 'Built', null);
  return public.inv_part_reply(p_part, mid);
end $$;

-- ============================================================
-- 6. Part details: save, ask, approve, archive
-- ============================================================
-- Fields a part form may set. Stock, codes and totals are never set here.
create or replace function public.inv_apply_changes(p_part uuid, c jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.inv_parts set
    name = case when c ? 'name' then trim(c->>'name') else name end,
    description = case when c ? 'description' then nullif(trim(c->>'description'), '') else description end,
    category_id = case when c ? 'category_id' then (c->>'category_id')::uuid else category_id end,
    shape = case when c ? 'shape' then c->>'shape' else shape end,
    size = case when c ? 'size' then coalesce(c->'size', '{}') else size end,
    specs = case when c ? 'specs' then coalesce(c->'specs', '{}') else specs end,
    part_no = case when c ? 'part_no' then nullif(trim(c->>'part_no'), '') else part_no end,
    vendor_id = case when c ? 'vendor_id' then nullif(c->>'vendor_id', '')::uuid else vendor_id end,
    vendor2_id = case when c ? 'vendor2_id' then nullif(c->>'vendor2_id', '')::uuid else vendor2_id end,
    url = case when c ? 'url' then nullif(trim(c->>'url'), '') else url end,
    unit = case when c ? 'unit' then coalesce(nullif(trim(c->>'unit'), ''), 'each') else unit end,
    pack_qty = case when c ? 'pack_qty' then nullif(c->>'pack_qty', '')::int else pack_qty end,
    price = case when c ? 'price' then nullif(c->>'price', '')::numeric else price end,
    price_on = case when c ? 'price' then current_date else price_on end,
    links = case when c ? 'links' then coalesce(c->'links', '[]') else links end,
    default_location_id = case when c ? 'default_location_id' then nullif(c->>'default_location_id', '')::uuid else default_location_id end,
    min_qty = case when c ? 'min_qty' then nullif(c->>'min_qty', '')::numeric else min_qty end,
    track_pieces = case when c ? 'track_pieces' then (c->>'track_pieces')::boolean else track_pieces end,
    keep_uncut = case when c ? 'keep_uncut' then (c->>'keep_uncut')::boolean else keep_uncut end,
    is_component = case when c ? 'is_component' then (c->>'is_component')::boolean else is_component end,
    is_assembly = case when c ? 'is_assembly' then (c->>'is_assembly')::boolean else is_assembly end,
    is_virtual = case when c ? 'is_virtual' then (c->>'is_virtual')::boolean else is_virtual end,
    purchasable = case when c ? 'purchasable' then (c->>'purchasable')::boolean else purchasable end,
    made_in_house = case when c ? 'made_in_house' then (c->>'made_in_house')::boolean else made_in_house end,
    consumable = case when c ? 'consumable' then (c->>'consumable')::boolean else consumable end,
    subteam = case when c ? 'subteam' then nullif(trim(c->>'subteam'), '') else subteam end,
    tags = case when c ? 'tags' then coalesce((select array_agg(x) from jsonb_array_elements_text(c->'tags') x), '{}') else tags end,
    notes = case when c ? 'notes' then nullif(trim(c->>'notes'), '') else notes end,
    photos = case when c ? 'photos' then coalesce((select array_agg(x) from jsonb_array_elements_text(c->'photos') x), '{}') else photos end,
    updated_by = auth.uid()
  where id = p_part;
  if c ? 'locked' and public.inv_can('manage_categories') then
    update public.inv_parts set locked = (c->>'locked')::boolean where id = p_part;
  end if;
  perform public.inv_refresh_part(p_part);
end $$;
revoke execute on function public.inv_apply_changes(uuid, jsonb) from public, anon, authenticated;

create or replace function public.inv_part_snapshot(p_part uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(p) - array['search_text','on_hand','allocated','available','low_level','uncut_left','size_a','size_b','size_c',
                             'created_at','created_by','updated_at','updated_by','archived_at','archive_reason','code','id']
  from public.inv_parts p where p.id = p_part;
$$;

-- Save directly: p_id null = new part. Returns the part code.
create or replace function public.inv_save_part(p_id uuid, p jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare pid uuid; cur public.inv_parts; before_ jsonb; diff jsonb;
begin
  if coalesce(trim(p->>'name'), '') = '' and p_id is null then raise exception 'Give the part a name.'; end if;
  if p_id is null then
    if not public.inv_can('add_parts') then raise exception 'You can''t add parts. Use Suggest a part instead.'; end if;
    if nullif(p->>'category_id', '') is null then raise exception 'Pick a category.'; end if;
    insert into public.inv_parts (code, name, category_id, created_by)
    values (public.inv_new_code('P-'), trim(p->>'name'), (p->>'category_id')::uuid, auth.uid()) returning id into pid;
    perform public.inv_apply_changes(pid, p);
    insert into public.inv_part_log (part_id, action, actor_id) values (pid, 'Created', auth.uid());
  else
    select * into cur from public.inv_parts where id = p_id;
    if not found then raise exception 'Part not found.'; end if;
    if not public.inv_can('edit_parts') then raise exception 'Your edits need approval: use Send for approval.'; end if;
    if cur.locked and not public.inv_can('manage_categories') then raise exception 'This part is locked. Ask a Lead to change it.'; end if;
    before_ := public.inv_part_snapshot(p_id);
    perform public.inv_apply_changes(p_id, p);
    select jsonb_object_agg(k, jsonb_build_array(before_->k, after_.v)) into diff
      from jsonb_each(public.inv_part_snapshot(p_id)) as after_(k, v)
     where before_->k is distinct from after_.v;
    if diff is not null then
      insert into public.inv_part_log (part_id, action, changes, actor_id) values (p_id, 'Edited', diff, auth.uid());
    end if;
    pid := p_id;
  end if;
  return (select code from public.inv_parts where id = pid);
end $$;

-- Ask for an edit (or suggest a new part when p_part is null).
create or replace function public.inv_request_edit(p_part uuid, p_changes jsonb, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid; base_ jsonb; diff jsonb;
begin
  if not (public.inv_can('request_edits') or public.inv_can('edit_parts')) then raise exception 'You can''t send edits.'; end if;
  if p_part is not null then
    base_ := public.inv_part_snapshot(p_part);
    if base_ is null then raise exception 'Part not found.'; end if;
    select jsonb_object_agg(k, v) into diff from jsonb_each(p_changes) as c(k, v) where base_->k is distinct from v;
    if diff is null then raise exception 'Nothing changed.'; end if;
  else
    if coalesce(trim(p_changes->>'name'), '') = '' then raise exception 'Give the part a name.'; end if;
    if nullif(p_changes->>'category_id', '') is null then raise exception 'Pick a category.'; end if;
    diff := p_changes; base_ := '{}';
  end if;
  insert into public.inv_edit_requests (part_id, changes, base, note, requested_by)
  values (p_part, diff, base_, nullif(trim(p_note), ''), auth.uid())
  on conflict (part_id, requested_by) where status = 'pending' and part_id is not null
  do update set changes = excluded.changes, base = excluded.base, note = excluded.note, requested_at = now()
  returning id into rid;
  return rid;
end $$;

create or replace function public.inv_can_approve(p_req uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select public.inv_can('approve_edits', uid) and exists (
    select 1 from public.inv_edit_requests r
      left join public.inv_parts p on p.id = r.part_id
      left join public.inv_categories c on c.id = coalesce(p.category_id, nullif(r.changes->>'category_id', '')::uuid)
      join public.profiles me on me.id = uid
     where r.id = p_req and r.requested_by <> uid and (
       me.role <> 'student' or coalesce(p.subteam, c.subteam, r.changes->>'subteam') is null
       or coalesce(p.subteam, c.subteam, r.changes->>'subteam') = any(me.subteams))
     and (p.id is null or not p.locked or public.inv_can('manage_categories', uid))
     and (r.part_id is not null or public.inv_can('add_parts', uid)));
$$;

create or replace function public.inv_decide_edit(p_req uuid, p_decision text, p_note text default null, p_changes jsonb default null)
returns text language plpgsql security definer set search_path = public as $$
declare r public.inv_edit_requests; pid uuid; c jsonb;
begin
  select * into r from public.inv_edit_requests where id = p_req for update;
  if not found then raise exception 'Not found.'; end if;
  if p_decision = 'withdraw' then
    if r.requested_by <> auth.uid() or r.status <> 'pending' then raise exception 'You can''t withdraw this.'; end if;
    update public.inv_edit_requests set status = 'withdrawn', decided_at = now() where id = p_req;
    return null;
  end if;
  if r.status <> 'pending' then raise exception 'Already decided.'; end if;
  if not public.inv_can_approve(p_req) then raise exception 'You can''t decide this request.'; end if;
  if p_decision = 'decline' then
    update public.inv_edit_requests set status = 'declined', decided_by = auth.uid(), decided_at = now(),
           decision_note = nullif(trim(p_note), '') where id = p_req;
    return null;
  elsif p_decision <> 'approve' then raise exception 'Unknown decision.';
  end if;
  c := coalesce(p_changes, r.changes);
  if r.part_id is null then
    insert into public.inv_parts (code, name, category_id, created_by)
    values (public.inv_new_code('P-'), trim(c->>'name'), (c->>'category_id')::uuid, r.requested_by) returning id into pid;
  else
    pid := r.part_id;
  end if;
  perform public.inv_apply_changes(pid, c);
  update public.inv_edit_requests set status = 'approved', decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(trim(p_note), ''), part_id = pid where id = p_req;
  insert into public.inv_part_log (part_id, action, changes, actor_id, request_id)
  values (pid, case when r.part_id is null then 'Created from suggestion' else 'Approved edit' end, c, auth.uid(), p_req);
  return (select code from public.inv_parts where id = pid);
end $$;

create or replace function public.inv_archive_part(p_part uuid, p_reason text, p_restore boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.inv_can('delete_parts') then raise exception 'You can''t delete parts.'; end if;
  if p_restore then
    update public.inv_parts set archived_at = null, archive_reason = null where id = p_part;
    insert into public.inv_part_log (part_id, action, actor_id) values (p_part, 'Restored', auth.uid());
  else
    if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason.'; end if;
    update public.inv_parts set archived_at = now(), archive_reason = trim(p_reason) where id = p_part;
    insert into public.inv_part_log (part_id, action, changes, actor_id) values (p_part, 'Archived', jsonb_build_object('reason', trim(p_reason)), auth.uid());
  end if;
end $$;

-- Hard delete: Leads (Categories permission) only, and only for parts with no stock history.
create or replace function public.inv_delete_part(p_part uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.inv_can('manage_categories') then raise exception 'Only Leads can delete for good.'; end if;
  if exists (select 1 from public.inv_moves where part_id = p_part) then raise exception 'This part has history: archive it instead.'; end if;
  delete from public.inv_parts where id = p_part;
end $$;

-- Link a Purchases line to a part (Orders page). Receiving it then adds stock.
create or replace function public.inv_link_line(p_line uuid, p_part uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.inv_can('edit_parts') or public.pur_can('receive') or public.pur_can('order')) then
    raise exception 'You can''t link order lines.';
  end if;
  if not exists (select 1 from public.pur_lines l where l.id = p_line and public.pur_can_see(l.request_id)) then
    raise exception 'Not found.';
  end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_lines set inventory_item_id = p_part where id = p_line;
  perform set_config('pur.sys', 'off', true);
end $$;

-- Receiving a linked Purchases line adds the newly received quantity (good condition only).
create or replace function public.inv_pur_line_received()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.inv_parts; delta numeric; ref text; loc uuid;
begin
  if new.inventory_item_id is null or coalesce(new.condition, 'good') <> 'good' then return null; end if;
  delta := new.qty_received - case when old.condition = 'good' or old.condition is null then old.qty_received else 0 end;
  if delta <= 0 then return null; end if;
  select * into p from public.inv_parts where id = new.inventory_item_id;
  if not found or p.archived_at is not null then return null; end if;
  select coalesce('PO ' || nullif(o.po_no, ''), 'Request #' || r.num) into ref
    from public.pur_requests r left join public.pur_orders o on o.id = r.order_id where r.id = new.request_id;
  if p.track_pieces then
    perform set_config('inv.sys', 'on', true);
    perform public.inv_add_pieces(p.id, p.default_location_id, least(200, ceil(delta))::int, null, null, 'Received from ' || ref, new.id);
    perform set_config('inv.sys', 'off', true);
    return null;
  end if;
  loc := p.default_location_id;
  if loc is null then
    select id into loc from public.inv_locations where upper(code) = 'RECEIVING';
    if loc is null then
      insert into public.inv_locations (code, name, color, notes) values ('RECEIVING', 'Receiving shelf', 'gray', 'Received parts with no default location')
      returning id into loc;
    end if;
  end if;
  perform public.inv_bump(p.id, loc, delta * coalesce(p.pack_qty, 1));
  perform public.inv_log_move(p.id, loc, delta * coalesce(p.pack_qty, 1), 'receive', 'Received from ' || ref, null, null, null, new.id);
  update public.inv_parts set price = coalesce(nullif(new.unit_price, 0) / coalesce(p.pack_qty, 1), price),
         price_on = case when new.unit_price > 0 then current_date else price_on end where id = p.id;
  return null;
end $$;
drop trigger if exists inv_pur_line_received on public.pur_lines;
create trigger inv_pur_line_received after update of qty_received, condition on public.pur_lines
  for each row execute function public.inv_pur_line_received();

-- Settings changes re-check every part's level; catalog edits bump the catalog version.
create or replace function public.inv_settings_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  if (new.buffer_pct, new.buffer_min) is distinct from (old.buffer_pct, old.buffer_min) then
    for pid in select id from public.inv_parts where min_qty is not null loop perform public.inv_refresh_part(pid); end loop;
  end if;
  return null;
end $$;
drop trigger if exists inv_settings_after on public.inv_settings;
create trigger inv_settings_after after update on public.inv_settings for each row execute function public.inv_settings_after();

create or replace function public.inv_bump_catalog()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.inv_settings set catalog_version = catalog_version + 1 where id;
  return null;
end $$;
drop trigger if exists inv_categories_version on public.inv_categories;
create trigger inv_categories_version after insert or update or delete on public.inv_categories
  for each statement execute function public.inv_bump_catalog();
drop trigger if exists inv_locations_version on public.inv_locations;
create trigger inv_locations_version after insert or update or delete on public.inv_locations
  for each statement execute function public.inv_bump_catalog();

-- Trim recent views to 20 per member.
create or replace function public.inv_recent_trim()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.inv_recent where member_id = new.member_id and part_id in (
    select part_id from public.inv_recent where member_id = new.member_id order by viewed_at desc offset 20);
  return null;
end $$;
drop trigger if exists inv_recent_trim on public.inv_recent;
create trigger inv_recent_trim after insert on public.inv_recent for each row execute function public.inv_recent_trim();

-- ============================================================
-- 7. Reads for the browser (one round trip per screen)
-- ============================================================
-- Small row used by search, tables and cards.
create or replace function public.inv_part_row(p public.inv_parts)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'size_line', public.inv_size_line(p.shape, p.size),
    'category_id', p.category_id, 'specs', p.specs, 'size', p.size, 'shape', p.shape, 'unit', p.unit,
    'on_hand', p.on_hand, 'allocated', p.allocated, 'available', p.available, 'low_level', p.low_level, 'min_qty', p.min_qty,
    'track_pieces', p.track_pieces, 'consumable', p.consumable, 'vendor_id', p.vendor_id, 'price', p.price,
    'photo', p.photos[1],
    'loc', (select jsonb_build_object('id', l.id, 'code', l.code, 'name', l.name, 'color', public.inv_location_color(l.id))
              from public.inv_locations l
             where l.id = coalesce(p.default_location_id,
                     (select s.location_id from public.inv_part_stock s where s.part_id = p.id order by s.qty desc limit 1),
                     (select pc.location_id from public.inv_pieces pc where pc.part_id = p.id and pc.status = 'stock' limit 1))),
    'more_locs', (select count(*) from public.inv_part_stock s where s.part_id = p.id and s.qty > 0
                    and s.location_id is distinct from p.default_location_id));
$$;

-- Search box and scanner. Prefixes: loc:B3 cat:screws vendor:rev low
create or replace function public.inv_search(q text, lim int default 20)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare rest text := lower(trim(coalesce(q, ''))); loc_q text; cat_q text; ven_q text; low_only boolean := false; out_ jsonb; m text[];
begin
  if not public.inv_can('open_app') then return '[]'; end if;
  m := regexp_match(rest, '(?:^|\s)loc:(\S+)'); if m is not null then loc_q := m[1]; rest := regexp_replace(rest, '(^|\s)loc:\S+', ' '); end if;
  m := regexp_match(rest, '(?:^|\s)cat:(\S+)'); if m is not null then cat_q := m[1]; rest := regexp_replace(rest, '(^|\s)cat:\S+', ' '); end if;
  m := regexp_match(rest, '(?:^|\s)vendor:(\S+)'); if m is not null then ven_q := m[1]; rest := regexp_replace(rest, '(^|\s)vendor:\S+', ' '); end if;
  if rest ~ '(^|\s)low(\s|$)' then low_only := true; rest := regexp_replace(rest, '(^|\s)low(\s|$)', ' '); end if;
  rest := trim(regexp_replace(rest, '\s+', ' ', 'g'));
  lim := least(greatest(coalesce(lim, 20), 1), 50);
  select coalesce(jsonb_agg(public.inv_part_row(x.p) order by x.score desc, (x.p).name), '[]') into out_ from (
    select p, case when rest = '' then 0
                   when upper(p.code) = upper(rest) then 10
                   else word_similarity(rest, p.search_text) + case when p.search_text like '%' || rest || '%' then 1 else 0 end end as score
      from public.inv_parts p
     where p.archived_at is null
       and (rest = '' or p.search_text like '%' || rest || '%' or rest <% p.search_text or upper(p.code) = upper(rest))
       and (not low_only or p.low_level <> 'ok')
       and (loc_q is null or exists (select 1 from public.inv_locations l where upper(l.code) = upper(loc_q)
              and (l.id = p.default_location_id or exists (select 1 from public.inv_part_stock s where s.part_id = p.id and s.location_id = l.id))))
       and (cat_q is null or p.category_id in (select public.inv_category_subtree(c.id) from public.inv_categories c where lower(c.name) like cat_q || '%'))
       and (ven_q is null or p.vendor_id in (select v.id from public.pur_vendors v where lower(v.name) like ven_q || '%'))
       and (rest <> '' or loc_q is not null or cat_q is not null or ven_q is not null or low_only)
     order by score desc, p.name
     limit lim
  ) x(p, score);
  return out_;
end $$;

-- Exact lookup for scanned or typed codes: part P-XXXX, piece C-41, or a location code.
create or replace function public.inv_lookup(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.inv_can('open_app') then null else coalesce(
    (select jsonb_build_object('kind', 'part', 'code', code) from public.inv_parts where upper(code) = upper(trim(p_code))),
    (select jsonb_build_object('kind', 'part', 'code', p.code, 'piece', pc.code) from public.inv_pieces pc join public.inv_parts p on p.id = pc.part_id
      where upper(pc.code) = upper(trim(p_code))),
    (select jsonb_build_object('kind', 'location', 'code', code) from public.inv_locations where upper(code) = upper(regexp_replace(trim(p_code), '^L-', '', 'i')))
  ) end;
$$;

-- Does a part match the parts-table filters? skip_key leaves one spec out (for filter counts).
-- f: {"specs": {"thread": ["10-32"]}, "ranges": {"len": [0.25, 2]}, "bools": {"locking": true},
--     "in_stock": true, "low": true, "consumable": true, "location": "<uuid>", "vendor": "<uuid>", "q": "text"}
create or replace function public.inv_matches(p public.inv_parts, f jsonb, skip_key text default null)
returns boolean language sql stable security definer set search_path = public as $$
  select
    (not coalesce((f->>'in_stock')::boolean, false) or p.available > 0)
    and (not coalesce((f->>'low')::boolean, false) or p.low_level <> 'ok')
    and (not coalesce((f->>'consumable')::boolean, false) or p.consumable)
    and (nullif(f->>'vendor', '') is null or p.vendor_id = (f->>'vendor')::uuid or p.vendor2_id = (f->>'vendor')::uuid)
    and (nullif(f->>'location', '') is null or p.default_location_id = (f->>'location')::uuid
         or exists (select 1 from public.inv_part_stock s where s.part_id = p.id and s.location_id = (f->>'location')::uuid and s.qty > 0))
    and (nullif(trim(f->>'q'), '') is null or p.search_text like '%' || lower(trim(f->>'q')) || '%')
    and not exists (
      select 1 from jsonb_each(coalesce(f->'specs', '{}')) s(k, v)
       where s.k is distinct from skip_key and jsonb_array_length(s.v) > 0
         and not (coalesce(p.specs->>s.k, p.size->>s.k) in (select jsonb_array_elements_text(s.v))))
    and not exists (
      select 1 from jsonb_each(coalesce(f->'ranges', '{}')) r(k, v)
       where r.k is distinct from skip_key and (
         (nullif(r.v->>0, '') is not null and public.inv_num(coalesce(p.specs->>r.k, p.size->>r.k)) < public.inv_num(r.v->>0))
         or (nullif(r.v->>1, '') is not null and public.inv_num(coalesce(p.specs->>r.k, p.size->>r.k)) > public.inv_num(r.v->>1))
         or public.inv_num(coalesce(p.specs->>r.k, p.size->>r.k)) is null))
    and not exists (
      select 1 from jsonb_each(coalesce(f->'bools', '{}')) b(k, v)
       where b.k is distinct from skip_key and coalesce((p.specs->>b.k)::boolean, false) <> (b.v)::text::boolean);
$$;

-- Parts table page. p_sort: name | available | location | spec:<key> | size:<key>
create or replace function public.inv_parts_page(p_category uuid, p_filters jsonb default '{}', p_sort text default 'name',
  p_desc boolean default false, p_offset int default 0, p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare rows_ jsonb; total int; k text := split_part(coalesce(p_sort, 'name'), ':', 2);
begin
  if not public.inv_can('open_app') then return jsonb_build_object('rows', '[]', 'total', 0); end if;
  p_limit := least(greatest(coalesce(p_limit, 50), 1), 200);
  with matched as (
    select p.* from public.inv_parts p
     where p.archived_at is null
       and (p_category is null or p.category_id in (select public.inv_category_subtree(p_category)))
       and public.inv_matches(p, coalesce(p_filters, '{}'))
  ), sorted as (
    select m.id, row_number() over (order by
      case when p_sort = 'available' and not p_desc then m.available end asc nulls last,
      case when p_sort = 'available' and p_desc then m.available end desc nulls last,
      case when p_sort = 'location' and not p_desc then (select code from public.inv_locations where id = m.default_location_id) end asc nulls last,
      case when p_sort = 'location' and p_desc then (select code from public.inv_locations where id = m.default_location_id) end desc nulls last,
      case when p_sort like 'spec:%' and not p_desc and public.inv_num(coalesce(m.specs->>k, m.size->>k)) is not null then public.inv_num(coalesce(m.specs->>k, m.size->>k)) end asc nulls last,
      case when p_sort like 'spec:%' and p_desc and public.inv_num(coalesce(m.specs->>k, m.size->>k)) is not null then public.inv_num(coalesce(m.specs->>k, m.size->>k)) end desc nulls last,
      case when p_sort like 'spec:%' and not p_desc then coalesce(m.specs->>k, m.size->>k) end asc nulls last,
      case when p_sort like 'spec:%' and p_desc then coalesce(m.specs->>k, m.size->>k) end desc nulls last,
      case when p_desc and p_sort = 'name' then m.name end desc,
      m.name asc) as rn,
      count(*) over () as n
    from matched m
  )
  select coalesce(jsonb_agg(public.inv_part_row(pp) order by s.rn), '[]'), coalesce(max(s.n), 0)
    into rows_, total
    from (select * from sorted where rn > coalesce(p_offset, 0) and rn <= coalesce(p_offset, 0) + p_limit) s
    join public.inv_parts pp on pp.id = s.id;
  -- an empty page still needs the total
  if total = 0 then
    select count(*) into total from public.inv_parts p
     where p.archived_at is null and (p_category is null or p.category_id in (select public.inv_category_subtree(p_category)))
       and public.inv_matches(p, coalesce(p_filters, '{}'));
  end if;
  return jsonb_build_object('rows', rows_, 'total', total);
end $$;

-- Per-choice counts for the filter panel: {"thread": {"10-32": 22, ...}, "_location": {...}, "_vendor": {...}}
create or replace function public.inv_filter_counts(p_category uuid, p_filters jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare out_ jsonb := '{}'; fld jsonb; counts jsonb; fields_ jsonb;
begin
  if not public.inv_can('open_app') then return '{}'; end if;
  select coalesce(c.fields, '[]') into fields_ from public.inv_categories c where c.id = p_category;
  for fld in select * from jsonb_array_elements(coalesce(fields_, '[]')) loop
    if fld->>'type' in ('choice','text','bool') then
      select coalesce(jsonb_object_agg(v, n), '{}') into counts from (
        select coalesce(p.specs->>(fld->>'key'), p.size->>(fld->>'key')) v, count(*) n
          from public.inv_parts p
         where p.archived_at is null and p.category_id in (select public.inv_category_subtree(p_category))
           and coalesce(p.specs->>(fld->>'key'), p.size->>(fld->>'key')) is not null
           and public.inv_matches(p, coalesce(p_filters, '{}'), fld->>'key')
         group by 1 order by 1 limit 60) x;
      out_ := out_ || jsonb_build_object(fld->>'key', counts);
    end if;
  end loop;
  select coalesce(jsonb_object_agg(lid, n), '{}') into counts from (
    select p.default_location_id::text lid, count(*) n from public.inv_parts p
     where p.archived_at is null and p.default_location_id is not null and p.category_id in (select public.inv_category_subtree(p_category))
       and public.inv_matches(p, coalesce(p_filters, '{}') - 'location')
     group by 1) x;
  out_ := out_ || jsonb_build_object('_location', counts);
  select coalesce(jsonb_object_agg(vid, n), '{}') into counts from (
    select p.vendor_id::text vid, count(*) n from public.inv_parts p
     where p.archived_at is null and p.vendor_id is not null and p.category_id in (select public.inv_category_subtree(p_category))
       and public.inv_matches(p, coalesce(p_filters, '{}') - 'vendor')
     group by 1) x;
  return out_ || jsonb_build_object('_vendor', counts);
end $$;

-- Everything the part page shows, in one call. Also records the Recently viewed entry.
create or replace function public.inv_part_view(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.inv_parts; out_ jsonb;
begin
  if not public.inv_can('open_app') then return null; end if;
  select * into p from public.inv_parts where upper(code) = upper(trim(p_code));
  if not found then return null; end if;
  insert into public.inv_recent (member_id, part_id, viewed_at) values (auth.uid(), p.id, now())
  on conflict (member_id, part_id) do update set viewed_at = now();
  out_ := jsonb_build_object(
    'part', to_jsonb(p) - 'search_text',
    'size_line', public.inv_size_line(p.shape, p.size),
    'category_path', public.inv_category_path(p.category_id),
    'low_threshold', public.inv_low_threshold(p.min_qty),
    'vendor', (select jsonb_build_object('id', v.id, 'name', v.name, 'website', v.website) from public.pur_vendors v where v.id = p.vendor_id),
    'vendor2', (select jsonb_build_object('id', v.id, 'name', v.name) from public.pur_vendors v where v.id = p.vendor2_id),
    'stock', coalesce((select jsonb_agg(jsonb_build_object('location_id', l.id, 'code', l.code, 'name', l.name,
                'path', public.inv_location_path(l.id), 'color', public.inv_location_color(l.id), 'qty', s.qty) order by s.qty desc)
              from public.inv_part_stock s join public.inv_locations l on l.id = s.location_id where s.part_id = p.id), '[]'),
    'default_location', (select jsonb_build_object('id', l.id, 'code', l.code, 'name', l.name, 'path', public.inv_location_path(l.id),
                'color', public.inv_location_color(l.id)) from public.inv_locations l where l.id = p.default_location_id),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('id', pc.id, 'code', pc.code, 'len', pc.len, 'width', pc.width,
                'full_size', pc.full_size, 'status', pc.status, 'location_id', pc.location_id,
                'loc_code', (select code from public.inv_locations where id = pc.location_id),
                'loc_color', public.inv_location_color(pc.location_id)) order by pc.len * coalesce(pc.width, 1) desc)
              from public.inv_pieces pc where pc.part_id = p.id and pc.status in ('stock','allocated')), '[]'),
    'allocations', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'build_id', b.id, 'build', b.name, 'due_on', b.due_on,
                'qty', a.qty, 'used_qty', a.used_qty, 'note', a.note) order by b.due_on nulls last)
              from public.inv_allocations a join public.inv_builds b on b.id = a.build_id
             where a.part_id = p.id and b.status = 'open' and a.qty > a.used_qty), '[]'),
    'history', coalesce((select jsonb_agg(h order by (h->>'at') desc) from (
              select jsonb_build_object('id', m.id, 'kind', m.kind, 'qty', m.qty, 'after_qty', m.after_qty, 'reason', m.reason, 'note', m.note,
                'at', m.at, 'undone', m.undone, 'actor_id', m.actor_id, 'who', coalesce(pr.full_name, pr.username),
                'loc_code', (select code from public.inv_locations where id = m.location_id),
                'build', (select name from public.inv_builds where id = m.build_id)) h
                from public.inv_moves m left join public.profiles pr on pr.id = m.actor_id
               where m.part_id = p.id order by m.id desc limit 10) x), '[]'),
    'log', coalesce((select jsonb_agg(h order by (h->>'at') desc) from (
              select jsonb_build_object('id', g.id, 'action', g.action, 'changes', g.changes, 'at', g.at,
                'who', coalesce(pr.full_name, pr.username)) h
                from public.inv_part_log g left join public.profiles pr on pr.id = g.actor_id
               where g.part_id = p.id order by g.id desc limit 10) x), '[]'),
    'assembly', coalesce((select jsonb_agg(jsonb_build_object('part_id', ip.id, 'code', ip.code, 'name', ip.name,
                'size_line', public.inv_size_line(ip.shape, ip.size), 'qty', ai.qty, 'note', ai.note, 'available', ip.available))
              from public.inv_assembly_items ai join public.inv_parts ip on ip.id = ai.part_id where ai.assembly_id = p.id), '[]'),
    'used_in', coalesce((select jsonb_agg(jsonb_build_object('code', ip.code, 'name', ip.name, 'qty', ai.qty))
              from public.inv_assembly_items ai join public.inv_parts ip on ip.id = ai.assembly_id where ai.part_id = p.id), '[]'),
    'favorite', exists (select 1 from public.inv_favorites f where f.member_id = auth.uid() and f.part_id = p.id),
    'my_request', (select jsonb_build_object('id', r.id, 'changes', r.changes, 'note', r.note) from public.inv_edit_requests r
                    where r.part_id = p.id and r.requested_by = auth.uid() and r.status = 'pending'),
    'pending_requests', (select count(*) from public.inv_edit_requests r where r.part_id = p.id and r.status = 'pending'),
    'incoming', coalesce((select jsonb_agg(jsonb_build_object('request_id', r.id, 'num', r.num, 'status', r.status, 'qty', l.qty,
                'received', l.qty_received, 'expected_on', o.expected_on))
              from public.pur_lines l join public.pur_requests r on r.id = l.request_id left join public.pur_orders o on o.id = r.order_id
             where l.inventory_item_id = p.id and r.status in ('submitted','approved','ordered') and l.qty_received < l.qty
               and public.pur_can_see(r.id)), '[]')
  );
  return out_;
end $$;

-- Every card on the person's dashboard in one call.
create or replace function public.inv_dashboard()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); cards jsonb; out_ jsonb := '{}'; c jsonb; t text; n int; my_subteams text[];
begin
  if not public.inv_can('open_app') then return null; end if;
  select d.cards into cards from public.inv_dashboards d where d.member_id = me;
  cards := coalesce(cards, (select default_dashboard from public.inv_settings limit 1));
  select subteams into my_subteams from public.profiles where id = me;
  for c in select * from jsonb_array_elements(cards) loop
    t := c->>'type';
    n := case when c->>'size' = 'tall' then 10 else 5 end;
    if out_ ? (t || coalesce(':' || (c->>'location_id'), '')) then continue; end if;
    out_ := out_ || jsonb_build_object(t || coalesce(':' || (c->>'location_id'), ''), case t
      when 'recent' then (select coalesce(jsonb_agg(public.inv_part_row(p) order by r.viewed_at desc), '[]')
        from (select * from public.inv_recent where member_id = me order by viewed_at desc limit n) r
        join public.inv_parts p on p.id = r.part_id and p.archived_at is null)
      when 'fav_parts' then (select coalesce(jsonb_agg(public.inv_part_row(x.p) order by (x.p).name), '[]')
        from (select p from public.inv_favorites f join public.inv_parts p on p.id = f.part_id
               where f.member_id = me and p.archived_at is null order by p.name limit n) x)
      when 'fav_categories' then (select coalesce(jsonb_agg(jsonb_build_object('id', cat.id, 'name', cat.name, 'icon', cat.icon,
          'parts', (select count(*) from public.inv_parts p where p.archived_at is null and p.category_id in (select public.inv_category_subtree(cat.id))),
          'low', (select count(*) from public.inv_parts p where p.archived_at is null and p.low_level <> 'ok' and p.category_id in (select public.inv_category_subtree(cat.id))))
          order by cat.name), '[]')
        from public.inv_favorites f join public.inv_categories cat on cat.id = f.category_id where f.member_id = me)
      when 'low_stock' then (select coalesce(jsonb_agg(public.inv_part_row(x.p) order by
          array_position(array['out','below','low'], (x.p).low_level), (x.p).available - coalesce((x.p).min_qty, 0)), '[]')
        from (select p from public.inv_parts p
               where p.archived_at is null and p.low_level <> 'ok'
                 and (coalesce(c->>'filter', 'all') = 'all'
                      or (c->>'filter' = 'favorites' and exists (select 1 from public.inv_favorites f where f.member_id = me and f.part_id = p.id))
                      or (c->>'filter' = 'subteam' and (p.subteam = any(my_subteams)
                          or (select subteam from public.inv_categories where id = p.category_id) = any(my_subteams))))
               order by array_position(array['out','below','low'], p.low_level), p.available - coalesce(p.min_qty, 0) limit n) x)
      when 'active_pos' then (select coalesce(jsonb_agg(x order by x->>'sort'), '[]') from (
          select jsonb_build_object('id', r.id, 'num', r.num, 'title', r.title, 'status', r.status,
            'vendor', (select name from public.pur_vendors where id = r.vendor_id), 'po_no', o.po_no, 'expected_on', o.expected_on,
            'total', coalesce(r.actual_total, r.approved_total, r.est_total),
            'items', (select count(*) from public.pur_lines where request_id = r.id),
            'linked', (select count(*) from public.pur_lines where request_id = r.id and inventory_item_id is not null),
            'sort', coalesce(o.expected_on::text, '9999') || r.num::text) x
            from public.pur_requests r left join public.pur_orders o on o.id = r.order_id
           where r.status in ('approved','ordered') and public.pur_can_see(r.id)
           order by o.expected_on nulls last, r.num limit n) y)
      when 'incoming' then (select coalesce(jsonb_agg(x), '[]') from (
          select jsonb_build_object('code', p.code, 'name', p.name, 'qty', l.qty - l.qty_received, 'num', r.num, 'request_id', r.id,
            'expected_on', o.expected_on, 'status', r.status) x
            from public.pur_lines l join public.pur_requests r on r.id = l.request_id left join public.pur_orders o on o.id = r.order_id
            join public.inv_parts p on p.id = l.inventory_item_id
           where r.status in ('approved','ordered') and l.qty_received < l.qty and public.pur_can_see(r.id)
             and exists (select 1 from public.inv_favorites f where f.member_id = me and f.part_id = p.id)
           order by o.expected_on nulls last limit n) y)
      when 'my_allocations' then (select coalesce(jsonb_agg(x), '[]') from (
          select jsonb_build_object('id', a.id, 'code', p.code, 'name', p.name, 'build', b.name, 'due_on', b.due_on,
            'left', a.qty - a.used_qty, 'short', greatest(0, (a.qty - a.used_qty) - greatest(p.on_hand, 0))) x
            from public.inv_allocations a join public.inv_builds b on b.id = a.build_id join public.inv_parts p on p.id = a.part_id
           where a.created_by = me and b.status = 'open' and a.qty > a.used_qty
           order by b.due_on nulls last limit n) y)
      when 'recent_moves' then (select coalesce(jsonb_agg(x), '[]') from (
          select jsonb_build_object('id', m.id, 'code', p.code, 'name', p.name, 'qty', m.qty, 'kind', m.kind, 'reason', m.reason,
            'at', m.at, 'who', coalesce(pr.full_name, pr.username)) x
            from public.inv_moves m join public.inv_parts p on p.id = m.part_id left join public.profiles pr on pr.id = m.actor_id
           where coalesce(c->>'filter', 'all') = 'all' or m.actor_id = me
           order by m.id desc limit n) y)
      when 'pending_edits' then jsonb_build_object(
          'to_approve', (select count(*) from public.inv_edit_requests r where r.status = 'pending' and public.inv_can_approve(r.id)),
          'mine', (select coalesce(jsonb_agg(x), '[]') from (
            select jsonb_build_object('id', r.id, 'status', r.status, 'name', coalesce(p.name, r.changes->>'name'), 'code', p.code,
              'at', coalesce(r.decided_at, r.requested_at)) x
              from public.inv_edit_requests r left join public.inv_parts p on p.id = r.part_id
             where r.requested_by = me order by coalesce(r.decided_at, r.requested_at) desc limit n) y))
      when 'location' then (select coalesce(jsonb_agg(public.inv_part_row(x.p) order by (x.p).name), '[]')
        from (select p from public.inv_parts p
               where p.archived_at is null and nullif(c->>'location_id', '') is not null
                 and (p.default_location_id = (c->>'location_id')::uuid
                      or exists (select 1 from public.inv_part_stock s where s.part_id = p.id and s.location_id = (c->>'location_id')::uuid))
               order by p.name limit n * 2) x)
      else null end);
  end loop;
  return jsonb_build_object('cards', cards, 'data', out_);
end $$;

-- Slow-changing lists, cached in the browser by version.
create or replace function public.inv_catalog(p_have int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v int;
begin
  if not public.inv_can('open_app') then return null; end if;
  select catalog_version into v from public.inv_settings limit 1;
  if p_have is not null and p_have = v then return jsonb_build_object('version', v, 'same', true); end if;
  return jsonb_build_object(
    'version', v,
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'parent_id', c.parent_id, 'name', c.name, 'icon', c.icon,
        'sort', c.sort, 'default_shape', c.default_shape, 'fields', c.fields, 'subteam', c.subteam) order by c.sort, c.name)
        from public.inv_categories c where c.archived_at is null), '[]'),
    'locations', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'parent_id', l.parent_id, 'code', l.code, 'name', l.name,
        'color', l.color, 'eff_color', public.inv_location_color(l.id), 'sort', l.sort, 'notes', l.notes) order by l.sort, l.code)
        from public.inv_locations l where l.archived_at is null), '[]'),
    'vendors', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name) order by v.name)
        from public.pur_vendors v where v.archived_at is null), '[]'),
    'subteams', coalesce((select to_jsonb(subteams) from public.pur_settings limit 1), '[]'),
    'settings', (select jsonb_build_object('kerf', s.kerf, 'scrap_len', s.scrap_len, 'scrap_side', s.scrap_side,
        'buffer_pct', s.buffer_pct, 'buffer_min', s.buffer_min, 'require_approval', s.require_approval) from public.inv_settings s limit 1)
  );
end $$;

-- Counts for the tab badges and the portal tile.
create or replace function public.inv_counts()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.inv_can('open_app') then null else jsonb_build_object(
    'requests', (select count(*) from public.inv_edit_requests r where r.status = 'pending' and public.inv_can_approve(r.id)),
    'low', (select count(*) from public.inv_parts where archived_at is null and low_level <> 'ok')) end;
$$;

-- Category tiles: counts per category (whole subtree).
create or replace function public.inv_category_counts()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.inv_can('open_app') then '{}'::jsonb else coalesce(jsonb_object_agg(c.id, jsonb_build_object(
    'parts', (select count(*) from public.inv_parts p where p.archived_at is null and p.category_id in (select public.inv_category_subtree(c.id))),
    'low', (select count(*) from public.inv_parts p where p.archived_at is null and p.low_level <> 'ok' and p.category_id in (select public.inv_category_subtree(c.id))))), '{}') end
  from public.inv_categories c where c.archived_at is null;
$$;

-- History page: keyset paging (p_before = last id seen).
create or replace function public.inv_history(p_filters jsonb default '{}', p_before bigint default null, p_limit int default 50)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.inv_can('open_app') then '[]'::jsonb else coalesce((select jsonb_agg(x order by (x->>'id')::bigint desc) from (
    select jsonb_build_object('id', m.id, 'at', m.at, 'kind', m.kind, 'qty', m.qty, 'after_qty', m.after_qty, 'reason', m.reason,
      'note', m.note, 'undone', m.undone, 'actor_id', m.actor_id, 'who', coalesce(pr.full_name, pr.username),
      'code', p.code, 'name', p.name, 'size_line', public.inv_size_line(p.shape, p.size), 'unit', p.unit,
      'loc_code', l.code, 'loc_color', public.inv_location_color(l.id), 'build', b.name,
      'source', case when m.pur_line_id is not null then 'purchases' when m.kind = 'undo' then 'undo' else 'app' end) x
      from public.inv_moves m
      join public.inv_parts p on p.id = m.part_id
      left join public.inv_locations l on l.id = m.location_id
      left join public.inv_builds b on b.id = m.build_id
      left join public.profiles pr on pr.id = m.actor_id
     where (p_before is null or m.id < p_before)
       and (nullif(p_filters->>'part', '') is null or p.code = p_filters->>'part')
       and (nullif(p_filters->>'actor', '') is null or m.actor_id = (p_filters->>'actor')::uuid)
       and (nullif(p_filters->>'location', '') is null or m.location_id = (p_filters->>'location')::uuid)
       and (nullif(p_filters->>'category', '') is null or p.category_id in (select public.inv_category_subtree((p_filters->>'category')::uuid)))
       and (nullif(p_filters->>'build', '') is null or m.build_id = (p_filters->>'build')::uuid)
       and (nullif(p_filters->>'kind', '') is null or m.kind = p_filters->>'kind'
            or (p_filters->>'kind' = 'takes' and m.qty < 0) or (p_filters->>'kind' = 'adds' and m.qty > 0))
       and (nullif(p_filters->>'from', '') is null or m.at >= (p_filters->>'from')::date)
       and (nullif(p_filters->>'to', '') is null or m.at < (p_filters->>'to')::date + 1)
     order by m.id desc
     limit least(greatest(coalesce(p_limit, 50), 1), 500)) y), '[]'::jsonb) end;
$$;

-- Everything in one location (and the locations under it), for the bin view.
create or replace function public.inv_location_view(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare l public.inv_locations;
begin
  if not public.inv_can('open_app') then return null; end if;
  select * into l from public.inv_locations where upper(code) = upper(regexp_replace(trim(p_code), '^L-', '', 'i'));
  if not found then return null; end if;
  return jsonb_build_object(
    'location', to_jsonb(l) || jsonb_build_object('path', public.inv_location_path(l.id), 'eff_color', public.inv_location_color(l.id)),
    'children', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'color', public.inv_location_color(c.id)) order by c.sort, c.code)
        from public.inv_locations c where c.parent_id = l.id and c.archived_at is null), '[]'),
    'parts', coalesce((select jsonb_agg(public.inv_part_row(p) || jsonb_build_object('here',
          coalesce((select qty from public.inv_part_stock s where s.part_id = p.id and s.location_id = l.id), 0)) order by p.name)
        from public.inv_parts p
       where p.archived_at is null and (p.default_location_id = l.id
         or exists (select 1 from public.inv_part_stock s where s.part_id = p.id and s.location_id = l.id and s.qty > 0)
         or exists (select 1 from public.inv_pieces pc where pc.part_id = p.id and pc.location_id = l.id and pc.status = 'stock'))), '[]'));
end $$;

-- Edit requests visible to the caller: ones they can decide, and their own.
create or replace function public.inv_requests(p_status text default 'pending')
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.inv_can('open_app') then '[]'::jsonb else coalesce((select jsonb_agg(x order by x->>'requested_at' desc) from (
    select jsonb_build_object('id', r.id, 'part_id', r.part_id, 'code', p.code, 'name', coalesce(p.name, r.changes->>'name'),
      'changes', r.changes, 'base', r.base, 'current', case when p.id is not null then public.inv_part_snapshot(p.id) end,
      'note', r.note, 'status', r.status, 'requested_at', r.requested_at, 'requested_by', r.requested_by,
      'who', coalesce(pr.full_name, pr.username), 'decided_at', r.decided_at, 'decision_note', r.decision_note,
      'decider', (select coalesce(full_name, username) from public.profiles where id = r.decided_by),
      'can_decide', r.status = 'pending' and public.inv_can_approve(r.id), 'mine', r.requested_by = auth.uid()) x
      from public.inv_edit_requests r left join public.inv_parts p on p.id = r.part_id left join public.profiles pr on pr.id = r.requested_by
     where (case when p_status = 'pending' then r.status = 'pending' else r.status <> 'pending' end)
       and (r.requested_by = auth.uid() or public.inv_can_approve(r.id)
            or (p_status <> 'pending' and public.inv_can('approve_edits')))
     order by r.requested_at desc limit 200) y), '[]'::jsonb) end;
$$;

-- Builds with allocation totals.
create or replace function public.inv_builds_view(p_build uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.inv_can('open_app') then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object(
      'id', b.id, 'name', b.name, 'subteam', b.subteam, 'due_on', b.due_on, 'status', b.status, 'notes', b.notes,
      'items', case when p_build is null then null else coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'code', p.code, 'name', p.name,
          'size_line', public.inv_size_line(p.shape, p.size), 'qty', a.qty, 'used_qty', a.used_qty, 'price', p.price, 'on_hand', p.on_hand,
          'short', greatest(0, (a.qty - a.used_qty) - greatest(p.on_hand - (p.allocated - (a.qty - a.used_qty)), 0)), 'note', a.note) order by p.name)
        from public.inv_allocations a join public.inv_parts p on p.id = a.part_id where a.build_id = b.id), '[]') end,
      'parts', (select count(*) from public.inv_allocations a where a.build_id = b.id),
      'cost', (select coalesce(sum(a.qty * coalesce(p.price, 0)), 0) from public.inv_allocations a join public.inv_parts p on p.id = a.part_id where a.build_id = b.id))
      order by b.status, b.due_on nulls last, b.name)
    from public.inv_builds b where p_build is null or b.id = p_build), '[]'::jsonb) end;
$$;

-- Low-stock alerts waiting to go out, with who gets each (people who starred the part, and
-- approvers for its subteam). Marks them sent. Called by the cron with the service role only.
create or replace function public.inv_alert_batch()
returns jsonb language plpgsql security definer set search_path = public as $$
declare out_ jsonb;
begin
  with batch as (
    update public.inv_alerts a set sent_at = now() where a.sent_at is null returning a.part_id
  ), parts as (
    select distinct p.id, p.code, p.name, p.low_level, p.available, p.min_qty, p.unit, coalesce(p.subteam, c.subteam) as subteam
      from batch b join public.inv_parts p on p.id = b.part_id join public.inv_categories c on c.id = p.category_id
     where p.low_level <> 'ok' and p.archived_at is null
  )
  select coalesce(jsonb_agg(jsonb_build_object('code', parts.code, 'name', parts.name, 'level', parts.low_level,
      'available', parts.available, 'min', parts.min_qty, 'unit', parts.unit,
      'to', (select coalesce(jsonb_agg(distinct y.uid), '[]') from (
          select f.member_id as uid from public.inv_favorites f where f.part_id = parts.id
          union
          select pr.id from public.profiles pr
           where pr.status = 'active' and public.inv_can('approve_edits', pr.id)
             and (pr.role <> 'student' or parts.subteam = any(pr.subteams))) y))), '[]')
    into out_ from parts;
  return out_;
end $$;
revoke execute on function public.inv_alert_batch() from public, anon, authenticated;

-- ============================================================
-- 8. Row level security
-- ============================================================
alter table public.inv_perms enable row level security;
alter table public.inv_role_defaults enable row level security;
alter table public.inv_perm_overrides enable row level security;
alter table public.inv_settings enable row level security;
alter table public.inv_categories enable row level security;
alter table public.inv_locations enable row level security;
alter table public.inv_parts enable row level security;
alter table public.inv_part_stock enable row level security;
alter table public.inv_pieces enable row level security;
alter table public.inv_builds enable row level security;
alter table public.inv_allocations enable row level security;
alter table public.inv_moves enable row level security;
alter table public.inv_assembly_items enable row level security;
alter table public.inv_edit_requests enable row level security;
alter table public.inv_part_log enable row level security;
alter table public.inv_favorites enable row level security;
alter table public.inv_recent enable row level security;
alter table public.inv_dashboards enable row level security;
alter table public.inv_alerts enable row level security;   -- no policies: the cron uses the service role

drop policy if exists "read perms" on public.inv_perms;
create policy "read perms" on public.inv_perms for select using (public.is_active_member());
drop policy if exists "read role defaults" on public.inv_role_defaults;
create policy "read role defaults" on public.inv_role_defaults for select using (public.is_active_member());
drop policy if exists "edit role defaults" on public.inv_role_defaults;
create policy "edit role defaults" on public.inv_role_defaults for all
  using (public.inv_can('manage_permissions')) with check (public.inv_can('manage_permissions'));
drop policy if exists "read overrides" on public.inv_perm_overrides;
create policy "read overrides" on public.inv_perm_overrides for select
  using (user_id = auth.uid() or public.inv_can('manage_permissions'));
drop policy if exists "edit overrides" on public.inv_perm_overrides;
create policy "edit overrides" on public.inv_perm_overrides for all
  using (public.inv_can('manage_permissions')) with check (public.inv_can('manage_permissions'));

drop policy if exists "read settings" on public.inv_settings;
create policy "read settings" on public.inv_settings for select using (public.inv_can('open_app'));
drop policy if exists "edit settings" on public.inv_settings;
create policy "edit settings" on public.inv_settings for update using (public.inv_can('settings')) with check (public.inv_can('settings'));

drop policy if exists "read categories" on public.inv_categories;
create policy "read categories" on public.inv_categories for select using (public.inv_can('open_app'));
drop policy if exists "edit categories" on public.inv_categories;
create policy "edit categories" on public.inv_categories for all
  using (public.inv_can('manage_categories')) with check (public.inv_can('manage_categories'));

drop policy if exists "read locations" on public.inv_locations;
create policy "read locations" on public.inv_locations for select using (public.inv_can('open_app'));
drop policy if exists "edit locations" on public.inv_locations;
create policy "edit locations" on public.inv_locations for all
  using (public.inv_can('manage_locations')) with check (public.inv_can('manage_locations'));

-- Parts, stock, pieces, moves: read for app users; all writes through the functions above.
drop policy if exists "read parts" on public.inv_parts;
create policy "read parts" on public.inv_parts for select using (public.inv_can('open_app'));
drop policy if exists "read part stock" on public.inv_part_stock;
create policy "read part stock" on public.inv_part_stock for select using (public.inv_can('open_app'));
drop policy if exists "read pieces" on public.inv_pieces;
create policy "read pieces" on public.inv_pieces for select using (public.inv_can('open_app'));
drop policy if exists "read moves" on public.inv_moves;
create policy "read moves" on public.inv_moves for select using (public.inv_can('open_app'));
drop policy if exists "read assembly items" on public.inv_assembly_items;
create policy "read assembly items" on public.inv_assembly_items for select using (public.inv_can('open_app'));
drop policy if exists "read part log" on public.inv_part_log;
create policy "read part log" on public.inv_part_log for select using (public.inv_can('open_app'));

drop policy if exists "read builds" on public.inv_builds;
create policy "read builds" on public.inv_builds for select using (public.inv_can('open_app'));
drop policy if exists "read allocations" on public.inv_allocations;
create policy "read allocations" on public.inv_allocations for select using (public.inv_can('open_app'));

drop policy if exists "read requests" on public.inv_edit_requests;
create policy "read requests" on public.inv_edit_requests for select
  using (requested_by = auth.uid() or public.inv_can('approve_edits'));

drop policy if exists "own favorites" on public.inv_favorites;
create policy "own favorites" on public.inv_favorites for all
  using (member_id = auth.uid()) with check (member_id = auth.uid() and public.inv_can('open_app'));
drop policy if exists "own recent" on public.inv_recent;
create policy "own recent" on public.inv_recent for all
  using (member_id = auth.uid()) with check (member_id = auth.uid() and public.inv_can('open_app'));
drop policy if exists "own dashboard" on public.inv_dashboards;
create policy "own dashboard" on public.inv_dashboards for all
  using (member_id = auth.uid()) with check (member_id = auth.uid() and public.inv_can('open_app'));

-- ============================================================
-- 9. Photos (private bucket 'inventory': parts/{part_id}/{uuid}.jpg)
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('inventory', 'inventory', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "inventory read" on storage.objects;
create policy "inventory read" on storage.objects for select to authenticated using (
  bucket_id = 'inventory' and public.inv_can('open_app'));
drop policy if exists "inventory upload" on storage.objects;
create policy "inventory upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'inventory' and (public.inv_can('edit_parts') or public.inv_can('request_edits') or public.inv_can('add_parts')));
drop policy if exists "inventory delete" on storage.objects;
create policy "inventory delete" on storage.objects for delete to authenticated using (
  bucket_id = 'inventory' and public.inv_can('edit_parts'));

-- ============================================================
-- 10. Starting categories and locations (only on an empty install)
-- ============================================================
do $$
declare hw uuid; st uuid; mo uuid; el uuid; sc uuid; shop uuid; cab uuid;
begin
  if exists (select 1 from public.inv_categories) then return; end if;
  insert into public.inv_categories (name, icon, sort) values ('Hardware', '🔩', 10) returning id into hw;
  insert into public.inv_categories (name, icon, sort, parent_id, default_shape) values ('Screws', '🔩', 10, hw, 'fastener') returning id into sc;
  insert into public.inv_categories (name, sort, parent_id, default_shape, fields) values
    ('Socket head cap screws', 10, sc, 'fastener', '[
      {"key":"thread","label":"Thread","type":"choice","choices":["4-40","6-32","8-32","10-24","10-32","1/4-20","M3","M4","M5"],"in_table":true},
      {"key":"len","label":"Length","type":"number","unit":"in.","in_table":true},
      {"key":"material","label":"Material","type":"choice","choices":["Alloy steel","Stainless","Aluminum"],"in_table":true},
      {"key":"finish","label":"Finish","type":"choice","choices":["Black oxide","Zinc","Plain"],"in_table":true}]'),
    ('Button head screws', 20, sc, 'fastener', '[
      {"key":"thread","label":"Thread","type":"choice","choices":["4-40","6-32","8-32","10-24","10-32","1/4-20","M3","M4","M5"],"in_table":true},
      {"key":"len","label":"Length","type":"number","unit":"in.","in_table":true},
      {"key":"material","label":"Material","type":"choice","choices":["Alloy steel","Stainless"],"in_table":true}]');
  insert into public.inv_categories (name, sort, parent_id, default_shape, fields) values
    ('Nuts', 20, hw, 'fastener', '[{"key":"thread","label":"Thread","type":"choice","choices":["8-32","10-32","1/4-20"],"in_table":true},{"key":"style","label":"Style","type":"choice","choices":["Nylock","Hex","Keps"],"in_table":true}]'),
    ('Washers', 30, hw, 'spacer', '[]'),
    ('Rivets', 40, hw, 'fastener', '[{"key":"dia","label":"Diameter","type":"choice","choices":["1/8","3/16"],"in_table":true},{"key":"grip","label":"Grip range","type":"text","in_table":true}]'),
    ('Spacers', 50, hw, 'spacer', '[]');
  insert into public.inv_categories (name, icon, sort) values ('Stock', '📐', 20) returning id into st;
  insert into public.inv_categories (name, sort, parent_id, default_shape, fields) values
    ('Aluminum sheet', 10, st, 'sheet', '[{"key":"alloy","label":"Alloy","type":"choice","choices":["5052","6061"],"in_table":true},{"key":"t","label":"Thickness","type":"number","unit":"in.","in_table":true}]'),
    ('Polycarbonate', 20, st, 'sheet', '[{"key":"t","label":"Thickness","type":"number","unit":"in.","in_table":true},{"key":"color","label":"Color","type":"choice","choices":["Clear","Black"],"in_table":true}]'),
    ('Tube and extrusion', 30, st, 'bar', '[{"key":"alloy","label":"Alloy","type":"choice","choices":["6061","6063"],"in_table":true},{"key":"w","label":"W","type":"number","unit":"in.","in_table":true},{"key":"h","label":"H","type":"number","unit":"in.","in_table":true},{"key":"wall","label":"Wall","type":"number","unit":"in.","in_table":true}]'),
    ('Shaft', 40, st, 'round', '[{"key":"profile","label":"Profile","type":"choice","choices":["Hex","Round","Thunderhex"],"in_table":true},{"key":"od","label":"Size","type":"number","unit":"in.","in_table":true},{"key":"material","label":"Material","type":"choice","choices":["Steel","Aluminum"],"in_table":true}]');
  insert into public.inv_categories (name, icon, sort) values ('Motion', '⚙️', 30) returning id into mo;
  insert into public.inv_categories (name, sort, parent_id, default_shape, fields) values
    ('Bearings', 10, mo, 'spacer', '[{"key":"type","label":"Type","type":"choice","choices":["Flanged","Radial","Thrust"],"in_table":true}]'),
    ('Gears', 20, mo, 'gear', '[{"key":"material","label":"Material","type":"choice","choices":["Steel","Aluminum","Plastic"],"in_table":true}]'),
    ('Pulleys and belts', 30, mo, 'gear', '[]'),
    ('Chain and sprockets', 40, mo, 'gear', '[]');
  insert into public.inv_categories (name, icon, sort) values ('Electrical', '⚡', 40) returning id into el;
  insert into public.inv_categories (name, sort, parent_id, default_shape, fields) values
    ('Motors', 10, el, 'none', '[{"key":"model","label":"Model","type":"choice","choices":["NEO","NEO 550","NEO Vortex","Kraken X60","Falcon 500"],"in_table":true}]'),
    ('Motor controllers', 20, el, 'none', '[]'),
    ('Wire', 30, el, 'linear', '[{"key":"gauge","label":"Gauge","type":"choice","choices":["10 AWG","12 AWG","14 AWG","18 AWG","22 AWG"],"in_table":true},{"key":"color","label":"Color","type":"choice","choices":["Red","Black","Other"],"in_table":true}]'),
    ('Connectors', 40, el, 'none', '[]'),
    ('Sensors', 50, el, 'none', '[]');
  insert into public.inv_categories (name, icon, sort, default_shape) values
    ('Pneumatics', '💨', 50, 'none'), ('Consumables', '🧻', 60, 'none'), ('Tools', '🛠️', 70, 'none'), ('COTS assemblies', '📦', 80, 'none');

  if not exists (select 1 from public.inv_locations) then
    insert into public.inv_locations (code, name, sort) values ('SHOP', 'Shop', 10) returning id into shop;
    insert into public.inv_locations (code, name, color, sort, parent_id) values ('B', 'Blue cabinet', 'blue', 10, shop) returning id into cab;
    insert into public.inv_locations (code, name, sort, parent_id) values ('B1', 'Bin B1', 1, cab), ('B2', 'Bin B2', 2, cab), ('B3', 'Bin B3', 3, cab);
    insert into public.inv_locations (code, name, color, sort, parent_id) values ('RACK', 'Stock rack', 'green', 20, shop), ('ELEC', 'Electrical cabinet', 'red', 30, shop);
  end if;
end $$;
