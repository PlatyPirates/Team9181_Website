-- 0113: Edit a purchase at any point.
-- Run in the Supabase SQL editor AFTER 0062_pay_back_badge.sql. Safe to run again.
-- Run it BEFORE deploying the code: the Purchases pages read the new column.
--
--  * The person who made the request, or any Lead, can edit it at every stage except declined or cancelled.
--  * It needs approval again only when the total changes. Two exceptions, both about gifts: a gift was never
--    checked against the budget, so turning one into something the team pays for needs an approval.
--      - not ordered yet:            it goes back to Needs approval
--      - already ordered or paid:    it stays where it is, flagged "Total changed" until someone approves the new total
--  * Who pays can be switched too, until it has been paid back or the gift was confirmed (undo that first).
--  * Every edit is written to the purchase's history: who, and what changed.

do $$ begin
  if to_regprocedure('public.pur_is_lead()') is null then raise exception 'Run 0062_pay_back_badge.sql first.'; end if;
end $$;

alter table public.pur_requests add column if not exists edited_from numeric(12,2);
comment on column public.pur_requests.edited_from is 'Items total before an edit made after ordering, until the new total is approved.';

-- ------------------------------------------------------------ 1. Existing functions, updated

-- (0014), plus: a changed total counts at its larger amount.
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
        or (public.pur_can('approve', uid) and (case when r.edited_from is null then coalesce(r.actual_total, r.est_total) else greatest(r.actual_total, r.est_total) end) <= (select small_max from public.pur_settings limit 1));
  end if;
  return false;
end$$;

