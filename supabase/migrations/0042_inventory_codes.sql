-- 0042: Inventory part numbers (IPN) and barcode / QR codes linked to parts.
-- Run after 0038_inventory.sql. Safe to run more than once.
--
-- IPN = the part's category code (3 letters) - number typed on the part (SirFelix, 2026-12-13: no main-category code).
--   Hardware > Fasteners (FAS), number M3X10  ->  FAS-M3X10
-- Every category has a 3-letter code, by default the first 3 letters of its name (a Lead can change it).
-- Codes are unique across all categories. A category with no code uses the nearest coded category above it.
-- Full IPNs are unique (archived parts included). The IPN updates by itself when a category code changes.
--
-- Linked codes: any number of barcodes / QR payloads per part (manufacturer or vendor labels).
-- Scanning one, or the part code, or the IPN, opens the part.

do $$
begin
  if to_regclass('public.inv_parts') is null then raise exception 'Run 0038_inventory.sql first.'; end if;
end $$;

-- ============================================================
-- 1. Columns and the codes table
-- ============================================================
alter table public.inv_categories add column if not exists ipn_code text;
alter table public.inv_parts add column if not exists ipn_suffix text;
alter table public.inv_parts add column if not exists ipn text;
create unique index if not exists inv_parts_ipn on public.inv_parts (ipn) where ipn is not null;

create table if not exists public.inv_part_codes (
  id uuid primary key default gen_random_uuid(),
  part_id uuid not null references public.inv_parts(id) on delete cascade,
  code text not null check (length(code) between 1 and 500),
  format text,                                           -- qr_code, ean_13, code_128, ... or 'typed'
  label text check (label is null or length(label) <= 80),
  added_by uuid references public.profiles(id) on delete set null,
  added_at timestamptz not null default now()
);
create unique index if not exists inv_part_codes_code on public.inv_part_codes (code);
create index if not exists inv_part_codes_part on public.inv_part_codes (part_id);

alter table public.inv_part_codes enable row level security;
drop policy if exists "read part codes" on public.inv_part_codes;
create policy "read part codes" on public.inv_part_codes for select using (public.inv_can('open_app'));
-- Writes go through inv_add_code / inv_remove_code.

-- ============================================================
-- 2. Category codes
-- ============================================================
-- Top-level category of a category (itself when it has no parent).
create or replace function public.inv_category_top(cat uuid)
returns uuid language sql stable security definer set search_path = public as $$
  with recursive up as (
    select id, parent_id, 0 as depth from public.inv_categories where id = cat
    union all select c.id, c.parent_id, up.depth + 1 from public.inv_categories c join up on c.id = up.parent_id where up.depth < 8
  ) select id from up where parent_id is null limit 1;
$$;

-- The code of the part's category, or of the nearest category above it that has one; null when none do.
create or replace function public.inv_ipn_prefix(cat uuid)
returns text language sql stable security definer set search_path = public as $$
  with recursive up as (
    select id, parent_id, ipn_code, 0 as depth from public.inv_categories where id = cat
    union all select c.id, c.parent_id, c.ipn_code, up.depth + 1 from public.inv_categories c join up on c.id = up.parent_id where up.depth < 8
  ) select ipn_code from up where ipn_code is not null order by depth limit 1;
$$;

