-- Team Events: sign-up lists (SignUpGenius-style) and food orders.
-- Needs 0050_team_events.sql. Safe to run twice.
--
-- An event can have any number of sign-up lists ("Christmas party: food",
-- "Games"). Each list has slots ("Bring a side dish", need 4). People claim a
-- slot (with how many and a note). A slot can take orders: whoever claimed it
-- (or an organizer) sets when orders open and close, and people put in their
-- order in the app while it's open. A list can also take sign-ups from people
-- without a portal account through the event's guest link: they type a name.

create table if not exists public.evt_lists (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.evt_events(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 100),
  about text check (about is null or length(about) <= 1000),
  guests boolean not null default false,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists evt_lists_event on public.evt_lists (event_id);
-- When the list takes sign-ups (SirFelix 2026-12-19). Either can be empty.
alter table public.evt_lists add column if not exists opens_at timestamptz;
alter table public.evt_lists add column if not exists closes_at timestamptz;
-- Comment box on each sign-up ("What are you bringing?"); organizers can make it
-- required (SirFelix 2026-12-19).
alter table public.evt_lists add column if not exists note_required boolean not null default false;
alter table public.evt_lists add column if not exists note_prompt text check (note_prompt is null or length(note_prompt) <= 120);
do $$ begin
  alter table public.evt_lists add constraint evt_lists_window check (closes_at is null or opens_at is null or closes_at > opens_at);
exception when duplicate_object then null; end $$;

create table if not exists public.evt_slots (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.evt_lists(id) on delete cascade,
  event_id uuid not null references public.evt_events(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 120),
  about text check (about is null or length(about) <= 500),
  need int check (need is null or need between 1 and 1000),
  take_orders boolean not null default false,
  orders_open_at timestamptz,
  orders_close_at timestamptz,
  orders_note text check (orders_note is null or length(orders_note) <= 1000),
  orders_notified_at timestamptz,
  sort int not null default 0,
  check (orders_close_at is null or orders_open_at is null or orders_close_at > orders_open_at)
);
create index if not exists evt_slots_list on public.evt_slots (list_id);
create index if not exists evt_slots_orders on public.evt_slots (orders_close_at) where take_orders;

create table if not exists public.evt_claims (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null references public.evt_slots(id) on delete cascade,
  event_id uuid not null references public.evt_events(id) on delete cascade,
  member_id uuid references public.profiles(id) on delete cascade,
  guest_name text check (guest_name is null or length(trim(guest_name)) between 2 and 80),
  guest_key text,
  qty int not null default 1 check (qty between 1 and 100),
  note text check (note is null or length(note) <= 300),
  created_at timestamptz not null default now(),
  check (member_id is not null or (guest_name is not null and guest_key is not null))
);
create unique index if not exists evt_claims_member on public.evt_claims (slot_id, member_id) where member_id is not null;
create index if not exists evt_claims_event on public.evt_claims (event_id);

create table if not exists public.evt_orders (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null references public.evt_slots(id) on delete cascade,
  event_id uuid not null references public.evt_events(id) on delete cascade,
  member_id uuid references public.profiles(id) on delete cascade,
  guest_name text check (guest_name is null or length(trim(guest_name)) between 2 and 80),
  guest_key text,
  body text not null check (length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (member_id is not null or (guest_name is not null and guest_key is not null))
);
create unique index if not exists evt_orders_member on public.evt_orders (slot_id, member_id) where member_id is not null;
create unique index if not exists evt_orders_guest on public.evt_orders (slot_id, guest_key) where member_id is null;

-- Guest link: /e/<token>. Made when an organizer first copies it; can be reset.
alter table public.evt_events add column if not exists guest_token text unique;

-- ------------------------------------------------------------
-- Helpers
-- ------------------------------------------------------------
-- Runs a slot's orders: an organizer, or a member who claimed the slot.
create or replace function public.evt_slot_owner(p_slot uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.evt_slots s where s.id = p_slot and public.evt_manages(s.event_id, uid))
      or exists (select 1 from public.evt_claims c where c.slot_id = p_slot and c.member_id = uid);
$$;

create or replace function public.evt_list_open(l public.evt_lists)
returns boolean language sql stable as $$
  select (l.opens_at is null or now() >= l.opens_at) and (l.closes_at is null or now() < l.closes_at);
$$;

create or replace function public.evt_orders_open(s public.evt_slots)
returns boolean language sql stable as $$
  select s.take_orders and s.orders_open_at is not null and now() >= s.orders_open_at
     and (s.orders_close_at is null or now() < s.orders_close_at);
$$;

create or replace function public.evt_slot_taken(p_slot uuid)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(qty), 0)::int from public.evt_claims where slot_id = p_slot;
$$;

-- ------------------------------------------------------------
-- Members
-- ------------------------------------------------------------
create or replace function public.evt_claim(p_slot uuid, p_qty int default 1, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  s public.evt_slots;
  e public.evt_events;
  taken int;
  cid uuid;
begin
  select * into s from public.evt_slots where id = p_slot for update;
  if not found then raise exception 'That slot no longer exists.'; end if;
  select * into e from public.evt_events where id = s.event_id;
  if not public.evt_visible(e.id, me) or not public.evt_can('use', me) then raise exception 'You can''t sign up for this.'; end if;
  if e.status in ('done','cancelled','declined') then raise exception 'This event is closed.'; end if;
  if not public.evt_manages(e.id, me) and not (select public.evt_list_open(l) from public.evt_lists l where l.id = s.list_id) then
    raise exception 'This sign-up list isn''t open right now.';
  end if;
  if coalesce(p_qty, 1) < 1 or p_qty > 100 then raise exception 'Pick how many.'; end if;
  if (select note_required from public.evt_lists where id = s.list_id) and length(trim(coalesce(p_note, ''))) < 2 then
    raise exception 'Fill in: %', coalesce((select note_prompt from public.evt_lists where id = s.list_id), 'What are you bringing?');
  end if;
  select coalesce(sum(qty), 0) into taken from public.evt_claims where slot_id = p_slot and member_id is distinct from me;
  if s.need is not null and taken + coalesce(p_qty, 1) > s.need then
    raise exception 'Only % left for "%".', greatest(s.need - taken, 0), s.label;
  end if;
  insert into public.evt_claims (slot_id, event_id, member_id, qty, note)
  values (p_slot, e.id, me, coalesce(p_qty, 1), nullif(trim(coalesce(p_note, '')), ''))
  on conflict (slot_id, member_id) where member_id is not null
  do update set qty = excluded.qty, note = excluded.note
  returning id into cid;
  return jsonb_build_object('ok', true, 'id', cid);
end $$;

-- Remove a claim: your own, or anyone's if you organize the event.
create or replace function public.evt_unclaim(p_claim uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c public.evt_claims;
begin
  select * into c from public.evt_claims where id = p_claim;
  if not found then return jsonb_build_object('ok', true); end if;
  if c.member_id is distinct from auth.uid() and not public.evt_manages(c.event_id) then
    raise exception 'Only the organizers can remove someone else''s sign-up.';
  end if;
  delete from public.evt_claims where id = p_claim;
  return jsonb_build_object('ok', true, 'event_id', c.event_id);
end $$;

-- Slot owner: set the order window (both null = orders closed / not scheduled).
create or replace function public.evt_set_orders(p_slot uuid, p_open timestamptz, p_close timestamptz, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.evt_slots;
begin
  select * into s from public.evt_slots where id = p_slot;
  if not found then raise exception 'That slot no longer exists.'; end if;
  if not s.take_orders then raise exception 'This slot doesn''t take orders.'; end if;
  if not public.evt_slot_owner(p_slot) then raise exception 'Only the person running this slot, or an organizer, can open orders.'; end if;
  if p_open is not null and p_close is not null and p_close <= p_open then raise exception 'Orders close before they open.'; end if;
  update public.evt_slots
     set orders_open_at = p_open, orders_close_at = p_close,
         orders_note = nullif(trim(coalesce(p_note, '')), ''),
         -- a new opening time means a new heads-up
         orders_notified_at = case when p_open is distinct from s.orders_open_at then null else orders_notified_at end
   where id = p_slot;
  return jsonb_build_object('ok', true, 'event_id', s.event_id);
end $$;

create or replace function public.evt_order(p_slot uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  s public.evt_slots;
begin
  select * into s from public.evt_slots where id = p_slot;
  if not found then raise exception 'That slot no longer exists.'; end if;
  if not public.evt_visible(s.event_id, me) or not public.evt_can('use', me) then raise exception 'You can''t order for this event.'; end if;
  if not public.evt_orders_open(s) then
    raise exception 'Orders are closed. Talk to the person running "%".', s.label;
  end if;
  if length(trim(coalesce(p_body, ''))) = 0 then raise exception 'Type your order.'; end if;
  insert into public.evt_orders (slot_id, event_id, member_id, body)
  values (p_slot, s.event_id, me, left(trim(p_body), 1000))
  on conflict (slot_id, member_id) where member_id is not null
  do update set body = excluded.body, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.evt_order_delete(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.evt_orders;
  s public.evt_slots;
begin
  select * into o from public.evt_orders where id = p_order;
  if not found then return jsonb_build_object('ok', true); end if;
  select * into s from public.evt_slots where id = o.slot_id;
  if o.member_id = auth.uid() then
    if not public.evt_orders_open(s) then raise exception 'Orders are closed. Talk to the person running "%".', s.label; end if;
  elsif not public.evt_slot_owner(o.slot_id) then
    raise exception 'Only the person running this slot can remove someone else''s order.';
  end if;
  delete from public.evt_orders where id = p_order;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------
-- Guests (no portal account) through the event's guest link.
-- The web server passes p_key = sha256 of a random key kept in the guest's
-- browser, so they can change or remove only what they added.
-- ------------------------------------------------------------
create or replace function public.evt_guest_event(p_token text)
returns public.evt_events language sql stable security definer set search_path = public as $$
  select * from public.evt_events
   where guest_token = p_token and length(coalesce(p_token, '')) >= 20 and status in ('open','closed');
$$;
revoke execute on function public.evt_guest_event(text) from public, anon, authenticated;

-- Guest page. Returns null for an unknown link; otherwise a "state":
--   ok          lists open now (only those are returned)
--   not_yet     no guest list is open yet ("opens_at" = the next opening)
--   closed      every guest list has closed, or sign-ups ended
--   event_over  the event is done or cancelled
create or replace function public.evt_guest_view(p_token text, p_key text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  e public.evt_events;
  st text;
  next_open timestamptz;
  ev jsonb;
begin
  if length(coalesce(p_token, '')) < 20 then return null; end if;
  select * into e from public.evt_events where guest_token = p_token;
  if not found then return null; end if;
  ev := jsonb_build_object('title', e.title, 'starts_at', e.starts_at, 'ends_at', e.ends_at, 'all_day', e.all_day,
                           'location', e.location, 'summary', e.summary);
  if e.status in ('done','cancelled','declined') or e.ends_at < now() then
    return jsonb_build_object('state', 'event_over', 'event', ev, 'lists', '[]'::jsonb);
  end if;
  if e.status not in ('open','closed') then
    return jsonb_build_object('state', 'not_yet', 'event', ev, 'lists', '[]'::jsonb);
  end if;
  if not exists (select 1 from public.evt_lists l where l.event_id = e.id and l.guests and public.evt_list_open(l)) then
    select min(l.opens_at) into next_open from public.evt_lists l where l.event_id = e.id and l.guests and l.opens_at > now();
    st := case when next_open is not null then 'not_yet' else 'closed' end;
    return jsonb_build_object('state', st, 'opens_at', next_open, 'event', ev, 'lists', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'state', 'ok',
    'event', ev,
    'lists', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'title', l.title, 'about', l.about, 'closes_at', l.closes_at,
        'note_required', l.note_required, 'note_prompt', l.note_prompt,
        'slots', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', s.id, 'label', s.label, 'about', s.about, 'need', s.need,
            'taken', public.evt_slot_taken(s.id),
            'take_orders', s.take_orders, 'orders_open', public.evt_orders_open(s),
            'orders_open_at', s.orders_open_at, 'orders_close_at', s.orders_close_at, 'orders_note', s.orders_note,
            'claims', coalesce((
              select jsonb_agg(jsonb_build_object(
                'id', c.id,
                'name', coalesce(c.guest_name, (select coalesce(nullif(split_part(p.full_name, ' ', 1), ''), p.username) from public.profiles p where p.id = c.member_id)),
                'qty', c.qty, 'note', c.note,
                'mine', coalesce(p_key is not null and c.guest_key = p_key, false)) order by c.created_at)
                from public.evt_claims c where c.slot_id = s.id), '[]'::jsonb),
            'my_order', (select jsonb_build_object('id', o.id, 'name', o.guest_name, 'body', o.body)
                           from public.evt_orders o where o.slot_id = s.id and o.member_id is null and p_key is not null and o.guest_key = p_key)
          ) order by s.sort, s.label) from public.evt_slots s where s.list_id = l.id), '[]'::jsonb)
      ) order by l.sort, l.created_at)
      from public.evt_lists l where l.event_id = e.id and l.guests and public.evt_list_open(l)), '[]'::jsonb));