-- (0014), plus: a changed total stays flagged until someone approves it.
create or replace function public.pur_check_overrun(req uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.pur_requests; s public.pur_settings; base numeric; diff numeric; flag boolean;
begin
  select * into r from public.pur_requests where id = req;
  select * into s from public.pur_settings limit 1;
  if r.actual_total is null then return; end if;
  base := coalesce(r.approved_total, r.est_total);
  diff := r.actual_total - base;
  flag := r.edited_from is not null or (diff > base * s.overrun_pct / 100 and diff > s.overrun_abs);
  if flag is distinct from r.overrun_pending then
    perform set_config('pur.sys', 'on', true);
    update public.pur_requests set overrun_pending = flag where id = req;
    perform set_config('pur.sys', 'off', true);
    if flag then perform public.pur_log(req, 'overrun', format('Actual $%s vs approved $%s', r.actual_total, base)); end if;
  end if;
end$$;

-- (0056), plus the same.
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
      update public.pur_requests set overrun_pending = (new.edited_from is not null or diff > base * s.overrun_pct / 100 and diff > s.overrun_abs) where id = new.id;
      perform set_config('pur.sys', 'off', true);
    end if;
    if new.status in ('approved','ordered','received','reimbursed') then perform public.pur_sync_expense(new.id); end if;
  end if;
  return null;
end$$;

-- (0014), plus: approving a total that was changed after ordering, and a receipt over the approved
-- total is flagged even when it was entered before the approval.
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
      update public.pur_requests set overrun_pending = false, edited_from = null,
             approved_total = case when r.edited_from is null then coalesce(actual_total, approved_total) else greatest(actual_total, est_total) end where id = p_id;
      insert into public.pur_approvals (request_id, approver_id, decision, note, amount, signoff, big)
      values (p_id, me, 'overrun_ok', p_note, case when r.edited_from is null then r.actual_total else greatest(r.actual_total, r.est_total) end, public.pur_can('finance_signoff'), public.pur_can('approve_big'));
      perform public.pur_log(p_id, case when r.edited_from is null then 'overrun approved' else 'new total approved' end, p_note);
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
  if done then
    perform public.pur_sync_expense(p_id);
    -- The receipt may already say more than what was just approved.
    if r.pays = 'person' and not r.gift then perform public.pur_check_overrun(p_id); end if;
    return 'approved';
  end if;
  return 'submitted';
end$$;

-- (0056), plus: an order the buyer turned out to have paid for is money owed to them, not to the store.
-- It stays linked to its order, so switching back works and other requests on that order keep their share.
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

  if r.order_id is not null and r.pays = 'team' then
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

-- A team purchase that was already ordered doesn't go back to "To order" when it's approved again.
create or replace function public.pur_was_ordered()
returns trigger language plpgsql security definer set search_path = public as $$
declare prev text := coalesce(current_setting('pur.sys', true), ''); done boolean;
begin
  select bool_and(qty_received >= qty) into done from public.pur_lines where request_id = new.id;
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests set status = case when done then 'received' else 'ordered' end,
         received_at = case when done then coalesce(received_at, now()) end where id = new.id;
  perform set_config('pur.sys', prev, true);
  return null;
end$$;
drop trigger if exists pur_was_ordered on public.pur_requests;
create trigger pur_was_ordered after update on public.pur_requests for each row
  when (new.status = 'approved' and new.pays = 'team' and new.order_id is not null)
  execute function public.pur_was_ordered();

-- ------------------------------------------------------------ 2. Editing
-- p_data: the request's own fields. p_lines: every item, in order; items left out are removed.
-- p_seen: updated_at of the version being edited, so two people can't overwrite each other.
-- Returns: same | saved | approval (waiting for approval again) | total (flagged, the order carries on).
create or replace function public.pur_edit(p_id uuid, p_data jsonb, p_lines jsonb, p_seen timestamptz default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); r public.pur_requests; n public.pur_requests; l public.pur_lines; x record;
  mine boolean; settled boolean; was_free boolean; now_free boolean; moved boolean;
  allowed text[]; ids uuid[]; log text[] := '{}'; bits text[]; msg text; st text; outcome text := 'saved'; left_open int;
  oid uuid;
begin
  select * into r from public.pur_requests where id = p_id for update;
  if not found or me is null or not public.pur_can('open_app') then raise exception 'Not found.'; end if;
  mine := r.requested_by is not distinct from me;
  if not mine and not public.pur_is_lead() then raise exception 'Only the person who made this request, or a Lead, can edit it.'; end if;
  if r.status in ('declined','cancelled') then raise exception 'It''s closed, so it can''t be edited.'; end if;
  if r.status <> 'draft' and p_seen is not null and p_seen is distinct from r.updated_at then
    raise exception 'Someone changed this purchase while you were editing. Open it again to get their changes, then make yours.';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'Couldn''t read the changes.'; end if;

  -- What can change now.
  settled := r.status in ('reimbursed','gifted');
  allowed := array['title','category_id','fund_id','subteam','priority','needed_by','reason','est_shipping','est_tax'];
  if r.order_id is null then allowed := allowed || array['vendor_id']; end if;   -- an order has one vendor
  if not settled then allowed := allowed || array['pays','gift','gift_covers','check_in','actual_total','purchased_on']; end if;
  if r.status in ('draft','submitted') then
    allowed := allowed || array['emergency','recurring','sub_cycle_months','sub_next_due','sub_auto_renew','sub_owner','sub_remind_days','sub_account','sub_manage_url','sub_renews'];
  end if;
  if settled and ((p_data ? 'pays' and p_data->>'pays' is distinct from r.pays) or (p_data ? 'gift' and (p_data->>'gift')::boolean is distinct from r.gift)) then
    raise exception 'The money is already settled. Undo that on the purchase page first, then change who paid.';
  end if;
  n := jsonb_populate_record(r, coalesce((select jsonb_object_agg(key, value) from jsonb_each(p_data) where key = any (allowed)), '{}'));
  if coalesce(trim(n.title), '') = '' then raise exception 'Give it a short title.'; end if;
  if n.gift then n.pays := 'person'; n.fund_id := null; end if;
  if n.pays = 'team' then
    n.gift := false; n.gift_covers := false; n.check_in := false; n.purchased_on := null;
    n.actual_total := case when r.pays = 'team' then r.actual_total end;   -- comes from the order
  elsif r.pays = 'team' and r.order_id is not null then
    -- Bought already: keep what the order said unless the form says otherwise.
    select coalesce(n.actual_total, r.actual_total), coalesce(n.purchased_on, o.placed_on), coalesce(r.expected_on, o.expected_on)
      into n.actual_total, n.purchased_on, n.expected_on from public.pur_orders o where o.id = r.order_id;
  end if;
  if n.recurring = 'none' then
    n.sub_cycle_months := null; n.sub_next_due := null; n.sub_owner := null; n.sub_account := null;
    n.sub_manage_url := null; n.sub_renews := null; n.sub_auto_renew := true; n.sub_remind_days := 14;
  elsif n.sub_cycle_months is null and n.sub_renews is null then
    n.sub_cycle_months := case when n.recurring = 'renewal' then 12 else 1 end;
  end if;
  if r.status <> 'draft' then
    if n.vendor_id is null then raise exception 'Pick a vendor.'; end if;
    if n.category_id is null then raise exception 'Pick a category.'; end if;
    if coalesce(trim(n.reason), '') = '' then raise exception 'Say why we need it.'; end if;
    if n.priority is null and n.needed_by is null then raise exception 'Set a priority or a needed-by date.'; end if;
    if jsonb_array_length(p_lines) = 0 then raise exception 'Keep at least one item.'; end if;
    if n.fund_id is distinct from r.fund_id or n.category_id is distinct from r.category_id then
      msg := public.pur_fund_ok(n.fund_id, n.category_id, coalesce(n.needed_by, current_date));
      if msg is not null then raise exception '%', msg; end if;
    end if;
  end if;

  perform set_config('pur.sys', 'on', true);

  -- Items: remove, change, add.
  select coalesce(array_agg((v->>'id')::uuid) filter (where v->>'id' is not null), '{}') into ids from jsonb_array_elements(p_lines) v;
  if exists (select 1 from unnest(ids) i where not exists (select 1 from public.pur_lines y where y.id = i and y.request_id = p_id)) then
    raise exception 'One of the items was removed while you were editing. Open the purchase again.';
  end if;
  for l in select * from public.pur_lines where request_id = p_id and not (id = any (ids)) order by sort loop
    if l.qty_received > 0 or l.stocked_qty > 0 or exists (select 1 from public.pur_returns where line_id = l.id) then
      raise exception '“%” already arrived, so it can''t be removed.', l.name;
    end if;
    delete from public.pur_lines where id = l.id;
    log := log || format('removed %s × %s', trim_scale(l.qty), l.name);
  end loop;
  for x in select * from jsonb_to_recordset(p_lines) as v(id uuid, sort int, name text, part_no text, url text, qty numeric, unit_price numeric, inventory_item_id uuid) loop
    if x.id is null then
      insert into public.pur_lines (request_id, sort, name, part_no, url, qty, unit_price, inventory_item_id)
      values (p_id, coalesce(x.sort, 0), x.name, x.part_no, x.url, x.qty, x.unit_price, x.inventory_item_id);
      log := log || format('added %s × %s at $%s', trim_scale(x.qty), x.name, public.pur_round(x.unit_price));
      continue;
    end if;
    select * into l from public.pur_lines where id = x.id;
    if public.pur_round(x.qty) <> l.qty and x.qty < l.qty_received then
      raise exception '% of “%” already arrived, so the quantity can''t be lower than that.', trim_scale(l.qty_received), l.name;
    end if;
    if x.inventory_item_id is distinct from l.inventory_item_id and (l.qty_received > 0 or l.stocked_qty > 0) then
      raise exception '“%” already arrived. Link it to Inventory on the purchase page instead, so its stock is counted.', l.name;
    end if;
    update public.pur_lines set sort = coalesce(x.sort, sort), name = x.name, part_no = x.part_no, url = x.url, qty = x.qty,
           unit_price = x.unit_price, inventory_item_id = x.inventory_item_id where id = x.id;
    bits := array_remove(array[
      case when x.name is distinct from l.name then format('renamed to %s', x.name) end,
      case when x.part_no is distinct from l.part_no then
        case when x.part_no is null then format('part # %s removed', l.part_no) when l.part_no is null then format('part # %s added', x.part_no)
             else format('part # %s to %s', l.part_no, x.part_no) end end,
      case when x.url is distinct from l.url then case when x.url is null then 'link removed' when l.url is null then 'link added' else 'link changed' end end,
      case when public.pur_round(x.qty) <> l.qty then format('quantity %s to %s', trim_scale(l.qty), trim_scale(public.pur_round(x.qty))) end,
      case when public.pur_round(x.unit_price) <> l.unit_price then format('price $%s to $%s', l.unit_price, public.pur_round(x.unit_price)) end,
      case when x.inventory_item_id is distinct from l.inventory_item_id then case when x.inventory_item_id is null then 'Inventory link removed' else 'linked to Inventory' end end
    ], null);
    if cardinality(bits) > 0 then log := log || format('%s: %s', l.name, array_to_string(bits, ', ')); end if;
  end loop;
  n.est_total := public.pur_round(coalesce((select sum(qty * unit_price) from public.pur_lines where request_id = p_id), 0) + n.est_shipping + n.est_tax);

  -- The rest of the history line.
  log := log || array_remove(array[
    case when n.title <> r.title then format('title was “%s”', r.title) end,
    case when n.vendor_id is distinct from r.vendor_id then format('vendor %s to %s', coalesce((select name from public.pur_vendors where id = r.vendor_id), 'none'), coalesce((select name from public.pur_vendors where id = n.vendor_id), 'none')) end,
    case when n.category_id is distinct from r.category_id then format('category %s to %s', coalesce((select label from public.fin_categories where id = r.category_id), 'none'), coalesce((select label from public.fin_categories where id = n.category_id), 'none')) end,
    case when n.fund_id is distinct from r.fund_id then format('paid from %s to %s', coalesce((select name from public.fin_funds where id = r.fund_id), 'General'), coalesce((select name from public.fin_funds where id = n.fund_id), 'General')) end,
    case when n.pays <> r.pays or n.gift <> r.gift then format('who pays: %s to %s', public.pur_payer_label(r), public.pur_payer_label(n)) end,
    case when n.subteam is distinct from r.subteam then format('sub-team %s to %s', coalesce(r.subteam, 'none'), coalesce(n.subteam, 'none')) end,
    case when n.priority is distinct from r.priority then format('priority %s to %s', coalesce(r.priority, 'none'), coalesce(n.priority, 'none')) end,
    case when n.needed_by is distinct from r.needed_by then format('needed by %s to %s', coalesce(to_char(r.needed_by, 'FMMon FMDD'), 'no date'), coalesce(to_char(n.needed_by, 'FMMon FMDD'), 'no date')) end,
    case when n.reason is distinct from r.reason then 'reason changed' end,
    case when n.est_shipping <> r.est_shipping then format('shipping $%s to $%s', r.est_shipping, n.est_shipping) end,
    case when n.est_tax <> r.est_tax then format('tax $%s to $%s', r.est_tax, n.est_tax) end,
    case when n.pays = 'person' and n.actual_total is distinct from r.actual_total then format('receipt total %s to %s', coalesce('$' || r.actual_total, 'none'), coalesce('$' || n.actual_total, 'none')) end,
    case when n.pays = 'person' and n.purchased_on is distinct from r.purchased_on then format('bought on %s', coalesce(to_char(n.purchased_on, 'FMMon FMDD, YYYY'), 'no date')) end,
    case when n.pays = 'person' and n.check_in <> r.check_in then case when n.check_in then 'check-in turned on' else 'check-in turned off' end end,
    case when n.emergency <> r.emergency then case when n.emergency then 'marked as an emergency buy' else 'no longer an emergency buy' end end,
    case when (n.recurring, n.sub_cycle_months, n.sub_next_due, n.sub_auto_renew, n.sub_owner, n.sub_remind_days, n.sub_account, n.sub_manage_url, n.sub_renews, n.gift_covers)
      is distinct from (r.recurring, r.sub_cycle_months, r.sub_next_due, r.sub_auto_renew, r.sub_owner, r.sub_remind_days, r.sub_account, r.sub_manage_url, r.sub_renews, r.gift_covers) then 'subscription details changed' end,
    case when n.est_total <> r.est_total then format('total $%s to $%s', r.est_total, n.est_total) end
  ], null);

  -- Where it goes from here.
  st := r.status;
  was_free := public.pur_gift_is_free(r); now_free := public.pur_gift_is_free(n);
  if r.status not in ('draft','submitted') and (n.pays <> r.pays or n.gift <> r.gift) then
    -- A purchase someone paid for is about the money: approved, then paid back or confirmed. A team one follows its order.
    st := case when n.pays = 'team' and r.order_id is not null then 'ordered' else 'approved' end;
    if n.pays = 'team' and r.edited_from is null then n.overrun_pending := false; end if;
  end if;
  -- Leaving a gift (or having the team take a gifted subscription over) was never approved as team money.
  moved := (r.gift and not n.gift) or (was_free and not now_free);
  if r.status <> 'draft' and now_free then
    -- The giver's own money: never waits for an approval.
    n.approved_total := n.est_total; n.approved_at := coalesce(r.approved_at, now());
    n.overrun_pending := false; n.review_pending := false; n.edited_from := null;
    if r.status = 'submitted' then st := 'approved'; end if;
    if not was_free then
      insert into public.pur_approvals (request_id, approver_id, decision, note, amount) values (p_id, null, 'auto', 'A gift to the team needs no approval', n.est_total);
    end if;
  elsif r.status <> 'draft' and (n.est_total <> r.est_total or moved) then
    if moved or st in ('submitted','approved') then
      outcome := 'approval'; st := 'submitted';
      update public.pur_approvals set superseded = true where request_id = p_id and not superseded;
      n.approved_total := null; n.approved_at := null; n.overrun_pending := false; n.review_pending := false; n.edited_from := null;
    else
      n.edited_from := coalesce(r.edited_from, r.est_total);
      if n.edited_from = n.est_total then   -- put back to what was approved
        n.edited_from := null; n.overrun_pending := false;
      else outcome := 'total'; n.overrun_pending := true; end if;
    end if;
  end if;
  if st = 'approved' and n.pays = 'team' and r.order_id is null then n.received_at := null; end if;

  if cardinality(log) = 0 then   -- at most the order of the items changed
    perform set_config('pur.sys', 'off', true);
    return 'same';
  end if;

  update public.pur_requests set
    title = trim(n.title), vendor_id = n.vendor_id, category_id = n.category_id, fund_id = n.fund_id, subteam = n.subteam, priority = n.priority,
    needed_by = n.needed_by, reason = n.reason, pays = n.pays, gift = n.gift, gift_covers = n.gift_covers, check_in = n.check_in, emergency = n.emergency,
    est_shipping = n.est_shipping, est_tax = n.est_tax, est_total = n.est_total, actual_total = n.actual_total, purchased_on = n.purchased_on, expected_on = n.expected_on,
    recurring = n.recurring, sub_cycle_months = n.sub_cycle_months, sub_next_due = n.sub_next_due, sub_auto_renew = n.sub_auto_renew, sub_owner = n.sub_owner,
    sub_remind_days = n.sub_remind_days, sub_account = n.sub_account, sub_manage_url = n.sub_manage_url, sub_renews = n.sub_renews,
    approved_total = n.approved_total, approved_at = n.approved_at, overrun_pending = n.overrun_pending, review_pending = n.review_pending,
    edited_from = n.edited_from, received_at = n.received_at, status = st
  where id = p_id;

  -- A new or bigger item reopens what had fully arrived, and the other way round.
  select status, pays, check_in into x from public.pur_requests where id = p_id;
  if x.status in ('ordered','received') or (x.pays = 'person' and x.check_in and x.status in ('approved','reimbursed','gifted')) then
    select count(*) into left_open from public.pur_lines where request_id = p_id and qty_received < qty;
    update public.pur_requests set received_at = case when left_open = 0 then coalesce(received_at, now()) end,
           status = case when pays = 'person' then status when left_open = 0 then 'received' else 'ordered' end where id = p_id;
  end if;

  if r.submitted_at is not null or not mine then
    perform public.pur_log(p_id, 'edited', left(array_to_string(log ||
      case when outcome = 'approval' then array['needs approval again'] when outcome = 'total' then array['the new total needs approval'] else '{}'::text[] end, ' · '), 2000));
  end if;
  perform set_config('pur.sys', 'off', true);

  if r.status not in ('draft','submitted') or st = 'approved' then
    perform public.pur_sync_expense(p_id);
    if n.pays = 'person' and not n.gift and st = 'approved' then perform public.pur_check_overrun(p_id); end if;
    -- Everything on one order shares its shipping and tax by item cost.
    select order_id into oid from public.pur_requests where id = p_id;
    if oid is not null then
      for x in select id from public.pur_requests where order_id = oid and pays = 'team' order by num loop
        perform public.pur_sync_expense(x.id);
        perform public.pur_check_overrun(x.id);
      end loop;
    end if;
  end if;
  return outcome;
end$$;

create or replace function public.pur_payer_label(r public.pur_requests)
returns text language sql immutable as $$
  select case when r.gift then 'the buyer, as a gift' when r.pays = 'person' then 'the buyer, to be paid back' else 'the team' end;
$$;

revoke all on function public.pur_edit(uuid, jsonb, jsonb, timestamptz) from public, anon;
grant execute on function public.pur_edit(uuid, jsonb, jsonb, timestamptz) to authenticated;
revoke all on function public.pur_was_ordered() from public, anon, authenticated;

-- ------------------------------------------------------------ 3. Inventory's "incoming" dates
-- A purchase switched from the team to the buyer keeps its order, but its own date is the one that counts now.
do $$
declare f text; src text; new_src text;
begin
  foreach f in array array['public.inv_part_view(text)', 'public.inv_dashboard()'] loop
    src := pg_get_functiondef(f::regprocedure);
    new_src := replace(src, 'coalesce(l.expected_on, o.expected_on, r.expected_on)', 'coalesce(l.expected_on, case when r.pays = ''team'' then o.expected_on end, r.expected_on)');
    if new_src <> src then execute new_src; end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