-- Default code: the first 3 letters of the name; if taken, the first 2 letters + a later letter, then the first + two later ones.
create or replace function public.inv_default_ipn_code(p_name text, p_except uuid default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare l text := upper(regexp_replace(coalesce(p_name, ''), '[^A-Za-z]', '', 'g')); c text; j int; k int;
begin
  if length(l) < 3 then l := rpad(l, 3, 'X'); end if;
  c := substr(l, 1, 3);
  if not exists (select 1 from public.inv_categories where ipn_code = c and id is distinct from p_except) then return c; end if;
  for k in 4..length(l) loop
    c := substr(l, 1, 2) || substr(l, k, 1);
    if not exists (select 1 from public.inv_categories where ipn_code = c and id is distinct from p_except) then return c; end if;
  end loop;
  for j in 2..length(l) loop
    for k in j + 1..length(l) loop
      c := substr(l, 1, 1) || substr(l, j, 1) || substr(l, k, 1);
      if not exists (select 1 from public.inv_categories where ipn_code = c and id is distinct from p_except) then return c; end if;
    end loop;
  end loop;
  return null;  -- nothing free: a Lead picks one
end $$;

create or replace function public.inv_category_code_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare clash text;
begin
  -- New categories get the default code; after that it only changes when someone edits it (it renames IPNs).
  if tg_op = 'INSERT' and nullif(trim(coalesce(new.ipn_code, '')), '') is null then
    new.ipn_code := public.inv_default_ipn_code(new.name, new.id);
  end if;
  new.ipn_code := nullif(upper(trim(coalesce(new.ipn_code, ''))), '');
  if new.ipn_code is null then return new; end if;
  if new.ipn_code !~ '^[A-Z]{3}$' then raise exception 'An IPN abbreviation is 3 letters, like FAS.'; end if;
  select name into clash from public.inv_categories where ipn_code = new.ipn_code and id <> new.id limit 1;
  if clash is not null then raise exception 'Abbreviation % is already used by %.', new.ipn_code, clash; end if;
  return new;
end $$;
drop trigger if exists inv_category_code_check on public.inv_categories;
create trigger inv_category_code_check before insert or update of ipn_code on public.inv_categories
  for each row execute function public.inv_category_code_check();

-- ============================================================
-- 3. Part IPN
-- ============================================================
-- Runs before inv_part_before (triggers fire in name order) so the search text includes the IPN.
create or replace function public.inv_part_ipn()
returns trigger language plpgsql security definer set search_path = public as $$
declare other_ record;
begin
  new.ipn_suffix := nullif(upper(trim(coalesce(new.ipn_suffix, ''))), '');
  if new.ipn_suffix is not null and new.ipn_suffix !~ '^[A-Z0-9][A-Z0-9.-]{0,19}$' then
    raise exception 'The part number can use letters, numbers, dots and dashes (up to 20), like M3X10.';
  end if;
  new.ipn := case when new.ipn_suffix is null then null
                  else public.inv_ipn_prefix(new.category_id) || '-' || new.ipn_suffix end;
  if new.ipn is not null and (tg_op = 'INSERT' or new.ipn is distinct from old.ipn) then
    select code, name, archived_at into other_ from public.inv_parts where ipn = new.ipn and id <> new.id limit 1;
    if found then
      raise exception 'IPN % is already used by % (%)%. Pick a different number.', new.ipn, other_.name, other_.code,
        case when other_.archived_at is not null then ', an archived part' else '' end;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists inv_part_a_ipn on public.inv_parts;
create trigger inv_part_a_ipn before insert or update on public.inv_parts
  for each row execute function public.inv_part_ipn();

-- A category code (or where a category sits) changed: rebuild the IPNs under it.
create or replace function public.inv_category_ipn_refresh()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.ipn_code is distinct from old.ipn_code or new.parent_id is distinct from old.parent_id then
    update public.inv_parts set ipn_suffix = ipn_suffix
     where ipn_suffix is not null and category_id in (select public.inv_category_subtree(new.id));
  end if;
  return null;
end $$;
drop trigger if exists inv_category_ipn_refresh on public.inv_categories;
create trigger inv_category_ipn_refresh after update of ipn_code, parent_id on public.inv_categories
  for each row execute function public.inv_category_ipn_refresh();

-- Is this IPN free? Returns the part using it, or null. For the live check in the part form.
create or replace function public.inv_ipn_check(p_ipn text, p_except uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.inv_can('open_app') then null else
    (select jsonb_build_object('code', code, 'name', name, 'archived', archived_at is not null) from public.inv_parts
      where ipn = upper(trim(p_ipn)) and id is distinct from p_except limit 1) end;
$$;

-- ============================================================
-- 4. Redefined from 0038: search text, form fields, snapshot, rows, part view, catalog
-- ============================================================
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
    new.code, new.ipn, new.name, new.description, new.part_no, array_to_string(new.tags, ' '),
    (select string_agg(pc.code, ' ') from public.inv_part_codes pc where pc.part_id = new.id),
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
    ipn_suffix = case when c ? 'ipn_suffix' then nullif(upper(trim(c->>'ipn_suffix')), '') else ipn_suffix end,
    photos = case when c ? 'photos' then coalesce((select array_agg(x) from jsonb_array_elements_text(c->'photos') x), '{}') else photos end,
    updated_by = auth.uid()
  where id = p_part;
  if c ? 'locked' and public.inv_can('manage_categories') then
    update public.inv_parts set locked = (c->>'locked')::boolean where id = p_part;
  end if;
  perform public.inv_refresh_part(p_part);
end $$;

create or replace function public.inv_part_snapshot(p_part uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(p) - array['search_text','on_hand','allocated','available','low_level','uncut_left','size_a','size_b','size_c',
                             'created_at','created_by','updated_at','updated_by','archived_at','archive_reason','code','id','ipn']
  from public.inv_parts p where p.id = p_part;
$$;

create or replace function public.inv_part_row(p public.inv_parts)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'code', p.code, 'ipn', p.ipn, 'name', p.name, 'size_line', public.inv_size_line(p.shape, p.size),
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

create or replace function public.inv_part_view(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.inv_parts; out_ jsonb;
begin
  if not public.inv_can('open_app') then return null; end if;
  -- The part code (P-XXXX), its IPN, or a linked barcode / QR code all open the part.
  select * into p from public.inv_parts where upper(code) = upper(trim(p_code));
  if not found then select * into p from public.inv_parts where upper(ipn) = upper(trim(p_code)); end if;
  if not found then
    select pp.* into p from public.inv_part_codes c join public.inv_parts pp on pp.id = c.part_id where c.code = trim(p_code);
  end if;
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
    'ipn_prefix', public.inv_ipn_prefix(p.category_id),
    'codes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'format', c.format, 'label', c.label,
                'added_at', c.added_at, 'who', coalesce(pr.full_name, pr.username)) order by c.added_at)
              from public.inv_part_codes c left join public.profiles pr on pr.id = c.added_by where c.part_id = p.id), '[]'),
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
        'sort', c.sort, 'default_shape', c.default_shape, 'fields', c.fields, 'subteam', c.subteam, 'ipn_code', c.ipn_code) order by c.sort, c.name)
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


