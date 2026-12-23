-- 0062: Leads can confirm their own gifts, a fuller purchase history, and a Pay back badge that only counts what you can act on.
-- Run in the Supabase SQL editor AFTER 0061. Safe to run again: if you ran an earlier copy of this file, run this one too.
-- Run it before deploying the code, or the button to confirm your own gift will be refused.

create or replace function public.pur_is_lead()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'lead' and status = 'active');
$$;
revoke all on function public.pur_is_lead() from public, anon;
grant execute on function public.pur_is_lead() to authenticated;

-- ------------------------------------------------------------ 1. Confirming a gift
-- (0056), plus: a Lead may confirm their own gift, and the history says when it was their own
-- or when the amount isn't the one the buyer entered.
create or replace function public.pur_record_gift(p_id uuid, p_amount numeric)
returns boolean language plpgsql security definer set search_path = public as $$
declare r public.pur_requests; before numeric; at_amount numeric; own boolean;
begin
  if not public.pur_can('pay_out') then raise exception 'You can''t record gifts.'; end if;
  select * into r from public.pur_requests where id = p_id for update;
  if not found or not r.gift then raise exception 'That isn''t a gift.'; end if;
  if r.status <> 'approved' then raise exception 'It has to be approved first.'; end if;
  if r.review_pending then raise exception 'Review the emergency buy first.'; end if;
  if r.requested_by is null then raise exception 'The person who gave it no longer has an account.'; end if;
  own := r.requested_by = auth.uid();
  if own and not public.pur_is_lead() then raise exception 'Someone else has to confirm your gift.'; end if;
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
  perform public.pur_log(p_id, 'gift confirmed', concat_ws(' · ', format('$%s', public.pur_round(p_amount)),
    case when r.actual_total is not null and r.actual_total <> public.pur_round(p_amount) then format('the buyer had entered $%s', r.actual_total) end,
    case when own then 'a Lead confirming their own gift' end));
  perform set_config('pur.sys', 'off', true);
  return before < at_amount and before + public.pur_round(p_amount) >= at_amount
     and not exists (select 1 from public.gift_sponsors g where g.user_id = r.requested_by);
end$$;

-- ------------------------------------------------------------ 2. More in the history
-- pur_activity can only be read by members; these triggers and the functions above write it.

-- Files added to or removed from a purchase.
create or replace function public.pur_file_log()
returns trigger language plpgsql security definer set search_path = public as $$
declare f public.pur_files := case when tg_op = 'DELETE' then old else new end;
begin
  -- A deleted draft takes its files with it: nothing left to log on.
  if auth.uid() is not null and exists (select 1 from public.pur_requests where id = f.request_id) then
    perform public.pur_log(f.request_id, f.kind || case when tg_op = 'DELETE' then ' removed' else ' added' end, f.name);
  end if;
  return null;
end$$;
drop trigger if exists pur_file_log on public.pur_files;
create trigger pur_file_log after insert or delete on public.pur_files for each row execute function public.pur_file_log();

-- The buyer changing the receipt total or date. Totals set by an order, payout or gift are logged there.
create or replace function public.pur_total_log()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('pur.sys', true), '') = 'on' or auth.uid() is null or new.status = 'draft' then return null; end if;
  perform public.pur_log(new.id, 'receipt total changed', concat_ws(' · ',
    case when new.actual_total is distinct from old.actual_total
      then coalesce('$' || old.actual_total, 'none') || ' to ' || coalesce('$' || new.actual_total, 'none') end,
    case when new.purchased_on is distinct from old.purchased_on
      then 'bought on ' || coalesce(to_char(new.purchased_on, 'FMMon FMDD, YYYY'), 'no date') end));
  return null;
end$$;
drop trigger if exists pur_total_log on public.pur_requests;
create trigger pur_total_log after update on public.pur_requests for each row
  when (new.actual_total is distinct from old.actual_total or new.purchased_on is distinct from old.purchased_on)
  execute function public.pur_total_log();

-- A receipt's text corrected by hand, or items left out of it.
create or replace function public.pur_reading_log()
returns trigger language plpgsql security definer set search_path = public as $$
declare f public.pur_files; out_ text;
begin
  if auth.uid() is null then return null; end if;
  if tg_op = 'UPDATE' then
    if not (new.edited or old.edited) or (new.items, new.subtotal, new.shipping, new.discount, new.tax, new.total, new.bought_on, new.store)
       is not distinct from (old.items, old.subtotal, old.shipping, old.discount, old.tax, old.total, old.bought_on, old.store) then return null; end if;
  elsif not new.edited then return null;
  end if;
  select * into f from public.pur_files where id = new.file_id;
  if f.request_id is null then return null; end if;
  select string_agg(format('%s ($%s)', left(i->>'name', 60), i->>'amount'), ', ') into out_
    from jsonb_array_elements(new.items) i where i->'excluded' = 'true';
  perform public.pur_log(f.request_id, case when new.edited then 'receipt text corrected' else 'receipt read again' end,
    left(concat_ws(' · ', f.name, 'total ' || coalesce('$' || new.total, 'not known'), 'left out: ' || out_), 600));
  return null;
end$$;
drop trigger if exists pur_reading_log on public.pur_receipts;
create trigger pur_reading_log after insert or update on public.pur_receipts for each row execute function public.pur_reading_log();

-- ------------------------------------------------------------ 3. The badge
-- (0057), minus your own purchases in to_pay, unless you're a Lead who can confirm your own gift.
create or replace function public.pur_waiting_counts()
returns table (approvals int, to_order int, to_receive int, to_pay int)
language sql stable security definer set search_path = public as $$
  select
    (select count(*)::int from public.pur_requests r where (r.status = 'submitted' or r.overrun_pending or r.review_pending)
       and public.pur_can_approve(r.id)),
    (select count(*)::int from public.pur_requests r where r.status = 'approved' and r.pays = 'team' and public.pur_can('order')),
    (select count(*)::int from public.pur_requests r where public.pur_can('receive') and (r.status = 'ordered'
       or (r.check_in and r.received_at is null and r.status in ('approved','reimbursed','gifted')))),
    (select count(*)::int from public.pur_requests r where r.status = 'approved' and r.pays = 'person' and public.pur_can('pay_out')
       and (r.requested_by is distinct from auth.uid() or (r.gift and public.pur_is_lead())));
$$;
