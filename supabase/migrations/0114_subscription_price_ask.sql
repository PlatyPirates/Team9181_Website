-- 0114: When a purchase's price changes, ask in Finances whether its subscription should follow.
-- Run in the Supabase SQL editor AFTER 0113_purchase_edits.sql. Safe to run again.
-- Run it BEFORE deploying the code: the Subscriptions pages read the new columns.
--
-- A subscription gets its price from the purchase that started or last renewed it. If that purchase is edited and
-- the new total is approved, the subscription is flagged. Nothing changes until someone with the Subscriptions
-- permission picks "Update the price" or keeps the old one.

do $$ begin
  if to_regprocedure('public.pur_edit(uuid,jsonb,jsonb,timestamptz)') is null then raise exception 'Run 0113_purchase_edits.sql first.'; end if;
end $$;

alter table public.fin_subscriptions
  add column if not exists price_ask numeric(12,2),
  add column if not exists price_ask_from uuid references public.pur_requests(id) on delete set null;
comment on column public.fin_subscriptions.price_ask is 'New price from an edited purchase, until someone uses it or keeps the old one.';

alter table public.fin_subscription_events drop constraint if exists fin_subscription_events_kind_check;
alter table public.fin_subscription_events add constraint fin_subscription_events_kind_check
  check (kind in ('added','renewed','auto_renewed','cancelled','reactivated','changed','price_kept'));

-- The approved price of a purchase changed: compare it with the price last taken from that purchase.
create or replace function public.fin_sub_price_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare price numeric; e record;
begin
  -- An edit made after ordering counts at the items' new total; a receipt over the approved amount, at that receipt.
  price := case when old.edited_from is not null then new.est_total else new.approved_total end;
  select purchase_id, amount into e from public.fin_subscription_events
   where sub_id = new.sub_id and purchase_id is not null order by id desc limit 1;
  if not found or e.purchase_id <> new.id then return null; end if;   -- a later purchase sets its price now
  update public.fin_subscriptions s
     set price_ask = case when price is distinct from e.amount and price <> s.amount then price end,
         price_ask_from = case when price is distinct from e.amount and price <> s.amount then new.id end
   where s.id = new.sub_id and s.status = 'active';
  return null;
end$$;
revoke all on function public.fin_sub_price_check() from public, anon, authenticated;
drop trigger if exists fin_sub_price_check on public.pur_requests;
create trigger fin_sub_price_check after update on public.pur_requests for each row
  when (new.sub_id is not null and new.sub_id is not distinct from old.sub_id and new.approved_total is not null and not new.overrun_pending
        and (new.approved_total is distinct from old.approved_total
             or (old.edited_from is not null and new.edited_from is null and new.est_total <> old.edited_from)))
  execute function public.fin_sub_price_check();

-- Someone set the price another way (edited it, or recorded a renewal), or cancelled it: nothing left to ask.
create or replace function public.fin_sub_price_settled()
returns trigger language plpgsql as $$
begin
  new.price_ask := null; new.price_ask_from := null;
  return new;
end$$;
drop trigger if exists fin_sub_price_settled on public.fin_subscriptions;
create trigger fin_sub_price_settled before update on public.fin_subscriptions for each row
  when (old.price_ask is not null and (new.amount is distinct from old.amount or new.status <> 'active'))
  execute function public.fin_sub_price_settled();

-- The answer. p_price is the price that was on screen, so nobody agrees to a newer one they haven't seen.
create or replace function public.fin_sub_price_answer(p_id uuid, p_price numeric, p_update boolean)
returns void language plpgsql security definer set search_path = public as $$
declare s public.fin_subscriptions;
begin
  if not public.fin_can('manage_subscriptions') then raise exception 'You can''t change subscriptions.'; end if;
  select * into s from public.fin_subscriptions where id = p_id for update;
  if not found then raise exception 'Not found.'; end if;
  if s.price_ask is distinct from p_price or p_price is null then raise exception 'This was already answered or changed again. Reload the page.'; end if;
  insert into public.fin_subscription_events (sub_id, kind, amount, note, purchase_id, actor_id)
  values (p_id, case when p_update then 'changed' else 'price_kept' end, s.price_ask,
          case when p_update then format('cost $%s → $%s, because the purchase changed', s.amount, s.price_ask)
               else format('Stays $%s. The purchase changed to $%s.', s.amount, s.price_ask) end, s.price_ask_from, auth.uid());
  if p_update then update public.fin_subscriptions set amount = s.price_ask where id = p_id;
  else update public.fin_subscriptions set price_ask = null, price_ask_from = null where id = p_id; end if;
end$$;
revoke all on function public.fin_sub_price_answer(uuid, numeric, boolean) from public, anon;
grant execute on function public.fin_sub_price_answer(uuid, numeric, boolean) to authenticated;

notify pgrst, 'reload schema';