end $$;

create or replace function public.evt_guest_claim(p_token text, p_slot uuid, p_name text, p_qty int, p_note text, p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e public.evt_events;
  s public.evt_slots;
  taken int;
begin
  e := public.evt_guest_event(p_token);
  if e.id is null then raise exception 'This sign-up link isn''t active.'; end if;
  select s2.* into s from public.evt_slots s2 join public.evt_lists l on l.id = s2.list_id
   where s2.id = p_slot and s2.event_id = e.id and l.guests and public.evt_list_open(l) for update of s2;
  if not found then raise exception 'This sign-up list isn''t open right now.'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Type your name.'; end if;
  if length(coalesce(p_key, '')) <> 64 then raise exception 'Something went wrong. Reload the page.'; end if;
  if coalesce(p_qty, 1) < 1 or p_qty > 100 then raise exception 'Pick how many.'; end if;
  if (select note_required from public.evt_lists where id = s.list_id) and length(trim(coalesce(p_note, ''))) < 2 then
    raise exception 'Fill in: %', coalesce((select note_prompt from public.evt_lists where id = s.list_id), 'What are you bringing?');
  end if;
  if (select count(*) from public.evt_claims where event_id = e.id and member_id is null) >= 500 then
    raise exception 'This sign-up is full.';
  end if;
  select coalesce(sum(qty), 0) into taken from public.evt_claims where slot_id = p_slot;
  if s.need is not null and taken + coalesce(p_qty, 1) > s.need then
    raise exception 'Only % left for "%".', greatest(s.need - taken, 0), s.label;
  end if;
  insert into public.evt_claims (slot_id, event_id, guest_name, guest_key, qty, note)
  values (p_slot, e.id, left(trim(p_name), 80), p_key, coalesce(p_qty, 1), nullif(left(trim(coalesce(p_note, '')), 300), ''));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.evt_guest_unclaim(p_token text, p_claim uuid, p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e public.evt_events;
begin
  e := public.evt_guest_event(p_token);
  if e.id is null then raise exception 'This sign-up link isn''t active.'; end if;
  delete from public.evt_claims where id = p_claim and event_id = e.id and member_id is null and guest_key = p_key;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.evt_guest_order(p_token text, p_slot uuid, p_name text, p_body text, p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e public.evt_events;
  s public.evt_slots;
begin
  e := public.evt_guest_event(p_token);
  if e.id is null then raise exception 'This sign-up link isn''t active.'; end if;
  select s2.* into s from public.evt_slots s2 join public.evt_lists l on l.id = s2.list_id
   where s2.id = p_slot and s2.event_id = e.id and l.guests and public.evt_list_open(l);
  if not found then raise exception 'This sign-up list isn''t open right now.'; end if;
  if not public.evt_orders_open(s) then raise exception 'Orders are closed.'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Type your name.'; end if;
  if length(coalesce(p_key, '')) <> 64 then raise exception 'Something went wrong. Reload the page.'; end if;
  if length(trim(coalesce(p_body, ''))) = 0 then
    delete from public.evt_orders where slot_id = p_slot and member_id is null and guest_key = p_key;
    return jsonb_build_object('ok', true, 'removed', true);
  end if;
  insert into public.evt_orders (slot_id, event_id, guest_name, guest_key, body)
  values (p_slot, e.id, left(trim(p_name), 80), p_key, left(trim(p_body), 1000))
  on conflict (slot_id, guest_key) where member_id is null
  do update set body = excluded.body, guest_name = excluded.guest_name, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------
-- Row level security (writes go through the functions above or the server)
-- ------------------------------------------------------------
alter table public.evt_lists enable row level security;
alter table public.evt_slots enable row level security;
alter table public.evt_claims enable row level security;
alter table public.evt_orders enable row level security;

drop policy if exists "read lists" on public.evt_lists;
create policy "read lists" on public.evt_lists for select using (public.evt_visible(event_id));
drop policy if exists "read slots" on public.evt_slots;
create policy "read slots" on public.evt_slots for select using (public.evt_visible(event_id));
drop policy if exists "read claims" on public.evt_claims;
create policy "read claims" on public.evt_claims for select using (public.evt_visible(event_id));
drop policy if exists "read orders" on public.evt_orders;
create policy "read orders" on public.evt_orders for select
  using (member_id = auth.uid() or public.evt_slot_owner(slot_id) or public.evt_can('see_private'));

grant select on public.evt_lists, public.evt_slots to authenticated;
grant select (id, slot_id, event_id, member_id, guest_name, body, created_at, updated_at) on public.evt_orders to authenticated;
grant select (id, slot_id, event_id, member_id, guest_name, qty, note, created_at) on public.evt_claims to authenticated;
revoke all on public.evt_lists, public.evt_slots, public.evt_claims, public.evt_orders from anon;

grant execute on function public.evt_slot_owner(uuid, uuid), public.evt_slot_taken(uuid),
  public.evt_claim(uuid, int, text), public.evt_unclaim(uuid), public.evt_set_orders(uuid, timestamptz, timestamptz, text),
  public.evt_order(uuid, text), public.evt_order_delete(uuid) to authenticated;
revoke execute on function public.evt_guest_view(text, text), public.evt_guest_claim(text, uuid, text, int, text, text),
  public.evt_guest_unclaim(text, uuid, text), public.evt_guest_order(text, uuid, text, text, text) from public;
grant execute on function public.evt_guest_view(text, text), public.evt_guest_claim(text, uuid, text, int, text, text),
  public.evt_guest_unclaim(text, uuid, text), public.evt_guest_order(text, uuid, text, text, text) to anon, authenticated;
