-- File access rules for storage on the NAS. See docs/NAS-STORAGE-MIGRATION.md.
-- Run after 0043. Safe to run more than once. Changes nothing until S3_ENABLED=1.
--
-- The NAS can't run Storage RLS, so the app and the files-sign Edge Function ask these
-- functions before signing a link. file_can() repeats the storage.objects policies:
-- change one and you must change the other until Supabase Storage is retired.

-- ============================================================
-- 1. Size and type limits (same as storage.buckets)
-- ============================================================
create table if not exists public.file_rules (
  bucket text primary key,
  max_bytes bigint not null,
  mime_types text[] not null default '{}'   -- empty = any type
);

insert into public.file_rules (bucket, max_bytes, mime_types) values
  ('avatars', 5242880, array['image/jpeg','image/png','image/webp']),
  ('funding', 26214400, array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.oasis.opendocument.text',
    'application/vnd.oasis.opendocument.spreadsheet',
    'text/plain', 'text/csv', 'application/rtf',
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'image/heic']),
  ('finance', 26214400, array[
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic',
    'text/csv', 'text/plain',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']),
  ('purchases', 26214400, array[
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'text/plain']),
  ('training', 52428800, '{}'),
  ('attendance', 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif','image/gif']),
  ('inventory', 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (bucket) do update set max_bytes = excluded.max_bytes, mime_types = excluded.mime_types;

alter table public.file_rules enable row level security;
drop policy if exists "read file rules" on public.file_rules;
create policy "read file rules" on public.file_rules for select to authenticated using (true);

-- ============================================================
-- 2. May the signed-in member select / insert / delete this file?
-- ============================================================
create or replace function public.file_can(p_bucket text, p_name text, p_op text)
returns boolean language sql stable security invoker set search_path = public as $$
  select coalesce(p_op in ('select', 'insert', 'delete') and case p_bucket
    when 'avatars' then public.can_edit_profile(public.avatar_owner(p_name))

    when 'funding' then case p_op
      when 'select' then public.funding_can_view_item(public.funding_path_id(p_name, 'items'))
        or (public.funding_path_id(p_name, 'funders') is not null and public.funding_can('view'))
      when 'insert' then public.funding_can_edit_item(public.funding_path_id(p_name, 'items'))
        or (public.funding_path_id(p_name, 'funders') is not null and public.funding_can('manage_funders'))
      else public.funding_can('delete') end

    when 'finance' then case p_op
      when 'select' then public.fin_can_see_expense(public.funding_path_id(p_name, 'receipts'))
      else public.fin_can_attach_expense(public.funding_path_id(p_name, 'receipts')) end

    when 'purchases' then case p_op
      when 'select' then public.pur_can_see(public.funding_path_id(p_name, 'requests'))
        or (public.funding_path_id(p_name, 'orders') is not null and (public.pur_can('order') or public.pur_can('view_all')))
        or (public.funding_path_id(p_name, 'vendors') is not null and (public.pur_can('order') or public.pur_can('manage_vendors')))
      else public.pur_can_attach(public.funding_path_id(p_name, 'requests'))
        or (public.funding_path_id(p_name, 'orders') is not null and public.pur_can('order'))
        or (public.funding_path_id(p_name, 'vendors') is not null and public.pur_can('manage_vendors')) end

    when 'training' then case p_op
      when 'select' then (split_part(p_name, '/', 1) <> 'evidence' and public.is_active_member())
        or public.trn_evidence_ok(p_name, false)
      when 'insert' then public.trn_can_edit(public.funding_path_id(p_name, 'modules'))
        or public.trn_evidence_ok(p_name, true)
      else public.trn_can_edit(public.funding_path_id(p_name, 'modules')) end

    when 'attendance' then (storage.foldername(p_name))[1] = auth.uid()::text

    when 'inventory' then case p_op
      when 'select' then public.inv_can('open_app')
      when 'insert' then public.inv_can('edit_parts') or public.inv_can('request_edits') or public.inv_can('add_parts')
      else public.inv_can('edit_parts') end

    else false end, false);
$$;

-- The subset of p_names the caller may use. The service role skips the check, as it does with RLS.
create or replace function public.file_allowed(p_bucket text, p_names text[], p_op text)
returns text[] language sql stable security invoker set search_path = public as $$
  select coalesce(array_agg(n), '{}') from unnest(p_names) as n
  where case when auth.role() = 'service_role' then true else public.file_can(p_bucket, n, p_op) end;
$$;

revoke execute on function public.file_can(text, text, text), public.file_allowed(text, text[], text) from public, anon;
grant execute on function public.file_can(text, text, text) to authenticated, service_role;
grant execute on function public.file_allowed(text, text[], text) to authenticated, service_role;

notify pgrst, 'reload schema';
