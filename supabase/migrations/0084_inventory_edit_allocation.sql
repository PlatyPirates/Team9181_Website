-- Inventory v1.3.1: change a build's reservation after it's made, and merge repeat reservations.
--
-- inv_update_allocation sets a reservation's amount (or a cut list's piece count). It can't go below
-- what's already used / cut. Reserving the same part for the same build again now adds to the
-- existing line (same cut size for cut lists) instead of making a second line. Run after 0083.

create or replace function public.inv_update_allocation(p_id uuid, p_qty numeric default null, p_count int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.inv_allocations; p public.inv_parts; n int; q numeric;
begin
  if not public.inv_can('allocate') then raise exception 'You can''t change allocations.'; end if;
  select * into a from public.inv_allocations where id = p_id for update;
  if not found then raise exception 'Not found.'; end if;
  if not exists (select 1 from public.inv_builds where id = a.build_id and status = 'open') then raise exception 'That build is done.'; end if;
  if a.cut_count is not null then
    if p_count is null or p_count <= 0 or p_count > 1000 then raise exception 'Enter how many pieces (1 to 1000).'; end if;
    if p_count < a.cut_done then raise exception '% already cut. Enter % or more.', a.cut_done, a.cut_done; end if;
    select * into p from public.inv_parts where id = a.part_id;
    n := public.inv_cuts_per_full(a.part_id, a.cut_len, a.cut_width);
    if n < 1 then raise exception 'That piece no longer fits in a full length or sheet. Check the part''s size.'; end if;
    q := greatest(round(p_count::numeric / n, 3), 0.001);
    update public.inv_allocations set cut_count = p_count, qty = q,
           used_qty = case when cut_done >= p_count then q else least(q, round(cut_done::numeric / n, 3)) end
     where id = p_id;
  else
    if p_qty is null or p_qty <= 0 then raise exception 'Enter a number above 0.'; end if;
    if p_qty < a.used_qty then raise exception '% already used. Enter % or more.', trim_scale(a.used_qty), trim_scale(a.used_qty); end if;
    update public.inv_allocations set qty = p_qty where id = p_id;
  end if;
  perform public.inv_refresh_part(a.part_id);
  return public.inv_part_reply(a.part_id, null);
end $$;

-- Same as 0038, but a second reservation of the same part for the same build adds to the open line.
create or replace function public.inv_allocate(p_build uuid, p_part uuid, p_qty numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare aid uuid;
begin
  if not public.inv_can('allocate') then raise exception 'You can''t allocate stock.'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Enter a number above 0.'; end if;
  if not exists (select 1 from public.inv_builds where id = p_build and status = 'open') then raise exception 'Pick an open build.'; end if;
  if not exists (select 1 from public.inv_parts where id = p_part and archived_at is null and is_component) then
    raise exception 'This part can''t be allocated.';
  end if;
  select id into aid from public.inv_allocations
   where build_id = p_build and part_id = p_part and cut_count is null and qty > used_qty
   order by created_at limit 1 for update;
  if found then
    update public.inv_allocations set qty = qty + p_qty, note = coalesce(note, nullif(trim(p_note), '')) where id = aid;
  else
    insert into public.inv_allocations (build_id, part_id, qty, note, created_by) values (p_build, p_part, p_qty, nullif(trim(p_note), ''), auth.uid());
  end if;
  perform public.inv_refresh_part(p_part);
  return public.inv_part_reply(p_part, null);
end $$;

-- Same as 0083, but the same cut size for the same build adds pieces to the open cut list.
create or replace function public.inv_allocate_cuts(p_build uuid, p_part uuid, p_count int, p_len numeric,
  p_width numeric default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.inv_parts; n int; a public.inv_allocations; w numeric;
begin
  if not public.inv_can('allocate') then raise exception 'You can''t allocate stock.'; end if;
  if p_count is null or p_count <= 0 or p_count > 1000 then raise exception 'Enter how many pieces (1 to 1000).'; end if;
  if not exists (select 1 from public.inv_builds where id = p_build and status = 'open') then raise exception 'Pick an open build.'; end if;
  select * into p from public.inv_parts where id = p_part and archived_at is null and is_component;
  if not found then raise exception 'This part can''t be allocated.'; end if;
  if not p.track_pieces then raise exception 'Cut lists are for cut stock. Reserve a number instead.'; end if;
  if p.shape = 'sheet' and (p_width is null or p_width <= 0) then raise exception 'Enter the width and length of each piece.'; end if;
  if p_len is null or p_len <= 0 then raise exception 'Enter the length of each piece.'; end if;
  w := case when p.shape = 'sheet' then p_width end;
  n := public.inv_cuts_per_full(p_part, p_len, w);
  if n < 1 then
    raise exception '%', case when p.shape = 'sheet' then 'That piece is bigger than a full sheet (or the sheet size isn''t set).'
                              else 'That piece is longer than a full length (or the length isn''t set).' end;
  end if;
  select * into a from public.inv_allocations
   where build_id = p_build and part_id = p_part and cut_count is not null and cut_done < cut_count
     and (case when w is null then abs(cut_len - p_len) < 0.01 and cut_width is null
               else (abs(cut_len - p_len) < 0.01 and abs(cut_width - w) < 0.01) or (abs(cut_len - w) < 0.01 and abs(cut_width - p_len) < 0.01) end)
   order by created_at limit 1 for update;
  if found then
    if a.cut_count + p_count > 1000 then raise exception 'That makes more than 1000 pieces.'; end if;
    update public.inv_allocations set cut_count = a.cut_count + p_count,
           qty = greatest(round((a.cut_count + p_count)::numeric / n, 3), 0.001),
           used_qty = least(greatest(round((a.cut_count + p_count)::numeric / n, 3), 0.001), round(a.cut_done::numeric / n, 3))
     where id = a.id;
  else
    insert into public.inv_allocations (build_id, part_id, qty, note, created_by, cut_count, cut_len, cut_width)
    values (p_build, p_part, greatest(round(p_count::numeric / n, 3), 0.001), nullif(trim(p_note), ''), auth.uid(), p_count, p_len, w);
  end if;
  perform public.inv_refresh_part(p_part);
  return public.inv_part_reply(p_part, null);
end $$;

-- Builds: same as 0083, plus each part's size (the Edit sheet works out lengths for cut lists).
create or replace function public.inv_builds_view(p_build uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.inv_can('open_app') then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object(
      'id', b.id, 'name', b.name, 'subteam', b.subteam, 'due_on', b.due_on, 'status', b.status, 'notes', b.notes,
      'items', case when p_build is null then null else coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'part_id', p.id, 'code', p.code, 'name', p.name,
          'track_pieces', p.track_pieces, 'shape', p.shape, 'unit', p.unit, 'size', p.size,
          'cut_count', a.cut_count, 'cut_len', a.cut_len, 'cut_width', a.cut_width, 'cut_done', a.cut_done,
          'size_line', public.inv_size_line(p.shape, p.size), 'qty', a.qty, 'used_qty', a.used_qty, 'price', p.price, 'on_hand', p.on_hand,
          'short', greatest(0, (a.qty - a.used_qty) - greatest(p.on_hand - (p.allocated - (a.qty - a.used_qty)), 0)), 'note', a.note) order by p.name)
        from public.inv_allocations a join public.inv_parts p on p.id = a.part_id where a.build_id = b.id), '[]') end,
      'parts', (select count(*) from public.inv_allocations a where a.build_id = b.id),
      'cost', (select coalesce(sum(a.qty * coalesce(p.price, 0)), 0) from public.inv_allocations a join public.inv_parts p on p.id = a.part_id where a.build_id = b.id))
      order by b.status, b.due_on nulls last, b.name)
    from public.inv_builds b where p_build is null or b.id = p_build), '[]'::jsonb) end;
$$;

revoke execute on function public.inv_update_allocation(uuid, numeric, int) from public, anon;
grant execute on function public.inv_update_allocation(uuid, numeric, int) to authenticated;
