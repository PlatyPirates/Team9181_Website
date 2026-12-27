-- Inventory v1.3: cut-list allocations for cut stock, and cuts that count against a build's allocation.
--
-- Before: cut stock (sheets / long stock tracked as pieces) could only be reserved as a number of
-- full lengths or sheets, and a Cut "for a build" didn't touch that build's allocation, so the
-- reservation had to be released by hand or it counted twice.
--
-- Now an allocation can be a cut list: "4 × 22 in." of a 48 in. extrusion. The reserved amount is
-- worked out from the full size and the saw kerf (2 cuts fit per length → 2 lengths for 4 cuts;
-- 3 cuts → 1.5 lengths, since the other half is still a usable piece). Each Cut for the build counts
-- one cut against the matching cut-list line; a cut for a build with a plain allocation counts the
-- amount of stock it used. Run after 0038 and 0042.

alter table public.inv_allocations
  add column if not exists cut_count int,
  add column if not exists cut_len numeric(10,4),
  add column if not exists cut_width numeric(10,4),
  add column if not exists cut_done int not null default 0;
alter table public.inv_allocations drop constraint if exists inv_allocations_cut_check;
alter table public.inv_allocations add constraint inv_allocations_cut_check check (
  (cut_count is null and cut_len is null and cut_width is null)
  or (cut_count > 0 and cut_len > 0 and (cut_width is null or cut_width > 0) and cut_done >= 0));

-- How many cuts of len (× width, for sheets) fit in one full length or sheet of the part, with kerf.
create or replace function public.inv_cuts_per_full(p_part uuid, p_len numeric, p_width numeric default null)
returns int language plpgsql stable security definer set search_path = public as $$
declare p public.inv_parts; k numeric; a int; b int;
begin
  select * into p from public.inv_parts where id = p_part;
  if not found or p_len is null or p_len <= 0 then return 0; end if;
  k := coalesce((select kerf from public.inv_settings limit 1), 0.125);
  if p.shape = 'sheet' then
    if p_width is null or p_width <= 0 or coalesce(p.size_a, 0) <= 0 or coalesce(p.size_b, 0) <= 0 then return 0; end if;
    a := floor((p.size_a + k) / (p_width + k)) * floor((p.size_b + k) / (p_len + k));
    b := floor((p.size_a + k) / (p_len + k)) * floor((p.size_b + k) / (p_width + k));
    return greatest(a, b);
  end if;
  if coalesce(p.size_c, 0) <= 0 then return 0; end if;
  return floor((p.size_c + k) / (p_len + k));
end $$;

