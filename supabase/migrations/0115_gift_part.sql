-- 0115: Gift part of a purchase.
-- Run in the Supabase SQL editor AFTER 0114_subscription_price_ask.sql. Safe to run again.
-- Run it BEFORE deploying the code: the Purchases pages read the new columns.
--
-- "Gift these items" moves the picked items to a purchase of their own, marked as a gift. Shipping, tax and the
-- receipt total are split by item cost. The money the team owes only goes down, so what's left keeps its approval.
-- Both parts use the same receipt. A gift that hasn't been confirmed can be put back.

do $$ begin
  if to_regprocedure('public.pur_edit(uuid,jsonb,jsonb,timestamptz)') is null then raise exception 'Run 0113_purchase_edits.sql first.'; end if;
end $$;

alter table public.pur_requests
  add column if not exists split_from uuid references public.pur_requests(id) on delete set null,
  add column if not exists split_est numeric(12,2),
  add column if not exists split_approved numeric(12,2);
create index if not exists pur_requests_split on public.pur_requests(split_from) where split_from is not null;
comment on column public.pur_requests.split_from is 'The purchase this gift was part of. They share its receipt.';
comment on column public.pur_requests.split_approved is 'How much of the first purchase''s approval came along. Null when it wasn''t approved yet.';

-- A receipt on this purchase, or on the one it was split with.
create or replace function public.pur_has_receipt(req uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.pur_requests me
      join public.pur_requests x on coalesce(x.split_from, x.id) = coalesce(me.split_from, me.id)
      join public.pur_files f on f.request_id = x.id and f.kind = 'receipt'
     where me.id = req and x.status <> 'cancelled');
$$;
revoke all on function public.pur_has_receipt(uuid) from public, anon, authenticated;

-- Paying back and confirming a gift accept that shared receipt. Nothing else in them changes.
do $$
declare f text; src text; new_src text;
begin
  foreach f in array array['public.pur_payout(uuid,numeric,date,text,text,uuid)', 'public.pur_record_gift(uuid,numeric)'] loop
    src := pg_get_functiondef(f::regprocedure);
    if position('pur_has_receipt' in src) > 0 then continue; end if;
    new_src := replace(src, 'not exists (select 1 from public.pur_files f where f.request_id = p_id and f.kind = ''receipt'')', 'not public.pur_has_receipt(p_id)');
    if new_src = src then raise exception 'Couldn''t find the receipt check in %. Tell Claude before going on.', f; end if;
    execute new_src;
  end loop;
end $$;

-- p_items: [{"id": line, "qty": how many}]. Returns the new gift.
create or replace function public.pur_gift_items(p_id uuid, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); r public.pur_requests; l public.pur_lines; x record; g uuid; giver uuid;
  items numeric; picked numeric := 0; share numeric; ship numeric; tax numeric; est numeric; appr numeric; act numeric;
  names text[] := '{}'; gnum int; whole boolean;
