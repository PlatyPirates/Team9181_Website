-- Inventory: no more spec fields that repeat a size field.
--
-- A category's usual shape already gives every part its sizes (Spacer: ID, ID text, OD, Thickness).
-- Some categories also had spec fields for the same thing (Wheels: Diameter, Bore, Width; the
-- starter Screws: Thread, Length), so the part form asked twice and the two copies could disagree.
--
-- For each category with a usual shape, every spec field that is a size (same key, or a name that
-- means the same size: Diameter = OD, Bore = ID, Width = Thickness on spacers, ...) becomes a
-- "size column": its key is the size key, so the Parts table column / filter / sort read the size
-- (they already read specs->>key, then size->>key). The size field takes the spec's name if it
-- differs (OD → Diameter). Values typed into the spec move into the part's size when the size is
-- empty, and the spec copy is dropped so it can't override the size. A spec field in other units
-- (mm) is left alone, and so is a second spec field for a size that already has one.
--
-- Needs 0055 (size_labels). Safe to run more than once.

-- "1/2", "1 1/4", "1-1/4", "0.5", "3 in.", "2\"" → inches. Same as parseLen() in lib/inventory.ts.
create or replace function public.inv_len(t text)
returns numeric language plpgsql immutable as $$
declare
  s text := trim(regexp_replace(coalesce(t, ''), '\s*(in\.?|inch(es)?|")\s*$', '', 'i'));
  m text[];
begin
  if s = '' then return null; end if;
  m := regexp_match(s, '^(\d+)?[\s-]*(\d+)\s*/\s*(\d+)$');
  if m is not null then
    if m[3]::numeric = 0 then return null; end if;
    return trim_scale(round(coalesce(m[1]::numeric, 0) + m[2]::numeric / m[3]::numeric, 6));
  end if;
  return public.inv_num(s);
end $$;

-- Merge for one category (Settings calls it after a save) or all (p_category null; the migration).
-- Returns how many categories changed.
create or replace function public.inv_merge_size_specs(p_category uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  changed int := 0;
  c record;
  f jsonb;
  out_fields jsonb;
  labels jsonb;
  used text[];
  nl text;
  target text;
  target_text boolean;
  builtin text;
  moved int := 0;
  -- shape, size key, built-in label, text field?, other names for it
  sz constant jsonb := '[
    ["sheet","w","W",false,["w","width"]], ["sheet","h","H",false,["h","height","length"]], ["sheet","t","Thickness",false,["t","thickness","thick"]],
    ["bar","w","W",false,["w","width"]], ["bar","h","H",false,["h","height"]], ["bar","len","Length",false,["length","len","l","long"]], ["bar","wall","Wall",false,["wall","wall thickness"]],
    ["round","od","OD / size",false,["od","outer diameter","outside diameter","diameter","dia","size"]], ["round","profile","Profile",true,["profile","shape"]],
    ["round","len","Length",false,["length","len","l","long"]], ["round","wall","Wall",false,["wall","wall thickness"]],
    ["fastener","thread","Thread or diameter",true,["thread","thread size","screw size","diameter","dia","size"]], ["fastener","len","Length",false,["length","len","l","long"]],
    ["fastener","head","Head",true,["head","head type","head style"]],
    ["spacer","id","ID",false,["id","inner diameter","inside diameter","bore","hole"]], ["spacer","id_text","ID (text, e.g. 1/2 hex)",true,["bore","bore type","hole","id","id text"]],
    ["spacer","od","OD",false,["od","outer diameter","outside diameter","diameter","dia","size"]], ["spacer","t","Thickness",false,["t","thickness","thick","width","face width","tread width"]],
    ["gear","teeth","Teeth",false,["teeth","tooth count","tooth"]], ["gear","pitch","Pitch",true,["pitch"]], ["gear","bore","Bore",true,["bore","hole"]],
    ["linear","gauge","Gauge or pitch",true,["gauge","awg","pitch"]], ["linear","len","Length",false,["length","len","l"]], ["linear","len_unit","Unit (ft, in., m)",true,["unit"]]
  ]';
