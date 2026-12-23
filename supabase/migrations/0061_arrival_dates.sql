-- 0061: when purchases should arrive, for the whole purchase and per item.
-- Run in the Supabase SQL editor AFTER 0060. Safe to run again.
-- Run it BEFORE deploying the code: the Purchases and Inventory pages read these columns.
--
-- Team orders already have one date for the whole order (pur_orders.expected_on). This adds:
--   pur_requests.expected_on  the same for out-of-pocket purchases and gifts, which have no order
--   pur_lines.expected_on     only for an item that comes on a different day than the rest

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pur_requests' and column_name = 'check_in') then
    raise exception 'Run 0057_purchase_inventory.sql first.';
  end if;
end $$;

alter table public.pur_requests add column if not exists expected_on date;
alter table public.pur_lines add column if not exists expected_on date;

-- Set the date for everything, and the dates of single items: [{"id": line, "on": date or null}].
-- Whoever orders or receives, and the buyer when it's out of pocket.
create or replace function public.pur_set_arrival(p_id uuid, p_on date, p_lines jsonb default '[]')
returns void language plpgsql security definer set search_path = public as $$
declare r public.pur_requests; was date; n int;
begin
  select * into r from public.pur_requests where id = p_id for update;
  if not found or auth.uid() is null
    or not (public.pur_can('receive') or public.pur_can('order') or (r.pays = 'person' and r.requested_by is not distinct from auth.uid())) then
    raise exception 'You can''t change this one.';
  end if;
  if r.pays = 'team' and (r.status <> 'ordered' or r.order_id is null) then raise exception 'It hasn''t been ordered yet, or it already arrived.'; end if;
  if r.pays = 'person' and r.status not in ('submitted','approved','reimbursed','gifted') then raise exception 'It isn''t open.'; end if;
  if jsonb_typeof(coalesce(p_lines, '[]')) <> 'array' then raise exception 'Couldn''t read the dates.'; end if;

  perform set_config('pur.sys', 'on', true); -- only dates change, so no totals need redoing
  if r.pays = 'team' then
    select expected_on into was from public.pur_orders where id = r.order_id;
    if was is distinct from p_on then update public.pur_orders set expected_on = p_on where id = r.order_id; end if;
  else
    was := r.expected_on;
    if was is distinct from p_on then update public.pur_requests set expected_on = p_on where id = p_id; end if;
  end if;
  update public.pur_lines l set expected_on = x."on"
    from jsonb_to_recordset(coalesce(p_lines, '[]')) as x(id uuid, "on" date)
   where l.id = x.id and l.request_id = p_id and l.expected_on is distinct from x."on";
  get diagnostics n = row_count;
  if n > 0 or was is distinct from p_on then
    perform public.pur_log(p_id, 'arrival dates changed', case when p_on is not null then 'expected ' || to_char(p_on, 'FMMon FMDD, YYYY') end);
  end if;
  perform set_config('pur.sys', 'off', true);
end $$;
revoke all on function public.pur_set_arrival(uuid, date, jsonb) from public, anon;
grant execute on function public.pur_set_arrival(uuid, date, jsonb) to authenticated;

-- Inventory's "incoming" lists and order cards use the item's own date first.
-- Changes only the dates inside the current functions and leaves the rest as it is.
do $$
declare
  src text; new_src text;
  item constant text := 'coalesce(l.expected_on, o.expected_on, r.expected_on)';
  soonest constant text := '(select min(coalesce(l.expected_on, o.expected_on, r.expected_on)) from public.pur_lines l where l.request_id = r.id and l.qty_received < l.qty)';
begin
  src := pg_get_functiondef('public.inv_part_view(text)'::regprocedure);
  if position('l.expected_on' in src) = 0 then
    new_src := replace(src, 'o.expected_on', item);
    if new_src = src then raise exception 'Couldn''t find the arrival date in inv_part_view. Tell Claude before going on.'; end if;
    execute new_src;
  end if;

  src := pg_get_functiondef('public.inv_dashboard()'::regprocedure);
  if position('l.expected_on' in src) = 0 then
    new_src := replace(src, '''expected_on'', o.expected_on, ''status''', '''expected_on'', @item@, ''status''');
    new_src := replace(new_src, 'order by o.expected_on nulls last limit', 'order by @item@ nulls last limit');
    if new_src not like '%@item@%@item@%' then raise exception 'Couldn''t find the arrival dates in inv_dashboard. Tell Claude before going on.'; end if;
    new_src := replace(replace(new_src, 'o.expected_on', soonest), '@item@', item);
    execute new_src;
  end if;
end $$;

notify pgrst, 'reload schema';