begin
  select * into r from public.pur_requests where id = p_id for update;
  if not found or me is null or not public.pur_can('open_app') then raise exception 'Not found.'; end if;
  if r.requested_by is distinct from me and not public.pur_is_lead() then raise exception 'Only the person who made this request, or a Lead, can gift part of it.'; end if;
  if r.gift then raise exception 'All of it is a gift already.'; end if;
  if r.recurring <> 'none' then raise exception 'A subscription can''t be split.'; end if;
  if r.status = 'draft' then raise exception 'Submit it first.'; end if;
  if r.status = 'reimbursed' then raise exception 'It was already paid back. Undo that first, then gift the items.'; end if;
  if r.pays = 'team' and r.order_id is not null then
    raise exception 'The team already paid for this order. If you paid for it, change who paid in Edit first.';
  end if;
  if r.status not in ('submitted','approved') then raise exception 'It''s closed, so it can''t be split.'; end if;
  -- Someone who paid gives their own money. On a team purchase, whoever clicks is offering to buy the items.
  giver := case when r.pays = 'person' then r.requested_by else me end;
  if giver is null then raise exception 'The person who paid no longer has an account.'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Tick at least one item.'; end if;

  whole := true;
  for l in select * from public.pur_lines where request_id = p_id loop
    select (v->>'qty')::numeric as qty into x from jsonb_array_elements(p_items) v where (v->>'id')::uuid = l.id limit 1;
    if not found then whole := false; continue; end if;
    if x.qty is null or public.pur_round(x.qty) <= 0 or public.pur_round(x.qty) > l.qty then raise exception 'Check how many “%” to gift.', l.name; end if;
    if public.pur_round(x.qty) < l.qty then
      whole := false;
      if l.qty_received > 0 or l.stocked_qty > 0 or exists (select 1 from public.pur_returns where line_id = l.id) then
        raise exception 'Some of “%” already arrived, so gift all of it or none of it.', l.name;
      end if;
    end if;
    picked := picked + public.pur_round(x.qty) * l.unit_price;
    names := names || format('%s × %s', trim_scale(public.pur_round(x.qty)), l.name);
  end loop;
  if exists (select 1 from jsonb_array_elements(p_items) v where not exists (select 1 from public.pur_lines y where y.id = (v->>'id')::uuid and y.request_id = p_id)) then
    raise exception 'The items changed while you were looking. Reload the page.';
  end if;
  if whole then raise exception 'That''s everything. To gift the whole purchase, change who pays in Edit.'; end if;
  if picked <= 0 then raise exception 'Those items have no price yet. Add it first.'; end if;

  select sum(qty * unit_price) into items from public.pur_lines where request_id = p_id;
  share := picked / items;
  ship := public.pur_round(r.est_shipping * share);
  tax := public.pur_round(r.est_tax * share);
  est := public.pur_round(picked + ship + tax);
  appr := case when r.approved_total = r.est_total then est else public.pur_round(r.approved_total * share) end;
  act := public.pur_round(r.actual_total * share);

  perform set_config('pur.sys', 'on', true);
  insert into public.pur_requests (title, vendor_id, category_id, subteam, priority, needed_by, reason, pays, gift, est_shipping, est_tax, est_total,
      approved_total, actual_total, purchased_on, status, season, requested_by, submitted_at, approved_at, check_in, expected_on, split_from, split_est, split_approved)
  values (left(r.title, 150) || ' (gift)', r.vendor_id, r.category_id, r.subteam, r.priority, r.needed_by, r.reason, 'person', true, ship, tax, est,
      est, act, r.purchased_on, 'approved', r.season, giver, now(), now(), r.check_in, r.expected_on, coalesce(r.split_from, r.id), est, appr)
  returning id, num into g, gnum;
  for l in select y.* from public.pur_lines y where y.request_id = p_id loop
    select public.pur_round((v->>'qty')::numeric) as qty into x from jsonb_array_elements(p_items) v where (v->>'id')::uuid = l.id limit 1;
    if not found then continue; end if;
    if x.qty = l.qty then
      update public.pur_lines set request_id = g where id = l.id;
    else
      update public.pur_lines set qty = l.qty - x.qty where id = l.id;
      insert into public.pur_lines (request_id, sort, name, part_no, url, qty, unit_price, inventory_item_id, expected_on)
      values (g, l.sort, l.name, l.part_no, l.url, x.qty, l.unit_price, l.inventory_item_id, l.expected_on);
    end if;
  end loop;
  if not exists (select 1 from public.pur_lines where request_id = g and qty_received < qty) then
    update public.pur_requests set received_at = coalesce(r.received_at, now()) where id = g;
  end if;
  update public.pur_requests set est_shipping = r.est_shipping - ship, est_tax = r.est_tax - tax, est_total = r.est_total - est,
         approved_total = r.approved_total - appr, actual_total = r.actual_total - act,
         received_at = case when r.received_at is null and r.check_in and not exists (select 1 from public.pur_lines where request_id = p_id and qty_received < qty) then now() else r.received_at end
   where id = p_id;
  insert into public.pur_approvals (request_id, approver_id, decision, note, amount) values (g, null, 'auto', 'A gift to the team needs no approval', est);
  perform public.pur_log(p_id, 'part gifted', format('%s · $%s with its share of shipping and tax · now P-%s', array_to_string(names, ', '), est, lpad(gnum::text, 4, '0')));
  perform public.pur_log(g, 'gifted from another purchase', format('%s, from P-%s', array_to_string(names, ', '), lpad(r.num::text, 4, '0')));
  perform set_config('pur.sys', 'off', true);
  perform public.pur_sync_expense(p_id);
  return g;
