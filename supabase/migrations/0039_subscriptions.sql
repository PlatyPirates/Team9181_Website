-- ============================================================
-- 0039 Subscriptions & Renewals
-- ============================================================
-- A Finances tab that tracks recurring costs: monthly/yearly subscriptions
-- (e.g. Claude, CAD seats) and longer renewals (domain, licenses, memberships).
--   * Existing ones are added by hand in Finances > Subscriptions.
--   * New ones are asked for in Purchases: a request marked "Subscription" or
--     "Renewal" carries the extra details, and when it's approved a trigger
--     creates (or renews) the subscription here.
--   * The background job emails / pushes reminders before each renewal
--     (lib/finance-subscriptions-notify.ts) and rolls auto-renewing ones forward.
-- Run after 0038_inventory.sql.

-- ------------------------------------------------------------ 1. Permission
insert into public.fin_perms (key, label, description, grp, sort) values
  ('manage_subscriptions', 'Subscriptions', 'Add, edit, renew and cancel subscriptions and renewals', 'working', 85)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

insert into public.fin_role_defaults (role_key, perm) values
  ('lead', 'manage_subscriptions'), ('mentor_business', 'manage_subscriptions'),
  ('lead_finance', 'manage_subscriptions'), ('team_admin', 'manage_subscriptions')
on conflict do nothing;

-- ------------------------------------------------------------ 2. Tables
create table if not exists public.fin_subscriptions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 160),
  kind text not null default 'subscription' check (kind in ('subscription','renewal')),
  vendor_id uuid references public.pur_vendors(id) on delete set null,
  vendor text,                                         -- free text when it isn't a Purchases vendor
  amount numeric(12,2) not null default 0 check (amount >= 0),   -- cost per billing cycle
  cycle_months int not null default 1 check (cycle_months between 1 and 120),
  next_due date,                                       -- next charge / renewal / expiry
  started_on date,
  auto_renew boolean not null default true,
  owner_id uuid references public.profiles(id) on delete set null,
  remind_days int not null default 14 check (remind_days between 0 and 180),
  account_login text,                                  -- which account/email it's under (never a password)
  manage_url text,
  method_id uuid references public.pur_methods(id) on delete set null,
  category_id uuid references public.fin_categories(id) on delete set null,
  fund_id uuid references public.fin_funds(id) on delete set null,
  status text not null default 'active' check (status in ('active','cancelled')),
  ends_on date,                                        -- cancelled: last day it works
  notes text,
  purchase_id uuid unique references public.pur_requests(id) on delete set null,  -- the request that started it
  reminded_for date,                                   -- next_due the last reminder was about
  reminded_stage smallint not null default 0,          -- 1 = "coming up" sent, 2 = "due today" sent
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists fin_subscriptions_due on public.fin_subscriptions(next_due) where status = 'active';

