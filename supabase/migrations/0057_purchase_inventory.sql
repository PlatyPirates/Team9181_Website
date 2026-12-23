-- 0057: Purchases and Inventory work together.
-- Run in the Supabase SQL editor AFTER 0056_purchase_gifts.sql. Safe to run again.
--
--  1. The request form suggests the matching Inventory part (pur_part_suggest) and can link it.
--  2. Linking an item that already arrived adds its stock at that moment (or skips it, if someone
--     already counted it by hand). pur_lines.stocked_qty remembers what was added, so nothing counts twice.
--  3. Out-of-pocket purchases and gifts can go through Receiving too. Off unless someone turns it on
--     for that purchase (pur_requests.check_in). Paying back and recording the gift work as before.

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pur_requests' and column_name = 'gift') then
    raise exception 'Run 0056_purchase_gifts.sql first.';
  end if;
  if to_regclass('public.inv_part_codes') is null then raise exception 'Run 0042_inventory_codes.sql first.'; end if;
end $$;

-- ------------------------------------------------------------ 1. Columns
alter table public.pur_requests add column if not exists check_in boolean not null default false;
alter table public.pur_requests drop constraint if exists pur_requests_check_in_chk;
alter table public.pur_requests add constraint pur_requests_check_in_chk check (not check_in or pays = 'person');

