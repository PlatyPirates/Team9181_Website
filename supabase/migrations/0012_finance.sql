-- Finances app (portal /portal/finances).
-- Run after 0011_funding.sql.
--
-- Money in comes from three places, so nothing is entered twice:
--   1. Grants & Sponsors: awarded records (funding_items + funding_item_money), read only.
--   2. Student fees: fee schedules, one charge per student, payments toward a charge.
--   3. The ledger: fin_income for fundraisers, donations and anything else.
-- Money out is fin_expenses (also reimbursement requests, status 'requested').
--
-- Seasons use the same text label as Grants & Sponsors ('2026-27'), computed from
-- funding_settings.season_start_month, so both apps agree on which season a dollar is in.
-- Categories are a tree up to three levels deep (group > category > subcategory).
--
-- fin_flows() is the one place the Sankey, the tiles and the budget read totals from.
-- It is security definer and checks fin_can('view_summary'), so a student can see that
-- Grants brought in a total without seeing each award.

-- Needs 0011 (funding_role_key, funding_settings, funding_items).
do $$
begin
  if to_regclass('public.funding_items') is null or to_regprocedure('public.funding_role_key(public.profiles)') is null then
    raise exception 'Run 0011_funding.sql first: Finances reads Grants & Sponsors records and its role keys.';
  end if;
end $$;

-- ============================================================
-- 1. Permissions (same shape as Grants & Sponsors)
-- ============================================================
create table if not exists public.fin_perms (
  key text primary key,
  label text not null,
  description text not null,
  grp text not null check (grp in ('seeing','working','running')),
  sort int not null default 0
);

insert into public.fin_perms (key, label, description, grp, sort) values
  ('view_summary',       'Summary',         'Open the app; see the season Sankey, tiles and charts by group', 'seeing', 10),
  ('view_detail',        'Detail',          'See ledger lines, vendors, receipts, accounts and funder names', 'seeing', 20),
  ('view_fees',          'All fees',        'See every student''s fee status, not just their own', 'seeing', 30),
  ('submit_expense',     'Submit expense',  'Ask for an expense or a reimbursement, with a receipt', 'working', 40),
  ('record',             'Record',          'Enter, edit and import income and paid expenses', 'working', 50),
  ('approve',            'Approve',         'Approve or decline expense and reimbursement requests', 'working', 60),
  ('manage_fees',        'Manage fees',     'Fee schedules, billing, payments and waivers', 'working', 70),
  ('manage_budget',      'Budget',          'Edit the season budget and categories', 'working', 80),
  ('export',             'Export',          'Download the ledger as CSV', 'running', 90),
  ('settings',           'Settings',        'Accounts, funds, treasurer and Sankey options', 'running', 100),
  ('manage_permissions', 'Permissions',     'Edit this permission grid and per-person overrides', 'running', 110)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

create table if not exists public.fin_role_defaults (
  role_key text not null check (role_key in ('student','student_leader','mentor','mentor_business','parent','lead','lead_finance','team_admin')),
  perm text not null references public.fin_perms(key) on delete cascade,
  primary key (role_key, perm)
);

insert into public.fin_role_defaults (role_key, perm)
select r, p from (values
  ('student','view_summary'),
  ('student_leader','view_summary'), ('student_leader','submit_expense'),
  ('mentor','view_summary'), ('mentor','submit_expense'),
  ('mentor_business','view_summary'), ('mentor_business','view_detail'), ('mentor_business','submit_expense'),
  ('mentor_business','record'), ('mentor_business','approve'), ('mentor_business','export'),
  ('lead','view_summary'), ('lead','view_detail'), ('lead','view_fees'), ('lead','submit_expense'),
  ('lead','approve'), ('lead','manage_budget'), ('lead','export')
) as v(r, p)
on conflict do nothing;

-- Finance Lead (the treasurer) and Team Admin: everything (Team Admin passes every check anyway).
insert into public.fin_role_defaults (role_key, perm)
select r.k, fp.key from (values ('lead_finance'), ('team_admin')) as r(k)
cross join public.fin_perms fp
where fp.key <> 'manage_permissions' or r.k = 'team_admin'
on conflict do nothing;

create table if not exists public.fin_perm_overrides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  perm text not null references public.fin_perms(key) on delete cascade,
  allow boolean not null,
  note text,
  expires_on date,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, perm)
);