begin
  -- From the app: Leads (manage_categories) only. The migration runs without a signed-in user.
  if auth.uid() is not null and not public.inv_can('manage_categories') then raise exception 'Not allowed.'; end if;
  for c in select id, name, default_shape, fields, coalesce(size_labels, '{}'::jsonb) as size_labels
           from public.inv_categories
          where default_shape <> 'none' and jsonb_array_length(fields) > 0 and (p_category is null or id = p_category) loop
    out_fields := '[]';
    labels := c.size_labels;
    used := '{}';
    for f in select * from jsonb_array_elements(c.fields) loop
      nl := trim(regexp_replace(regexp_replace(lower(coalesce(f->>'label', '')), '\(.*?\)|[^a-z0-9 ]', ' ', 'g'), '\s+', ' ', 'g'));
      target := null;
      if coalesce(f->>'type', '') <> 'bool' then
        -- Same key as a size field, else a name that means it. A text / choice spec prefers a text size field.
        select e->>1, (e->>3)::boolean, e->>2 into target, target_text, builtin
          from jsonb_array_elements(sz) e
         where e->>0 = c.default_shape
           and (e->>1 = f->>'key'
                or nl in (select jsonb_array_elements_text(e->4))
                or nl = trim(regexp_replace(regexp_replace(lower(e->>2), '\(.*?\)|[^a-z0-9 ]', ' ', 'g'), '\s+', ' ', 'g'))
                or nl = lower(trim(coalesce(labels->>(e->>1), '-'))))
         order by (e->>1 = f->>'key') desc,
                  ((e->>3)::boolean = (f->>'type' in ('text', 'choice'))) desc
         limit 1;
      end if;
      -- Leave it a plain spec when it's in other units, or another spec field already covers that size.
      if target is not null and not target_text and f->>'type' = 'number'
         and coalesce(lower(trim(f->>'unit')), 'in.') not in ('', 'in', 'in.', 'inch', 'inches', '"') then target := null; end if;
      if target is not null and target = any(used) then target := null; end if;

      if target is null then
        out_fields := out_fields || jsonb_build_array(f);
        continue;
      end if;
      used := used || target;

      -- Move what parts typed into the spec over to the size (only when the size is empty).
      update public.inv_parts p set
        size = case
          when coalesce(p.size->>target, '') <> '' or coalesce(trim(p.specs->>(f->>'key')), '') = '' then p.size
          when target_text then p.size || jsonb_build_object(target, trim(p.specs->>(f->>'key')))
          when public.inv_len(p.specs->>(f->>'key')) is not null then p.size || jsonb_build_object(target, public.inv_len(p.specs->>(f->>'key')))
          else p.size end,
        specs = p.specs - (f->>'key')
       where p.category_id = c.id and p.shape = c.default_shape and p.specs ? (f->>'key');
      get diagnostics moved = row_count;
      if moved > 0 then raise notice 'Inventory %: moved % part value(s) from spec "%" to size "%"', c.name, moved, f->>'label', target; end if;

      -- The size field takes the spec's name when it's different (OD → Diameter).
      if coalesce(labels->>target, '') = '' and lower(trim(f->>'label')) <> lower(builtin) and trim(coalesce(f->>'label', '')) <> '' then
        labels := labels || jsonb_build_object(target, trim(f->>'label'));
      end if;
      -- Keep it as the table column for that size: same key; numbers in inches.
      f := f || jsonb_build_object('key', target);
      if not target_text then f := (f - 'choices') || jsonb_build_object('type', 'number', 'unit', 'in.'); end if;
      out_fields := out_fields || jsonb_build_array(f);
    end loop;

    if out_fields <> c.fields or labels <> c.size_labels then
      update public.inv_categories set fields = out_fields, size_labels = labels where id = c.id;
      changed := changed + 1;
      raise notice 'Inventory %: size columns updated', c.name;
    end if;
  end loop;
  return changed;
end $$;
revoke execute on function public.inv_merge_size_specs(uuid) from public, anon;
grant execute on function public.inv_merge_size_specs(uuid) to authenticated;

select public.inv_merge_size_specs();
