-- Purchases app (portal /portal/purchases).
-- Run after 0012_finance.sql (and 0013).
--
-- A purchase request is a cart of lines from one vendor. It moves through
--   draft -> submitted -> approved -> ordered -> received        (the team buys it)
--   draft -> submitted -> approved -> reimbursed                 (someone paid out of pocket)
-- or ends declined / cancelled. "Sent back" returns it to draft.
--
-- Finances stays the single source of truth for money: each purchase owns exactly one
-- fin_expenses row, created at approval (status 'approved' = committed in fin_flows) and
-- flipped to 'paid' when the order is placed or the buyer is paid back. Only
-- pur_sync_expense() writes those rows, so the Finances guard stays strict for hand edits.
--
-- Every state change goes through a security definer function below (pur_submit,
-- pur_decide, pur_cancel, pur_record_order, pur_receive, pur_payout), so the rules live
-- in one place and can't be skipped from the browser.

do $$
begin
  if to_regclass('public.fin_expenses') is null or to_regprocedure('public.fin_can(text,uuid)') is null then
    raise exception 'Run 0012_finance.sql first: Purchases writes Finances expense rows.';
  end if;
end $$;

-- ============================================================
-- 1. Permissions (same shape as Finances)
-- ============================================================
create table if not exists public.pur_perms (
  key text primary key,
  label text not null,
  description text not null,
  grp text not null check (grp in ('seeing','working','running')),
  sort int not null default 0
);

insert into public.pur_perms (key, label, description, grp, sort) values
  ('view_all',        'See all',          'See every purchase on the Board and Table (everyone always sees their own)', 'seeing', 10),
  ('submit',          'Submit',           'Ask for a purchase or a reimbursement', 'working', 20),
  ('approve',         'Approve small',    'Approve requests up to the small limit in Settings', 'working', 30),
  ('approve_big',     'Approve large',    'Approve requests of any size (over the large limit takes two approvers)', 'working', 40),
  ('finance_signoff', 'Finance sign-off', 'Required approver for restricted grant funds, over-budget requests and the biggest requests', 'working', 50),
  ('order',           'Place orders',     'Record orders, combine requests into one order, edit order details', 'working', 60),
  ('receive',         'Receive',          'Check items in when they arrive', 'working', 70),
  ('pay_out',         'Pay out',          'Pay people back and see how they want to be paid', 'working', 80),
  ('manage_vendors',  'Vendors',          'Add and edit vendors and their tax-exempt certificates', 'working', 90),
  ('export',          'Export',           'Download purchases as CSV', 'running', 100),
  ('settings',        'Settings',         'Approval limits, payment methods, who can submit', 'running', 110),
  ('manage_permissions', 'Permissions',   'Edit this permission grid and per-person overrides', 'running', 120)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

create table if not exists public.pur_role_defaults (
  role_key text not null check (role_key in ('student','student_leader','mentor','mentor_business','parent','lead','lead_finance','team_admin')),
  perm text not null references public.pur_perms(key) on delete cascade,
  primary key (role_key, perm)
);

-- Plain mentors don't approve by default: grant it per person (or to the role) in Permissions.
insert into public.pur_role_defaults (role_key, perm)
select r, p from (values
  ('student','view_all'), ('student','submit'), ('student','receive'),
  ('student_leader','view_all'), ('student_leader','submit'), ('student_leader','receive'), ('student_leader','manage_vendors'),
  ('mentor','view_all'), ('mentor','submit'), ('mentor','receive'), ('mentor','manage_vendors'),
  ('mentor_business','view_all'), ('mentor_business','submit'), ('mentor_business','receive'), ('mentor_business','manage_vendors'),
  ('mentor_business','approve'), ('mentor_business','order'), ('mentor_business','export'),
  ('lead','view_all'), ('lead','submit'), ('lead','receive'), ('lead','manage_vendors'),
  ('lead','approve'), ('lead','approve_big'), ('lead','order'), ('lead','export')
) as v(r, p)
on conflict do nothing;

insert into public.pur_role_defaults (role_key, perm)
select r.k, pp.key from (values ('lead_finance'), ('team_admin')) as r(k)
cross join public.pur_perms pp
where pp.key <> 'manage_permissions' or r.k = 'team_admin'
on conflict do nothing;

create table if not exists public.pur_perm_overrides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  perm text not null references public.pur_perms(key) on delete cascade,
  allow boolean not null,
  note text,
  expires_on date,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, perm)
);

-- ============================================================
-- 2. Settings
-- ============================================================
create table if not exists public.pur_settings (
  id boolean primary key default true check (id),
  small_max numeric(12,2) not null default 100 check (small_max >= 0),
  large_over numeric(12,2) not null default 500 check (large_over >= 0),
  signoff_over_budget boolean not null default true,
  signoff_restricted boolean not null default true,
  overrun_pct numeric(5,2) not null default 10 check (overrun_pct >= 0),
  overrun_abs numeric(12,2) not null default 25 check (overrun_abs >= 0),
  emergency_limit numeric(12,2) not null default 100 check (emergency_limit >= 0),
  submit_mode text not null default 'everyone' check (submit_mode in ('everyone','selected')),
  subteams text[] not null default array['Mechanical','Electrical','Programming','Outreach','Business','Shop'],
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.pur_settings (id) values (true) on conflict do nothing;

-- Same as fin_can, plus the "who can submit" switch: in 'selected' mode a plain student
-- submits only with a per-person override (student leaders keep their role default).
create or replace function public.pur_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else coalesce(
        (select o.allow from public.pur_perm_overrides o
          where o.user_id = p.id and o.perm = want
            and (o.expires_on is null or o.expires_on >= current_date)),
        case when want = 'submit' and public.funding_role_key(p) = 'student'
                  and (select submit_mode from public.pur_settings limit 1) = 'selected' then false
             else exists (select 1 from public.pur_role_defaults d
                           where d.role_key = public.funding_role_key(p) and d.perm = want) end)
    end
    from public.profiles p where p.id = uid
  ), false);
$$;

create or replace function public.pur_my_perms(uid uuid default auth.uid())
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(pp.key order by pp.sort), '{}')
  from public.pur_perms pp
  where public.pur_can(pp.key, uid);
$$;

-- ============================================================
-- 3. Vendors and payment methods
-- ============================================================
create table if not exists public.pur_vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  website text,
  default_category_id uuid references public.fin_categories(id) on delete set null,
  tax_exempt boolean not null default false,
  tax_cert_path text,
  tax_cert_expires date,
  account_owner text,
  preferred_method_id uuid,
  ship_days int check (ship_days is null or ship_days between 0 and 365),
  funder_id uuid references public.funders(id) on delete set null,
  notes text,
  archived_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists pur_vendors_name on public.pur_vendors (lower(name));

create table if not exists public.pur_methods (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('card','school_po','check','online','in_kind','other')),
  account_id uuid references public.fin_accounts(id) on delete set null,
  holder_ids uuid[] not null default '{}',   -- empty = anyone with Place orders
  sort int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from information_schema.table_constraints where constraint_name = 'pur_vendors_method_fk') then
    alter table public.pur_vendors add constraint pur_vendors_method_fk
      foreign key (preferred_method_id) references public.pur_methods(id) on delete set null;
  end if;
end $$;

insert into public.pur_methods (name, kind, sort)
select v.name, v.kind, v.sort from (values
  ('Team card', 'card', 10), ('School purchase order', 'school_po', 20), ('Donated / in-kind', 'in_kind', 90)
) as v(name, kind, sort)
where not exists (select 1 from public.pur_methods);

insert into public.pur_vendors (name, website, default_category_id, ship_days)
select v.name, v.site, (select id from public.fin_categories where key = v.cat), v.days
from (values
  ('AndyMark', 'andymark.com', 'out_robot_mech', 5),
  ('REV Robotics', 'revrobotics.com', 'out_robot_mech', 5),
  ('West Coast Products', 'wcproducts.com', 'out_robot_mech', 5),
  ('VEX Robotics', 'vexrobotics.com', 'out_robot_mech', 5),
  ('CTR Electronics', 'ctr-electronics.com', 'out_robot_elec', 5),
  ('McMaster-Carr', 'mcmaster.com', 'out_robot_stock', 2),
  ('Amazon', 'amazon.com', 'out_tools_supplies', 2),
  ('DigiKey', 'digikey.com', 'out_robot_elec', 3),
  ('Home Depot', 'homedepot.com', 'out_tools_supplies', 0),
  ('Lowe''s', 'lowes.com', 'out_tools_supplies', 0)
) as v(name, site, cat, days)
on conflict do nothing;

