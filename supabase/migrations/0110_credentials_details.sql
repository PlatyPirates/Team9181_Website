-- 0110: Any extra info about an account in Team Credentials, as a list of names and values, 6-digit codes, and its payments and dates.
-- Run after 0109. Safe to run more than once. If 0109 is ever run again, run this file again after it.
--
-- Each detail is hidden or not. Hidden values, and the setup key for 6-digit codes, are encrypted with the password in Supabase
-- Vault. The codes are worked out here in the database, so someone who may only see an account gets the code and never the setup key.
-- Details that aren't hidden aren't encrypted; only people who can open the account see them.
--
-- Payments and expiry dates live in Finances > Subscriptions & Renewals (0039). An account points at one there, so the reminders,
-- the Ledger and asking for the renewal in Purchases all work as they do now, and the Calendar shows the dates (fin_due).

-- ============================================================
-- 1. New columns
-- ============================================================
alter table public.cred_items
  add column if not exists sub_id uuid references public.fin_subscriptions(id) on delete set null, -- what it costs and when it renews
  add column if not exists details jsonb not null default '[]',      -- [{label, hidden, value}], in order; a hidden one has no value here
  add column if not exists has_totp boolean not null default false,
  add column if not exists part_changed jsonb not null default '{}'; -- when each hidden part got the value it has now

-- Which part a line in the history is about, so a new password doesn't clear a warning about an old API key.
alter table public.cred_log add column if not exists part text;
update public.cred_log set part = case detail when 'private key' then 'key' when 'private notes' then 'notes' when 'password' then 'password' end
where part is null and action in ('viewed', 'copied') and detail in ('password', 'private key', 'private notes');

/* The parts of an item that hold something hidden: password, key, notes, totp, field:<label>. */
create or replace function public.cred_parts(i public.cred_items)
returns text[] language sql immutable set search_path = public as $$
  select array_remove(array[case when i.has_password then 'password' end, case when i.has_key then 'key' end,
    case when i.has_notes then 'notes' end, case when i.has_totp then 'totp' end], null)
    || array(select 'field:' || (x ->> 'label') from jsonb_array_elements(i.details) x where (x ->> 'hidden')::boolean);
$$;

create or replace function public.cred_part_name(p text)
returns text language sql immutable as $$
  select case when p like 'field:%' then substr(p, 7) when p = 'key' then 'private key' when p = 'notes' then 'private notes'
    when p = 'totp' then 'setup key for 6-digit codes' else p end;
$$;

/* People who have seen a part as it is now, and can't open the item any more. A 6-digit code is only good for seconds, so it doesn't count. */
create or replace function public.cred_lost(i public.cred_items)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', x.who, 'parts', x.what) order by x.who), '[]') from (
    select l.member_name as who, array_agg(distinct public.cred_part_name(p)) as what
    from unnest(public.cred_parts(i)) p
    join public.cred_log l on l.item_id = i.id
      and l.at >= coalesce((i.part_changed ->> p)::timestamptz, i.secret_changed_at)
      and (l.action in ('added', 'opened', 'changed', 'exported') or (l.action in ('viewed', 'copied') and l.part = p))
    where l.member_id is null or public.cred_level(i.id, l.member_id) is null
    group by l.member_name) x;
$$;

-- ============================================================
-- 2. 6-digit codes (TOTP, RFC 6238)
-- ============================================================
/* t: {"secret": base32, "digits": 6, "period": 30, "algorithm": "SHA1"} */
create or replace function public.cred_totp(t jsonb, p_at timestamptz default clock_timestamp())
returns text language plpgsql immutable set search_path = public as $$
declare
  s text := t ->> 'secret'; bits text := ''; k bytea := ''; msg bytea; h bytea; o int; n bigint; c text; b int;
  digits int := coalesce((t ->> 'digits')::int, 6); period int := coalesce((t ->> 'period')::int, 30);
