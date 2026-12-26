-- Purchases and Finances: receipts, quotes, invoices and tax certificates are kept in Google Drive at full size, any
-- kind of file. Supabase keeps only the text. Run after 0089. If 0089 is ever run again, run this again after it.

do $$ begin
  if to_regclass('public.app_files') is null then raise exception 'Run 0089_app_files_in_drive.sql first.'; end if;
end $$;

alter table public.app_files drop constraint if exists app_files_bucket_check;
alter table public.app_files add constraint app_files_bucket_check check (bucket in ('training','funding','purchases','finance'));

-- Any kind of file, up to 5 GB, because they go to Drive. When Drive can't be reached a file waits in Supabase, where
-- the limit stays 25 MB.
update public.file_rules set max_bytes = 5368709120, mime_types = '{}' where bucket in ('purchases','finance');
update storage.buckets set allowed_mime_types = null where id in ('purchases','finance');

-- As in 0089, plus the two apps.
create or replace function public.app_file_place(p_bucket text, p_path text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case
    when p_bucket = 'training' and p_path like 'modules/%' then
      (select jsonb_build_object('who', 'open', 'grp', 'training/' || m.id, 'dirs', jsonb_build_array('Training', m.title)) from public.trn_modules m where m.id = public.funding_path_id(p_path, 'modules'))
    when p_bucket = 'training' and p_path like 'evidence/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'training/evidence', 'dirs', jsonb_build_array('Training', 'Hands-on task photos')) from public.trn_modules m where m.id = public.funding_path_id(p_path, 'evidence'))
    when p_bucket = 'funding' and p_path like 'items/%' then
      -- The private folder is open to more people than a confidential record is.
      (select jsonb_build_object('who', case when i.confidential then 'team' else 'some' end, 'grp', 'funding/' || i.id, 'dirs', jsonb_build_array('Grants & Sponsors', i.season, f.name || ' - ' || i.title))
         from public.funding_items i join public.funders f on f.id = i.funder_id where i.id = public.funding_path_id(p_path, 'items'))
    when p_bucket = 'funding' and p_path like 'funders/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'funding/logos', 'dirs', jsonb_build_array('Grants & Sponsors', 'Logos')) from public.funders f where f.id = public.funding_path_id(p_path, 'funders'))
    -- Purchases and Finances: money and names, so always the private folder. 'pre' goes in front of the file's name in
    -- Drive, because a folder full of IMG_1234.jpg is no use to anyone.
    when p_bucket = 'purchases' and p_path like 'requests/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'purchases/' || r.id, 'dirs', jsonb_build_array('Purchases', coalesce(r.season, public.fin_season_for(current_date)), 'P-' || lpad(r.num::text, greatest(4, length(r.num::text)), '0') || ' ' || r.title))
         from public.pur_requests r where r.id = public.funding_path_id(p_path, 'requests'))
    when p_bucket = 'purchases' and p_path like 'orders/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'purchases/orders/' || public.fin_season_for(o.placed_on), 'dirs', jsonb_build_array('Purchases', public.fin_season_for(o.placed_on), 'Orders'),
          'pre', concat_ws(' ', o.placed_on, v.name, o.order_no))
         from public.pur_orders o left join public.pur_vendors v on v.id = o.vendor_id where o.id = public.funding_path_id(p_path, 'orders'))
    when p_bucket = 'purchases' and p_path like 'vendors/%' then
      -- A merged vendor is gone, but the certificate can still be in use.
      (select jsonb_build_object('who', 'some', 'grp', 'purchases/vendors', 'dirs', jsonb_build_array('Purchases', 'Tax certificates'), 'pre', (select v.name from public.pur_vendors v where v.id = x.id))
         from (select public.funding_path_id(p_path, 'vendors') as id) x where x.id is not null)
    when p_bucket = 'finance' and p_path like 'receipts/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'finance/' || e.season, 'dirs', jsonb_build_array('Finances', e.season, 'Receipts'), 'pre', concat_ws(' ', e.spent_on, coalesce(nullif(trim(e.vendor), ''), left(e.description, 60))))
         from public.fin_expenses e where e.id = public.funding_path_id(p_path, 'receipts'))
  end;
$$;

-- As in 0089, plus the two apps.
create or replace function public.app_file_check(p_bucket text, p_path text, p_mime text, p_size bigint)
returns text language sql stable security definer set search_path = public as $$
  select case
    when p_bucket not in ('training','funding','purchases','finance') or p_path ~ '\.\.' or length(p_path) > 400 or not public.file_can(p_bucket, p_path, 'insert') then 'You can''t add files here.'
    when p_size <= 0 then 'That file is empty.'
    when p_size > r.max_bytes then 'That file is too big. The limit is ' || r.max_bytes / 1048576 || ' MB.'
    when cardinality(r.mime_types) > 0 and not p_mime = any (r.mime_types) then 'That kind of file can''t be added here.'
  end from (select 1) one left join public.file_rules r on r.bucket = p_bucket;
$$;

-- As in 0089, plus the two apps.
create or replace function public.app_old_files(p_skip text[], p_limit int)
returns table (bucket text, path text) language sql stable security definer set search_path = public as $$
  select o.bucket_id, o.name from storage.objects o
   where o.bucket_id in ('training','funding','purchases','finance') and o.created_at < now() - interval '2 hours' and not (o.bucket_id || '/' || o.name) = any (p_skip)
     and public.app_file_place(o.bucket_id, o.name) is not null
   order by o.created_at limit p_limit;
$$;

revoke execute on function public.app_file_place(text, text), public.app_old_files(text[], int) from public, anon, authenticated;
revoke execute on function public.app_file_check(text, text, text, bigint) from public, anon;
grant execute on function public.app_file_place(text, text), public.app_old_files(text[], int), public.app_file_check(text, text, text, bigint) to service_role;
grant execute on function public.app_file_check(text, text, text, bigint) to authenticated;

notify pgrst, 'reload schema';
