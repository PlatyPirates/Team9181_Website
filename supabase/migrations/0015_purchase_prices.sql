-- Purchases v2: vendor price history.
-- Run in the Supabase SQL editor AFTER 0014_purchases.sql. Safe to run again.
--
-- Reads what the team already bought (request lines) to show past prices:
--   pur_price_lookup(part, name)  -> every past price for a part number or a similar item name
--   pur_line_history(request)     -> per line of one request: last price, lowest price, how many times
--   pur_vendor_items(vendor)      -> everything bought at one vendor, one row per item
-- Shows prices, vendors, dates and request numbers to any active member; never who asked.

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
set search_path = public, extensions;

-- Part number without case, spaces, dashes or dots, so "REV-21-1650" = "rev 21 1650".
alter table public.pur_lines
  add column if not exists part_norm text
  generated always as (nullif(upper(regexp_replace(coalesce(part_no, ''), '[^A-Za-z0-9]', '', 'g')), '')) stored;
create index if not exists pur_lines_part_norm on public.pur_lines(part_norm) where part_norm is not null;
create index if not exists pur_lines_name_trgm on public.pur_lines using gin (lower(name) gin_trgm_ops);

-- One past purchase per line: the date it was bought and at which vendor.
-- Bought = ordered, received or paid back. Approved but not ordered yet = a quote.
create or replace view public.pur_price_points
with (security_invoker = true) as
select l.id as line_id, r.id as request_id, r.num, r.title,
       l.name as item, l.part_no, l.part_norm, l.unit_price, l.qty,
       coalesce(o.vendor_id, r.vendor_id) as vendor_id,
       coalesce(o.placed_on, r.purchased_on, (r.approved_at at time zone 'America/Chicago')::date, r.created_at::date) as bought_on,
       case when r.status = 'approved' and r.order_id is null and r.purchased_on is null then 'quote' else 'bought' end as kind
from public.pur_lines l
join public.pur_requests r on r.id = l.request_id
left join public.pur_orders o on o.id = r.order_id
where r.status in ('approved','ordered','received','reimbursed') and l.unit_price > 0;
-- The view runs as the caller (RLS applies); the functions below read it as definer.
revoke all on public.pur_price_points from anon, authenticated;

create or replace function public.pur_part_norm(p text)
returns text language sql immutable as $$
  select nullif(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), '')
$$;

-- Every past price for a part number (exact, any vendor) or, failing that, a similar item name.
-- match = 'part' or 'name'. p_exclude leaves out one request (the one being edited or approved).
create or replace function public.pur_price_lookup(p_part text, p_name text, p_exclude uuid default null, p_limit int default 40)
returns table (line_id uuid, request_id uuid, num int, title text, item text, part_no text, unit_price numeric, qty numeric,
               vendor_id uuid, vendor_name text, bought_on date, kind text, match text, score real)
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  pn text := public.pur_part_norm(p_part);
  nm text := lower(btrim(coalesce(p_name, '')));
begin
  if not public.is_active_member() then return; end if;
  if pn is null and length(nm) < 3 then return; end if;
  return query
  with hits as (
    select p.*, 'part'::text as m, 1::real as s
    from public.pur_price_points p
    where pn is not null and p.part_norm = pn
    union all
    select p.*, 'name'::text, greatest(similarity(lower(p.item), nm), word_similarity(nm, lower(p.item)))::real
    from public.pur_price_points p
    where length(nm) >= 3 and (pn is null or p.part_norm is distinct from pn)
      and (lower(p.item) % nm or nm <% lower(p.item))
  )
  select h.line_id, h.request_id, h.num, h.title, h.item, h.part_no, h.unit_price, h.qty,
         h.vendor_id, v.name, h.bought_on, h.kind, h.m, h.s
  from hits h left join public.pur_vendors v on v.id = h.vendor_id
  where (p_exclude is null or h.request_id <> p_exclude) and (h.m = 'part' or h.s >= 0.45)
  order by (h.m = 'part') desc, (h.kind = 'bought') desc, h.s desc, h.bought_on desc
  limit greatest(1, least(coalesce(p_limit, 40), 200));