-- How many of this line are already in Inventory stock (in the line's own units, before pack size).
-- Lines that were linked before today are taken as handled, so running this never changes any stock.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pur_lines' and column_name = 'stocked_qty') then
    alter table public.pur_lines add column stocked_qty numeric(10,2) not null default 0 check (stocked_qty >= 0);
    perform set_config('pur.sys', 'on', true);
    update public.pur_lines set stocked_qty = qty_received
     where inventory_item_id is not null and qty_received > 0 and coalesce(condition, 'good') = 'good';
    perform set_config('pur.sys', 'off', true);
  end if;
end $$;

-- (0014), plus: stocked_qty is only changed by receiving and linking.
create or replace function public.pur_line_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare r public.pur_requests; rid uuid := coalesce(new.request_id, old.request_id);
begin
  if coalesce(current_setting('pur.sys', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  select * into r from public.pur_requests where id = rid;
  if r.requested_by is distinct from auth.uid() or r.status not in ('draft','submitted') then
    raise exception 'Lines can only be changed by the requester before approval.';
  end if;
  if tg_op = 'UPDATE' and (new.qty_received, new.condition, new.received_by, new.received_at, new.stocked_qty)
     is distinct from (old.qty_received, old.condition, old.received_by, old.received_at, old.stocked_qty) then
    raise exception 'Use Receive to check items in.';
  end if;
  if tg_op = 'INSERT' then
    new.qty_received := 0; new.condition := null; new.received_by := null; new.received_at := null; new.stocked_qty := 0;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end$$;

-- ------------------------------------------------------------ 2. Adding received items to stock
-- Adds whatever arrived in good condition and isn't in stock yet. Returns how many (0 = nothing to do).
-- Internal: receiving and linking check permissions first.
create or replace function public.inv_stock_line(p_line uuid)
returns numeric language plpgsql security definer set search_path = public as $$
declare l public.pur_lines; p public.inv_parts; delta numeric; ref text; loc uuid; got date; was text;
begin
  select * into l from public.pur_lines where id = p_line for update;
  if not found or l.inventory_item_id is null or coalesce(l.condition, 'good') <> 'good' then return 0; end if;
  delta := l.qty_received - l.stocked_qty;
  if delta <= 0 then return 0; end if;
  select * into p from public.inv_parts where id = l.inventory_item_id;
  if not found or p.archived_at is not null then return 0; end if;
  select coalesce('PO ' || nullif(o.po_no, ''), 'Request #' || r.num) into ref
    from public.pur_requests r left join public.pur_orders o on o.id = r.order_id where r.id = l.request_id;

  if p.track_pieces then
    perform set_config('inv.sys', 'on', true);
    perform public.inv_add_pieces(p.id, p.default_location_id, least(200, ceil(delta))::int, null, null, 'Received from ' || ref, l.id);
    perform set_config('inv.sys', 'off', true);
  else
    loc := p.default_location_id;
    if loc is null then
      select id into loc from public.inv_locations where upper(code) = 'RECEIVING';
      if loc is null then
        insert into public.inv_locations (code, name, color, notes) values ('RECEIVING', 'Receiving shelf', 'gray', 'Received parts with no default location')
        returning id into loc;
      end if;
    end if;
    perform public.inv_bump(p.id, loc, delta * coalesce(p.pack_qty, 1));
    perform public.inv_log_move(p.id, loc, delta * coalesce(p.pack_qty, 1), 'receive', 'Received from ' || ref, null, null, null, l.id);
    -- An old purchase linked late doesn't replace a newer price.
    got := coalesce((l.received_at at time zone 'America/Chicago')::date, current_date);
    if l.unit_price > 0 and (p.price_on is null or p.price_on <= got) then
      update public.inv_parts set price = l.unit_price / coalesce(p.pack_qty, 1), price_on = got where id = p.id;
    end if;
  end if;

  was := coalesce(current_setting('pur.sys', true), '');
  perform set_config('pur.sys', 'on', true);
  update public.pur_lines set stocked_qty = l.qty_received where id = l.id;
  perform set_config('pur.sys', was, true);
  return delta;
end $$;
revoke all on function public.inv_stock_line(uuid) from public, anon, authenticated;

create or replace function public.inv_pur_line_received()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.inv_stock_line(new.id);
  return null;
end $$;

-- Link a Purchases line to a part. If it already arrived, its stock is added now;
-- p_add = false links it without adding (it was counted by hand). Returns how many were added.
drop function if exists public.inv_link_line(uuid, uuid);
create or replace function public.inv_link_line(p_line uuid, p_part uuid, p_add boolean default true)
returns numeric language plpgsql security definer set search_path = public as $$
declare l public.pur_lines; added numeric := 0;
begin
  if not (public.inv_can('edit_parts') or public.pur_can('receive') or public.pur_can('order')) then
    raise exception 'You can''t link order lines.';
  end if;
  select * into l from public.pur_lines where id = p_line for update;
  if not found or not public.pur_can_see(l.request_id) then raise exception 'Not found.'; end if;
  if l.stocked_qty > 0 and l.inventory_item_id is distinct from p_part then
    raise exception 'This item is already in Inventory stock, so its link can''t be changed. Correct the count in Inventory instead.';
  end if;
  if p_part is not null and not exists (select 1 from public.inv_parts where id = p_part and archived_at is null) then
    raise exception 'That part is archived or gone.';
  end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_lines set inventory_item_id = p_part,
         stocked_qty = case when not coalesce(p_add, true) and p_part is not null and coalesce(condition, 'good') = 'good'
                            then greatest(stocked_qty, qty_received) else stocked_qty end
   where id = p_line;
  if p_part is not null then added := public.inv_stock_line(p_line); end if;
  perform set_config('pur.sys', 'off', true);
  return added;
end $$;
revoke all on function public.inv_link_line(uuid, uuid, boolean) from public, anon;
grant execute on function public.inv_link_line(uuid, uuid, boolean) to authenticated;

-- ------------------------------------------------------------ 3. Suggesting a part
-- Same part number (vendor part number, P-code, IPN or a linked barcode; case, spaces and dashes
-- don't matter), else part numbers that start with it, else a similar name. Inventory members only.
create or replace function public.pur_part_suggest(p_part text, p_name text default null, p_limit int default 3)
returns table (id uuid, code text, ipn text, name text, size_line text, pack_qty numeric, on_hand numeric, unit text, match text)
language plpgsql stable security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare pn text := public.pur_part_norm(p_part); nm text := lower(btrim(coalesce(p_name, '')));
begin
  if not public.inv_can('open_app') then return; end if;
  if length(coalesce(pn, '')) < 2 then pn := null; end if;
  if pn is null and length(nm) < 3 then return; end if;
  return query
  with scored as (
    select p.*,
      case when pn is not null and (public.pur_part_norm(p.part_no) = pn or public.pur_part_norm(p.code) = pn or public.pur_part_norm(p.ipn) = pn
             or exists (select 1 from public.inv_part_codes c where c.part_id = p.id and public.pur_part_norm(c.code) = pn)) then 3
           when length(pn) >= 3 and public.pur_part_norm(p.part_no) like pn || '%' then 2
           when length(nm) >= 3 and greatest(similarity(lower(p.name), nm), word_similarity(nm, lower(p.name)), word_similarity(lower(p.name), nm)) >= 0.6 then 1
           else 0 end as rank_,
      similarity(lower(p.name), nm) as sim
    from public.inv_parts p where p.archived_at is null and not p.is_virtual
  )
  select s.id, s.code, s.ipn, s.name, public.inv_size_line(s.shape, s.size), s.pack_qty::numeric, s.on_hand::numeric, s.unit,
         case s.rank_ when 3 then 'exact' when 2 then 'starts' else 'name' end
    from scored s
   where s.rank_ > 0 and (s.rank_ = 3 or not exists (select 1 from scored x where x.rank_ = 3))
   order by s.rank_ desc, s.sim desc, s.name
   limit greatest(1, least(coalesce(p_limit, 3), 10));
end $$;
revoke all on function public.pur_part_suggest(text, text, int) from public, anon;
grant execute on function public.pur_part_suggest(text, text, int) to authenticated;

-- ------------------------------------------------------------ 4. Checking in out-of-pocket purchases
-- (0014), plus: a purchase someone paid for can be checked in when that's turned on.
-- Its status stays about the money (approved, paid back, gifted); only the items change.
create or replace function public.pur_receive(p_line uuid, p_qty numeric, p_condition text default 'good', p_note text default null)
returns text language plpgsql security definer set search_path = public as $$
declare l public.pur_lines; r public.pur_requests; open_lines int;
begin
  if not public.pur_can('receive') then raise exception 'You can''t check items in.'; end if;
  select * into l from public.pur_lines where id = p_line;
  if not found then raise exception 'Not found.'; end if;
  select * into r from public.pur_requests where id = l.request_id for update;
  if r.pays = 'person' then
    if not r.check_in then raise exception 'Checking in isn''t turned on for this purchase.'; end if;
    if r.status not in ('approved','reimbursed','gifted') then raise exception 'It has to be approved first.'; end if;
  elsif r.status not in ('ordered','received') then raise exception 'It hasn''t been ordered yet.'; end if;
  if p_condition not in ('good','damaged','wrong') then raise exception 'Unknown condition.'; end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_lines set qty_received = greatest(0, least(coalesce(p_qty, qty), qty * 10)), condition = p_condition,
         received_by = auth.uid(), received_at = now(), receive_note = nullif(trim(p_note), '') where id = p_line;
  select count(*) into open_lines from public.pur_lines where request_id = r.id and (qty_received < qty);
  update public.pur_requests set status = case when r.pays = 'person' then status when open_lines = 0 then 'received' else 'ordered' end,
         received_at = case when open_lines = 0 then now() end where id = r.id;
  perform public.pur_log(r.id, case when p_condition = 'good' then 'received' else 'received (' || p_condition || ')' end,
                         format('%s × %s', coalesce(p_qty, l.qty), l.name));
  perform set_config('pur.sys', 'off', true);
  return case when open_lines = 0 then 'received' else 'ordered' end;
end$$;

create or replace function public.pur_receive_all(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare l record;
begin
  for l in select id, qty from public.pur_lines where request_id = p_id and qty_received < qty loop
    perform public.pur_receive(l.id, l.qty, 'good', null);
  end loop;
  return (select case when pays = 'person' and received_at is not null then 'received' else status end from public.pur_requests where id = p_id);
end$$;

-- Turn checking in on or off. The buyer, or anyone who receives or places orders.
create or replace function public.pur_set_check_in(p_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare r public.pur_requests;
begin
  select * into r from public.pur_requests where id = p_id for update;
  if not found or not (r.requested_by = auth.uid() or public.pur_can('receive') or public.pur_can('order')) then
    raise exception 'You can''t change this one.';
  end if;
  if r.pays <> 'person' then raise exception 'Team orders are always checked in.'; end if;
  if r.status not in ('submitted','approved','reimbursed','gifted') then raise exception 'It isn''t open.'; end if;
  if r.check_in = coalesce(p_on, false) then return; end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests set check_in = coalesce(p_on, false) where id = p_id;
  perform public.pur_log(p_id, case when p_on then 'check-in turned on' else 'check-in turned off' end, null);
  perform set_config('pur.sys', 'off', true);
end$$;
revoke all on function public.pur_set_check_in(uuid, boolean) from public, anon;
grant execute on function public.pur_set_check_in(uuid, boolean) to authenticated;

-- (0014), plus: out-of-pocket purchases waiting to be checked in.
create or replace function public.pur_waiting_counts()
returns table (approvals int, to_order int, to_receive int, to_pay int)
language sql stable security definer set search_path = public as $$
  select
    (select count(*)::int from public.pur_requests r where (r.status = 'submitted' or r.overrun_pending or r.review_pending)
       and public.pur_can_approve(r.id)),
    (select count(*)::int from public.pur_requests r where r.status = 'approved' and r.pays = 'team' and public.pur_can('order')),
    (select count(*)::int from public.pur_requests r where public.pur_can('receive') and (r.status = 'ordered'
       or (r.check_in and r.received_at is null and r.status in ('approved','reimbursed','gifted')))),
    (select count(*)::int from public.pur_requests r where r.status = 'approved' and r.pays = 'person' and public.pur_can('pay_out'));
$$;

-- "Incoming" in Inventory: an out-of-pocket item only counts as on its way when it will be checked in.
-- Changes that one condition inside the current functions and leaves the rest as it is.
do $$
declare f record; src text; new_src text;
begin
  for f in select * from (values
      ('public.inv_part_view(text)', 'r.status in (''submitted'',''approved'',''ordered'') and l.qty_received < l.qty', '''submitted'',''approved'',''reimbursed'',''gifted'''),
      ('public.inv_dashboard()', 'r.status in (''approved'',''ordered'') and l.qty_received < l.qty', '''approved'',''reimbursed'',''gifted''')) v(fn, find, person)
  loop
    src := pg_get_functiondef(f.fn::regprocedure);
    if position('r.check_in' in src) > 0 then continue; end if;
    new_src := replace(src, f.find, '(' || replace(f.find, ' and l.qty_received < l.qty', '') || ' and r.pays = ''team'' or r.check_in and r.status in (' || f.person || ')) and l.qty_received < l.qty');
    if new_src = src then raise exception 'Couldn''t find the incoming list in %. Tell Claude before going on.', f.fn; end if;
    execute new_src;
  end loop;
end $$;
