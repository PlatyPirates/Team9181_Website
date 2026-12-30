-- 0119: Dashboard, purchases.
--   1. "Waiting on you" only counts purchases that need this person's approval. Ordering, receiving and paying back
--      keep their numbers on the Purchases tabs.
--   2. A new widget, "Orders to receive": purchases with items that haven't arrived, or only partly.
-- Run after 0118 (needs 0097, 0098 and 0062). Safe to run twice. If 0097 or 0098 is ever run again, run this again after it.

-- Same purchases as Purchases > Receiving, but only the ones this person may see. No prices.
create or replace function public.dash_orders()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 't', q.title, 'd', q.vendor, 'got', q.got, 'of', q.total, 'due', q.due) order by q.due nulls last, q.num), '[]')
    from (select r.id, r.num, r.title, v.name vendor, l.got, l.total, l.due
            from public.pur_requests r
            left join public.pur_vendors v on v.id = r.vendor_id
            left join public.pur_orders o on o.id = r.order_id and r.pays = 'team'
            cross join lateral (
              select sum(least(x.qty_received, x.qty)) got, sum(x.qty) total,
                     min(coalesce(x.expected_on, case when o.id is not null then o.expected_on else r.expected_on end)) filter (where x.qty_received < x.qty) due
                from public.pur_lines x where x.request_id = r.id) l
           where (r.status = 'ordered' or (r.pays = 'person' and r.check_in and r.received_at is null and r.status in ('approved','reimbursed','gifted')))
             and l.got < l.total and public.pur_can_see(r.id)
           order by l.due nulls last, r.num limit 60) q;
$$;
revoke all on function public.dash_orders() from public, anon, authenticated;

-- Changes one line in each of the current functions and leaves the rest as it is.
do $$
declare f record; src text;
begin
  for f in select * from (values
      ('public.dash_wait()', 'select approvals + to_order + to_receive + to_pay into n from public.pur_waiting_counts();', 'select approvals into n from public.pur_waiting_counts();'),
      ('public.dash_wait()', '|| '' waiting on you'', ''d'', ''Purchases'', ''href'', ''/portal/purchases'', ''go'', ''Open''', '|| '' to approve'', ''d'', ''Purchases'', ''href'', ''/portal/purchases/approvals'', ''go'', ''Check'''),
      ('public.dash_src_ok(text, uuid)', 'when a in (''buys'',''buys_open'') then', 'when a in (''buys'',''buys_open'',''orders'') then'),
      ('public.dash_src(text)', 'when ''deck'' then return (select', 'when ''orders'' then return public.dash_orders(); when ''deck'' then return (select')) v(fn, old, new)
  loop
    src := pg_get_functiondef(f.fn::regprocedure);
    if position(f.new in src) > 0 then continue; end if;
    if position(f.old in src) = 0 then raise exception 'Couldn''t find the line to change in %. Nothing was changed.', f.fn; end if;
    execute replace(src, f.old, f.new);
  end loop;
end $$;

notify pgrst, 'reload schema';