create table if not exists public.fin_subscription_events (
  id bigint generated always as identity primary key,
  sub_id uuid not null references public.fin_subscriptions(id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null check (kind in ('added','renewed','auto_renewed','cancelled','reactivated','changed')),
  due_before date,
  due_after date,
  amount numeric(12,2),
  note text,
  expense_id uuid references public.fin_expenses(id) on delete set null,
  purchase_id uuid references public.pur_requests(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null
);
create index if not exists fin_subscription_events_sub on public.fin_subscription_events(sub_id, at desc);

create or replace function public.fin_sub_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.status = 'active' then new.ends_on := null; end if;
  -- A new due date means a fresh round of reminders.
  if tg_op = 'UPDATE' and new.next_due is distinct from old.next_due then
    new.reminded_for := null; new.reminded_stage := 0;
  end if;
  return new;
end$$;
drop trigger if exists fin_sub_touch on public.fin_subscriptions;
create trigger fin_sub_touch before insert or update on public.fin_subscriptions
  for each row execute function public.fin_sub_touch();

drop trigger if exists fin_log on public.fin_subscriptions;
create trigger fin_log after insert or update or delete on public.fin_subscriptions
  for each row execute function public.fin_log();

-- d + n months (Jan 31 + 1 month = Feb 28/29).
create or replace function public.fin_sub_advance(d date, months int)
returns date language sql immutable as $$ select (d + make_interval(months => months))::date $$;

-- ------------------------------------------------------------ 3. Purchases: recurring requests
alter table public.pur_requests
  add column if not exists recurring text not null default 'none',
  add column if not exists sub_cycle_months int,
  add column if not exists sub_next_due date,
  add column if not exists sub_auto_renew boolean not null default true,
  add column if not exists sub_owner uuid references public.profiles(id) on delete set null,
  add column if not exists sub_remind_days int not null default 14,
  add column if not exists sub_account text,
  add column if not exists sub_manage_url text,
  add column if not exists sub_renews uuid references public.fin_subscriptions(id) on delete set null,
  add column if not exists sub_id uuid references public.fin_subscriptions(id) on delete set null;

do $$ begin
  alter table public.pur_requests add constraint pur_requests_recurring_chk check (recurring in ('none','subscription','renewal'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.pur_requests add constraint pur_requests_sub_cycle_chk check (sub_cycle_months is null or sub_cycle_months between 1 and 120);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.pur_requests add constraint pur_requests_sub_remind_chk check (sub_remind_days between 0 and 180);
exception when duplicate_object then null; end $$;

-- Requesters fill the recurring details; only the approval trigger links the subscription.
create or replace function public.pur_sub_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('pur.sys', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    new.sub_id := null;
  elsif new.sub_id is distinct from old.sub_id then
    raise exception 'The subscription link is set when the request is approved.';
  end if;
  if new.recurring = 'none' then
    new.sub_cycle_months := null; new.sub_next_due := null; new.sub_owner := null; new.sub_account := null;
    new.sub_manage_url := null; new.sub_renews := null; new.sub_auto_renew := true; new.sub_remind_days := 14;
  elsif new.sub_cycle_months is null and new.sub_renews is null then
    new.sub_cycle_months := case when new.recurring = 'renewal' then 12 else 1 end;
  end if;
  return new;
end$$;
drop trigger if exists pur_sub_guard on public.pur_requests;
create trigger pur_sub_guard before insert or update on public.pur_requests
  for each row execute function public.pur_sub_guard();

-- Approved (by people or as an emergency buy): create the subscription, or renew the one it names.
create or replace function public.fin_sub_from_purchase()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s public.fin_subscriptions;
  sid uuid;
  amt numeric := coalesce(new.approved_total, new.est_total, 0);
  prev text := coalesce(current_setting('pur.sys', true), '');
  vname text;
  label text := 'Approved in Purchases as P-' || lpad(new.num::text, 4, '0');
  nd date;
begin
  select name into vname from public.pur_vendors where id = new.vendor_id;
  if new.sub_renews is not null then
    select * into s from public.fin_subscriptions where id = new.sub_renews for update;
  end if;
  if s.id is not null then
    nd := coalesce(new.sub_next_due, public.fin_sub_advance(greatest(coalesce(s.next_due, current_date), current_date), coalesce(new.sub_cycle_months, s.cycle_months)));
    update public.fin_subscriptions set
      amount = amt, next_due = nd, cycle_months = coalesce(new.sub_cycle_months, cycle_months),
      auto_renew = new.sub_auto_renew, owner_id = coalesce(new.sub_owner, owner_id), remind_days = new.sub_remind_days,
      account_login = coalesce(new.sub_account, account_login), manage_url = coalesce(new.sub_manage_url, manage_url),
      vendor_id = coalesce(new.vendor_id, vendor_id), vendor = coalesce(vname, vendor),
      category_id = coalesce(new.category_id, category_id), fund_id = new.fund_id, status = 'active'
    where id = s.id;
    insert into public.fin_subscription_events (sub_id, kind, due_before, due_after, amount, note, purchase_id, actor_id)
    values (s.id, 'renewed', s.next_due, nd, amt, label, new.id, auth.uid());
    sid := s.id;
  else
    nd := coalesce(new.sub_next_due, public.fin_sub_advance(current_date, coalesce(new.sub_cycle_months, 12)));
    insert into public.fin_subscriptions (name, kind, vendor_id, vendor, amount, cycle_months, next_due, started_on, auto_renew,
      owner_id, remind_days, account_login, manage_url, category_id, fund_id, notes, purchase_id, created_by)
    values (new.title, new.recurring, new.vendor_id, vname, amt, coalesce(new.sub_cycle_months, 12), nd, current_date, new.sub_auto_renew,
      coalesce(new.sub_owner, new.requested_by), new.sub_remind_days, new.sub_account, new.sub_manage_url, new.category_id, new.fund_id,
      new.reason, new.id, new.requested_by)
    returning id into sid;
    insert into public.fin_subscription_events (sub_id, kind, due_after, amount, note, purchase_id, actor_id)
    values (sid, 'added', nd, amt, label, new.id, auth.uid());
  end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests set sub_id = sid where id = new.id;
  perform set_config('pur.sys', prev, true);
  return null;
end$$;
drop trigger if exists pur_sub_on_approve on public.pur_requests;
create trigger pur_sub_on_approve after update on public.pur_requests
  for each row
  when (new.status = 'approved' and old.status is distinct from 'approved' and new.recurring <> 'none' and new.sub_id is null)
  execute function public.fin_sub_from_purchase();

-- ------------------------------------------------------------ 4. Functions for the app
-- The "renews an existing one" list on the Purchases form (requesters can't read the table itself).
create or replace function public.fin_sub_pick_list()
returns table (id uuid, name text, kind text, vendor_id uuid, amount numeric, cycle_months int, next_due date,
               auto_renew boolean, owner_id uuid, remind_days int, account_login text, manage_url text,
               category_id uuid, fund_id uuid)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, s.kind, s.vendor_id, s.amount, s.cycle_months, s.next_due, s.auto_renew, s.owner_id, s.remind_days,
         s.account_login, s.manage_url, s.category_id, s.fund_id
    from public.fin_subscriptions s
   where s.status = 'active'
     and (public.pur_can('submit') or public.fin_can('view_detail') or public.fin_can('manage_subscriptions'))
   order by s.name;
$$;
revoke execute on function public.fin_sub_pick_list() from public, anon;
grant execute on function public.fin_sub_pick_list() to authenticated;

-- Delete (mistakes only; cancel is the normal way out). Goes around the Purchases guards for the links.
create or replace function public.fin_sub_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare prev text := coalesce(current_setting('pur.sys', true), '');
begin
  if not public.fin_can('manage_subscriptions') then raise exception 'You can''t delete subscriptions.'; end if;
  perform set_config('pur.sys', 'on', true);
  update public.pur_requests set sub_id = null where sub_id = p_id;
  update public.pur_requests set sub_renews = null where sub_renews = p_id;
  delete from public.fin_subscriptions where id = p_id;
  perform set_config('pur.sys', prev, true);
end$$;
revoke execute on function public.fin_sub_delete(uuid) from public, anon;
grant execute on function public.fin_sub_delete(uuid) to authenticated;

-- Background job (service role only): roll auto-renewing subscriptions past their date forward,
-- then hand back the reminders to send and mark them sent.
--   stage 1: "coming up" when today >= next_due - remind_days
--   stage 2: "due today / expired" on or after next_due, for ones that don't renew themselves
create or replace function public.fin_sub_alert_batch()
returns table (sub_id uuid, name text, kind text, amount numeric, next_due date, auto_renew boolean,
               cycle_months int, stage int, recipients uuid[])
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  today date := (now() at time zone 'America/Chicago')::date;
  r record;
  nd date;
  managers uuid[];
begin
  for r in select * from public.fin_subscriptions s
            where s.status = 'active' and s.auto_renew and s.next_due is not null and s.next_due < today for update loop
    nd := r.next_due;
    while nd < today loop nd := public.fin_sub_advance(nd, r.cycle_months); end loop;
    update public.fin_subscriptions set next_due = nd where id = r.id;
    insert into public.fin_subscription_events (sub_id, kind, due_before, due_after, amount, note)
    values (r.id, 'auto_renewed', r.next_due, nd, r.amount, 'Renewed automatically. Record the charge in the Ledger when the statement comes in.');
  end loop;

  select coalesce(array_agg(p.id), '{}') into managers
    from public.profiles p where p.status = 'active' and public.fin_can('manage_subscriptions', p.id);

  return query
  with due as (
    select s.*,
      case
        when not s.auto_renew and s.next_due <= today
             and not (s.reminded_for = s.next_due and s.reminded_stage >= 2) then 2
        when s.next_due >= today and s.next_due - s.remind_days <= today
             and s.reminded_for is distinct from s.next_due then 1
        else 0 end as st
    from public.fin_subscriptions s
    where s.status = 'active' and s.next_due is not null
  ), marked as (
    update public.fin_subscriptions f set reminded_for = d.next_due, reminded_stage = d.st
      from due d where f.id = d.id and d.st > 0
    returning f.id
  )
  select d.id, d.name, d.kind, d.amount, d.next_due, d.auto_renew, d.cycle_months, d.st,
         (select coalesce(array_agg(distinct x), '{}') from unnest(managers || d.owner_id) x where x is not null)
    from due d where d.st > 0 and d.id in (select id from marked);
end$$;
revoke execute on function public.fin_sub_alert_batch() from public, anon, authenticated;

-- ------------------------------------------------------------ 5. Alerts preference
alter table public.notification_prefs add column if not exists sub_email boolean not null default true;
alter table public.notification_prefs add column if not exists sub_push boolean not null default true;

-- ------------------------------------------------------------ 6. Row Level Security
alter table public.fin_subscriptions enable row level security;
alter table public.fin_subscription_events enable row level security;

drop policy if exists "read subscriptions" on public.fin_subscriptions;
create policy "read subscriptions" on public.fin_subscriptions for select using (
  public.fin_can('view_detail') or public.fin_can('manage_subscriptions') or owner_id = auth.uid());
drop policy if exists "add subscriptions" on public.fin_subscriptions;
create policy "add subscriptions" on public.fin_subscriptions for insert with check (public.fin_can('manage_subscriptions'));
drop policy if exists "change subscriptions" on public.fin_subscriptions;
create policy "change subscriptions" on public.fin_subscriptions for update
  using (public.fin_can('manage_subscriptions')) with check (public.fin_can('manage_subscriptions'));
-- No delete policy: use fin_sub_delete().

drop policy if exists "read subscription events" on public.fin_subscription_events;
create policy "read subscription events" on public.fin_subscription_events for select using (
  exists (select 1 from public.fin_subscriptions s where s.id = sub_id));
drop policy if exists "add subscription events" on public.fin_subscription_events;
create policy "add subscription events" on public.fin_subscription_events for insert with check (public.fin_can('manage_subscriptions'));
