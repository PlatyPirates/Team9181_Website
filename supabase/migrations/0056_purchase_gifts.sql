-- Purchases: "it's my gift to the team", gift totals, and listing big givers as sponsors.
-- Run in the Supabase SQL editor AFTER 0055_purchase_request_insert.sql. Safe to run again.
--
--   draft -> approved -> gifted      (someone paid and doesn't want the money back; no approval needed)
--
-- A gift counts once a second person with Pay out has confirmed the receipt (pur_record_gift).
-- It never becomes an expense. Finances shows it under donated goods (in-kind).
-- When someone's confirmed gifts reach pur_settings.gift_sponsor_at (all seasons together),
-- they can ask to be listed as a sponsor; a Lead publishes the name (gift_sponsors).

do $$
begin
  if to_regprocedure('public.pur_payout(uuid,numeric,date,text,text,uuid)') is null
     or to_regprocedure('public.funding_can(text,uuid)') is null
     or to_regprocedure('public.fin_sub_from_purchase()') is null then
    raise exception 'Run the earlier migrations first (0011, 0014 and 0039).';
  end if;
end $$;

-- ------------------------------------------------------------ 1. Columns
alter table public.pur_requests
  add column if not exists gift boolean not null default false,
  add column if not exists gifted_at timestamptz,
  add column if not exists gifted_by uuid references public.profiles(id) on delete set null;

alter table public.pur_requests drop constraint if exists pur_requests_status_check;
alter table public.pur_requests add constraint pur_requests_status_check
  check (status in ('draft','submitted','approved','ordered','received','reimbursed','gifted','declined','cancelled'));
alter table public.pur_requests drop constraint if exists pur_requests_gift_chk;
alter table public.pur_requests add constraint pur_requests_gift_chk check (not gift or pays = 'person');
create index if not exists pur_requests_gifts on public.pur_requests(requested_by) where status = 'gifted';

alter table public.pur_settings
  add column if not exists gift_sponsor_at numeric(12,2) not null default 1000 check (gift_sponsor_at > 0);

-- One row per person who answered the "list me as a sponsor?" question.
create table if not exists public.gift_sponsors (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  status text not null check (status in ('asked','published','no','removed')),
  display_name text check (display_name is null or length(display_name) between 2 and 80),
  asked_at timestamptz,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  updated_at timestamptz not null default now(),
  check (status not in ('asked','published') or display_name is not null)
);
alter table public.gift_sponsors enable row level security;
drop policy if exists "read gift sponsors" on public.gift_sponsors;
create policy "read gift sponsors" on public.gift_sponsors for select using (
  user_id = auth.uid() or public.funding_can('approve') or public.fin_can('view_detail'));
-- Written only by the functions below.
revoke all on public.gift_sponsors from anon, authenticated;
grant select on public.gift_sponsors to authenticated;

-- ------------------------------------------------------------ 2. Existing functions, updated
-- Submitting (0014), plus: a gift is approved right away, whatever the amount.
create or replace function public.pur_submit(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare r public.pur_requests; s public.pur_settings; msg text; nlines int; auto boolean; free boolean;
begin
  select * into r from public.pur_requests where id = p_id for update;
  if not found then raise exception 'Not found.'; end if;
  if r.requested_by is distinct from auth.uid() then raise exception 'Only the requester can submit it.'; end if;
  if r.status <> 'draft' and not (r.status = 'submitted' and r.gift) then raise exception 'It''s already been submitted.'; end if;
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
  -- A gift is the giver's own money, so any amount goes straight through. One that would add or
  -- renew a team subscription still gets an approval, because it changes the list in Finances.
  free := r.gift and r.recurring = 'none';
  auto := not free and r.emergency and r.est_total <= s.emergency_limit;
  if r.emergency and not auto and not free then
    raise exception 'Emergency buys go up to $% without approval. This one needs a normal approval: untick Emergency.', s.emergency_limit;
  end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_approvals set superseded = true where request_id = p_id and not superseded;
  if free then
    update public.pur_requests set status = 'approved', submitted_at = coalesce(submitted_at, now()), approved_at = now(), approved_total = est_total,
           review_pending = false, season = public.fin_season_for(current_date) where id = p_id;
    insert into public.pur_approvals (request_id, approver_id, decision, note, amount)
    values (p_id, null, 'auto', 'A gift to the team needs no approval', r.est_total);
    perform public.pur_log(p_id, 'submitted', 'A gift to the team, no approval needed');
  elsif auto then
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
  if free or auto then perform public.pur_sync_expense(p_id); return 'approved'; end if;
  return 'submitted';
end$$;

-- What approval a request needs (0014), plus: a gift that does wait (a subscription) needs one approver.
create or replace function public.pur_rules(req uuid)
returns table (needed int, big boolean, signoff boolean, over_budget boolean, reason text)
language plpgsql stable security definer set search_path = public as $$
declare
  r public.pur_requests; s public.pur_settings; b record; f public.fin_funds;
  amt numeric; n int; bg boolean; so boolean := false; ob boolean := false; why text[] := '{}';
begin
  select * into r from public.pur_requests where id = req;
  select * into s from public.pur_settings limit 1;
  -- A gift costs the team nothing: at most one approver, whatever the size, and no budget or fund checks.
  if r.gift then return query select 1, false, false, false, ''::text; return; end if;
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

-- The Finances row (0014), plus: a gift is never an expense, so cash and budgets stay honest.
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

  live := r.status in ('approved','ordered','received','reimbursed') and coalesce(m.kind, '') <> 'in_kind' and not r.gift;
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

-- Direct edits (0014), plus the gift columns.
create or replace function public.pur_request_guard()
returns trigger language plpgsql as $$
declare s public.pur_settings;
begin
  new.updated_at := now();
  -- A gift is always the buyer's own money, never a grant's.
  if new.gift then new.pays := 'person'; new.fund_id := null; end if;
  if coalesce(current_setting('pur.sys', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    if new.requested_by is distinct from auth.uid() then raise exception 'Requests are made in your own name.'; end if;
    if not public.pur_can('submit') then raise exception 'You can''t submit purchase requests right now. Ask a Lead.'; end if;
    new.status := 'draft';
    new.approved_total := null; new.approved_at := null; new.submitted_at := null; new.order_id := null; new.expense_id := null;
    new.overrun_pending := false; new.review_pending := false; new.received_at := null;
    new.gifted_at := null; new.gifted_by := null;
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
     or new.gifted_at is distinct from old.gifted_at or new.gifted_by is distinct from old.gifted_by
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

-- (0014), plus: switching a waiting request to or from a gift clears its approvals; gifts have no overrun.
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
        or old.est_shipping is distinct from new.est_shipping or old.est_tax is distinct from new.est_tax
        or old.gift is distinct from new.gift)
       and old.requested_by = auth.uid() then
      update public.pur_approvals set superseded = true where request_id = new.id and not superseded;
    end if;
    if new.pays = 'person' and not new.gift and new.status = 'approved' and new.actual_total is distinct from old.actual_total and new.actual_total is not null then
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

-- (0014), plus: a recorded gift is closed.
create or replace function public.pur_cancel(p_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.pur_requests;
begin
  select * into r from public.pur_requests where id = p_id for update;
  if not found then raise exception 'Not found.'; end if;
  if r.status in ('received','reimbursed','gifted','declined','cancelled') then raise exception 'It''s already closed.'; end if;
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

-- (0014), plus: a gift can't be paid back.
create or replace function public.pur_payout(p_id uuid, p_amount numeric, p_paid_on date, p_method text, p_reference text, p_account uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.pur_requests;
begin
  if not public.pur_can('pay_out') then raise exception 'You can''t pay people back.'; end if;
  select * into r from public.pur_requests where id = p_id for update;
  if not found or r.pays <> 'person' then raise exception 'That isn''t a reimbursement.'; end if;
  if r.gift then raise exception 'This one is a gift to the team, so there''s nothing to pay back.'; end if;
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

-- Price history (0015) counts gifted purchases too.
create or replace view public.pur_price_points
with (security_invoker = true) as
select l.id as line_id, r.id as request_id, r.num, r.title,
       l.name as item, l.part_no, l.part_norm, l.unit_price, l.qty,
       coalesce(o.vendor_id, r.vendor_id) as vendor_id,
       coalesce(o.placed_on, r.purchased_on, (r.approved_at at time zone 'America/Chicago')::date, r.created_at::date) as bought_on,
       case when r.status = 'approved' and r.order_id is null and r.purchased_on is null then 'quote' else 'bought' end as kind
from public.pur_lines l
join public.pur_requests r on r.id = l.request_id
left join public.pur_orders o on o.id = r.order_id
where r.status in ('approved','ordered','received','reimbursed','gifted') and l.unit_price > 0;

-- Money movements (0012), plus gifts in the in-kind lane.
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
    -- purchases people paid for and gave to the team (same lane: no cash moved)
    select g.season, coalesce(g.purchased_on, (g.gifted_at at time zone 'America/Chicago')::date), 'cat:' || s.id::text, 'inkind',
           g.actual_total, false, case when detail then 'Gifts from members' end
    from public.pur_requests g join stream s on s.key = 'in_inkind'
    where g.gift and g.status = 'gifted' and (p_season is null or g.season = p_season)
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

-- ------------------------------------------------------------ 3. Gifts
-- Everything someone has given, all seasons. Internal.
create or replace function public.pur_gift_total(uid uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(r.actual_total), 0) from public.pur_requests r
   where r.requested_by = uid and r.gift and r.status = 'gifted';
$$;
revoke all on function public.pur_gift_total(uuid) from public, anon, authenticated;

-- The buyer changes their mind: an approved pay-back becomes a gift. One way, because a gift
-- skips the bigger approvals a pay-back needs.
create or replace function public.pur_make_gift(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.pur_requests;
begin
  select * into r from public.pur_requests where id = p_id for update;
  if not found or r.requested_by is distinct from auth.uid() then raise exception 'Only the person who paid can make it a gift.'; end if;
  if r.pays <> 'person' or r.status <> 'approved' then raise exception 'Only an approved purchase still waiting to be paid back can become a gift.'; end if;
  if r.gift then return; end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests set gift = true, overrun_pending = false where id = p_id;
  perform public.pur_log(p_id, 'made a gift', 'No need to pay it back');
  perform set_config('pur.sys', 'off', true);
  perform public.pur_sync_expense(p_id);
end$$;

-- Confirm the receipt and count the gift. True when it takes the person to the sponsor amount.
create or replace function public.pur_record_gift(p_id uuid, p_amount numeric)
returns boolean language plpgsql security definer set search_path = public as $$
declare r public.pur_requests; before numeric; at_amount numeric;
begin
  if not public.pur_can('pay_out') then raise exception 'You can''t record gifts.'; end if;
  select * into r from public.pur_requests where id = p_id for update;
  if not found or not r.gift then raise exception 'That isn''t a gift.'; end if;
  if r.status <> 'approved' then raise exception 'It has to be approved first.'; end if;
  if r.review_pending then raise exception 'Review the emergency buy first.'; end if;
  if r.requested_by is null then raise exception 'The person who gave it no longer has an account.'; end if;
  if r.requested_by = auth.uid() then raise exception 'Someone else has to confirm your gift.'; end if;
  if not exists (select 1 from public.pur_files f where f.request_id = p_id and f.kind = 'receipt') then
    raise exception 'Attach the receipt first.';
  end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Enter the receipt total.'; end if;
  -- One at a time per person, so two gifts recorded together can't both miss the sponsor amount.
  perform pg_advisory_xact_lock(hashtext('pur_gift:' || r.requested_by::text));
  select gift_sponsor_at into at_amount from public.pur_settings limit 1;
  before := public.pur_gift_total(r.requested_by);
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests set status = 'gifted', actual_total = public.pur_round(p_amount), gifted_at = now(), gifted_by = auth.uid() where id = p_id;
  perform public.pur_log(p_id, 'gift recorded', format('$%s', public.pur_round(p_amount)));
  perform set_config('pur.sys', 'off', true);
  return before < at_amount and before + public.pur_round(p_amount) >= at_amount
     and not exists (select 1 from public.gift_sponsors g where g.user_id = r.requested_by);
end$$;

create or replace function public.pur_undo_gift(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.pur_can('pay_out') then raise exception 'You can''t change gifts.'; end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests set status = 'approved', gifted_at = null, gifted_by = null where id = p_id and status = 'gifted';
  if found then perform public.pur_log(p_id, 'gift undone', null); end if;
  perform set_config('pur.sys', 'off', true);
end$$;

-- ------------------------------------------------------------ 4. Totals and sponsor listing
create or replace function public.pur_my_gifts()
returns table (total numeric, gifts int, sponsor_at numeric, listing text, display_name text)
language sql stable security definer set search_path = public as $$
  select public.pur_gift_total(auth.uid()),
         (select count(*)::int from public.pur_requests r where r.requested_by = auth.uid() and r.status = 'gifted'),
         (select gift_sponsor_at from public.pur_settings limit 1), g.status, g.display_name
    from (select 1) x left join public.gift_sponsors g on g.user_id = auth.uid()
   where auth.uid() is not null;
$$;

-- Per person, for Finances > Gifts and the Leads who publish listings.
create or replace function public.pur_gift_totals()
returns table (user_id uuid, name text, gifts int, total numeric, this_season numeric, last_on date,
               listing text, display_name text, asked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(p.full_name, ''), p.username), count(r.id)::int, coalesce(sum(r.actual_total), 0),
         coalesce(sum(r.actual_total) filter (where r.season = public.fin_season_for(current_date)), 0),
         max(coalesce(r.purchased_on, (r.gifted_at at time zone 'America/Chicago')::date)),
         g.status, g.display_name, g.asked_at
    from public.profiles p
    left join public.pur_requests r on r.requested_by = p.id and r.gift and r.status = 'gifted'
    left join public.gift_sponsors g on g.user_id = p.id
   where (public.fin_can('view_detail') or public.funding_can('approve')) and (r.id is not null or g.user_id is not null)
   group by p.id, g.user_id
   order by 4 desc, 2;
$$;

-- The person's own answer. "No" also takes a published name down, any time.
create or replace function public.gift_sponsor_answer(p_yes boolean, p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); nm text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if not public.is_active_member() then raise exception 'Sign in first.'; end if;
  if not coalesce(p_yes, false) then
    insert into public.gift_sponsors (user_id, status) values (me, 'no')
    on conflict (user_id) do update set status = 'no', updated_at = now();
    return;
  end if;
  if public.pur_gift_total(me) < (select gift_sponsor_at from public.pur_settings limit 1) then
    raise exception 'Your gifts haven''t reached the sponsor amount yet.';
  end if;
  if length(nm) not between 2 and 80 then raise exception 'Type the name to show, up to 80 characters.'; end if;
  insert into public.gift_sponsors (user_id, status, display_name, asked_at) values (me, 'asked', nm, now())
  on conflict (user_id) do update set status = 'asked', display_name = nm, asked_at = now(), decided_by = null, decided_at = null, updated_at = now()
    where gift_sponsors.status <> 'published' or gift_sponsors.display_name is distinct from nm;
end$$;

-- A Lead (Approve in Grants & Sponsors) publishes the name they were shown, or takes it down.
create or replace function public.gift_sponsor_decide(p_user uuid, p_publish boolean, p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare g public.gift_sponsors;
begin
  if not public.funding_can('approve') then raise exception 'You can''t publish sponsors.'; end if;
  select * into g from public.gift_sponsors where user_id = p_user for update;
  if not found then raise exception 'Not found.'; end if;
  if p_publish then
    if g.status not in ('asked','removed') or g.display_name is null then raise exception 'They haven''t asked to be listed.'; end if;
    if g.display_name is distinct from p_name then raise exception 'They just changed the name. Refresh and check it again.'; end if;
    if public.pur_gift_total(p_user) < (select gift_sponsor_at from public.pur_settings limit 1) then
      raise exception 'Their confirmed gifts are below the sponsor amount.';
    end if;
  elsif g.status not in ('asked','published') then
    raise exception 'It isn''t listed.';
  end if;
  update public.gift_sponsors set status = case when p_publish then 'published' else 'removed' end,
         decided_by = auth.uid(), decided_at = now(), updated_at = now() where user_id = p_user;
end$$;

-- What the public Sponsors page may show: published names, nothing else.
create or replace function public.public_gift_sponsors()
returns table (name text) language sql stable security definer set search_path = public as $$
  select g.display_name from public.gift_sponsors g where g.status = 'published' order by lower(g.display_name);
$$;

-- Who hears about a new listing request (server only).
create or replace function public.gift_sponsor_reviewers()
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id from public.profiles p where p.status = 'active' and public.funding_can('approve', p.id);
$$;

revoke all on function public.pur_make_gift(uuid), public.pur_record_gift(uuid, numeric), public.pur_undo_gift(uuid), public.pur_my_gifts(),
  public.pur_gift_totals(), public.gift_sponsor_answer(boolean, text), public.gift_sponsor_decide(uuid, boolean, text),
  public.public_gift_sponsors(), public.gift_sponsor_reviewers() from public, anon, authenticated;
grant execute on function public.pur_make_gift(uuid), public.pur_record_gift(uuid, numeric), public.pur_undo_gift(uuid), public.pur_my_gifts(),
  public.pur_gift_totals(), public.gift_sponsor_answer(boolean, text), public.gift_sponsor_decide(uuid, boolean, text) to authenticated;
grant execute on function public.public_gift_sponsors() to anon, authenticated;
grant execute on function public.gift_sponsor_reviewers() to service_role;
