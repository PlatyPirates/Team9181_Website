-- 0116: Tracking numbers on purchases, and expected dates that follow the carrier.
-- Run in the Supabase SQL editor AFTER 0115_gift_part.sql. Safe to run again.
-- Run it BEFORE deploying the code: the Purchases and Inventory pages read the new table.
--
-- UPS, FedEx and DHL are asked on the Lead's background schedule, once their keys are set in Vercel (PURCHASES-SETUP.md).
-- Any other carrier just gets a link. The expected date moves only when the carrier changes its own date, so a date
-- typed by hand stays until then. "Delivered" never checks items in: a person still does that in Receiving.

do $$ begin
  if to_regprocedure('public.pur_gift_items(uuid,jsonb)') is null then raise exception 'Run 0115_gift_part.sql first.'; end if;
end $$;

create table if not exists public.pur_shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.pur_orders(id) on delete cascade,       -- a team order
  request_id uuid references public.pur_requests(id) on delete cascade,   -- bought out of pocket, or a gift
  carrier text not null default 'other' check (carrier in ('ups','fedex','dhl','usps','amazon','ontrac','other')),
  number text check (length(number) between 4 and 60),
  url text check (url ~* '^https?://' and length(url) <= 1000),
  status text not null default 'new' check (status in ('new','label','transit','out','delivered','problem')),
  detail text,
  eta date,
  delivered_on date,
  checked_at timestamptz,
  next_check timestamptz not null default now(),
  error text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (num_nonnulls(order_id, request_id) = 1),
  check (number is not null or url is not null)
);
create unique index if not exists pur_shipments_order_no on public.pur_shipments(order_id, coalesce(number, url)) where order_id is not null;
create unique index if not exists pur_shipments_request_no on public.pur_shipments(request_id, coalesce(number, url)) where request_id is not null;
create index if not exists pur_shipments_due on public.pur_shipments(next_check) where status <> 'delivered';

alter table public.pur_shipments enable row level security;
drop policy if exists "read shipments" on public.pur_shipments;
create policy "read shipments" on public.pur_shipments for select using (
  public.pur_can_see(request_id) or exists (select 1 from public.pur_orders o where o.id = order_id));
revoke all on public.pur_shipments from anon, authenticated;
grant select on public.pur_shipments to authenticated;
grant all on public.pur_shipments to service_role;

-- Tracking links saved before this. The number is picked out where the link shows it.
insert into public.pur_shipments (order_id, carrier, number, url)
select o.id, case when n.ups is not null then 'ups' when n.fedex is not null then 'fedex' when o.tracking_url ~* '//[^/]*usps\.com' then 'usps' when o.tracking_url ~* '//[^/]*amazon\.com' then 'amazon' else 'other' end, coalesce(n.ups, n.fedex),
       case when trim(o.tracking_url) ~* '^https?://' then trim(o.tracking_url) end
  from public.pur_orders o
  cross join lateral (select upper(substring(o.tracking_url from '(?i)1Z[0-9A-Z]{16}')) as ups,
                             substring(o.tracking_url from '(?i)fedex\.com.*?(?:trknbr|tracknumbers)=([0-9]{12,22})') as fedex) n
 where o.tracking_url is not null and (trim(o.tracking_url) ~* '^https?://' or n.ups is not null) and length(o.tracking_url) <= 1000
   and not exists (select 1 from public.pur_shipments s where s.order_id = o.id)
on conflict do nothing;

-- Same people as the arrival dates: whoever orders or receives, and the buyer when it's out of pocket.
create or replace function public.pur_can_track(r public.pur_requests)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.pur_can('open_app')
     and (public.pur_can('receive') or public.pur_can('order') or (r.pays = 'person' and r.requested_by is not distinct from auth.uid()));
$$;

-- p_items: [{"carrier","number","url"}]. Returns the ids that were new.
create or replace function public.pur_add_shipments(p_id uuid, p_items jsonb)
returns uuid[] language plpgsql security definer set search_path = public as $$
declare r public.pur_requests; x record; new_id uuid; ids uuid[] := '{}'; names text[] := '{}'; have int;
begin
  select * into r from public.pur_requests where id = p_id;
  if not found or not public.pur_can_track(r) then raise exception 'You can''t add tracking to this one.'; end if;
  if r.pays = 'team' and r.order_id is null then raise exception 'Record the order first.'; end if;
  if r.status in ('draft','declined','cancelled') then raise exception 'It isn''t open.'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Couldn''t read the tracking numbers.'; end if;
  select count(*) into have from public.pur_shipments s where (r.pays = 'team' and s.order_id = r.order_id) or (r.pays <> 'team' and s.request_id = r.id);
  if have + jsonb_array_length(p_items) > 30 then raise exception 'That''s more than 30 packages on one purchase.'; end if;
  for x in select * from jsonb_to_recordset(p_items) as v(carrier text, number text, url text) loop
    insert into public.pur_shipments (order_id, request_id, carrier, number, url, created_by)
    values (case when r.pays = 'team' then r.order_id end, case when r.pays <> 'team' then r.id end, x.carrier, x.number, x.url, auth.uid())
    on conflict do nothing returning id into new_id;
    if new_id is not null then ids := ids || new_id; names := names || coalesce(x.number, 'a link'); end if;
    new_id := null;
  end loop;
  if cardinality(ids) > 0 then perform public.pur_log(p_id, 'tracking added', array_to_string(names, ', ')); end if;
  return ids;