-- Reserve a cut list: p_count cuts of p_len (× p_width for sheets). Returns the usual part reply.
create or replace function public.inv_allocate_cuts(p_build uuid, p_part uuid, p_count int, p_len numeric,
  p_width numeric default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.inv_parts; n int;
begin
  if not public.inv_can('allocate') then raise exception 'You can''t allocate stock.'; end if;
  if p_count is null or p_count <= 0 or p_count > 1000 then raise exception 'Enter how many pieces (1 to 1000).'; end if;
  if not exists (select 1 from public.inv_builds where id = p_build and status = 'open') then raise exception 'Pick an open build.'; end if;
  select * into p from public.inv_parts where id = p_part and archived_at is null and is_component;
  if not found then raise exception 'This part can''t be allocated.'; end if;
  if not p.track_pieces then raise exception 'Cut lists are for cut stock. Reserve a number instead.'; end if;
  if p.shape = 'sheet' and (p_width is null or p_width <= 0) then raise exception 'Enter the width and length of each piece.'; end if;
  if p_len is null or p_len <= 0 then raise exception 'Enter the length of each piece.'; end if;
  n := public.inv_cuts_per_full(p_part, p_len, case when p.shape = 'sheet' then p_width end);
  if n < 1 then
    raise exception '%', case when p.shape = 'sheet' then 'That piece is bigger than a full sheet (or the sheet size isn''t set).'
                              else 'That piece is longer than a full length (or the length isn''t set).' end;
  end if;
  insert into public.inv_allocations (build_id, part_id, qty, note, created_by, cut_count, cut_len, cut_width)
  values (p_build, p_part, greatest(round(p_count::numeric / n, 3), 0.001), nullif(trim(p_note), ''), auth.uid(),
          p_count, p_len, case when p.shape = 'sheet' then p_width end);
  perform public.inv_refresh_part(p_part);
  return public.inv_part_reply(p_part, null);
end $$;

-- Cut a piece. Same as 0038, plus: a cut for a build counts against that build's allocation —
-- one cut off a matching cut-list line (same size, either way round for sheets), else the stock
-- used off a plain allocation. The reply gets 'counted' ({build, cut_done, cut_count} or {build, used}).
create or replace function public.inv_cut(p_piece uuid, p_cut_len numeric, p_cut_width numeric, p_keep jsonb,
  p_build uuid default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pc public.inv_pieces; p public.inv_parts; k jsonb; codes text[] := '{}'; c text; mid bigint; before_amt numeric; after_amt numeric;
  full_amt numeric; a public.inv_allocations; counted jsonb; used numeric;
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
  if p_build is not null and not exists (select 1 from public.inv_builds where id = p_build) then raise exception 'That build is gone.'; end if;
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

  if p_build is not null then
    select al.* into a from public.inv_allocations al join public.inv_builds b on b.id = al.build_id
     where al.build_id = p_build and al.part_id = pc.part_id and b.status = 'open'
       and al.cut_count is not null and al.cut_done < al.cut_count and al.qty > al.used_qty
       and (case when p.shape = 'sheet'
                 then (abs(al.cut_len - p_cut_len) < 0.01 and abs(al.cut_width - p_cut_width) < 0.01)
                   or (abs(al.cut_len - p_cut_width) < 0.01 and abs(al.cut_width - p_cut_len) < 0.01)
                 else abs(al.cut_len - p_cut_len) < 0.01 end)
     order by al.created_at limit 1 for update of al;
    if found then
      update public.inv_allocations set cut_done = cut_done + 1,
             used_qty = case when cut_done + 1 >= cut_count then qty else least(qty, used_qty + round(qty / cut_count, 3)) end
       where id = a.id;
      counted := jsonb_build_object('build', (select name from public.inv_builds where id = p_build),
                                    'cut_done', a.cut_done + 1, 'cut_count', a.cut_count);
    else
      select al.* into a from public.inv_allocations al join public.inv_builds b on b.id = al.build_id
       where al.build_id = p_build and al.part_id = pc.part_id and b.status = 'open'
         and al.cut_count is null and al.qty > al.used_qty
       order by al.created_at limit 1 for update of al;
      if found then
        used := least(a.qty - a.used_qty, round((before_amt - after_amt) / coalesce(full_amt, 1), 3));
        if used > 0 then
          update public.inv_allocations set used_qty = used_qty + used where id = a.id;
          counted := jsonb_build_object('build', (select name from public.inv_builds where id = p_build), 'used', used);
        end if;
      end if;
    end if;
  end if;

  perform public.inv_refresh_part(pc.part_id);
  mid := public.inv_log_move(pc.part_id, pc.location_id, -round((before_amt - after_amt) / coalesce(full_amt, 1), 3), 'cut',
           case when p.shape = 'sheet' then format('Cut %s × %s in. from %s', public.inv_frac(p_cut_width), public.inv_frac(p_cut_len), pc.code)
                else format('Cut %s in. from %s', public.inv_frac(p_cut_len), pc.code) end,
           coalesce(nullif(trim(p_note), '') || ' · ', '') || case when cardinality(codes) > 0 then 'Kept ' || array_to_string(codes, ', ') else 'No leftovers kept' end,
           p_build, pc.id);
  return public.inv_part_reply(pc.part_id, mid) || jsonb_build_object('codes', to_jsonb(codes), 'counted', counted);
end $$;

-- Release: same as 0038; a part-used cut list keeps only the cuts already made.
create or replace function public.inv_release_allocation(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.inv_allocations;
begin
  if not public.inv_can('allocate') then raise exception 'You can''t change allocations.'; end if;
  select * into a from public.inv_allocations where id = p_id;
  if not found then raise exception 'Not found.'; end if;
  if a.used_qty > 0 then
    update public.inv_allocations set qty = used_qty, cut_count = case when cut_count is null then null else greatest(cut_done, 1) end
     where id = p_id;
  else delete from public.inv_allocations where id = p_id; end if;
  perform public.inv_refresh_part(a.part_id);
  return public.inv_part_reply(a.part_id, null);
end $$;

-- Part view: same as 0042, with each allocation's cut list.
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
                'qty', a.qty, 'used_qty', a.used_qty, 'note', a.note,
                'cut_count', a.cut_count, 'cut_len', a.cut_len, 'cut_width', a.cut_width, 'cut_done', a.cut_done) order by b.due_on nulls last)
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

-- Builds: same as 0038, with part id, cut-stock info and each cut list.
create or replace function public.inv_builds_view(p_build uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.inv_can('open_app') then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object(
      'id', b.id, 'name', b.name, 'subteam', b.subteam, 'due_on', b.due_on, 'status', b.status, 'notes', b.notes,
      'items', case when p_build is null then null else coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'part_id', p.id, 'code', p.code, 'name', p.name,
          'track_pieces', p.track_pieces, 'shape', p.shape, 'unit', p.unit,
          'cut_count', a.cut_count, 'cut_len', a.cut_len, 'cut_width', a.cut_width, 'cut_done', a.cut_done,
          'size_line', public.inv_size_line(p.shape, p.size), 'qty', a.qty, 'used_qty', a.used_qty, 'price', p.price, 'on_hand', p.on_hand,
          'short', greatest(0, (a.qty - a.used_qty) - greatest(p.on_hand - (p.allocated - (a.qty - a.used_qty)), 0)), 'note', a.note) order by p.name)
        from public.inv_allocations a join public.inv_parts p on p.id = a.part_id where a.build_id = b.id), '[]') end,
      'parts', (select count(*) from public.inv_allocations a where a.build_id = b.id),
      'cost', (select coalesce(sum(a.qty * coalesce(p.price, 0)), 0) from public.inv_allocations a join public.inv_parts p on p.id = a.part_id where a.build_id = b.id))
      order by b.status, b.due_on nulls last, b.name)
    from public.inv_builds b where p_build is null or b.id = p_build), '[]'::jsonb) end;
$$;

revoke execute on function public.inv_cuts_per_full(uuid, numeric, numeric) from public, anon;
grant execute on function public.inv_cuts_per_full(uuid, numeric, numeric) to authenticated;
revoke execute on function public.inv_allocate_cuts(uuid, uuid, int, numeric, numeric, text) from public, anon;
grant execute on function public.inv_allocate_cuts(uuid, uuid, int, numeric, numeric, text) to authenticated;