-- ============================================================
-- 5. Scanning: lookup, link, unlink
-- ============================================================
-- Exact lookup for one value: part code, IPN, linked barcode / QR, piece C-41, or a location.
create or replace function public.inv_lookup_exact(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when nullif(trim(p_code), '') is null then null else coalesce(
    (select jsonb_build_object('kind', 'part', 'code', code, 'match', 'code') from public.inv_parts where upper(code) = upper(trim(p_code)) limit 1),
    (select jsonb_build_object('kind', 'part', 'code', code, 'match', 'ipn') from public.inv_parts where ipn = upper(trim(p_code)) limit 1),
    (select jsonb_build_object('kind', 'part', 'code', p.code, 'match', 'linked') from public.inv_part_codes c join public.inv_parts p on p.id = c.part_id
      where c.code = trim(p_code) limit 1),
    (select jsonb_build_object('kind', 'part', 'code', p.code, 'match', 'linked') from public.inv_part_codes c join public.inv_parts p on p.id = c.part_id
      where upper(c.code) = upper(trim(p_code)) limit 1),
    (select jsonb_build_object('kind', 'part', 'code', p.code, 'piece', pc.code, 'match', 'piece') from public.inv_pieces pc join public.inv_parts p on p.id = pc.part_id
      where upper(pc.code) = upper(trim(p_code)) limit 1),
    (select jsonb_build_object('kind', 'location', 'code', code, 'match', 'location') from public.inv_locations
      where upper(code) = upper(regexp_replace(trim(p_code), '^L-', '', 'i')) limit 1)
  ) end;
$$;
revoke execute on function public.inv_lookup_exact(text) from public, anon, authenticated;

-- A part by its exact name, only when one (not archived) part has that name.
create or replace function public.inv_lookup_name(p_name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when count(*) = 1 then jsonb_build_object('kind', 'part', 'code', min(code), 'match', 'name') end
    from public.inv_parts where archived_at is null and nullif(trim(p_name), '') is not null and lower(name) = lower(trim(p_name));
$$;
revoke execute on function public.inv_lookup_name(text) from public, anon, authenticated;

-- What the scanner calls. Part QR codes hold "IPN\nPart name", or just the part name when there's no IPN,
-- so: the whole value first (a linked code can have several lines), then the first line, then the name.
create or replace function public.inv_lookup(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text := trim(replace(coalesce(p_code, ''), E'\r', '')); first_ text; rest_ text;
begin
  if not public.inv_can('open_app') or t = '' then return null; end if;
  first_ := trim(split_part(t, E'\n', 1));
  rest_ := trim(substr(t, length(split_part(t, E'\n', 1)) + 2));
  return coalesce(
    public.inv_lookup_exact(t),
    case when rest_ <> '' then public.inv_lookup_exact(first_) end,
    case when rest_ <> '' then public.inv_lookup_name(rest_) end,
    public.inv_lookup_name(t));
end $$;

create or replace function public.inv_part_codes_json(p_part uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'format', c.format, 'label', c.label,
    'added_at', c.added_at, 'who', coalesce(pr.full_name, pr.username)) order by c.added_at), '[]')
  from public.inv_part_codes c left join public.profiles pr on pr.id = c.added_by where c.part_id = p_part;
$$;

-- Link a scanned or typed barcode / QR code to a part. Returns the part's codes.
create or replace function public.inv_add_code(p_part uuid, p_code text, p_format text default null, p_label text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.inv_parts; c text := trim(coalesce(p_code, '')); other_ record;
begin
  select * into p from public.inv_parts where id = p_part;
  if not found then raise exception 'Part not found.'; end if;
  -- Editors, or whoever just created the part (the new-part form links its codes right after saving).
  if not (public.inv_can('edit_parts') or (public.inv_can('add_parts') and p.created_by = auth.uid())) then
    raise exception 'You can''t link codes to parts. Ask a student leader or mentor.';
  end if;
  if p.locked and not public.inv_can('manage_categories') then raise exception 'This part is locked. Ask a Lead to change it.'; end if;
  if c = '' then raise exception 'Scan or type a code first.'; end if;
  if length(c) > 500 then raise exception 'That code is too long (500 characters at most).'; end if;
  select pp.code, pp.name, pp.id into other_ from public.inv_part_codes x join public.inv_parts pp on pp.id = x.part_id where x.code = c;
  if found then
    if other_.id = p_part then raise exception 'That code is already linked to this part.'; end if;
    raise exception 'That code is already linked to % (%).', other_.name, other_.code;
  end if;
  select code, name into other_ from public.inv_parts where id <> p_part and (upper(code) = upper(c) or ipn = upper(c)) limit 1;
  if found then raise exception 'That''s the part number of % (%).', other_.name, other_.code; end if;
  insert into public.inv_part_codes (part_id, code, format, label, added_by)
  values (p_part, c, nullif(trim(p_format), ''), nullif(trim(p_label), ''), auth.uid());
  insert into public.inv_part_log (part_id, action, changes, actor_id)
  values (p_part, 'Code linked', jsonb_build_object('code', jsonb_build_array(null, c)), auth.uid());
  update public.inv_parts set updated_by = auth.uid() where id = p_part;  -- refreshes the search text
  return public.inv_part_codes_json(p_part);
end $$;

create or replace function public.inv_remove_code(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.inv_part_codes; p public.inv_parts;
begin
  select * into r from public.inv_part_codes where id = p_id;
  if not found then raise exception 'Code not found.'; end if;
  select * into p from public.inv_parts where id = r.part_id;
  if not public.inv_can('edit_parts') then raise exception 'You can''t change linked codes.'; end if;
  if p.locked and not public.inv_can('manage_categories') then raise exception 'This part is locked. Ask a Lead to change it.'; end if;
  delete from public.inv_part_codes where id = p_id;
  insert into public.inv_part_log (part_id, action, changes, actor_id)
  values (r.part_id, 'Code removed', jsonb_build_object('code', jsonb_build_array(r.code, null)), auth.uid());
  update public.inv_parts set updated_by = auth.uid() where id = r.part_id;
  return public.inv_part_codes_json(r.part_id);
end $$;

-- ============================================================
-- 6. Default codes for the categories that exist (first 3 letters of the name; only where none is set yet)
-- ============================================================
do $$
declare cat record;
begin
  for cat in
    with recursive t as (
      select id, name, sort, 0 as depth from public.inv_categories where parent_id is null
      union all select c.id, c.name, c.sort, t.depth + 1 from public.inv_categories c join t on c.parent_id = t.id where t.depth < 8
    ) select t.id, t.name from t join public.inv_categories c on c.id = t.id where c.ipn_code is null order by t.depth desc, t.sort, t.name
  loop
    update public.inv_categories set ipn_code = public.inv_default_ipn_code(cat.name, cat.id) where id = cat.id;
  end loop;
end $$;


-- Fix from 0038: inv_search uses pg_trgm (word_similarity, <%), which 0015 installed in the extensions schema.
alter function public.inv_search(text, int) set search_path = public, extensions;

notify pgrst, 'reload schema';
