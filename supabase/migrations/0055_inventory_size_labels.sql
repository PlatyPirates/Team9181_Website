-- Inventory: a category can rename its usual shape's size fields (Wheels: OD → Diameter, ID → Bore,
-- Thickness → Width), so it doesn't need spec fields that repeat the size. Keys are the shape's
-- size keys (od, id, id_text, t, w, h, len, ...); values are the label shown on the part form.
-- Safe to run more than once.

alter table public.inv_categories add column if not exists size_labels jsonb not null default '{}';
do $$ begin
  alter table public.inv_categories add constraint inv_categories_size_labels_object check (jsonb_typeof(size_labels) = 'object');
exception when duplicate_object then null; end $$;

-- Same as 0042, plus size_labels.
create or replace function public.inv_catalog(p_have int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v int;
begin
  if not public.inv_can('open_app') then return null; end if;
  select catalog_version into v from public.inv_settings limit 1;
  if p_have is not null and p_have = v then return jsonb_build_object('version', v, 'same', true); end if;
  return jsonb_build_object(
    'version', v,
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'parent_id', c.parent_id, 'name', c.name, 'icon', c.icon,
        'sort', c.sort, 'default_shape', c.default_shape, 'fields', c.fields, 'subteam', c.subteam, 'ipn_code', c.ipn_code,
        'size_labels', c.size_labels) order by c.sort, c.name)
        from public.inv_categories c where c.archived_at is null), '[]'),
    'locations', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'parent_id', l.parent_id, 'code', l.code, 'name', l.name,
        'color', l.color, 'eff_color', public.inv_location_color(l.id), 'sort', l.sort, 'notes', l.notes) order by l.sort, l.code)
        from public.inv_locations l where l.archived_at is null), '[]'),
    'vendors', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name) order by v.name)
        from public.pur_vendors v where v.archived_at is null), '[]'),
    'subteams', coalesce((select to_jsonb(subteams) from public.pur_settings limit 1), '[]'),
    'settings', (select jsonb_build_object('kerf', s.kerf, 'scrap_len', s.scrap_len, 'scrap_side', s.scrap_side,
        'buffer_pct', s.buffer_pct, 'buffer_min', s.buffer_min, 'require_approval', s.require_approval) from public.inv_settings s limit 1)
  );
end $$;