begin
  foreach c in array regexp_split_to_array(s, '') loop
    bits := bits || (position(c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567') - 1)::bit(5)::text;
  end loop;
  for b in 0 .. length(bits) / 8 - 1 loop
    k := k || decode(lpad(to_hex(substr(bits, b * 8 + 1, 8)::bit(8)::int), 2, '0'), 'hex');
  end loop;
  msg := decode(lpad(to_hex(floor(extract(epoch from p_at) / period)::bigint), 16, '0'), 'hex');
  h := extensions.hmac(msg, k, lower(coalesce(t ->> 'algorithm', 'SHA1')));
  o := get_byte(h, length(h) - 1) & 15;
  n := ((get_byte(h, o) & 127)::bigint << 24) | (get_byte(h, o + 1) << 16) | (get_byte(h, o + 2) << 8) | get_byte(h, o + 3);
  return lpad((n % (10 ^ digits)::bigint)::text, digits, '0');
end $$;

/* The code to type in now, and how many seconds it's good for. */
create or replace function public.cred_code(p_item uuid, p_copy boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t jsonb; period int; ttl text; at timestamptz := clock_timestamp();
begin
  if public.cred_level(p_item, auth.uid()) is null then raise exception 'You don''t have access to that.'; end if;
  t := public.cred_secret(p_item) -> 'totp';
  if coalesce(t ->> 'secret', '') = '' then raise exception 'There are no 6-digit codes set up for this.'; end if;
  period := coalesce((t ->> 'period')::int, 30);
  select title into ttl from public.cred_items where id = p_item;
  perform public.cred_note(p_item, ttl, case when p_copy then 'copied' else 'viewed' end, '6-digit code');
  return jsonb_build_object('code', public.cred_totp(t, at), 'left', period - floor(extract(epoch from at))::bigint % period);
end $$;

-- ============================================================
-- 3. Payments and dates
-- ============================================================
/* Same rule as reading Subscriptions & Renewals in Finances. */
create or replace function public.cred_sees_sub(p_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.fin_can('view_detail') or public.fin_can('manage_subscriptions') or p_owner = auth.uid();
$$;

/* For the Calendar: payments, renewals and expiry dates between two days. Shows people the ones they can see in Finances, and the
   ones on an account they can open. Ones that renew by themselves repeat; the others show only the next date. */
create or replace function public.fin_due(p_from date, p_to date)
returns table (id text, title text, due_on date, url text, overdue boolean)
language sql stable security definer set search_path = public as $$
  with s as (
    select b.*, public.cred_sees_sub(b.owner_id) as money,
      (select i.id from public.cred_items i where i.sub_id = b.id and public.cred_level(i.id, auth.uid()) is not null order by i.title limit 1) as item
    from public.fin_subscriptions b
    where b.status = 'active' and b.next_due is not null and public.is_active_member()
  )
  select s.id || ':' || d.on_day,
    s.name || case when s.kind = 'renewal' and not s.auto_renew then ' expires' when s.auto_renew then ' renews' else ' payment due' end
      || case when s.money and s.amount > 0 then ' ($' || trim(to_char(s.amount, 'FM999,999,990.00')) || ')' else '' end,
    d.on_day,
    case when s.item is not null then '/portal/credentials?open=' || s.item else '/portal/finances/subscriptions/' || s.id end,
    not s.auto_renew and d.on_day < (now() at time zone 'America/Chicago')::date
  from s
  cross join lateral (
    select public.fin_sub_advance(s.next_due, n * s.cycle_months) as on_day from generate_series(0, case when s.auto_renew then 400 else 0 end) n
  ) d
  where (s.money or s.item is not null) and d.on_day between p_from and least(p_to, p_from + 400)
  order by d.on_day, s.name;
$$;

/* For a subscription's page in Finances: the accounts it belongs to, if this person can open them. */
create or replace function public.cred_for_sub(p_sub uuid)
returns table (id uuid, title text) language sql stable security definer set search_path = public as $$
  select i.id, i.title from public.cred_items i where i.sub_id = p_sub and public.cred_level(i.id, auth.uid()) is not null order by i.title;
$$;

-- ============================================================
-- 4. Reading, with the new parts
-- ============================================================
create or replace function public.cred_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.cred_open() then return null; end if;
  return jsonb_build_object(
    'lead', public.is_lead(),
    'admin', public.is_team_admin(),
    'history', public.cred_sees_history(),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'kind', i.kind, 'title', i.title, 'category', i.category, 'username', i.username, 'url', i.url, 'about', i.about,
        'audience', i.audience, 'has_password', i.has_password, 'has_key', i.has_key, 'has_notes', i.has_notes,
        'has_totp', i.has_totp, 'details', i.details,
        -- When it's paid or runs out is for everyone who can open the account. What it costs is for people who can see Finances.
        'pay', (select jsonb_build_object('id', b.id, 'name', b.name, 'kind', b.kind, 'cycle_months', b.cycle_months, 'next_due', b.next_due, 'auto_renew', b.auto_renew,
            'status', b.status, 'ends_on', b.ends_on, 'amount', case when public.cred_sees_sub(b.owner_id) then b.amount end) from public.fin_subscriptions b where b.id = i.sub_id),
        'changed_at', i.secret_changed_at, 'changed_by', (select coalesce(nullif(c.full_name, ''), c.username) from public.profiles c where c.id = i.secret_changed_by),
        'updated_at', i.updated_at, 'level', i.level,
        'people', case when i.level = 'manage' then coalesce((
          select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.username), 'can_edit', a.can_edit, 'active', p.status = 'active') order by p.full_name)
          from public.cred_access a join public.profiles p on p.id = a.member_id where a.item_id = i.id), '[]') end,
        'lost', case when i.level = 'manage' then public.cred_lost((select c from public.cred_items c where c.id = i.id)) end
      ) order by lower(i.category), lower(i.title))
      from (select x.*, public.cred_level(x.id, auth.uid()) as level from public.cred_items x) i
      where i.level is not null), '[]'),
    -- For the form: what's already in Finances, and whether this person can add there.
    'can_pay', public.fin_can('manage_subscriptions'),
    'subs', case when public.fin_can('view_detail') or public.fin_can('manage_subscriptions') then coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'next_due', b.next_due) order by lower(b.name)) from public.fin_subscriptions b where b.status = 'active'), '[]') else '[]' end,
    'members', case when public.is_lead() then coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.username), 'role', p.role, 'admin', p.is_team_admin) order by p.full_name)
      from public.profiles p where p.status = 'active'), '[]') end
  );
