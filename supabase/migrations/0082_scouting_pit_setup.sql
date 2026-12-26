-- Competition: pit screens are set up on their own page, apart from the scouting tablets.
-- Run after 0081. Safe to run twice. If 0075 is ever run again, run 0076 to 0082 again after it.

alter table public.sct_devices add column if not exists pit boolean not null default false;

-- A code for a pit screen: a new one, or a new code for one that's already there.
create or replace function public.sct_pit_code(p_id uuid, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb := public.sct_device_code(p_id, p_name);  -- checks the permission
begin
  update public.sct_devices set pit = true where id = (r->>'id')::uuid;
  return r;
end $$;

-- A paired pit screen says it's on. This also moves screens paired before this page existed out of the tablet list.
create or replace function public.sct_pit_seen(p_token text)
returns void language sql security definer set search_path = public as $$
  update public.sct_devices set last_seen_at = now(), pit = true where id = (public.sct_device_by_token(p_token)).id;
$$;

-- The same as in 0075, and it also says which devices are pit screens.
create or replace function public.sct_boot()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sct_can('open_app') then return null; end if;
  return jsonb_build_object(
    'perms', (select coalesce(jsonb_agg(key order by sort), '[]') from public.sct_perms where public.sct_can(key)),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'code', e.code, 'starts', e.starts_on, 'ends', e.ends_on, 'pack', e.pack_id, 'active', e.active,
        'teams', (select count(*) from public.sct_teams t where t.event_id = e.id), 'matches', (select count(*) from public.sct_matches m where m.event_id = e.id),
        'entries', (select count(*) from public.sct_entries x where x.event_id = e.id and x.removed_at is null)) order by e.active desc, e.starts_on desc nulls last, e.created_at desc), '[]') from public.sct_events e),
    'packs', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'season', k.season, 'version', k.version, 'updated', k.updated_at,
        'changed', k.version = 0 or k.draft is distinct from (select v.data from public.sct_pack_versions v where v.pack_id = k.id and v.version = k.version)) order by k.season desc, k.name), '[]') from public.sct_packs k),
    'devices', case when public.sct_can('tablets') then (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'paired', d.token_hash is not null, 'seen', d.last_seen_at, 'pit', d.pit,
        'code', case when d.pair_expires > now() then d.pair_code end) order by d.name), '[]') from public.sct_devices d where d.revoked_at is null) end);
end $$;

revoke execute on function public.sct_pit_code(uuid, text), public.sct_pit_seen(text), public.sct_boot() from public, anon, authenticated;
grant execute on function public.sct_pit_code(uuid, text), public.sct_boot() to authenticated, service_role;
grant execute on function public.sct_pit_seen(text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
