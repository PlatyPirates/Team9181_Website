-- 0117: An optional invoice number on a purchase, filled in when it's read from a receipt or invoice.
-- Run in the Supabase SQL editor AFTER 0116_package_tracking.sql. Safe to run again.
-- Run it BEFORE deploying the code: the Purchases pages read the new column.

do $$ begin
  if to_regprocedure('public.pur_gift_items(uuid,jsonb)') is null then raise exception 'Run 0115_gift_part.sql first.'; end if;
end $$;

alter table public.pur_requests add column if not exists invoice_no text;
alter table public.pur_requests drop constraint if exists pur_requests_invoice_no_check;
alter table public.pur_requests add constraint pur_requests_invoice_no_check check (length(invoice_no) <= 120);
alter table public.pur_receipts add column if not exists invoice_no text;
comment on column public.pur_requests.invoice_no is 'The store''s invoice number: typed in, or read from the invoice.';

-- Editing a purchase saves the number and lists it in the history, and a gift split off a purchase takes it along.
-- Nothing else in these two changes.
do $$
declare
  x record; src text; i int;
begin
  for x in select * from (values
    ('public.pur_edit(uuid,jsonb,jsonb,timestamptz)', array[
      '''needed_by'',''reason'',''est_shipping'',''est_tax'']', '''needed_by'',''reason'',''invoice_no'',''est_shipping'',''est_tax'']',
      'case when n.reason is distinct from r.reason then ''reason changed'' end,', 'case when n.reason is distinct from r.reason then ''reason changed'' end, case when n.invoice_no is distinct from r.invoice_no then format(''invoice number %s to %s'', coalesce(r.invoice_no, ''none''), coalesce(n.invoice_no, ''none'')) end,',
      'reason = n.reason, pays = n.pays,', 'reason = n.reason, invoice_no = n.invoice_no, pays = n.pays,']),
    ('public.pur_gift_items(uuid,jsonb)', array[
      'check_in, expected_on, split_from, split_est, split_approved)', 'check_in, expected_on, invoice_no, split_from, split_est, split_approved)',
      'r.check_in, r.expected_on, coalesce(r.split_from, r.id)', 'r.check_in, r.expected_on, r.invoice_no, coalesce(r.split_from, r.id)'])
  ) v(f, swaps) loop
    src := pg_get_functiondef(x.f::regprocedure);
    if position('invoice_no' in src) > 0 then continue; end if;
    for i in 1 .. array_length(x.swaps, 1) by 2 loop
      if position(x.swaps[i] in src) = 0 then raise exception 'Couldn''t find part % of %. Tell Claude before going on.', (i + 1) / 2, x.f; end if;
      src := replace(src, x.swaps[i], x.swaps[i + 1]);
    end loop;
    execute src;
  end loop;
end $$;

-- (0058), plus the invoice number. It's copied to a purchase that has none, or to every purchase on that order.
-- Only when the number is new on this file, so one that someone cleared doesn't come back.
create or replace function public.pur_save_reading(p_file uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare f public.pur_files; r public.pur_receipts; was text; q record; prev text := coalesce(current_setting('pur.sys', true), '');
begin
  select * into f from public.pur_files where id = p_file;
  if auth.uid() is null or f.id is null or f.kind not in ('receipt','invoice')
    or not (coalesce(public.pur_can_attach(f.request_id), false) or (f.order_id is not null and public.pur_can('order'))) then
    raise exception 'You can''t add text to this file.';
  end if;
  if length(p_data::text) > 100000 or jsonb_typeof(coalesce(p_data->'items', '[]')) <> 'array' then
    raise exception 'That receipt is too long to save.';
  end if;
  r := jsonb_populate_record(null::public.pur_receipts, p_data);
  r.invoice_no := nullif(left(trim(r.invoice_no), 80), '');
  select invoice_no into was from public.pur_receipts where file_id = p_file;
  insert into public.pur_receipts (file_id, store, bought_on, order_no, invoice_no, subtotal, shipping, discount, tax, total, items, text, edited, read_by, updated_at)
  values (p_file, left(r.store, 120), r.bought_on, left(r.order_no, 80), r.invoice_no, r.subtotal, r.shipping, r.discount, r.tax, r.total,
    coalesce(r.items, '[]'), left(r.text, 20000), coalesce(r.edited, false), auth.uid(), now())
  on conflict (file_id) do update set store = excluded.store, bought_on = excluded.bought_on, order_no = excluded.order_no, invoice_no = excluded.invoice_no,
    subtotal = excluded.subtotal, shipping = excluded.shipping, discount = excluded.discount, tax = excluded.tax, total = excluded.total,
    items = excluded.items, text = excluded.text, edited = excluded.edited, read_by = excluded.read_by, updated_at = excluded.updated_at;

  if r.invoice_no is null or r.invoice_no is not distinct from was then return; end if;
  perform set_config('pur.sys', 'on', true);
  for q in update public.pur_requests set invoice_no = r.invoice_no
            where (id = f.request_id or order_id = f.order_id) and invoice_no is null and status not in ('declined','cancelled')
            returning id, status loop
    if q.status <> 'draft' then perform public.pur_log(q.id, 'invoice number added', format('%s, from %s', r.invoice_no, f.name)); end if;
  end loop;
  perform set_config('pur.sys', prev, true);
end $$;
revoke execute on function public.pur_save_reading(uuid, jsonb) from public, anon;
grant execute on function public.pur_save_reading(uuid, jsonb) to authenticated;

-- (0058), plus the invoice number.
create or replace function public.pur_search(p_q text)
returns setof uuid language sql stable security invoker set search_path = public as $$
  with words as (
    select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat
    from regexp_split_to_table(left(trim(p_q), 200), '\s+') w where w <> ''
  ), docs as (
    select r.id, concat_ws(' ', 'P-' || lpad(r.num::text, 4, '0'), r.title, r.reason, r.invoice_no, v.name,
      (select string_agg(concat_ws(' ', l.name, l.part_no), ' ') from public.pur_lines l where l.request_id = r.id),
      (select string_agg(c.text, ' ') from public.pur_files f join public.pur_receipts c on c.file_id = f.id
        where f.request_id = r.id or f.order_id = r.order_id)) as doc
    from public.pur_requests r left join public.pur_vendors v on v.id = r.vendor_id
  )
  select d.id from docs d
  where exists (select 1 from words) and not exists (select 1 from words where d.doc not ilike words.pat);
$$;
revoke execute on function public.pur_search(text) from public, anon;
grant execute on function public.pur_search(text) to authenticated;

notify pgrst, 'reload schema';