end $$;

/* As in 0109, and 'field:<label>' opens one hidden detail. The setup key for codes only comes with 'edit'. */
create or replace function public.cred_reveal(p_item uuid, p_part text, p_copy boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare lvl text := public.cred_level(p_item, auth.uid()); s jsonb; t text; v text;
begin
  if lvl is null then raise exception 'You don''t have access to that.'; end if;
  if p_part is null or (p_part not in ('password', 'key', 'notes', 'edit', 'old') and p_part not like 'field:%') then raise exception 'Unknown part.'; end if;
  if p_part in ('edit', 'old') and lvl = 'view' then raise exception 'You can see this, but not change it.'; end if;
  s := public.cred_secret(p_item);
  if s is null then raise exception 'The encrypted part of this is missing from Supabase Vault. Delete it and add it again.'; end if;
  if p_part like 'field:%' then
    select f ->> 'value' into v from jsonb_array_elements(coalesce(s -> 'fields', '[]')) f where f ->> 'label' = substr(p_part, 7);
    if v is null then raise exception 'That detail isn''t there any more. Close this and open it again.'; end if;
  end if;
  select title into t from public.cred_items where id = p_item;
  perform public.cred_note(p_item, t,
    case when p_part in ('edit', 'old') then 'opened' when p_copy then 'copied' else 'viewed' end,
    case p_part when 'edit' then 'to change it' when 'old' then 'earlier passwords' else public.cred_part_name(p_part) end);
  update public.cred_log set part = p_part where id = currval(pg_get_serial_sequence('public.cred_log', 'id')) and p_part not in ('edit', 'old');
  return case when p_part = 'edit' then s - 'old' when p_part = 'old' then coalesce(s -> 'old', '[]')
    when p_part like 'field:%' then to_jsonb(v) else to_jsonb(coalesce(s ->> p_part, '')) end;
end $$;

-- ============================================================
-- 5. Saving, with the new parts
-- ============================================================
/* The details from the form, tidied: {label, value, hidden}, no blank lines, a name for each, no name twice. */
create or replace function public.cred_pairs(j jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare out jsonb;
begin
  if j is null or jsonb_typeof(j) <> 'array' then return '[]'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('label', trim(coalesce(x ->> 'label', '')), 'value', trim(coalesce(x ->> 'value', '')), 'hidden', coalesce((x ->> 'hidden')::boolean, true)) order by n), '[]') into out
  from jsonb_array_elements(j) with ordinality as e(x, n) where trim(coalesce(x ->> 'value', '')) <> '';
  if exists (select 1 from jsonb_array_elements(out) x where x ->> 'label' = '') then raise exception 'Give every detail a name.'; end if;
  if exists (select 1 from jsonb_array_elements(out) x where length(x ->> 'label') > 60 or length(x ->> 'value') > 5000) then raise exception 'One of the details is too long.'; end if;
  if (select count(*) <> count(distinct lower(x ->> 'label')) from jsonb_array_elements(out) x) then raise exception 'Two details have the same name.'; end if;
  if jsonb_array_length(out) > 40 then raise exception 'That''s more than 40 details.'; end if;
  return out;