-- ============================================================
-- 4. Requests, lines, approvals, orders, payouts
-- ============================================================
create table if not exists public.pur_orders (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid references public.pur_vendors(id) on delete set null,
  method_id uuid references public.pur_methods(id) on delete set null,
  placed_on date not null default current_date,
  order_no text,
  po_no text,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  shipping numeric(12,2) not null default 0 check (shipping >= 0),
  tax numeric(12,2) not null default 0 check (tax >= 0),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  total numeric(12,2) generated always as (subtotal + shipping + tax - discount) stored,
  tracking_url text,
  expected_on date,
  notes text,
  placed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pur_requests (
  id uuid primary key default gen_random_uuid(),
  num int generated always as identity,
  title text not null check (length(title) between 1 and 160),
  vendor_id uuid references public.pur_vendors(id) on delete set null,
  category_id uuid references public.fin_categories(id) on delete set null,
  fund_id uuid references public.fin_funds(id) on delete set null,
  subteam text,
  priority text check (priority in ('low','normal','high','urgent')),
  needed_by date,
  reason text,
  pays text not null default 'team' check (pays in ('team','person')),
  emergency boolean not null default false,
  est_shipping numeric(12,2) not null default 0 check (est_shipping >= 0),
  est_tax numeric(12,2) not null default 0 check (est_tax >= 0),
  est_total numeric(12,2) not null default 0,        -- lines + shipping + tax, kept by trigger
  approved_total numeric(12,2),                      -- what was approved (moves up when an overrun is approved)
  actual_total numeric(12,2),                        -- receipt total (out of pocket) or this request's share of its order
  purchased_on date,                                 -- out of pocket: when they bought it
  status text not null default 'draft'
    check (status in ('draft','submitted','approved','ordered','received','reimbursed','declined','cancelled')),
  season text,
  overrun_pending boolean not null default false,
  review_pending boolean not null default false,     -- emergency buy, approved automatically, waiting for a look
  order_id uuid references public.pur_orders(id) on delete set null,
  expense_id uuid unique references public.fin_expenses(id) on delete set null,
  requested_by uuid references public.profiles(id) on delete set null,
  submitted_at timestamptz,
  approved_at timestamptz,
  received_at timestamptz,
  closed_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pur_requests_status on public.pur_requests(status);
create index if not exists pur_requests_season on public.pur_requests(season);
create index if not exists pur_requests_by on public.pur_requests(requested_by);
create index if not exists pur_requests_order on public.pur_requests(order_id);

create table if not exists public.pur_lines (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.pur_requests(id) on delete cascade,
  sort int not null default 0,
  name text not null check (length(name) between 1 and 200),
  part_no text,
  url text,
  qty numeric(10,2) not null default 1 check (qty > 0),
  unit_price numeric(12,2) not null default 0 check (unit_price >= 0),
  qty_received numeric(10,2) not null default 0 check (qty_received >= 0),
  condition text check (condition in ('good','damaged','wrong')),
  received_by uuid references public.profiles(id) on delete set null,
  received_at timestamptz,
  receive_note text,
  inventory_item_id uuid,                            -- filled by the Inventory app later
  created_at timestamptz not null default now()
);
create index if not exists pur_lines_request on public.pur_lines(request_id);

create table if not exists public.pur_approvals (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.pur_requests(id) on delete cascade,
  approver_id uuid references public.profiles(id) on delete set null,
  decision text not null check (decision in ('approve','decline','send_back','auto','overrun_ok','reviewed')),
  note text,
  amount numeric(12,2),
  signoff boolean not null default false,            -- the approver had Finance sign-off
  big boolean not null default false,                -- the approver had Approve large
  superseded boolean not null default false,         -- a resubmit or an edit cleared it
  created_at timestamptz not null default now()
);
create index if not exists pur_approvals_request on public.pur_approvals(request_id);

create table if not exists public.pur_returns (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references public.pur_lines(id) on delete cascade,
  reason text,
  rma_no text,
  refund_expected numeric(12,2) check (refund_expected is null or refund_expected >= 0),
  refund_amount numeric(12,2) check (refund_amount is null or refund_amount >= 0),
  refund_received_on date,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.pur_payouts (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.pur_requests(id) on delete cascade,
  payee_id uuid references public.profiles(id) on delete set null,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null default current_date,
  method text not null check (method in ('check','zelle','venmo','other')),
  reference text,
  account_id uuid references public.fin_accounts(id) on delete set null,
  paid_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- How each person wants to be paid back. Only they and people with Pay out can read it.
create table if not exists public.pur_payout_prefs (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  method text not null default 'zelle' check (method in ('check','zelle','venmo')),
  handle text,
  updated_at timestamptz not null default now()
);

create table if not exists public.pur_files (
  id uuid primary key default gen_random_uuid(),
  request_id uuid references public.pur_requests(id) on delete cascade,
  order_id uuid references public.pur_orders(id) on delete cascade,
  bucket text not null default 'purchases' check (bucket in ('purchases','finance')),
  path text not null,
  name text not null,
  kind text not null default 'other' check (kind in ('quote','receipt','invoice','photo','other')),
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (request_id is not null or order_id is not null)
);

create table if not exists public.pur_activity (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid references public.profiles(id) on delete set null,
  request_id uuid references public.pur_requests(id) on delete cascade,
  action text not null,
  detail text
);
create index if not exists pur_activity_request on public.pur_activity(request_id, at desc);

-- Finances side: which purchase owns an expense row.
alter table public.fin_expenses add column if not exists purchase_id uuid references public.pur_requests(id) on delete set null;
create index if not exists fin_expenses_purchase on public.fin_expenses(purchase_id);

-- Purchases alerts (same row as Join Us alerts and the phone push topic).
alter table public.notification_prefs add column if not exists pur_email boolean not null default true;
alter table public.notification_prefs add column if not exists pur_push boolean not null default true;

-- ============================================================
-- 5. Helpers
-- ============================================================
create or replace function public.pur_log(req uuid, act text, det text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.pur_activity (actor_id, request_id, action, detail) values (auth.uid(), req, act, det);
$$;

create or replace function public.pur_round(n numeric) returns numeric language sql immutable as $$ select round(n, 2) $$;

-- Lines + shipping + tax.
create or replace function public.pur_recalc(req uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests r
     set est_total = public.pur_round(coalesce((select sum(l.qty * l.unit_price) from public.pur_lines l where l.request_id = r.id), 0)
                     + r.est_shipping + r.est_tax)
   where r.id = req;
  perform set_config('pur.sys', 'off', true);
end$$;

-- Category budget for a season: the nearest budget line at or above the category, and
-- what's already paid or approved under that budget line. Aggregates only.
create or replace function public.pur_budget_left(p_category uuid, p_season text)
returns table (budget_category_id uuid, budget numeric, used numeric)
language sql stable security definer set search_path = public as $$
  with recursive up as (
    select c.id, c.parent_id, 0 as lvl from public.fin_categories c where c.id = p_category
    union all
    select c.id, c.parent_id, up.lvl + 1 from public.fin_categories c join up on c.id = up.parent_id
  ),
  line as (
    select up.id, b.amount from up join public.fin_budget_lines b on b.category_id = up.id and b.season = p_season
    order by up.lvl limit 1
  ),
  down as (
    select id from line
    union all
    select c.id from public.fin_categories c join down on c.parent_id = down.id
  )
  select line.id, line.amount,
         coalesce((select sum(e.amount) from public.fin_expenses e
                    where e.season = p_season and e.status in ('paid','approved') and e.category_id in (select id from down)), 0)
  from line;
$$;

-- Every budget line in a season with what's paid or approved under it (for the request form).
create or replace function public.pur_budget_table(p_season text)
returns table (category_id uuid, budget numeric, used numeric)
language sql stable security definer set search_path = public as $$
  select b.category_id, b.amount, (select x.used from public.pur_budget_left(b.category_id, p_season) x)
  from public.fin_budget_lines b where b.season = p_season and public.is_active_member();
$$;

-- Restricted fund spent so far (paid + approved), aggregate only.
create or replace function public.pur_fund_used(p_fund uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(e.amount), 0) from public.fin_expenses e where e.fund_id = p_fund and e.status in ('paid','approved');
$$;

-- Awarded cash behind a restricted fund (grants), or null when the fund isn't tied to a grant.
create or replace function public.pur_fund_size(p_fund uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select m.amount_awarded from public.fin_funds f
  join public.funding_item_money m on m.item_id = f.funding_item_id
  where f.id = p_fund;
$$;

-- Every open restricted fund: spent so far and the grant's awarded cash (when tied to one).
create or replace function public.pur_fund_table()
returns table (fund_id uuid, used numeric, size numeric)
language sql stable security definer set search_path = public as $$
  select f.id, public.pur_fund_used(f.id), public.pur_fund_size(f.id)
  from public.fin_funds f where f.archived_at is null and public.is_active_member();
$$;

-- Does this restricted fund allow this category on this date? Empty allow-list = any spending category.
create or replace function public.pur_fund_ok(p_fund uuid, p_category uuid, p_on date)
returns text language plpgsql stable security definer set search_path = public as $$
declare f public.fin_funds; ok boolean;
begin
  if p_fund is null then return null; end if;
  select * into f from public.fin_funds where id = p_fund;
  if not found or f.archived_at is not null then return 'That fund is closed.'; end if;
  if f.spend_by is not null and p_on > f.spend_by then
    return format('%s has to be spent by %s.', f.name, to_char(f.spend_by, 'Mon DD, YYYY'));
  end if;
  if coalesce(array_length(f.allowed_category_ids, 1), 0) = 0 then return null; end if;
  with recursive up as (
    select c.id, c.parent_id from public.fin_categories c where c.id = p_category
    union all
    select c.id, c.parent_id from public.fin_categories c join up on c.id = up.parent_id
  )
  select exists (select 1 from up where up.id = any (f.allowed_category_ids)) into ok;
  if not ok then return format('%s can''t pay for that category.', f.name); end if;
  return null;
end$$;

-- What approval a request needs right now.
--   needed:  how many approvals
--   big:     approvers must have Approve large
--   signoff: one of them must have Finance sign-off
create or replace function public.pur_rules(req uuid)
returns table (needed int, big boolean, signoff boolean, over_budget boolean, reason text)
language plpgsql stable security definer set search_path = public as $$
declare
  r public.pur_requests; s public.pur_settings; b record; f public.fin_funds;
  amt numeric; n int; bg boolean; so boolean := false; ob boolean := false; why text[] := '{}';
begin
  select * into r from public.pur_requests where id = req;
  select * into s from public.pur_settings limit 1;
  amt := coalesce(r.est_total, 0);
  if amt <= s.small_max then n := 1; bg := false;
  elsif amt <= s.large_over then n := 1; bg := true; why := why || format('over $%s', s.small_max);
  else n := 2; bg := true; so := true; why := why || format('over $%s', s.large_over);
  end if;
  if r.fund_id is not null and s.signoff_restricted then
    select * into f from public.fin_funds where id = r.fund_id;
    if found and f.restricted then so := true; why := why || 'restricted fund'; end if;
  end if;
  if r.category_id is not null then
    select * into b from public.pur_budget_left(r.category_id, coalesce(r.season, public.fin_season_for(current_date)));
    if b.budget is not null and b.used + amt > b.budget then
      ob := true;
      if s.signoff_over_budget then so := true; why := why || 'over budget'; end if;
    end if;
  end if;
  -- The Finance Lead's own request: someone else approves, sign-off is waived.
  if so and public.pur_can('finance_signoff', r.requested_by) then so := false; end if;
  return query select n, bg, so, ob, array_to_string(why, ', ');
end$$;

-- Can this person approve this request now (permission + not their own + not already approved)?
create or replace function public.pur_can_approve(req uuid, uid uuid default auth.uid())
returns boolean language plpgsql stable security definer set search_path = public as $$
declare r public.pur_requests; x record; have int; have_so boolean;
begin
  select * into r from public.pur_requests where id = req;
  if not found or uid is null or r.requested_by = uid then return false; end if;
  if r.status = 'submitted' then
    select * into x from public.pur_rules(req);
    if exists (select 1 from public.pur_approvals a where a.request_id = req and not a.superseded
                and a.decision = 'approve' and a.approver_id = uid) then return false; end if;
    if x.big and not public.pur_can('approve_big', uid) then return false; end if;
    if not x.big and not (public.pur_can('approve', uid) or public.pur_can('approve_big', uid)) then return false; end if;
    select count(*), coalesce(bool_or(a.signoff), false) into have, have_so
      from public.pur_approvals a where a.request_id = req and not a.superseded and a.decision = 'approve';
    -- The last approval still missing must come from Finance sign-off when it's required.
    if x.signoff and not have_so and have + 1 >= x.needed and not public.pur_can('finance_signoff', uid) then return false; end if;
    return true;
  end if;
  -- Overruns and emergency buys: anyone who could approve the amount.
  if r.overrun_pending or r.review_pending then
    return public.pur_can('approve_big', uid)
        or (public.pur_can('approve', uid) and coalesce(r.actual_total, r.est_total) <= (select small_max from public.pur_settings limit 1));
  end if;
  return false;
end$$;

-- Everyone who could act on a request's approval right now (for emails).
create or replace function public.pur_approvers(req uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id from public.profiles p where p.status = 'active' and public.pur_can_approve(req, p.id);
$$;

-- ============================================================
-- 6. Keeping the Finances expense row in step
-- ============================================================
-- The Finances guard lets this function (and only this function) write purchase rows.
create or replace function public.fin_expense_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('pur.sync', true), '') = 'on' then return new; end if;
  if tg_op = 'UPDATE' and old.purchase_id is not null and not public.fin_can('record') then
    raise exception 'This expense is managed by the Purchases app. Change it there.';
  end if;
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

create or replace function public.pur_sync_expense(req uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.pur_requests; o public.pur_orders; m public.pur_methods; p public.pur_payouts; v public.pur_vendors;
  share numeric; total numeric; refunds numeric; amt numeric; st text; on_date date; acct uuid; cat uuid;
  live boolean; desc_txt text; approver uuid;
begin
  select * into r from public.pur_requests where id = req;
  if not found then return; end if;
  perform set_config('pur.sync', 'on', true);
  perform set_config('pur.sys', 'on', true);

  if r.order_id is not null then
    select * into o from public.pur_orders where id = r.order_id;
    select * into m from public.pur_methods where id = o.method_id;
    -- This request's share of the order, split by line subtotal.
    select coalesce(sum(l.qty * l.unit_price), 0) into share from public.pur_lines l where l.request_id = r.id;
    select coalesce(sum(l.qty * l.unit_price), 0) into total
      from public.pur_lines l join public.pur_requests x on x.id = l.request_id where x.order_id = r.order_id and x.status not in ('cancelled','declined');
    share := case when total > 0 then public.pur_round(o.total * share / total)
                  else public.pur_round(o.total / greatest(1, (select count(*) from public.pur_requests x where x.order_id = r.order_id and x.status not in ('cancelled','declined')))) end;
    -- Last request in the order takes the rounding cents.
    if r.id = (select x.id from public.pur_requests x where x.order_id = r.order_id and x.status not in ('cancelled','declined') order by x.num desc limit 1) then
      share := o.total - coalesce((select sum(public.pur_round(o.total * coalesce((select sum(l.qty * l.unit_price) from public.pur_lines l where l.request_id = x.id), 0) / nullif(total, 0)))
                                     from public.pur_requests x where x.order_id = r.order_id and x.id <> r.id and x.status not in ('cancelled','declined')), 0);
    end if;
    update public.pur_requests set actual_total = share where id = r.id and actual_total is distinct from share;
    r.actual_total := share;
  end if;

  select coalesce(sum(rt.refund_amount), 0) into refunds
    from public.pur_returns rt join public.pur_lines l on l.id = rt.line_id
   where l.request_id = r.id and rt.refund_received_on is not null;

  live := r.status in ('approved','ordered','received','reimbursed') and coalesce(m.kind, '') <> 'in_kind';
  cat := coalesce(r.category_id, (select id from public.fin_categories where key = 'out_uncat'));

  if not live then
    if r.expense_id is not null then
      update public.fin_expenses set status = case when status = 'requested' and r.status in ('draft','submitted') then 'requested' else 'void' end
       where id = r.expense_id;
    end if;
    perform set_config('pur.sync', 'off', true);
    perform set_config('pur.sys', 'off', true);
    return;
  end if;

  select * into p from public.pur_payouts where request_id = r.id;
  select * into v from public.pur_vendors where id = r.vendor_id;
  if r.pays = 'team' then
    if r.status in ('ordered','received') and o.id is not null then
      st := 'paid'; amt := coalesce(r.actual_total, r.approved_total, r.est_total); on_date := o.placed_on; acct := m.account_id;
    else
      st := 'approved'; amt := coalesce(r.approved_total, r.est_total); on_date := coalesce(r.approved_at::date, current_date); acct := null;
    end if;
  else
    amt := coalesce(r.actual_total, r.approved_total, r.est_total);
    if p.id is not null then st := 'paid'; acct := p.account_id; on_date := coalesce(r.purchased_on, p.paid_on);
    else st := 'approved'; acct := null; on_date := coalesce(r.purchased_on, r.approved_at::date, current_date); end if;
  end if;
  amt := amt - refunds;
  desc_txt := format('P-%s %s', lpad(r.num::text, 4, '0'), r.title);
  select approver_id into approver from public.pur_approvals a
   where a.request_id = r.id and not a.superseded and a.decision in ('approve','auto') order by a.created_at desc limit 1;

  if amt <= 0 then
    if r.expense_id is not null then update public.fin_expenses set status = 'void' where id = r.expense_id; end if;
  elsif r.expense_id is null then
    insert into public.fin_expenses (spent_on, vendor, description, amount, category_id, fund_id, account_id, status, paid_by,
                                     reimburse_to, reimbursed_on, requested_by, approved_by, approved_at, created_by, purchase_id, notes)
    values (on_date, v.name, desc_txt, amt, cat, r.fund_id, acct, st, r.pays, case when r.pays = 'person' then r.requested_by end,
            p.paid_on, r.requested_by, approver, coalesce(r.approved_at, now()), auth.uid(), r.id, 'From the Purchases app')
    returning id into r.expense_id;
    update public.pur_requests set expense_id = r.expense_id where id = r.id;
  else
    update public.fin_expenses set spent_on = on_date, vendor = v.name, description = desc_txt, amount = amt, category_id = cat,
           fund_id = r.fund_id, account_id = acct, status = st, paid_by = r.pays,
           reimburse_to = case when r.pays = 'person' then r.requested_by end, reimbursed_on = p.paid_on,
           approved_by = coalesce(approver, approved_by), approved_at = coalesce(r.approved_at, approved_at), purchase_id = r.id
     where id = r.expense_id;
  end if;
  perform set_config('pur.sync', 'off', true);
  perform set_config('pur.sys', 'off', true);
end$$;

-- ============================================================
-- 7. Guards on direct edits
-- ============================================================
-- People edit their own drafts and waiting requests directly (title, lines, fund...).
-- Everything else (status, money, approvals) goes through the functions in section 8.
create or replace function public.pur_request_guard()
returns trigger language plpgsql as $$
declare s public.pur_settings;
begin
  new.updated_at := now();
  if coalesce(current_setting('pur.sys', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    if new.requested_by is distinct from auth.uid() then raise exception 'Requests are made in your own name.'; end if;
    if not public.pur_can('submit') then raise exception 'You can''t submit purchase requests right now. Ask a Lead.'; end if;
    new.status := 'draft';
    new.approved_total := null; new.approved_at := null; new.submitted_at := null; new.order_id := null; new.expense_id := null;
    new.overrun_pending := false; new.review_pending := false; new.received_at := null;
    if new.pays = 'team' then new.actual_total := null; end if;
    new.season := public.fin_season_for(current_date);
    new.est_total := 0;
    return new;
  end if;
  -- UPDATE
  if new.status is distinct from old.status or new.approved_total is distinct from old.approved_total
     or new.order_id is distinct from old.order_id or new.expense_id is distinct from old.expense_id
     or new.requested_by is distinct from old.requested_by or new.num is distinct from old.num
     or new.overrun_pending is distinct from old.overrun_pending or new.review_pending is distinct from old.review_pending
     or new.approved_at is distinct from old.approved_at or new.submitted_at is distinct from old.submitted_at
     or new.season is distinct from old.season or new.est_total is distinct from old.est_total then
    raise exception 'Use the buttons on the purchase to change its status.';
  end if;
  if old.requested_by = auth.uid() and old.status in ('draft','submitted') then
    if new.pays = 'team' and new.actual_total is distinct from old.actual_total then
      raise exception 'The actual cost comes from the order.';
    end if;
    return new;
  end if;
  -- After approval the buyer can still fill in the receipt total and date (out of pocket).
  if old.requested_by = auth.uid() and old.pays = 'person' and old.status = 'approved' then
    if (to_jsonb(new) - array['actual_total','purchased_on','updated_at']) is distinct from (to_jsonb(old) - array['actual_total','purchased_on','updated_at']) then
      raise exception 'After approval you can only change the receipt total and date.';
    end if;
    return new;
  end if;
  -- Approvers and order placers can fix the category, fund and sub-team while it's open.
  if (public.pur_can('order') or public.pur_can('approve') or public.pur_can('approve_big'))
     and old.status in ('submitted','approved','ordered') then
    if (to_jsonb(new) - array['category_id','fund_id','subteam','vendor_id','updated_at','closed_note']) is distinct from
       (to_jsonb(old) - array['category_id','fund_id','subteam','vendor_id','updated_at','closed_note']) then
      raise exception 'Only the requester changes the request itself.';
    end if;
    return new;
  end if;
  raise exception 'This request can''t be changed any more.';
end$$;
drop trigger if exists pur_request_guard on public.pur_requests;
create trigger pur_request_guard before insert or update on public.pur_requests
  for each row execute function public.pur_request_guard();

-- After a direct edit: totals, overrun check, approvals cleared on a changed waiting request, Finances row.
create or replace function public.pur_request_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare s public.pur_settings; base numeric; diff numeric;
begin
  if coalesce(current_setting('pur.sys', true), '') = 'on' then return null; end if;
  if tg_op = 'UPDATE' then
    if old.est_shipping is distinct from new.est_shipping or old.est_tax is distinct from new.est_tax then
      perform public.pur_recalc(new.id);
    end if;
    if new.status = 'submitted' and (old.fund_id is distinct from new.fund_id or old.category_id is distinct from new.category_id
        or old.est_shipping is distinct from new.est_shipping or old.est_tax is distinct from new.est_tax)
       and old.requested_by = auth.uid() then
      update public.pur_approvals set superseded = true where request_id = new.id and not superseded;
    end if;
    if new.pays = 'person' and new.status = 'approved' and new.actual_total is distinct from old.actual_total and new.actual_total is not null then
      select * into s from public.pur_settings limit 1;
      base := coalesce(new.approved_total, new.est_total);
      diff := new.actual_total - base;
      perform set_config('pur.sys', 'on', true);
      update public.pur_requests set overrun_pending = (diff > base * s.overrun_pct / 100 and diff > s.overrun_abs) where id = new.id;
      perform set_config('pur.sys', 'off', true);
    end if;
    if new.status in ('approved','ordered','received','reimbursed') then perform public.pur_sync_expense(new.id); end if;
  end if;
  return null;
end$$;
drop trigger if exists pur_request_after on public.pur_requests;
create trigger pur_request_after after update on public.pur_requests
  for each row execute function public.pur_request_after();

-- Lines: the requester edits them while the request is a draft or waiting.
create or replace function public.pur_line_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare r public.pur_requests; rid uuid := coalesce(new.request_id, old.request_id);
begin
  if coalesce(current_setting('pur.sys', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  select * into r from public.pur_requests where id = rid;
  if r.requested_by is distinct from auth.uid() or r.status not in ('draft','submitted') then
    raise exception 'Lines can only be changed by the requester before approval.';
  end if;
  if tg_op = 'UPDATE' and (new.qty_received, new.condition, new.received_by, new.received_at)
     is distinct from (old.qty_received, old.condition, old.received_by, old.received_at) then
    raise exception 'Use Receive to check items in.';
  end if;
  if tg_op = 'INSERT' then new.qty_received := 0; new.condition := null; new.received_by := null; new.received_at := null; end if;
  return case when tg_op = 'DELETE' then old else new end;
end$$;
drop trigger if exists pur_line_guard on public.pur_lines;
create trigger pur_line_guard before insert or update or delete on public.pur_lines
  for each row execute function public.pur_line_guard();

create or replace function public.pur_line_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare rid uuid := coalesce(new.request_id, old.request_id);
begin
  if coalesce(current_setting('pur.sys', true), '') = 'on' then return null; end if;
  perform public.pur_recalc(rid);
  if (select status from public.pur_requests where id = rid) = 'submitted' then
    update public.pur_approvals set superseded = true where request_id = rid and not superseded;
  end if;
  return null;
end$$;
drop trigger if exists pur_line_after on public.pur_lines;
create trigger pur_line_after after insert or update or delete on public.pur_lines
  for each row execute function public.pur_line_after();

-- Orders: editing an order's money re-syncs every request on it.
create or replace function public.pur_order_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare x uuid;
begin
  if coalesce(current_setting('pur.sys', true), '') = 'on' then return null; end if;
  for x in select id from public.pur_requests where order_id = new.id loop
    perform public.pur_sync_expense(x);
    perform public.pur_check_overrun(x);
  end loop;
  return null;
end$$;

create or replace function public.pur_check_overrun(req uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.pur_requests; s public.pur_settings; base numeric; diff numeric; flag boolean;
begin
  select * into r from public.pur_requests where id = req;
  select * into s from public.pur_settings limit 1;
  if r.actual_total is null then return; end if;
  base := coalesce(r.approved_total, r.est_total);
  diff := r.actual_total - base;
  flag := diff > base * s.overrun_pct / 100 and diff > s.overrun_abs;
  if flag is distinct from r.overrun_pending then
    perform set_config('pur.sys', 'on', true);
    update public.pur_requests set overrun_pending = flag where id = req;
    perform set_config('pur.sys', 'off', true);
    if flag then perform public.pur_log(req, 'overrun', format('Actual $%s vs approved $%s', r.actual_total, base)); end if;
  end if;
end$$;

drop trigger if exists pur_order_after on public.pur_orders;
create trigger pur_order_after after update on public.pur_orders
  for each row execute function public.pur_order_after();

create or replace function public.pur_touch()
returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end$$;
drop trigger if exists pur_orders_touch on public.pur_orders;
create trigger pur_orders_touch before update on public.pur_orders for each row execute function public.pur_touch();

-- Refunds change the expense.
create or replace function public.pur_return_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.pur_sync_expense((select request_id from public.pur_lines where id = coalesce(new.line_id, old.line_id)));
  return null;
end$$;
drop trigger if exists pur_return_after on public.pur_returns;
create trigger pur_return_after after insert or update or delete on public.pur_returns
  for each row execute function public.pur_return_after();

-- ============================================================
-- 8. Actions (each checks its own permission)
-- ============================================================
create or replace function public.pur_submit(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare r public.pur_requests; s public.pur_settings; msg text; nlines int; auto boolean;
begin
  select * into r from public.pur_requests where id = p_id for update;
  if not found then raise exception 'Not found.'; end if;
  if r.requested_by is distinct from auth.uid() then raise exception 'Only the requester can submit it.'; end if;
  if r.status <> 'draft' then raise exception 'It''s already been submitted.'; end if;
  if not public.pur_can('submit') then raise exception 'You can''t submit purchase requests right now. Ask a Lead.'; end if;
  select count(*) into nlines from public.pur_lines where request_id = p_id;
  if nlines = 0 then raise exception 'Add at least one item.'; end if;
  if r.vendor_id is null then raise exception 'Pick a vendor.'; end if;
  if r.category_id is null then raise exception 'Pick a category.'; end if;
  if coalesce(trim(r.reason), '') = '' then raise exception 'Say why we need it.'; end if;
  if r.priority is null and r.needed_by is null then raise exception 'Set a priority or a needed-by date.'; end if;
  msg := public.pur_fund_ok(r.fund_id, r.category_id, coalesce(r.needed_by, current_date));
  if msg is not null then raise exception '%', msg; end if;
  perform public.pur_recalc(p_id);
  select * into r from public.pur_requests where id = p_id;
  select * into s from public.pur_settings limit 1;
  auto := r.emergency and r.est_total <= s.emergency_limit;
  if r.emergency and not auto then
    raise exception 'Emergency buys go up to $% without approval. This one needs a normal approval: untick Emergency.', s.emergency_limit;
  end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_approvals set superseded = true where request_id = p_id and not superseded;
  if auto then
    update public.pur_requests set status = 'approved', submitted_at = now(), approved_at = now(), approved_total = est_total,
           review_pending = true, season = public.fin_season_for(current_date) where id = p_id;
    insert into public.pur_approvals (request_id, approver_id, decision, note, amount)
    values (p_id, null, 'auto', 'Emergency buy under the limit', r.est_total);
    perform public.pur_log(p_id, 'emergency', 'Approved automatically as an emergency buy');
  else
    update public.pur_requests set status = 'submitted', submitted_at = now(), season = public.fin_season_for(current_date) where id = p_id;
    perform public.pur_log(p_id, 'submitted', null);
  end if;
  perform set_config('pur.sys', 'off', true);
  if auto then perform public.pur_sync_expense(p_id); return 'approved'; end if;
  return 'submitted';
end$$;

-- decision: approve | decline | send_back | overrun_ok | reviewed
create or replace function public.pur_decide(p_id uuid, p_decision text, p_note text default null,
                                             p_category uuid default null, p_fund uuid default null, p_clear_fund boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare r public.pur_requests; x record; have int; have_so boolean; me uuid := auth.uid(); msg text; done boolean;
begin
  select * into r from public.pur_requests where id = p_id for update;
  if not found then raise exception 'Not found.'; end if;
  if p_decision not in ('approve','decline','send_back','overrun_ok','reviewed') then raise exception 'Unknown decision.'; end if;
  if r.requested_by = me then raise exception 'Someone else has to approve your own request.'; end if;
  if p_decision in ('decline','send_back') and coalesce(trim(p_note), '') = '' then raise exception 'Add a note so they know why.'; end if;

  perform set_config('pur.sys', 'on', true);

  if p_decision in ('overrun_ok','reviewed') or (r.status = 'approved' and (r.overrun_pending or r.review_pending) and p_decision = 'approve') then
    if not public.pur_can_approve(p_id, me) then raise exception 'You can''t approve this one.'; end if;
    if r.overrun_pending and p_decision <> 'reviewed' then
      update public.pur_requests set overrun_pending = false, approved_total = coalesce(actual_total, approved_total) where id = p_id;
      insert into public.pur_approvals (request_id, approver_id, decision, note, amount, signoff, big)
      values (p_id, me, 'overrun_ok', p_note, r.actual_total, public.pur_can('finance_signoff'), public.pur_can('approve_big'));
      perform public.pur_log(p_id, 'overrun approved', p_note);
    end if;
    if r.review_pending then
      update public.pur_requests set review_pending = false where id = p_id;
      insert into public.pur_approvals (request_id, approver_id, decision, note, amount)
      values (p_id, me, 'reviewed', p_note, r.est_total);
      perform public.pur_log(p_id, 'emergency reviewed', p_note);
    end if;
    perform set_config('pur.sys', 'off', true);
    perform public.pur_sync_expense(p_id);
    return (select status from public.pur_requests where id = p_id);
  end if;

  -- Declining an emergency buy after the fact: it was already bought, so this only stops the payback.
  if p_decision = 'decline' and r.status = 'approved' and r.review_pending then
    if not public.pur_can_approve(p_id, me) then raise exception 'You can''t decide this one.'; end if;
    update public.pur_requests set status = 'declined', review_pending = false, closed_note = p_note where id = p_id;
    insert into public.pur_approvals (request_id, approver_id, decision, note, amount) values (p_id, me, 'decline', p_note, r.est_total);
    perform public.pur_log(p_id, 'declined', p_note);
    perform set_config('pur.sys', 'off', true);
    perform public.pur_sync_expense(p_id);
    return 'declined';
  end if;

  if r.status <> 'submitted' then raise exception 'It isn''t waiting for approval.'; end if;
  if not (public.pur_can('approve', me) or public.pur_can('approve_big', me)) then raise exception 'You can''t approve purchases.'; end if;

  -- The approver can fix the category or fund on the way through.
  if p_category is not null or p_fund is not null or p_clear_fund then
    update public.pur_requests set category_id = coalesce(p_category, category_id),
           fund_id = case when p_clear_fund then null else coalesce(p_fund, fund_id) end where id = p_id;
    select * into r from public.pur_requests where id = p_id;
  end if;

  if p_decision = 'decline' then
    update public.pur_requests set status = 'declined', closed_note = p_note where id = p_id;
    insert into public.pur_approvals (request_id, approver_id, decision, note, amount) values (p_id, me, 'decline', p_note, r.est_total);
    perform public.pur_log(p_id, 'declined', p_note);
    perform set_config('pur.sys', 'off', true);
    perform public.pur_sync_expense(p_id);
    return 'declined';
  elsif p_decision = 'send_back' then
    update public.pur_requests set status = 'draft' where id = p_id;
    update public.pur_approvals set superseded = true where request_id = p_id and not superseded;
    insert into public.pur_approvals (request_id, approver_id, decision, note, amount, superseded) values (p_id, me, 'send_back', p_note, r.est_total, true);
    perform public.pur_log(p_id, 'sent back', p_note);
    perform set_config('pur.sys', 'off', true);
    return 'draft';
  end if;

  if not public.pur_can_approve(p_id, me) then
    select * into x from public.pur_rules(p_id);
    raise exception 'This one needs %.', case when x.signoff then 'a Finance sign-off' when x.big then 'someone who can approve large purchases' else 'a different approver' end;
  end if;
  msg := public.pur_fund_ok(r.fund_id, r.category_id, coalesce(r.needed_by, current_date));
  if msg is not null then raise exception '%', msg; end if;

  insert into public.pur_approvals (request_id, approver_id, decision, note, amount, signoff, big)
  values (p_id, me, 'approve', p_note, r.est_total, public.pur_can('finance_signoff', me), public.pur_can('approve_big', me));
  select * into x from public.pur_rules(p_id);
  select count(*), coalesce(bool_or(a.signoff), false) into have, have_so
    from public.pur_approvals a where a.request_id = p_id and not a.superseded and a.decision = 'approve';
  done := have >= x.needed and (not x.signoff or have_so);
  if done then
    update public.pur_requests set status = 'approved', approved_at = now(), approved_total = est_total where id = p_id;
    perform public.pur_log(p_id, 'approved', p_note);
  else
    perform public.pur_log(p_id, 'approval 1 of ' || x.needed, p_note);
  end if;
  perform set_config('pur.sys', 'off', true);
  if done then perform public.pur_sync_expense(p_id); return 'approved'; end if;
  return 'submitted';
end$$;

create or replace function public.pur_cancel(p_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.pur_requests;
begin
  select * into r from public.pur_requests where id = p_id for update;
  if not found then raise exception 'Not found.'; end if;
  if r.status in ('received','reimbursed','declined','cancelled') then raise exception 'It''s already closed.'; end if;
  if r.requested_by = auth.uid() then
    if r.status not in ('draft','submitted','approved') then raise exception 'It''s been ordered. Ask whoever placed the order.'; end if;
  elsif not (public.pur_can('approve_big') or public.pur_can('order') or (public.pur_can('approve') and r.status = 'submitted')) then
    raise exception 'You can''t cancel this one.';
  end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests set status = 'cancelled', closed_note = p_note, overrun_pending = false, review_pending = false where id = p_id;
  perform public.pur_log(p_id, 'cancelled', p_note);
  perform set_config('pur.sys', 'off', true);
  perform public.pur_sync_expense(p_id);
  -- Its old order may need its split redone.
  if r.order_id is not null then
    perform public.pur_sync_expense(x.id) from public.pur_requests x where x.order_id = r.order_id and x.id <> p_id;
  end if;
end$$;

-- Delete a draft that was never submitted.
create or replace function public.pur_delete_draft(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.pur_requests;
begin
  select * into r from public.pur_requests where id = p_id;
  if not found then return; end if;
  if r.requested_by is distinct from auth.uid() or r.status <> 'draft' or r.submitted_at is not null then
    raise exception 'Only a draft that was never submitted can be deleted. Cancel it instead.';
  end if;
  perform set_config('pur.sys', 'on', true);
  delete from public.pur_requests where id = p_id;
  perform set_config('pur.sys', 'off', true);
end$$;

-- Place one order for one or more approved requests from the same vendor.
create or replace function public.pur_record_order(
  p_requests uuid[], p_method uuid, p_placed_on date, p_order_no text, p_po_no text,
  p_subtotal numeric, p_shipping numeric, p_tax numeric, p_discount numeric,
  p_tracking text default null, p_expected date default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare m public.pur_methods; oid uuid; vend uuid; n int; x uuid;
begin
  if not public.pur_can('order') then raise exception 'You can''t place orders.'; end if;
  select * into m from public.pur_methods where id = p_method and archived_at is null;
  if not found then raise exception 'Pick how it was paid.'; end if;
  if coalesce(array_length(m.holder_ids, 1), 0) > 0 and not (auth.uid() = any (m.holder_ids)) and not public.pur_can('settings') then
    raise exception '% is held by someone else. Ask them to record the order.', m.name;
  end if;
  select count(*), min(vendor_id::text)::uuid into n, vend from public.pur_requests
   where id = any (p_requests) and status = 'approved' and pays = 'team';
  if n = 0 or n <> coalesce(array_length(p_requests, 1), 0) then raise exception 'Only approved requests the team is buying can go on an order.'; end if;
  if (select count(distinct vendor_id) from public.pur_requests where id = any (p_requests)) > 1 then
    raise exception 'One order is one vendor. Record the others separately.';
  end if;
  insert into public.pur_orders (vendor_id, method_id, placed_on, order_no, po_no, subtotal, shipping, tax, discount, tracking_url, expected_on, notes, placed_by)
  values (vend, p_method, coalesce(p_placed_on, current_date), nullif(trim(p_order_no), ''), nullif(trim(p_po_no), ''),
          coalesce(p_subtotal, 0), coalesce(p_shipping, 0), coalesce(p_tax, 0), coalesce(p_discount, 0),
          nullif(trim(p_tracking), ''), p_expected, nullif(trim(p_notes), ''), auth.uid())
  returning id into oid;
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests set status = 'ordered', order_id = oid where id = any (p_requests);
  perform set_config('pur.sys', 'off', true);
  foreach x in array p_requests loop
    perform public.pur_log(x, 'ordered', coalesce('Order ' || nullif(trim(p_order_no), ''), 'Ordered') || ' via ' || m.name);
  end loop;
  foreach x in array p_requests loop
    perform public.pur_sync_expense(x);
    perform public.pur_check_overrun(x);
  end loop;
  return oid;
end$$;

-- Check items in. qty = how many arrived so far (total, not added).
create or replace function public.pur_receive(p_line uuid, p_qty numeric, p_condition text default 'good', p_note text default null)
returns text language plpgsql security definer set search_path = public as $$
declare l public.pur_lines; r public.pur_requests; open_lines int;
begin
  if not public.pur_can('receive') then raise exception 'You can''t check items in.'; end if;
  select * into l from public.pur_lines where id = p_line;
  if not found then raise exception 'Not found.'; end if;
  select * into r from public.pur_requests where id = l.request_id for update;
  if r.status not in ('ordered','received') then raise exception 'It hasn''t been ordered yet.'; end if;
  if p_condition not in ('good','damaged','wrong') then raise exception 'Unknown condition.'; end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_lines set qty_received = greatest(0, least(coalesce(p_qty, qty), qty * 10)), condition = p_condition,
         received_by = auth.uid(), received_at = now(), receive_note = nullif(trim(p_note), '') where id = p_line;
  select count(*) into open_lines from public.pur_lines where request_id = r.id and (qty_received < qty);
  update public.pur_requests set status = case when open_lines = 0 then 'received' else 'ordered' end,
         received_at = case when open_lines = 0 then now() end where id = r.id;
  perform public.pur_log(r.id, case when p_condition = 'good' then 'received' else 'received (' || p_condition || ')' end,
                         format('%s × %s', coalesce(p_qty, l.qty), l.name));
  perform set_config('pur.sys', 'off', true);
  return case when open_lines = 0 then 'received' else 'ordered' end;
end$$;

create or replace function public.pur_receive_all(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare l record;
begin
  for l in select id, qty from public.pur_lines where request_id = p_id and qty_received < qty loop
    perform public.pur_receive(l.id, l.qty, 'good', null);
  end loop;
  return (select status from public.pur_requests where id = p_id);
end$$;

create or replace function public.pur_payout(p_id uuid, p_amount numeric, p_paid_on date, p_method text, p_reference text, p_account uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.pur_requests;
begin
  if not public.pur_can('pay_out') then raise exception 'You can''t pay people back.'; end if;
  select * into r from public.pur_requests where id = p_id for update;
  if not found or r.pays <> 'person' then raise exception 'That isn''t a reimbursement.'; end if;
  if r.status <> 'approved' then raise exception 'It has to be approved first.'; end if;
  if r.overrun_pending then raise exception 'The receipt is over what was approved. Approve the difference first.'; end if;
  if r.requested_by = auth.uid() then raise exception 'Someone else has to pay you back.'; end if;
  if not exists (select 1 from public.pur_files f where f.request_id = p_id and f.kind = 'receipt') then
    raise exception 'Attach the receipt first.';
  end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Enter the amount paid.'; end if;
  insert into public.pur_payouts (request_id, payee_id, amount, paid_on, method, reference, account_id, paid_by)
  values (p_id, r.requested_by, p_amount, coalesce(p_paid_on, current_date), p_method, nullif(trim(p_reference), ''), p_account, auth.uid());
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests set status = 'reimbursed', actual_total = coalesce(actual_total, p_amount) where id = p_id;
  perform public.pur_log(p_id, 'paid back', format('$%s by %s', p_amount, p_method));
  perform set_config('pur.sys', 'off', true);
  perform public.pur_sync_expense(p_id);
end$$;

-- Fix a payout recorded by mistake.
create or replace function public.pur_undo_payout(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.pur_can('pay_out') then raise exception 'You can''t change payouts.'; end if;
  delete from public.pur_payouts where request_id = p_id;
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests set status = 'approved' where id = p_id and status = 'reimbursed';
  perform public.pur_log(p_id, 'payout undone', null);
  perform set_config('pur.sys', 'off', true);
  perform public.pur_sync_expense(p_id);
end$$;

-- Merge a duplicate vendor into another one.
create or replace function public.pur_merge_vendor(p_from uuid, p_into uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.pur_can('manage_vendors') then raise exception 'You can''t edit vendors.'; end if;
  if p_from = p_into or not exists (select 1 from public.pur_vendors where id = p_into) then raise exception 'Pick the vendor to keep.'; end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests set vendor_id = p_into where vendor_id = p_from;
  update public.pur_orders set vendor_id = p_into where vendor_id = p_from;
  delete from public.pur_vendors where id = p_from;
  perform set_config('pur.sys', 'off', true);
end$$;

-- Active people who have a permission (for alerts).
create or replace function public.pur_people_with(want text)
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id from public.profiles p where p.status = 'active' and public.pur_can(want, p.id);
$$;

-- Requests I can act on as an approver right now.
create or replace function public.pur_my_approvals()
returns setof uuid language sql stable security definer set search_path = public as $$
  select r.id from public.pur_requests r
  where (r.status = 'submitted' or r.overrun_pending or r.review_pending) and public.pur_can_approve(r.id);
$$;

-- Requests waiting on me, for the badge and the home page.
create or replace function public.pur_waiting_counts()
returns table (approvals int, to_order int, to_receive int, to_pay int)
language sql stable security definer set search_path = public as $$
  select
    (select count(*)::int from public.pur_requests r where (r.status = 'submitted' or r.overrun_pending or r.review_pending)
       and public.pur_can_approve(r.id)),
    (select count(*)::int from public.pur_requests r where r.status = 'approved' and r.pays = 'team' and public.pur_can('order')),
    (select count(*)::int from public.pur_requests r where r.status = 'ordered' and public.pur_can('receive')),
    (select count(*)::int from public.pur_requests r where r.status = 'approved' and r.pays = 'person' and public.pur_can('pay_out'));
$$;

-- ============================================================
-- 9. Row Level Security
-- ============================================================
alter table public.pur_perms enable row level security;
alter table public.pur_role_defaults enable row level security;
alter table public.pur_perm_overrides enable row level security;
alter table public.pur_settings enable row level security;
alter table public.pur_vendors enable row level security;
alter table public.pur_methods enable row level security;
alter table public.pur_orders enable row level security;
alter table public.pur_requests enable row level security;
alter table public.pur_lines enable row level security;
alter table public.pur_approvals enable row level security;
alter table public.pur_returns enable row level security;
alter table public.pur_payouts enable row level security;
alter table public.pur_payout_prefs enable row level security;
alter table public.pur_files enable row level security;
alter table public.pur_activity enable row level security;

create or replace function public.pur_can_see(req uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select req is not null and exists (
    select 1 from public.pur_requests r where r.id = req and (
      r.requested_by = auth.uid() or public.pur_can('view_all') or public.pur_can('approve') or public.pur_can('approve_big')
      or public.pur_can('order') or public.pur_can('pay_out') or public.pur_can('receive')));
$$;

create or replace function public.pur_can_attach(req uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select req is not null and exists (
    select 1 from public.pur_requests r where r.id = req and r.status not in ('declined','cancelled') and (
      r.requested_by = auth.uid() or public.pur_can('order') or public.pur_can('pay_out') or public.pur_can('receive')
      or public.pur_can('approve') or public.pur_can('approve_big')));
$$;

drop policy if exists "read perms" on public.pur_perms;
create policy "read perms" on public.pur_perms for select using (public.is_active_member());
drop policy if exists "read role defaults" on public.pur_role_defaults;
create policy "read role defaults" on public.pur_role_defaults for select using (public.is_active_member());
drop policy if exists "edit role defaults" on public.pur_role_defaults;
create policy "edit role defaults" on public.pur_role_defaults for all
  using (public.pur_can('manage_permissions')) with check (public.pur_can('manage_permissions'));
drop policy if exists "read overrides" on public.pur_perm_overrides;
create policy "read overrides" on public.pur_perm_overrides for select
  using (user_id = auth.uid() or public.pur_can('manage_permissions'));
drop policy if exists "edit overrides" on public.pur_perm_overrides;
create policy "edit overrides" on public.pur_perm_overrides for all
  using (public.pur_can('manage_permissions')) with check (public.pur_can('manage_permissions'));

drop policy if exists "read settings" on public.pur_settings;
create policy "read settings" on public.pur_settings for select using (public.is_active_member());
drop policy if exists "edit settings" on public.pur_settings;
create policy "edit settings" on public.pur_settings for update
  using (public.pur_can('settings')) with check (public.pur_can('settings'));

drop policy if exists "read vendors" on public.pur_vendors;
create policy "read vendors" on public.pur_vendors for select using (public.is_active_member());
drop policy if exists "add vendors" on public.pur_vendors;
create policy "add vendors" on public.pur_vendors for insert with check (public.pur_can('manage_vendors') or public.pur_can('submit'));
drop policy if exists "edit vendors" on public.pur_vendors;
create policy "edit vendors" on public.pur_vendors for update
  using (public.pur_can('manage_vendors')) with check (public.pur_can('manage_vendors'));
drop policy if exists "remove vendors" on public.pur_vendors;
create policy "remove vendors" on public.pur_vendors for delete using (public.pur_can('manage_vendors'));

drop policy if exists "read methods" on public.pur_methods;
create policy "read methods" on public.pur_methods for select using (public.is_active_member());
drop policy if exists "edit methods" on public.pur_methods;
create policy "edit methods" on public.pur_methods for all
  using (public.pur_can('settings')) with check (public.pur_can('settings'));

drop policy if exists "read requests" on public.pur_requests;
create policy "read requests" on public.pur_requests for select using (public.pur_can_see(id));
drop policy if exists "add requests" on public.pur_requests;
create policy "add requests" on public.pur_requests for insert with check (requested_by = auth.uid() and public.pur_can('submit'));
drop policy if exists "change requests" on public.pur_requests;
create policy "change requests" on public.pur_requests for update
  using (requested_by = auth.uid() or public.pur_can('order') or public.pur_can('approve') or public.pur_can('approve_big'))
  with check (true);

drop policy if exists "read lines" on public.pur_lines;
create policy "read lines" on public.pur_lines for select using (public.pur_can_see(request_id));
drop policy if exists "edit lines" on public.pur_lines;
create policy "edit lines" on public.pur_lines for all
  using (exists (select 1 from public.pur_requests r where r.id = request_id and r.requested_by = auth.uid()))
  with check (exists (select 1 from public.pur_requests r where r.id = request_id and r.requested_by = auth.uid()));

drop policy if exists "read approvals" on public.pur_approvals;
create policy "read approvals" on public.pur_approvals for select using (public.pur_can_see(request_id));

drop policy if exists "read orders" on public.pur_orders;
create policy "read orders" on public.pur_orders for select using (
  public.pur_can('view_all') or public.pur_can('order') or public.pur_can('receive')
  or exists (select 1 from public.pur_requests r where r.order_id = pur_orders.id and r.requested_by = auth.uid()));
drop policy if exists "edit orders" on public.pur_orders;
create policy "edit orders" on public.pur_orders for update using (public.pur_can('order')) with check (public.pur_can('order'));

drop policy if exists "read returns" on public.pur_returns;
create policy "read returns" on public.pur_returns for select using (
  exists (select 1 from public.pur_lines l where l.id = line_id and public.pur_can_see(l.request_id)));
drop policy if exists "edit returns" on public.pur_returns;
create policy "edit returns" on public.pur_returns for all
  using (public.pur_can('order') or public.pur_can('receive')) with check (public.pur_can('order') or public.pur_can('receive'));

drop policy if exists "read payouts" on public.pur_payouts;
create policy "read payouts" on public.pur_payouts for select using (payee_id = auth.uid() or public.pur_can('pay_out') or public.pur_can('view_all'));

drop policy if exists "own payout prefs" on public.pur_payout_prefs;
create policy "own payout prefs" on public.pur_payout_prefs for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "payer reads prefs" on public.pur_payout_prefs;
create policy "payer reads prefs" on public.pur_payout_prefs for select using (public.pur_can('pay_out'));

drop policy if exists "read files" on public.pur_files;
create policy "read files" on public.pur_files for select using (
  public.pur_can_see(request_id) or (order_id is not null and (public.pur_can('order') or public.pur_can('view_all'))));
drop policy if exists "add files" on public.pur_files;
create policy "add files" on public.pur_files for insert with check (
  uploaded_by = auth.uid() and bucket = 'purchases'
  and (public.pur_can_attach(request_id) or (order_id is not null and public.pur_can('order'))));
drop policy if exists "remove files" on public.pur_files;
create policy "remove files" on public.pur_files for delete using (
  uploaded_by = auth.uid() or public.pur_can('order') or public.pur_can('pay_out'));

drop policy if exists "read activity" on public.pur_activity;
create policy "read activity" on public.pur_activity for select using (public.pur_can_see(request_id));

grant select, insert, update, delete on
  public.pur_perms, public.pur_role_defaults, public.pur_perm_overrides, public.pur_settings, public.pur_vendors,
  public.pur_methods, public.pur_orders, public.pur_requests, public.pur_lines, public.pur_approvals, public.pur_returns,
  public.pur_payouts, public.pur_payout_prefs, public.pur_files, public.pur_activity
to authenticated;

-- ============================================================
-- 10. Files (private bucket 'purchases')
--   requests/{request_id}/{uuid}-{filename}   quotes, receipts, photos
--   orders/{order_id}/{uuid}-{filename}       invoices
--   vendors/{vendor_id}/{uuid}-{filename}     tax-exempt certificates
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('purchases', 'purchases', false, 26214400, array[
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'text/plain'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "purchases read" on storage.objects;
create policy "purchases read" on storage.objects for select to authenticated using (
  bucket_id = 'purchases' and (
    public.pur_can_see(public.funding_path_id(name, 'requests'))
    or (public.funding_path_id(name, 'orders') is not null and (public.pur_can('order') or public.pur_can('view_all')))
    or (public.funding_path_id(name, 'vendors') is not null and (public.pur_can('order') or public.pur_can('manage_vendors')))
  )
);
drop policy if exists "purchases upload" on storage.objects;
create policy "purchases upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'purchases' and (
    public.pur_can_attach(public.funding_path_id(name, 'requests'))
    or (public.funding_path_id(name, 'orders') is not null and public.pur_can('order'))
    or (public.funding_path_id(name, 'vendors') is not null and public.pur_can('manage_vendors'))
  )
);
drop policy if exists "purchases delete" on storage.objects;
create policy "purchases delete" on storage.objects for delete to authenticated using (
  bucket_id = 'purchases' and (
    public.pur_can_attach(public.funding_path_id(name, 'requests'))
    or (public.funding_path_id(name, 'orders') is not null and public.pur_can('order'))
    or (public.funding_path_id(name, 'vendors') is not null and public.pur_can('manage_vendors'))
  )
);

-- ============================================================
-- 11. Move waiting Finances requests into Purchases
-- ============================================================
-- Each fin_expenses row still 'requested' becomes a submitted purchase with one line.
-- The expense row stays, linked to the purchase, and becomes its Finances row on approval.
do $$
declare e record; vid uuid; rid uuid;
begin
  perform set_config('pur.sys', 'on', true);
  perform set_config('pur.sync', 'on', true);
  for e in select * from public.fin_expenses x where x.status = 'requested' and x.purchase_id is null loop
    vid := null;
    if coalesce(trim(e.vendor), '') <> '' then
      select id into vid from public.pur_vendors where lower(name) = lower(trim(e.vendor));
      if vid is null then
        insert into public.pur_vendors (name) values (trim(e.vendor)) returning id into vid;
      end if;
    end if;
    insert into public.pur_requests (title, vendor_id, category_id, fund_id, priority, reason, pays, est_total, actual_total,
                                     purchased_on, status, season, requested_by, submitted_at, expense_id, created_at)
    values (left(e.description, 160), vid, e.category_id, e.fund_id, 'normal', coalesce(nullif(trim(e.notes), ''), e.description),
            e.paid_by, e.amount, case when e.paid_by = 'person' then e.amount end, case when e.paid_by = 'person' then e.spent_on end,
            'submitted', e.season, e.requested_by, e.created_at, e.id, e.created_at)
    returning id into rid;
    insert into public.pur_lines (request_id, name, qty, unit_price) values (rid, left(e.description, 200), 1, e.amount);
    if e.receipt_path is not null then
      insert into public.pur_files (request_id, bucket, path, name, kind, uploaded_by)
      values (rid, 'finance', e.receipt_path, 'Receipt', 'receipt', e.requested_by);
    end if;
    update public.fin_expenses set purchase_id = rid where id = e.id;
    insert into public.pur_activity (request_id, action, detail) values (rid, 'moved', 'Moved from Finances requests');
  end loop;
  perform set_config('pur.sys', 'off', true);
  perform set_config('pur.sync', 'off', true);
end $$;
