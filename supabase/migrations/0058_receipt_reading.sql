-- Purchases: receipt photos are shrunk before upload, and receipts are read into text.
-- Run in the Supabase SQL editor AFTER 0057 (it doesn't matter whether 0059 ran first). Safe to run again.
-- Run it BEFORE deploying the code: the Purchases pages read these tables.
-- It doesn't change any file that is already stored.

-- ============================================================
-- 1. Setting: how big a shrunk photo may be
-- ============================================================
alter table public.pur_settings add column if not exists receipt_max_kb int not null default 400;
alter table public.pur_settings drop constraint if exists pur_settings_receipt_max_kb_check;
alter table public.pur_settings add constraint pur_settings_receipt_max_kb_check check (receipt_max_kb between 100 and 900);

-- ============================================================
-- 2. What was read from each receipt
-- ============================================================
-- The first draft of this file read receipts on the server. If that one was already run, start these tables over.
do $$ begin
  if to_regclass('public.pur_receipt_reads') is not null then
    drop table public.pur_receipt_reads;
    drop table if exists public.pur_receipts;
  end if;
end $$;

create table if not exists public.pur_receipts (
  file_id uuid primary key references public.pur_files(id) on delete cascade,
  store text,
  bought_on date,
  order_no text,
  subtotal numeric(12,2),
  shipping numeric(12,2),
  discount numeric(12,2),
  tax numeric(12,2),
  total numeric(12,2),
  items jsonb not null default '[]',   -- [{name, part_no, qty, unit_price, amount}]
  text text,                           -- the relevant parts as plain text, for searching and copying
  read_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- true once someone corrected the text by hand.
alter table public.pur_receipts add column if not exists edited boolean not null default false;

-- Whoever can see the file can see its text. Saving goes through pur_save_reading().
alter table public.pur_receipts enable row level security;
drop policy if exists "read receipts" on public.pur_receipts;
create policy "read receipts" on public.pur_receipts for select to authenticated using (
  exists (select 1 from public.pur_files f where f.id = file_id));
revoke all on public.pur_receipts from anon, authenticated;
grant select on public.pur_receipts to authenticated;
grant select, insert, update, delete on public.pur_receipts to service_role;

-- Save what a member's own device read from a file, or what they corrected. Same people as adding a file to that purchase or order.
-- The text is an aid only: totals and approvals never change from it without a click, and the photo stays the record.
create or replace function public.pur_save_reading(p_file uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare f public.pur_files; r public.pur_receipts;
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
  insert into public.pur_receipts (file_id, store, bought_on, order_no, subtotal, shipping, discount, tax, total, items, text, edited, read_by, updated_at)
  values (p_file, left(r.store, 120), r.bought_on, left(r.order_no, 80), r.subtotal, r.shipping, r.discount, r.tax, r.total,
    coalesce(r.items, '[]'), left(r.text, 20000), coalesce(r.edited, false), auth.uid(), now())
  on conflict (file_id) do update set store = excluded.store, bought_on = excluded.bought_on, order_no = excluded.order_no,
    subtotal = excluded.subtotal, shipping = excluded.shipping, discount = excluded.discount, tax = excluded.tax, total = excluded.total,
    items = excluded.items, text = excluded.text, edited = excluded.edited, read_by = excluded.read_by, updated_at = excluded.updated_at;
end $$;
revoke execute on function public.pur_save_reading(uuid, jsonb) from public, anon;
grant execute on function public.pur_save_reading(uuid, jsonb) to authenticated;

-- ============================================================
-- 3. Search purchases, including the text of their receipts
-- ============================================================
-- Every word has to appear somewhere: number, title, reason, vendor, items or receipts.
-- Runs with the member's own access, so it never finds something they can't open.
create or replace function public.pur_search(p_q text)
returns setof uuid language sql stable security invoker set search_path = public as $$
  with words as (
    select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat
    from regexp_split_to_table(left(trim(p_q), 200), '\s+') w where w <> ''
  ), docs as (
    select r.id, concat_ws(' ', 'P-' || lpad(r.num::text, 4, '0'), r.title, r.reason, v.name,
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
