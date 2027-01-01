-- Inventory: a category's IPN abbreviation can have numbers in it as well as letters (3DP, M3X, 550), still 3 characters.
-- Same check as in 0042 apart from that; existing abbreviations and IPNs don't change.
-- Run after 0126. Safe to run again. If 0042 is ever run again, run this one again after it.

create or replace function public.inv_category_code_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare clash text;
begin
  -- New categories get the default code; after that it only changes when someone edits it (it renames IPNs).
  if tg_op = 'INSERT' and nullif(trim(coalesce(new.ipn_code, '')), '') is null then
    new.ipn_code := public.inv_default_ipn_code(new.name, new.id);
  end if;
  new.ipn_code := nullif(upper(trim(coalesce(new.ipn_code, ''))), '');
  if new.ipn_code is null then return new; end if;
  if new.ipn_code !~ '^[A-Z0-9]{3}$' then raise exception 'An IPN abbreviation is 3 letters or numbers, like FAS or 3DP.'; end if;
  select name into clash from public.inv_categories where ipn_code = new.ipn_code and id <> new.id limit 1;
  if clash is not null then raise exception 'Abbreviation % is already used by %.', new.ipn_code, clash; end if;
  return new;
end $$;
