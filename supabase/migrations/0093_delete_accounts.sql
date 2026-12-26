-- Deleting an account (2026-12-26). Run after 0092. Safe to re-run.
--
-- Deleting someone's account also deletes their profile details, and the profile log (0008) then tried to
-- note that down under the person who no longer exists. The database refused, and the whole delete with it:
-- Admin's delete buttons did nothing, and so did the nightly clean-up of declined accounts (0018).

create or replace function public.profile_changes_skip_gone()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Returning null drops the line. Their log is deleted with them anyway.
  if not exists (select 1 from public.profiles where id = new.subject) then return null; end if;
  return new;
end $$;

drop trigger if exists profile_changes_skip_gone on public.profile_changes;
create trigger profile_changes_skip_gone before insert on public.profile_changes
  for each row execute function public.profile_changes_skip_gone();
revoke execute on function public.profile_changes_skip_gone() from public, anon, authenticated;

-- ============================================================
-- Records they left behind
-- ============================================================
-- Purchases and expenses stay when someone's account goes, with the name left blank. The rules about who may
-- change a purchase saw that blank as an edit and refused it. This says when a change is only that: every value
-- that differs was the id of someone whose account is gone, and is now empty.
create or replace function public.only_left_team(o jsonb, n jsonb)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(bool_and(e.value = 'null'::jsonb
      and (o ->> e.key) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      and not exists (select 1 from public.profiles p where p.id::text = o ->> e.key)), false)
    from jsonb_each(n) e
   where e.value is distinct from o -> e.key and e.key <> 'updated_at';
$$;
revoke execute on function public.only_left_team(jsonb, jsonb) from public, anon;
grant execute on function public.only_left_team(jsonb, jsonb) to authenticated, service_role;

-- The rules themselves don't change. Each trigger becomes two, because only the one for edits can compare before and after.
do $$
declare a record; v_row text;
begin
  for a in select * from (values
      ('fin_expenses', 'fin_expense_guard', 'insert'),
      ('pur_requests', 'pur_request_guard', 'insert'),
      ('pur_lines', 'pur_line_guard', 'insert or delete')
    ) v(tbl, fn, other)
  loop
    execute format('drop trigger if exists %I on public.%I', a.fn, a.tbl);
    execute format('create trigger %I before %s on public.%I for each row execute function public.%I()', a.fn, a.other, a.tbl, a.fn);
    execute format('drop trigger if exists %I on public.%I', a.fn || '_edit', a.tbl);
    -- The whole row, less any calculated columns, which a trigger's condition can't read.
    v_row := 'to_jsonb(%1$s)';
    if exists (select 1 from pg_attribute where attrelid = ('public.' || a.tbl)::regclass and attgenerated <> '' and not attisdropped) then
      select 'jsonb_build_object(' || string_agg(format('%L, %%1$s.%I', attname, attname), ', ' order by attnum) || ')' into v_row
        from pg_attribute where attrelid = ('public.' || a.tbl)::regclass and attnum > 0 and not attisdropped and attgenerated = '';
    end if;
    execute format('create trigger %I before update on public.%I for each row when (not public.only_left_team(%s, %s)) execute function public.%I()',
      a.fn || '_edit', a.tbl, format(v_row, 'old'), format(v_row, 'new'), a.fn);
  end loop;
end $$;

-- A student's own request to be linked to a parent goes with the student. For a moment it has no student, which this check refused.
alter table public.guardian_link_requests drop constraint if exists guardian_link_requests_one_side;
alter table public.guardian_link_requests add constraint guardian_link_requests_one_side
  check ((parent_id is not null and student_name is not null) or parent_name is not null);