end$$;

-- Changed their mind before it was confirmed: the items go back where they came from. Returns that purchase.
create or replace function public.pur_ungift_items(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); g public.pur_requests; r public.pur_requests; l public.pur_lines; same uuid; again boolean;
begin
  select * into g from public.pur_requests where id = p_id for update;
  if not found or me is null or not public.pur_can('open_app') then raise exception 'Not found.'; end if;
  if g.requested_by is distinct from me and not public.pur_is_lead() then raise exception 'Only the person who gave it, or a Lead, can put it back.'; end if;
  if g.split_from is null or not g.gift then raise exception 'This wasn''t split off another purchase.'; end if;
  if g.status = 'gifted' then raise exception 'The gift was already confirmed. Undo that first.'; end if;
  if g.status <> 'approved' then raise exception 'It''s closed.'; end if;
  if g.est_total is distinct from g.split_est then raise exception 'This gift''s cost was changed after it was split off, so it can''t go back by itself. Change who pays in Edit instead.'; end if;
  select * into r from public.pur_requests where id = g.split_from for update;
  if not found or r.status not in ('submitted','approved') or r.gift or (r.pays = 'team' and r.order_id is not null) then
    raise exception 'The purchase it came from is closed, settled or ordered, so it can''t go back.';
  end if;
  -- Approved for less while the gift was out: the larger total was never approved.
  again := r.status = 'submitted' or g.split_approved is null;

  perform set_config('pur.sys', 'on', true);
  for l in select * from public.pur_lines where request_id = p_id loop
    select y.id into same from public.pur_lines y where y.request_id = r.id and y.name = l.name and y.unit_price = l.unit_price
       and y.part_no is not distinct from l.part_no and y.inventory_item_id is not distinct from l.inventory_item_id
       and y.qty_received = 0 and l.qty_received = 0 and y.stocked_qty = 0 and l.stocked_qty = 0
       and not exists (select 1 from public.pur_returns t where t.line_id = l.id) limit 1;
    if same is null then update public.pur_lines set request_id = r.id where id = l.id;
    else
      update public.pur_lines set qty = qty + l.qty where id = same;
      delete from public.pur_lines where id = l.id;
    end if;
  end loop;
  update public.pur_files set request_id = r.id where request_id = p_id;
  update public.pur_requests set est_shipping = r.est_shipping + g.est_shipping, est_tax = r.est_tax + g.est_tax, est_total = r.est_total + g.est_total,
         approved_total = case when not again then r.approved_total + g.split_approved end,
         approved_at = case when not again then r.approved_at end,
         status = case when again then 'submitted' else r.status end,
         actual_total = case when r.pays = 'person' and (r.actual_total is not null or g.actual_total is not null)
                             then coalesce(r.actual_total, r.est_total) + coalesce(g.actual_total, g.est_total) end,
         received_at = case when exists (select 1 from public.pur_lines where request_id = r.id and qty_received < qty) then null else r.received_at end
   where id = r.id;
  if again then update public.pur_approvals set superseded = true where request_id = r.id and not superseded; end if;
  update public.pur_requests set status = 'cancelled', est_shipping = 0, est_tax = 0, est_total = 0, actual_total = null,
         closed_note = format('Its items went back to P-%s.', lpad(r.num::text, 4, '0')) where id = p_id;
  perform public.pur_log(r.id, 'gifted items put back', format('$%s from P-%s%s', g.est_total, lpad(g.num::text, 4, '0'), case when again and r.status = 'approved' then ' · needs approval again' else '' end));
  perform public.pur_log(p_id, 'items put back', format('to P-%s', lpad(r.num::text, 4, '0')));
  perform set_config('pur.sys', 'off', true);
  perform public.pur_sync_expense(r.id);
  if r.pays = 'person' and not again then perform public.pur_check_overrun(r.id); end if;
  return r.id;
end$$;

revoke all on function public.pur_gift_items(uuid, jsonb), public.pur_ungift_items(uuid) from public, anon;
grant execute on function public.pur_gift_items(uuid, jsonb), public.pur_ungift_items(uuid) to authenticated;

notify pgrst, 'reload schema';