end$$;

create or replace function public.pur_remove_shipment(p_id uuid, p_ship uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.pur_requests; s public.pur_shipments;
begin
  select * into r from public.pur_requests where id = p_id;
  if not found or not public.pur_can_track(r) then raise exception 'You can''t change tracking on this one.'; end if;
  delete from public.pur_shipments where id = p_ship and (order_id = r.order_id or request_id in (r.id, r.split_from)) returning * into s;
  if not found then raise exception 'It was already removed.'; end if;
  perform public.pur_log(p_id, 'tracking removed', coalesce(s.number, s.url));
end$$;

-- ------------------------------------------------------------ The website's background job (service role only)
-- What to ask the carriers now. Claims the rows, so two runs never ask twice.
-- With p_ids, those packages whatever their next time is, but not more than once in 5 minutes.
create or replace function public.pur_ship_due(p_carriers text[], p_limit int default 15, p_ids uuid[] default null)
returns table (id uuid, carrier text, number text) language sql security definer set search_path = public as $$
  update public.pur_shipments s set next_check = now() + interval '4 hours', checked_at = case when p_ids is null then s.checked_at else now() end
   where s.id in (
     select t.id from public.pur_shipments t
      where t.status <> 'delivered' and t.number is not null and t.carrier = any (p_carriers)
        and case when p_ids is null then t.next_check <= now() and t.created_at > now() - interval '60 days'
                 else t.id = any (p_ids) and (t.checked_at is null or t.checked_at < now() - interval '5 minutes') end
        -- Something on it is still to come.
        and exists (select 1 from public.pur_requests r join public.pur_lines l on l.request_id = r.id and l.qty_received < l.qty
                     where r.status not in ('declined','cancelled') and (r.order_id = t.order_id or t.request_id in (r.id, r.split_from)))
      order by t.next_check limit p_limit for update skip locked)
  returning s.id, s.carrier, s.number;
$$;

-- What the carrier said. Moves the expected date when the carrier's own date changed.
create or replace function public.pur_ship_result(p_ship uuid, p_status text, p_detail text, p_eta date, p_delivered date, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
declare s public.pur_shipments; day date; x record; label text; moved boolean;
begin
  select * into s from public.pur_shipments where id = p_ship for update;
  if not found then return; end if;
  if p_error is not null then
    update public.pur_shipments set checked_at = now(), error = left(p_error, 200) where id = p_ship;
    return;
  end if;
  update public.pur_shipments set checked_at = now(), error = null, status = p_status, detail = left(p_detail, 200),
         eta = coalesce(p_eta, s.eta), delivered_on = coalesce(p_delivered, s.delivered_on) where id = p_ship;
  label := case s.carrier when 'ups' then 'UPS' when 'fedex' then 'FedEx' when 'dhl' then 'DHL' else s.carrier end;
  moved := coalesce(p_delivered, p_eta) is not null and coalesce(p_delivered, p_eta) is distinct from coalesce(s.delivered_on, s.eta);
  if not moved and not (p_status = 'delivered' and s.status <> 'delivered') then return; end if;
  -- Several packages: everything is here when the last one is.
  select max(coalesce(t.delivered_on, t.eta)) into day from public.pur_shipments t
   where t.order_id is not distinct from s.order_id and t.request_id is not distinct from s.request_id;
  perform set_config('pur.sys', 'on', true);   -- only dates change, so no totals need redoing
  if moved and s.order_id is not null then update public.pur_orders set expected_on = day where id = s.order_id and expected_on is distinct from day; end if;
  for x in select r.id, r.pays from public.pur_requests r where (r.order_id = s.order_id or s.request_id in (r.id, r.split_from)) and r.status not in ('declined','cancelled') loop
    if moved and x.pays = 'person' then update public.pur_requests set expected_on = day where id = x.id and expected_on is distinct from day; end if;
    perform public.pur_log(x.id, case when p_status = 'delivered' then label || ' delivered a package' else label || ' updated the arrival date' end,
      concat_ws(' · ', s.number, case when p_status = 'delivered' then to_char(p_delivered, 'FMMon FMDD') else 'expected ' || to_char(p_eta, 'FMMon FMDD') end));
  end loop;
  perform set_config('pur.sys', 'off', true);
end$$;

revoke all on function public.pur_can_track(public.pur_requests), public.pur_add_shipments(uuid, jsonb), public.pur_remove_shipment(uuid, uuid),
  public.pur_ship_due(text[], int, uuid[]), public.pur_ship_result(uuid, text, text, date, date, text) from public, anon, authenticated;
grant execute on function public.pur_add_shipments(uuid, jsonb), public.pur_remove_shipment(uuid, uuid) to authenticated;
grant execute on function public.pur_ship_due(text[], int, uuid[]), public.pur_ship_result(uuid, text, text, date, date, text) to service_role;

notify pgrst, 'reload schema';