end $$;

-- Per line of one request: what it cost last time and the lowest price seen (bought only, not quotes).
create or replace function public.pur_line_history(p_request uuid)
returns table (line_id uuid, n int, last_price numeric, last_vendor text, last_on date, last_num int, last_request uuid,
               low_price numeric, low_vendor text, match text)
language sql stable security definer set search_path = public, extensions as $$
  select l.id, x.n, x.last_price, x.last_vendor, x.last_on, x.last_num, x.last_request, x.low_price, x.low_vendor, x.match
  from public.pur_lines l
  cross join lateral (
    with h as (select * from public.pur_price_lookup(l.part_no, l.name, p_request, 60) h where h.kind = 'bought'),
         best as (select * from h where h.match = (select max(match) from h))   -- 'part' > 'name': prefer part-number hits
    select (select count(*)::int from best) as n,
           b1.unit_price as last_price, b1.vendor_name as last_vendor, b1.bought_on as last_on, b1.num as last_num, b1.request_id as last_request,
           b2.unit_price as low_price, b2.vendor_name as low_vendor, b1.match
    from (select * from best order by bought_on desc limit 1) b1
    left join lateral (select * from best order by unit_price, bought_on desc limit 1) b2 on true
  ) x
  where l.request_id = p_request and public.is_active_member();
$$;

-- Everything bought at one vendor, one row per item (same part number, or same name when there is none).
create or replace function public.pur_vendor_items(p_vendor uuid)
returns table (item text, part_no text, last_price numeric, low_price numeric, high_price numeric,
               times int, total_qty numeric, last_on date, last_request uuid)
language sql stable security definer set search_path = public as $$
  with p as (
    select *, coalesce(part_norm, lower(btrim(item))) as k
    from public.pur_price_points where vendor_id = p_vendor and kind = 'bought' and public.is_active_member()
  ), latest as (
    select distinct on (k) k, item, part_no, unit_price, bought_on, request_id from p order by k, bought_on desc, num desc
  )
  select l.item, l.part_no, l.unit_price, min(p.unit_price), max(p.unit_price), count(*)::int, sum(p.qty), l.bought_on, l.request_id
  from latest l join p on p.k = l.k
  group by l.k, l.item, l.part_no, l.unit_price, l.bought_on, l.request_id
  order by l.bought_on desc, l.item;
$$;

-- Recently bought items (the Prices tab before anyone searches).
create or replace function public.pur_recent_prices(p_limit int default 60)
returns table (line_id uuid, request_id uuid, num int, item text, part_no text, unit_price numeric, qty numeric,
               vendor_id uuid, vendor_name text, bought_on date)
language sql stable security definer set search_path = public as $$
  select p.line_id, p.request_id, p.num, p.item, p.part_no, p.unit_price, p.qty, p.vendor_id, v.name, p.bought_on
  from public.pur_price_points p left join public.pur_vendors v on v.id = p.vendor_id
  where p.kind = 'bought' and public.is_active_member()
  order by p.bought_on desc, p.num desc
  limit greatest(1, least(coalesce(p_limit, 60), 500));
$$;

revoke all on function public.pur_price_lookup(text, text, uuid, int) from public, anon;
revoke all on function public.pur_line_history(uuid) from public, anon;
revoke all on function public.pur_vendor_items(uuid) from public, anon;
revoke all on function public.pur_recent_prices(int) from public, anon;
grant execute on function public.pur_price_lookup(text, text, uuid, int) to authenticated;
grant execute on function public.pur_line_history(uuid) to authenticated;
grant execute on function public.pur_vendor_items(uuid) to authenticated;
grant execute on function public.pur_recent_prices(int) to authenticated;

reset search_path;
