-- Purchases: gifted subscriptions, case by case.
-- Run in the Supabase SQL editor AFTER 0056_purchase_gifts.sql. Safe to run again.
--
-- When someone gifts a subscription or renewal, the form asks who pays the next time:
--   the giver, or nobody (it ends)  -> no approval, and nothing is added to Finances
--   the team takes it over          -> one approval, then it joins Subscriptions & Renewals
-- Renewing a subscription the team already has always takes the approval.

do $$ begin
  if to_regprocedure('public.pur_record_gift(uuid,numeric)') is null then
    raise exception 'Run 0056_purchase_gifts.sql first.';
  end if;
end $$;

alter table public.pur_requests add column if not exists gift_covers boolean not null default false;
comment on column public.pur_requests.gift_covers is 'Gifted subscription the team will not be paying for later.';

create or replace function public.pur_gift_is_free(r public.pur_requests)
returns boolean language sql immutable as $$
  select r.gift and (r.recurring = 'none' or (r.gift_covers and r.sub_renews is null));
$$;

-- Submitting (0056), with the case-by-case rule.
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
  -- A gift is the giver's own money, so any amount goes straight through. A gifted subscription
  -- waits for an approval only when the team would take it on.
  free := public.pur_gift_is_free(r);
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

-- Approval adds or renews the subscription (0039), except when the giver keeps covering it.
drop trigger if exists pur_sub_on_approve on public.pur_requests;
create trigger pur_sub_on_approve after update on public.pur_requests
  for each row
  when (new.status = 'approved' and old.status is distinct from 'approved' and new.recurring <> 'none' and new.sub_id is null
        and not (new.gift and new.gift_covers and new.sub_renews is null))
  execute function public.fin_sub_from_purchase();