end $$;

create or replace function public.cred_save(p_id uuid, p_seen timestamptz, d jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); i public.cred_items; lvl text; was jsonb := '{}'; now_ jsonb; old jsonb := '[]'; sid uuid; f text; f2 jsonb; t jsonb;
  a text; b text; what text[] := '{}'; aud text := coalesce(d ->> 'audience', 'leads'); changed jsonb := '{}'; labels text[]; dets jsonb; plain jsonb; pay jsonb := d -> 'pay'; sub uuid;
  ttl text := trim(coalesce(d ->> 'title', '')); link text := trim(coalesce(d ->> 'url', ''));
begin
  if ttl = '' then raise exception 'Give it a name.'; end if;
  if length(ttl) > 120 then raise exception 'That name is too long (120 letters at most).'; end if;
  if link <> '' and link !~* '^[a-z][a-z0-9+.-]*://' then link := 'https://' || link; end if;
  if link <> '' and link !~* '^https?://' then raise exception 'The link has to start with http:// or https://.'; end if;
  if length(coalesce(d ->> 'key', '')) > 65536 or length(coalesce(d ->> 'notes', '')) > 65536 or length(coalesce(d ->> 'password', '')) > 2000 then
    raise exception 'That''s too long to keep here.';
  end if;

  if p_id is null then
    if not public.is_lead() then raise exception 'Only Leads can add accounts.'; end if;
    if aud = 'admins' and not public.is_team_admin() then raise exception 'Only a Team Admin can keep something to Team Admins.'; end if;
  else
    select * into i from public.cred_items where id = p_id for update;
    lvl := public.cred_level(p_id, me);
    if lvl is null then raise exception 'You don''t have access to that.'; end if;
    if lvl = 'view' then raise exception 'You can see this, but not change it.'; end if;
    if p_seen is distinct from i.updated_at then raise exception 'Someone else changed this while you had it open. Close it and open it again.'; end if;
    if aud <> i.audience and not public.is_team_admin() then raise exception 'Only a Team Admin can change which Leads see it.'; end if;
    was := public.cred_secret(p_id);
    if was is null then raise exception 'The encrypted part of this is missing from Supabase Vault. Delete it and add it again.'; end if;
    old := coalesce(was -> 'old', '[]');
  end if;

  -- Setup key for 6-digit codes: {secret, digits, period, algorithm}, or null.
  t := d -> 'totp';
  if t is null or jsonb_typeof(t) <> 'object' or coalesce(t ->> 'secret', '') = '' then t := null;
  else
    t := jsonb_build_object('secret', rtrim(upper(regexp_replace(t ->> 'secret', '[\s-]', '', 'g')), '='), 'digits', coalesce((t ->> 'digits')::int, 6),
      'period', coalesce((t ->> 'period')::int, 30), 'algorithm', upper(coalesce(t ->> 'algorithm', 'SHA1')));
    if t ->> 'secret' !~ '^[A-Z2-7]+$' or length(t ->> 'secret') not between 8 and 250 or (t ->> 'digits')::int not between 6 and 8 or (t ->> 'period')::int not between 10 and 300 or t ->> 'algorithm' not in ('SHA1', 'SHA256', 'SHA512') then
      raise exception 'That setup key doesn''t look right. It''s letters and the digits 2 to 7, shown beside the QR code under "can''t scan it?".';
    end if;
  end if;

  dets := public.cred_pairs(d -> 'details');
  plain := (select coalesce(jsonb_agg(case when (x ->> 'hidden')::boolean then x - 'value' else x end order by o), '[]') from jsonb_array_elements(dets) with ordinality as e(x, o));
  now_ := jsonb_build_object('password', coalesce(d ->> 'password', ''), 'key', coalesce(d ->> 'key', ''), 'notes', coalesce(d ->> 'notes', ''),
    'totp', t,
    'fields', (select coalesce(jsonb_agg(x - 'hidden' order by o), '[]') from jsonb_array_elements(dets) with ordinality as e(x, o) where (x ->> 'hidden')::boolean));
  labels := array(select x ->> 'label' from jsonb_array_elements(now_ -> 'fields') with ordinality as e(x, o) order by o);

  -- What replaced what. Replaced and removed values are kept, encrypted with the rest: the last 10.
  foreach f in array array['password', 'key', 'notes', 'totp'] loop
    a := coalesce(was ->> f, ''); b := coalesce(now_ ->> f, '');
    if a = b then continue; end if;
    what := what || public.cred_part_name(f);
    changed := changed || jsonb_build_object(f, now());
    if a <> '' and f <> 'notes' then old := jsonb_build_array(jsonb_build_object('part', f, 'value', case f when 'totp' then was #>> '{totp,secret}' else a end, 'until', now())) || old; end if;
  end loop;
  for f2 in select x from jsonb_array_elements(coalesce(was -> 'fields', '[]')) x loop
    select x ->> 'value' into b from jsonb_array_elements(now_ -> 'fields') x where x ->> 'label' = f2 ->> 'label';
    if b is distinct from f2 ->> 'value' then
      what := what || (f2 ->> 'label');
      changed := changed || jsonb_build_object('field:' || (f2 ->> 'label'), now());
      if f2 ->> 'value' <> '' then old := jsonb_build_array(jsonb_build_object('part', f2 ->> 'label', 'value', f2 ->> 'value', 'until', now())) || old; end if;
    end if;
  end loop;
  foreach f in array labels loop
    if not exists (select 1 from jsonb_array_elements(coalesce(was -> 'fields', '[]')) x where x ->> 'label' = f) then
      changed := changed || jsonb_build_object('field:' || f, now());
      if p_id is not null then what := what || f; end if;
    end if;
  end loop;
  select coalesce(jsonb_agg(x order by o), '[]') into old from jsonb_array_elements(old) with ordinality as e(x, o) where o <= 10;

  if p_id is null then
    sid := vault.create_secret(new_secret => (now_ || jsonb_build_object('old', old))::text);
    insert into public.cred_items (title, audience, secret_id, secret_changed_by, created_by) values (ttl, aud, sid, me, me) returning * into i;
  else
    if cardinality(what) > 0 then perform vault.update_secret(secret_id => i.secret_id, new_secret => (now_ || jsonb_build_object('old', old))::text); end if;
    if i.title <> ttl then what := what || format('name (was %s)', i.title); end if;
    if i.username <> trim(coalesce(d ->> 'username', '')) then what := what || 'username'::text; end if;
    if i.audience <> aud then what := what || case aud when 'admins' then 'now Team Admins only' else 'now all Leads' end; end if;
  end if;

  -- Payments and dates. No 'pay' in the form leaves it alone; null takes it off; {id} uses one in Finances; {amount, ...} adds one there.
  sub := i.sub_id;
  if d ? 'pay' then
    if jsonb_typeof(pay) <> 'object' then sub := null;
    elsif pay ? 'id' then
      sub := (pay ->> 'id')::uuid;
      if sub is distinct from i.sub_id and not exists (select 1 from public.fin_subscriptions b where b.id = sub and public.cred_sees_sub(b.owner_id)) then
        raise exception 'Pick something you can see in Finances.';
      end if;
    else
      if not public.fin_can('manage_subscriptions') then raise exception 'Adding a payment needs the Subscriptions permission in Finances.'; end if;
      if coalesce(pay ->> 'next_due', '') !~ '^\d{4}-\d\d-\d\d$' then raise exception 'Pick the date it''s paid next, or runs out.'; end if;
      if coalesce(pay ->> 'amount', '') !~ '^\d{1,9}(\.\d{1,2})?$' then raise exception 'Enter what it costs, like 20 or 11.98. Use 0 if it''s free.'; end if;
      if coalesce(pay ->> 'cycle_months', '') !~ '^\d{1,3}$' then raise exception 'Pick how often it''s paid.'; end if;
      insert into public.fin_subscriptions (name, kind, amount, cycle_months, next_due, auto_renew, owner_id, remind_days, account_login, manage_url, created_by)
      values (ttl, case when pay ->> 'kind' = 'renewal' then 'renewal' else 'subscription' end, (pay ->> 'amount')::numeric, (pay ->> 'cycle_months')::int, (pay ->> 'next_due')::date,
        coalesce((pay ->> 'auto_renew')::boolean, false), me, case when pay ->> 'kind' = 'renewal' then 30 else 7 end,
        nullif(trim(coalesce(d ->> 'username', '')), ''), nullif(left(link, 500), ''), me)
      returning id into sub;
      insert into public.fin_subscription_events (sub_id, kind, due_after, amount, note, actor_id)
      values (sub, 'added', (pay ->> 'next_due')::date, (pay ->> 'amount')::numeric, 'Set up in Team Credentials', me);
    end if;
    if p_id is not null and sub is distinct from i.sub_id then what := what || 'payments and dates'::text; end if;
  end if;

  update public.cred_items set
    kind = coalesce(d ->> 'kind', kind), title = ttl, category = trim(coalesce(d ->> 'category', '')), username = trim(coalesce(d ->> 'username', '')),
    url = link, about = trim(coalesce(d ->> 'about', '')), audience = aud, details = plain, sub_id = sub,
    has_password = now_ ->> 'password' <> '', has_key = now_ ->> 'key' <> '', has_notes = now_ ->> 'notes' <> '', has_totp = t is not null,
    -- Parts that have never been changed on their own go by the old date, so write that down before it moves.
    part_changed = (select coalesce(jsonb_object_agg(p, i.secret_changed_at), '{}') from unnest(public.cred_parts(i)) p) || i.part_changed || changed,
    secret_changed_at = case when changed ?| array['password', 'key'] then now() else secret_changed_at end,
    secret_changed_by = case when changed ?| array['password', 'key'] then me else secret_changed_by end,
    updated_at = now()
  where id = i.id;

  if p_id is null then perform public.cred_note(i.id, ttl, 'added');
  else perform public.cred_note(i.id, ttl, 'changed', case when cardinality(what) = 0 then 'details' else array_to_string(what, ', ') end); end if;
  return i.id;
end $$;

create or replace function public.cred_export()
returns jsonb language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  if not public.is_team_admin() then raise exception 'Only a Team Admin can download everything.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('title', i.title, 'category', i.category, 'username', i.username, 'url', i.url, 'about', i.about,
      'details', i.details,
      'pay', (select jsonb_build_object('name', b.name, 'amount', b.amount, 'cycle_months', b.cycle_months, 'next_due', b.next_due) from public.fin_subscriptions b where b.id = i.sub_id))
    || (public.cred_secret(i.id) - 'old') order by lower(i.category), lower(i.title)), '[]') into out from public.cred_items i;
  insert into public.cred_log (member_id, member_name, item_id, item_title, action, detail)
  select p.id, coalesce(nullif(p.full_name, ''), p.username), i.id, i.title, 'exported', 'in the download of everything'
  from public.cred_items i, public.profiles p where p.id = auth.uid();
  return out;
end $$;

-- ============================================================
-- 6. Who can call what
-- ============================================================
revoke all on function public.cred_parts(public.cred_items), public.cred_part_name(text), public.cred_lost(public.cred_items), public.cred_totp(jsonb, timestamptz),
  public.cred_pairs(jsonb), public.cred_sees_sub(uuid) from public, anon, authenticated;
revoke all on function public.cred_code(uuid, boolean), public.fin_due(date, date), public.cred_for_sub(uuid) from public, anon;
grant execute on function public.cred_code(uuid, boolean), public.fin_due(date, date), public.cred_for_sub(uuid) to authenticated;

notify pgrst, 'reload schema';