create or replace function public.fin_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else coalesce(
        (select o.allow from public.fin_perm_overrides o
          where o.user_id = p.id and o.perm = want
            and (o.expires_on is null or o.expires_on >= current_date)),
        exists (select 1 from public.fin_role_defaults d
                 where d.role_key = public.funding_role_key(p) and d.perm = want))
    end
    from public.profiles p where p.id = uid
  ), false);
$$;

create or replace function public.fin_my_perms(uid uuid default auth.uid())
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(fp.key order by fp.sort), '{}')
  from public.fin_perms fp
  where public.fin_can(fp.key, uid);
$$;

-- Is this student me, or a student I'm linked to as a parent?
create or replace function public.fin_is_mine(student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select student = auth.uid()
      or exists (select 1 from public.guardian_links g where g.parent_id = auth.uid() and g.student_id = student);
$$;

-- ============================================================
-- 2. Settings and seasons
-- ============================================================
create table if not exists public.fin_settings (
  id boolean primary key default true check (id),
  treasurer_id uuid references public.profiles(id) on delete set null,
  sankey_min_share numeric(5,4) not null default 0.02 check (sankey_min_share >= 0 and sankey_min_share < 0.5),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.fin_settings (id) values (true) on conflict do nothing;

-- '2026-27' for any date, using the Grants & Sponsors season start month.
create or replace function public.fin_season_for(d date)
returns text language sql stable security definer set search_path = public as $$
  select case when extract(month from d)::int >= m then
           extract(year from d)::int::text || '-' || lpad(((extract(year from d)::int + 1) % 100)::text, 2, '0')
         else
           (extract(year from d)::int - 1)::text || '-' || lpad((extract(year from d)::int % 100)::text, 2, '0')
         end
  from (select coalesce((select season_start_month from public.funding_settings limit 1), 8) as m) s;
$$;

-- ============================================================
-- 3. Categories (tree, up to three levels), accounts, funds
-- ============================================================
create table if not exists public.fin_categories (
  id uuid primary key default gen_random_uuid(),
  key text unique,                       -- presets and system streams only
  direction text not null check (direction in ('in','out')),
  parent_id uuid references public.fin_categories(id) on delete restrict,
  label text not null,
  color text not null default '#6b7280',
  sort int not null default 0,
  is_system boolean not null default false, -- money that comes from another app (grants, sponsorships, fees)
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists fin_categories_parent on public.fin_categories(parent_id);

create or replace function public.fin_category_guard()
returns trigger language plpgsql as $$
declare
  p public.fin_categories;
  depth int := 1;
  cur uuid;
begin
  if new.parent_id is not null then
    if new.parent_id = new.id then raise exception 'A category can''t be its own parent.'; end if;
    select * into p from public.fin_categories where id = new.parent_id;
    if p.direction <> new.direction then raise exception 'A category must sit under a group of the same kind (money in or money out).'; end if;
    if p.is_system then
      raise exception 'Streams from other apps can''t have subcategories.';
    end if;
    cur := new.parent_id;
    while cur is not null loop
      depth := depth + 1;
      if cur = new.id then raise exception 'That would make a loop.'; end if;
      select parent_id into cur from public.fin_categories where id = cur;
    end loop;
    if depth > 3 then raise exception 'Categories go three levels deep at most (group, category, subcategory).'; end if;
  end if;
  return new;
end$$;
drop trigger if exists fin_category_guard on public.fin_categories;
create trigger fin_category_guard before insert or update of parent_id, direction on public.fin_categories
  for each row execute function public.fin_category_guard();

-- Presets. Groups first, then their children (looked up by key).
insert into public.fin_categories (key, direction, label, color, sort, is_system) values
  -- money in: streams from other apps (fixed), then ledger income
  ('in_sponsorship', 'in',  'Sponsorships',    '#c9a24b', 10, true),
  ('in_grant',       'in',  'Grants',          '#1f4e86', 20, true),
  ('in_matching',    'in',  'Matching gifts',  '#7c3aed', 30, true),
  ('in_fees',        'in',  'Student fees',    '#0f766e', 40, true),
  ('in_inkind',      'in',  'In-kind goods',   '#2f6b3a', 45, true),
  ('in_fundraisers', 'in',  'Fundraisers',     '#c2410c', 50, false),
  ('in_donations',   'in',  'Donations',       '#be185d', 60, false),
  ('in_school',      'in',  'School support',  '#4338ca', 70, false),
  ('in_other',       'in',  'Other income',    '#64748b', 80, false),
  ('in_uncat',       'in',  'Needs a category','#a8a29e', 99, false),
  -- money out: groups
  ('out_competition','out', 'Competition',     '#6b1e2a', 10, false),
  ('out_travel',     'out', 'Travel',          '#b45309', 20, false),
  ('out_robot',      'out', 'Robot',           '#1f4e86', 30, false),
  ('out_tools',      'out', 'Tools & shop',    '#0f766e', 40, false),
  ('out_outreach',   'out', 'Outreach',        '#c2410c', 50, false),
  ('out_team',       'out', 'Team & apparel',  '#be185d', 60, false),
  ('out_operations', 'out', 'Operations',      '#475569', 70, false),
  ('out_other',      'out', 'Other spending',  '#64748b', 80, false),
  ('out_uncat',      'out', 'Needs a category','#a8a29e', 99, false)
on conflict (key) do nothing;

insert into public.fin_categories (key, direction, parent_id, label, color, sort)
select v.key, 'out', p.id, v.label, p.color, v.sort
from (values
  ('out_comp_reg',     'out_competition', 'Event registration',     10),
  ('out_comp_offseason','out_competition','Offseason events',       20),
  ('out_travel_transport','out_travel',   'Transport',              10),
  ('out_travel_lodging','out_travel',     'Lodging',                20),
  ('out_travel_meals', 'out_travel',      'Meals',                  30),
  ('out_robot_mech',   'out_robot',       'Mechanical',             10),
  ('out_robot_elec',   'out_robot',       'Electrical & controls',  20),
  ('out_robot_stock',  'out_robot',       'Raw stock',              30),
  ('out_robot_spares', 'out_robot',       'Spares & consumables',   40),
  ('out_tools_tools',  'out_tools',       'Tools & machines',       10),
  ('out_tools_supplies','out_tools',      'Shop supplies',          20),
  ('out_team_gear',    'out_team',        'Shirts & gear',          10),
  ('out_team_events',  'out_team',        'Team events & food',     20),
  ('out_ops_software', 'out_operations',  'Software & website',     10),
  ('out_ops_insurance','out_operations',  'Insurance, bank & legal fees', 20)
) as v(key, parent_key, label, sort)
join public.fin_categories p on p.key = v.parent_key
on conflict (key) do nothing;

create table if not exists public.fin_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'bank' check (kind in ('bank','school','online','cash','other')),
  opening_balance numeric(12,2) not null default 0,
  opening_date date,
  reconciled_through date,
  sort int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

-- A pot of money. Income and expenses with no fund belong to the season's General fund.
create table if not exists public.fin_funds (
  id uuid primary key default gen_random_uuid(),
  season text not null,
  name text not null,
  restricted boolean not null default true,
  funding_item_id uuid unique references public.funding_items(id) on delete set null,
  allowed_category_ids uuid[] not null default '{}',
  spend_by date,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists fin_funds_season on public.fin_funds(season);

-- An awarded grant or sponsorship with spending rules gets its own restricted fund.
create or replace function public.fin_fund_for_award()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.decision in ('awarded','partial') and coalesce(btrim(new.spending_rules), '') <> '' and new.archived_at is null then
    insert into public.fin_funds (season, name, restricted, funding_item_id, spend_by, notes)
    select new.season, left(coalesce(f.name || ': ', '') || new.title, 120), true, new.id, new.period_end, new.spending_rules
    from (select name from public.funders where id = new.funder_id) f
    on conflict (funding_item_id) do update set season = excluded.season, spend_by = coalesce(public.fin_funds.spend_by, excluded.spend_by);
  end if;
  return new;
end$$;
drop trigger if exists fin_fund_for_award on public.funding_items;
create trigger fin_fund_for_award after insert or update of decision, spending_rules, season, period_end, archived_at on public.funding_items
  for each row execute function public.fin_fund_for_award();

-- Backfill funds for awards that already exist.
insert into public.fin_funds (season, name, restricted, funding_item_id, spend_by, notes)
select i.season, left(f.name || ': ' || i.title, 120), true, i.id, i.period_end, i.spending_rules
from public.funding_items i join public.funders f on f.id = i.funder_id
where i.decision in ('awarded','partial') and coalesce(btrim(i.spending_rules), '') <> '' and i.archived_at is null
on conflict (funding_item_id) do nothing;

-- ============================================================
-- 4. Ledger: imports, income, expenses
-- ============================================================
create table if not exists public.fin_import_batches (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('expenses','income','statement','budget')),
  file_name text,
  row_count int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.fin_income (
  id uuid primary key default gen_random_uuid(),
  season text not null,
  received_on date not null,
  category_id uuid not null references public.fin_categories(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  source_name text,
  description text,
  fund_id uuid references public.fin_funds(id) on delete set null,
  account_id uuid references public.fin_accounts(id) on delete set null,
  notes text,
  import_batch_id uuid references public.fin_import_batches(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists fin_income_season on public.fin_income(season);

create table if not exists public.fin_expenses (
  id uuid primary key default gen_random_uuid(),
  season text not null,
  spent_on date not null,
  vendor text,
  description text not null,
  amount numeric(12,2) not null check (amount > 0),
  category_id uuid not null references public.fin_categories(id) on delete restrict,
  fund_id uuid references public.fin_funds(id) on delete set null,
  account_id uuid references public.fin_accounts(id) on delete set null,
  status text not null default 'paid' check (status in ('requested','approved','paid','declined','void')),
  paid_by text not null default 'team' check (paid_by in ('team','person')),
  reimburse_to uuid references public.profiles(id) on delete set null,
  reimbursed_on date,
  receipt_path text,
  notes text,
  decision_note text,
  import_batch_id uuid references public.fin_import_batches(id) on delete cascade,
  requested_by uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists fin_expenses_season on public.fin_expenses(season);
create index if not exists fin_expenses_status on public.fin_expenses(status);

-- Season always follows the date. Category direction must match.
create or replace function public.fin_row_before()
returns trigger language plpgsql as $$
declare dir text;
begin
  if tg_table_name = 'fin_income' then
    new.season := public.fin_season_for(new.received_on);
    select direction into dir from public.fin_categories where id = new.category_id;
    if dir <> 'in' then raise exception 'Pick a money-in category.'; end if;
    if exists (select 1 from public.fin_categories where id = new.category_id and is_system) then
      raise exception 'Grants, sponsorships and fees come from their own apps. Pick another category.';
    end if;
  else
    new.season := public.fin_season_for(new.spent_on);
    select direction into dir from public.fin_categories where id = new.category_id;
    if dir <> 'out' then raise exception 'Pick a spending category.'; end if;
  end if;
  new.updated_at := now();
  return new;
end$$;
drop trigger if exists fin_income_before on public.fin_income;
create trigger fin_income_before before insert or update on public.fin_income
  for each row execute function public.fin_row_before();
drop trigger if exists fin_expenses_before on public.fin_expenses;
create trigger fin_expenses_before before insert or update on public.fin_expenses
  for each row execute function public.fin_row_before();

-- People who only submit requests can't approve or pay their own.
create or replace function public.fin_expense_guard()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.status in ('approved','declined') and new.status is distinct from old.status then
    new.approved_by := auth.uid();
    new.approved_at := now();
  end if;
  if public.fin_can('record') then return new; end if;
  if public.fin_can('approve') and tg_op = 'UPDATE' then
    -- Approvers change status and the note, nothing about the money.
    if new.amount is distinct from old.amount or new.category_id is distinct from old.category_id
       or new.spent_on is distinct from old.spent_on or new.fund_id is distinct from old.fund_id then
      if not (old.status = 'requested' and old.requested_by = auth.uid()) then
        raise exception 'Approvers can approve or decline. Changing the amount needs the Record permission.';
      end if;
    end if;
    if new.status in ('approved','declined') and new.status is distinct from old.status then
      if old.requested_by = auth.uid() then raise exception 'Someone else has to approve your own request.'; end if;
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'requested' or new.requested_by is distinct from auth.uid() then
      raise exception 'You can submit requests only.';
    end if;
  elsif old.status <> 'requested' or old.requested_by is distinct from auth.uid() or new.status <> 'requested' then
    raise exception 'Only requests still waiting for approval can be changed.';
  end if;
  return new;
end$$;
drop trigger if exists fin_expense_guard on public.fin_expenses;
create trigger fin_expense_guard before insert or update on public.fin_expenses
  for each row execute function public.fin_expense_guard();

-- ============================================================
-- 5. Budget
-- ============================================================
create table if not exists public.fin_budget_lines (
  season text not null,
  category_id uuid not null references public.fin_categories(id) on delete cascade,
  amount numeric(12,2) not null check (amount >= 0),
  notes text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (season, category_id)
);

-- ============================================================
-- 6. Student fees
-- ============================================================
create table if not exists public.fin_fee_schedules (
  id uuid primary key default gen_random_uuid(),
  season text not null,
  name text not null,
  amount numeric(12,2) not null check (amount >= 0),
  due_on date,
  applies_to text not null default 'all' check (applies_to in ('all','new','returning','travelers','custom')),
  fund_id uuid references public.fin_funds(id) on delete set null,
  notes text,
  archived_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.fin_fee_charges (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.fin_fee_schedules(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  amount_due numeric(12,2) not null check (amount_due >= 0),
  waived_amount numeric(12,2) not null default 0 check (waived_amount >= 0),
  created_at timestamptz not null default now(),
  unique (schedule_id, student_id),
  check (waived_amount <= amount_due)
);
create index if not exists fin_fee_charges_student on public.fin_fee_charges(student_id);

-- Why a waiver was given: only people who manage fees can read it.
create table if not exists public.fin_fee_waiver_notes (
  charge_id uuid primary key references public.fin_fee_charges(id) on delete cascade,
  reason text,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now()
);

create table if not exists public.fin_fee_payments (
  id uuid primary key default gen_random_uuid(),
  charge_id uuid not null references public.fin_fee_charges(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null default current_date,
  method text not null default 'other' check (method in ('cash','check','online','other')),
  reference text,
  account_id uuid references public.fin_accounts(id) on delete set null,
  recorded_by uuid references public.profiles(id) on delete set null,
  voided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists fin_fee_payments_charge on public.fin_fee_payments(charge_id);

-- ============================================================
-- 7. Activity log (written by triggers only)
-- ============================================================
create table if not exists public.fin_activity (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid references public.profiles(id) on delete set null,
  tbl text not null,
  row_id text,
  action text not null,
  detail jsonb
);
create index if not exists fin_activity_at on public.fin_activity(at desc);

create or replace function public.fin_log()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  d jsonb := '{}'::jsonb;
begin
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(k, jsonb_build_object('from', to_jsonb(old)->k, 'to', to_jsonb(new)->k)), '{}')
      into d
      from jsonb_object_keys(to_jsonb(new)) k
     where k not in ('updated_at') and (to_jsonb(old)->k) is distinct from (to_jsonb(new)->k);
    if d = '{}'::jsonb then return new; end if;
  elsif tg_op = 'INSERT' then
    d := r - 'notes';
  else
    d := r;
  end if;
  insert into public.fin_activity (actor_id, tbl, row_id, action, detail)
  values (auth.uid(), tg_table_name, coalesce(r->>'id', (r->>'season') || ':' || (r->>'category_id')), lower(tg_op), d);
  return case when tg_op = 'DELETE' then old else new end;
end$$;

do $$
declare t text;
begin
  foreach t in array array['fin_income','fin_expenses','fin_budget_lines','fin_fee_schedules','fin_fee_charges','fin_fee_payments','fin_accounts','fin_funds']
  loop
    execute format('drop trigger if exists fin_log on public.%I', t);
    execute format('create trigger fin_log after insert or update or delete on public.%I for each row execute function public.fin_log()', t);
  end loop;
end $$;

-- ============================================================
-- 8. Totals for the Sankey, tiles and budget
-- ============================================================
-- One row per (season, month, from, to, pledged, label). Keys:
--   from: 'cat:<uuid>' (a money-in category or stream), 'opening' (account opening balances), 'fund:<uuid>' / 'fund:general'
--   to:   'fund:<uuid>' / 'fund:general', 'cat:<uuid>' (a spending category), 'inkind' (donated goods)
-- month = first day of the month the money moved (null for pledges with no date yet).
-- pledged = awarded but not received, unpaid fees, or approved but not yet paid expenses.
-- label = funder name for awards, only for people with view_detail.
drop function if exists public.fin_flows(text);
create or replace function public.fin_flows(p_season text default null)
returns table (season text, month date, src text, dst text, amount numeric, pledged boolean, label text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  detail boolean := public.fin_can('view_detail');
begin
  if not public.fin_can('view_summary') then return; end if;
  return query
  with awards as (
    select i.season, i.kind, i.funds_received_on, i.funds_received_on is null as pledged, f.name as funder,
           coalesce(m.amount_awarded, 0) as cash, coalesce(m.inkind_value, 0) as goods,
           (select id from public.fin_funds ff where ff.funding_item_id = i.id and ff.archived_at is null) as fund_id
    from public.funding_items i
    join public.funding_item_money m on m.item_id = i.id
    join public.funders f on f.id = i.funder_id
    where i.archived_at is null and i.decision in ('awarded','partial')
      and (p_season is null or i.season = p_season)
  ),
  stream as (select key, id from public.fin_categories where is_system),
  r_all as (
    -- awards (cash)
    select a.season, a.funds_received_on as on_date, 'cat:' || s.id::text as src,
           case when a.fund_id is null then 'fund:general' else 'fund:' || a.fund_id::text end as dst,
           a.cash as amount, a.pledged, case when detail then a.funder end as label
    from awards a join stream s on s.key = case a.kind when 'grant' then 'in_grant' when 'sponsorship' then 'in_sponsorship'
                                                       when 'matching' then 'in_matching' else 'in_inkind' end
    where a.cash > 0 and a.kind <> 'in_kind'
    union all
    -- in-kind goods (their own lane so cash totals stay honest)
    select a.season, a.funds_received_on, 'cat:' || s.id::text, 'inkind', a.goods, a.pledged, case when detail then a.funder end
    from awards a join stream s on s.key = 'in_inkind'
    where a.goods > 0
    union all
    -- fees paid
    select fs.season, p.paid_on, 'cat:' || s.id::text,
           case when fs.fund_id is null then 'fund:general' else 'fund:' || fs.fund_id::text end,
           p.amount, false, null
    from public.fin_fee_payments p
    join public.fin_fee_charges c on c.id = p.charge_id
    join public.fin_fee_schedules fs on fs.id = c.schedule_id
    join stream s on s.key = 'in_fees'
    where p.voided_at is null and fs.archived_at is null and (p_season is null or fs.season = p_season)
    union all
    -- fees still owed
    select fs.season, fs.due_on, 'cat:' || s.id::text,
           case when fs.fund_id is null then 'fund:general' else 'fund:' || fs.fund_id::text end,
           greatest(c.amount_due - c.waived_amount - coalesce((select sum(p.amount) from public.fin_fee_payments p
                                                              where p.charge_id = c.id and p.voided_at is null), 0), 0),
           true, null
    from public.fin_fee_charges c
    join public.fin_fee_schedules fs on fs.id = c.schedule_id
    join stream s on s.key = 'in_fees'
    where fs.archived_at is null and (p_season is null or fs.season = p_season)
    union all
    -- ledger income
    select i.season, i.received_on, 'cat:' || i.category_id::text,
           case when i.fund_id is null then 'fund:general' else 'fund:' || i.fund_id::text end,
           i.amount, false, null
    from public.fin_income i
    where p_season is null or i.season = p_season
    union all
    -- opening balances, in the season of their date
    select public.fin_season_for(coalesce(a.opening_date, a.created_at::date)), coalesce(a.opening_date, a.created_at::date),
           'opening', 'fund:general', a.opening_balance, false, null
    from public.fin_accounts a
    where a.archived_at is null and a.opening_balance <> 0
      and (p_season is null or public.fin_season_for(coalesce(a.opening_date, a.created_at::date)) = p_season)
    union all
    -- expenses: paid, and approved but not yet paid
    select e.season, e.spent_on, case when e.fund_id is null then 'fund:general' else 'fund:' || e.fund_id::text end,
           'cat:' || e.category_id::text, e.amount, e.status = 'approved', null
    from public.fin_expenses e
    where e.status in ('paid','approved') and (p_season is null or e.season = p_season)
  )
  select r.season, date_trunc('month', r.on_date)::date, r.src, r.dst, sum(r.amount)::numeric, r.pledged, r.label
  from r_all r
  where r.amount > 0
  group by r.season, date_trunc('month', r.on_date)::date, r.src, r.dst, r.pledged, r.label;
end$$;

-- Awards in a season, row by row, for the ledger. view_detail only.
create or replace function public.fin_award_rows(p_season text)
returns table (item_id uuid, season text, kind text, title text, funder text, cash numeric, goods numeric,
               received_on date, fund_id uuid)
language sql stable security definer set search_path = public as $$
  select i.id, i.season, i.kind, i.title, f.name, m.amount_awarded, m.inkind_value, i.funds_received_on,
         (select id from public.fin_funds ff where ff.funding_item_id = i.id)
  from public.funding_items i
  join public.funding_item_money m on m.item_id = i.id
  join public.funders f on f.id = i.funder_id
  where public.fin_can('view_detail') and i.archived_at is null and i.decision in ('awarded','partial')
    and i.season = p_season
  order by coalesce(m.amount_awarded, 0) desc;
$$;

-- ============================================================
-- 9. Row Level Security
-- ============================================================
alter table public.fin_perms enable row level security;
alter table public.fin_role_defaults enable row level security;
alter table public.fin_perm_overrides enable row level security;
alter table public.fin_settings enable row level security;
alter table public.fin_categories enable row level security;
alter table public.fin_accounts enable row level security;
alter table public.fin_funds enable row level security;
alter table public.fin_import_batches enable row level security;
alter table public.fin_income enable row level security;
alter table public.fin_expenses enable row level security;
alter table public.fin_budget_lines enable row level security;
alter table public.fin_fee_schedules enable row level security;
alter table public.fin_fee_charges enable row level security;
alter table public.fin_fee_waiver_notes enable row level security;
alter table public.fin_fee_payments enable row level security;
alter table public.fin_activity enable row level security;

drop policy if exists "read perms" on public.fin_perms;
create policy "read perms" on public.fin_perms for select using (public.is_active_member());
drop policy if exists "read role defaults" on public.fin_role_defaults;
create policy "read role defaults" on public.fin_role_defaults for select using (public.is_active_member());
drop policy if exists "edit role defaults" on public.fin_role_defaults;
create policy "edit role defaults" on public.fin_role_defaults for all
  using (public.fin_can('manage_permissions')) with check (public.fin_can('manage_permissions'));
drop policy if exists "read overrides" on public.fin_perm_overrides;
create policy "read overrides" on public.fin_perm_overrides for select
  using (user_id = auth.uid() or public.fin_can('manage_permissions'));
drop policy if exists "edit overrides" on public.fin_perm_overrides;
create policy "edit overrides" on public.fin_perm_overrides for all
  using (public.fin_can('manage_permissions')) with check (public.fin_can('manage_permissions'));

drop policy if exists "read settings" on public.fin_settings;
create policy "read settings" on public.fin_settings for select using (public.is_active_member());
drop policy if exists "edit settings" on public.fin_settings;
create policy "edit settings" on public.fin_settings for update
  using (public.fin_can('settings')) with check (public.fin_can('settings'));

drop policy if exists "read categories" on public.fin_categories;
create policy "read categories" on public.fin_categories for select using (public.is_active_member());
drop policy if exists "edit categories" on public.fin_categories;
create policy "edit categories" on public.fin_categories for all
  using (public.fin_can('manage_budget') or public.fin_can('settings'))
  with check (public.fin_can('manage_budget') or public.fin_can('settings'));

drop policy if exists "read accounts" on public.fin_accounts;
create policy "read accounts" on public.fin_accounts for select
  using (public.fin_can('view_detail') or public.fin_can('record') or public.fin_can('manage_fees') or public.fin_can('settings'));
drop policy if exists "edit accounts" on public.fin_accounts;
create policy "edit accounts" on public.fin_accounts for all
  using (public.fin_can('settings') or public.fin_can('record'))
  with check (public.fin_can('settings') or public.fin_can('record'));

drop policy if exists "read funds" on public.fin_funds;
create policy "read funds" on public.fin_funds for select
  using (public.fin_can('view_summary') or public.fin_can('submit_expense') or public.fin_can('manage_fees'));
drop policy if exists "edit funds" on public.fin_funds;
create policy "edit funds" on public.fin_funds for all
  using (public.fin_can('settings') or public.fin_can('record'))
  with check (public.fin_can('settings') or public.fin_can('record'));

drop policy if exists "read batches" on public.fin_import_batches;
create policy "read batches" on public.fin_import_batches for select using (public.fin_can('record') or public.fin_can('manage_budget'));
drop policy if exists "edit batches" on public.fin_import_batches;
create policy "edit batches" on public.fin_import_batches for all
  using (public.fin_can('record') or public.fin_can('manage_budget'))
  with check (public.fin_can('record') or public.fin_can('manage_budget'));

drop policy if exists "read income" on public.fin_income;
create policy "read income" on public.fin_income for select using (public.fin_can('view_detail') or public.fin_can('record'));
drop policy if exists "edit income" on public.fin_income;
create policy "edit income" on public.fin_income for all
  using (public.fin_can('record')) with check (public.fin_can('record'));

drop policy if exists "read expenses" on public.fin_expenses;
create policy "read expenses" on public.fin_expenses for select using (
  public.fin_can('view_detail') or public.fin_can('record') or public.fin_can('approve')
  or requested_by = auth.uid() or reimburse_to = auth.uid()
);
drop policy if exists "add expenses" on public.fin_expenses;
create policy "add expenses" on public.fin_expenses for insert with check (
  public.fin_can('record') or (public.fin_can('submit_expense') and status = 'requested' and requested_by = auth.uid())
);
drop policy if exists "change expenses" on public.fin_expenses;
create policy "change expenses" on public.fin_expenses for update
  using (public.fin_can('record') or public.fin_can('approve') or (requested_by = auth.uid() and status = 'requested'))
  with check (public.fin_can('record') or public.fin_can('approve') or (requested_by = auth.uid() and status = 'requested'));
drop policy if exists "remove expenses" on public.fin_expenses;
create policy "remove expenses" on public.fin_expenses for delete using (
  public.fin_can('record') or (requested_by = auth.uid() and status = 'requested')
);

drop policy if exists "read budget" on public.fin_budget_lines;
create policy "read budget" on public.fin_budget_lines for select using (public.fin_can('view_summary'));
drop policy if exists "edit budget" on public.fin_budget_lines;
create policy "edit budget" on public.fin_budget_lines for all
  using (public.fin_can('manage_budget')) with check (public.fin_can('manage_budget'));

drop policy if exists "read schedules" on public.fin_fee_schedules;
create policy "read schedules" on public.fin_fee_schedules for select using (
  public.fin_can('view_fees') or public.fin_can('manage_fees')
  or exists (select 1 from public.fin_fee_charges c where c.schedule_id = fin_fee_schedules.id and public.fin_is_mine(c.student_id))
);
drop policy if exists "edit schedules" on public.fin_fee_schedules;
create policy "edit schedules" on public.fin_fee_schedules for all
  using (public.fin_can('manage_fees')) with check (public.fin_can('manage_fees'));

drop policy if exists "read charges" on public.fin_fee_charges;
create policy "read charges" on public.fin_fee_charges for select using (
  public.fin_can('view_fees') or public.fin_can('manage_fees') or public.fin_is_mine(student_id)
);
drop policy if exists "edit charges" on public.fin_fee_charges;
create policy "edit charges" on public.fin_fee_charges for all
  using (public.fin_can('manage_fees')) with check (public.fin_can('manage_fees'));

drop policy if exists "waiver notes" on public.fin_fee_waiver_notes;
create policy "waiver notes" on public.fin_fee_waiver_notes for all
  using (public.fin_can('manage_fees')) with check (public.fin_can('manage_fees'));

drop policy if exists "read payments" on public.fin_fee_payments;
create policy "read payments" on public.fin_fee_payments for select using (
  public.fin_can('view_fees') or public.fin_can('manage_fees')
  or exists (select 1 from public.fin_fee_charges c where c.id = charge_id and public.fin_is_mine(c.student_id))
);
drop policy if exists "edit payments" on public.fin_fee_payments;
create policy "edit payments" on public.fin_fee_payments for all
  using (public.fin_can('manage_fees')) with check (public.fin_can('manage_fees'));

drop policy if exists "read activity" on public.fin_activity;
create policy "read activity" on public.fin_activity for select using (public.fin_can('view_detail'));

-- ============================================================
-- 10. Receipts (private bucket 'finance')
--   receipts/{expense_id}/{uuid}-{filename}
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('finance', 'finance', false, 26214400, array[
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic',
  'text/csv', 'text/plain',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.fin_can_see_expense(e uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select e is not null and exists (
    select 1 from public.fin_expenses x where x.id = e and (
      public.fin_can('view_detail') or public.fin_can('record') or public.fin_can('approve')
      or x.requested_by = auth.uid() or x.reimburse_to = auth.uid()));
$$;

create or replace function public.fin_can_attach_expense(e uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select e is not null and exists (
    select 1 from public.fin_expenses x where x.id = e and (
      public.fin_can('record') or (x.requested_by = auth.uid() and x.status = 'requested')));
$$;

drop policy if exists "finance read" on storage.objects;
create policy "finance read" on storage.objects for select to authenticated using (
  bucket_id = 'finance' and public.fin_can_see_expense(public.funding_path_id(name, 'receipts'))
);
drop policy if exists "finance upload" on storage.objects;
create policy "finance upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'finance' and public.fin_can_attach_expense(public.funding_path_id(name, 'receipts'))
);
drop policy if exists "finance delete" on storage.objects;
create policy "finance delete" on storage.objects for delete to authenticated using (
  bucket_id = 'finance' and public.fin_can_attach_expense(public.funding_path_id(name, 'receipts'))
);
