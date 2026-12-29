-- 0109: Team Credentials (/portal/credentials): the team's shared accounts, passwords and private keys.
-- Run after 0108. Safe to run more than once.
--
-- Where things are kept:
--   cred_items    what an account is called, its link and username. No passwords.
--   vault.secrets the password, the private key and the private notes of each item, encrypted by Supabase Vault.
--                 The key that opens them is kept by Supabase outside this database, so a copy of the database can't be read.
--   cred_access   people an item is shared with by name.
--   cred_log      who added, opened, copied, changed or shared what.
--
-- Nobody can read these tables directly. Everything goes through the functions below, which check who is asking and
-- write the history in the same step, so a password can't be opened without a line in the history.
--
-- Who can do what:
--   Team Admins                 everything.
--   Leads                       everything on items for "All Leads"; on items for "Team Admins only", what they were given by name.
--   Anyone given an item        see it, and change it if they were given "can change".
--   The history                 Team Admins, and the Leads they pick (cred_history_access), for the items those Leads can manage.

create extension if not exists supabase_vault;

-- ============================================================
-- 1. Tables
-- ============================================================
create table if not exists public.cred_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'login' check (kind in ('login', 'key', 'note')),
  title text not null check (length(title) between 1 and 120),
  category text not null default '' check (length(category) <= 60),
  username text not null default '' check (length(username) <= 200),
  url text not null default '' check (url = '' or (url ~* '^https?://' and length(url) <= 1000)),
  about text not null default '' check (length(about) <= 2000),
  audience text not null default 'leads' check (audience in ('leads', 'admins')),
  secret_id uuid not null,                          -- vault.secrets.id
  has_password boolean not null default false,
  has_key boolean not null default false,
  has_notes boolean not null default false,
  secret_changed_at timestamptz not null default now(),
  secret_changed_by uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cred_access (
  item_id uuid not null references public.cred_items(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  can_edit boolean not null default false,
  granted_by uuid references public.profiles(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (item_id, member_id)
);
create index if not exists cred_access_member on public.cred_access (member_id);

-- Names are copied in, so the history still reads right after an item or an account is deleted.
create table if not exists public.cred_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  member_id uuid references public.profiles(id) on delete set null,
  member_name text not null default '',
  item_id uuid,
  item_title text not null default '',
  action text not null check (action in ('added', 'viewed', 'copied', 'opened', 'changed', 'shared', 'unshared', 'deleted', 'exported')),
  detail text not null default ''
);
create index if not exists cred_log_item on public.cred_log (item_id, at desc);
create index if not exists cred_log_at on public.cred_log (at desc);

-- Leads a Team Admin lets see the history.
create table if not exists public.cred_history_access (
  member_id uuid primary key references public.profiles(id) on delete cascade,
  granted_by uuid references public.profiles(id) on delete set null,
  granted_at timestamptz not null default now()
);

alter table public.cred_history_access enable row level security;
alter table public.cred_items enable row level security;
alter table public.cred_access enable row level security;
alter table public.cred_log enable row level security;
revoke all on public.cred_items, public.cred_access, public.cred_log, public.cred_history_access from anon, authenticated;

-- ============================================================
-- 2. Who can do what
-- ============================================================
/* 'manage' (change, share, delete), 'edit', 'view', or null for no access. */
create or replace function public.cred_level(p_item uuid, p_uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when p.role = 'lead' and (p.is_team_admin or i.audience = 'leads') then 'manage'
    when a.can_edit then 'edit'
    when a.member_id is not null then 'view'
  end
  from public.cred_items i
  join public.profiles p on p.id = p_uid and p.status = 'active'
  left join public.cred_access a on a.item_id = i.id and a.member_id = p.id
  where i.id = p_item;
$$;

/* Whether the app shows up for this person: Leads, and anyone who was given something. */
create or replace function public.cred_open()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_lead()
    or (public.is_active_member() and exists (select 1 from public.cred_access where member_id = auth.uid()));
$$;

/* Whether this person can see the history: Team Admins, and Leads one of them picked. */
create or replace function public.cred_sees_history()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_team_admin()
    or (public.is_lead() and exists (select 1 from public.cred_history_access where member_id = auth.uid()));
$$;

create or replace function public.cred_note(p_item uuid, p_title text, p_action text, p_detail text default '')
returns void language sql security definer set search_path = public as $$
  insert into public.cred_log (member_id, member_name, item_id, item_title, action, detail)
  select p.id, coalesce(nullif(p.full_name, ''), p.username), p_item, p_title, p_action, coalesce(p_detail, '')
  from public.profiles p where p.id = auth.uid();
$$;

/* The decrypted secret. Only the functions below call it, after checking who is asking. */
create or replace function public.cred_secret(p_item uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(s.decrypted_secret, '{}')::jsonb
  from public.cred_items i join vault.decrypted_secrets s on s.id = i.secret_id where i.id = p_item;
$$;

-- ============================================================
-- 3. Reading
-- ============================================================
/* Everything this person can see, without any passwords. */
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
        'changed_at', i.secret_changed_at, 'changed_by', (select coalesce(nullif(c.full_name, ''), c.username) from public.profiles c where c.id = i.secret_changed_by),
        'updated_at', i.updated_at, 'level', i.level,
        'people', case when i.level = 'manage' then coalesce((
          select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.username), 'can_edit', a.can_edit, 'active', p.status = 'active') order by p.full_name)
          from public.cred_access a join public.profiles p on p.id = a.member_id where a.item_id = i.id), '[]') end,
        -- People who have seen what's in there now, and can't open it any more.
        'lost', case when i.level = 'manage' then coalesce((
          select jsonb_agg(distinct l.member_name)
          from public.cred_log l
          where l.item_id = i.id and l.at >= i.secret_changed_at and l.action in ('added', 'viewed', 'copied', 'opened', 'changed', 'exported')
            and (l.member_id is null or public.cred_level(i.id, l.member_id) is null)), '[]') end
      ) order by lower(i.category), lower(i.title))
      from (select x.*, public.cred_level(x.id, auth.uid()) as level from public.cred_items x) i
      where i.level is not null), '[]'),
    'members', case when public.is_lead() then coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.username), 'role', p.role, 'admin', p.is_team_admin) order by p.full_name)
      from public.profiles p where p.status = 'active'), '[]') end
  );
end $$;

/*
 * Opens one part of an item and writes it in the history.
 * p_part: 'password', 'key' or 'notes'; 'edit' (all of it, for the form) and 'old' (what it was before) are for people who can change it.
 */
create or replace function public.cred_reveal(p_item uuid, p_part text, p_copy boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare lvl text := public.cred_level(p_item, auth.uid()); s jsonb; t text;
begin
  if lvl is null then raise exception 'You don''t have access to that.'; end if;
  if p_part is null or p_part not in ('password', 'key', 'notes', 'edit', 'old') then raise exception 'Unknown part.'; end if;
  if p_part in ('edit', 'old') and lvl = 'view' then raise exception 'You can see this, but not change it.'; end if;
  s := public.cred_secret(p_item);
  -- If the encrypted part went missing, say so: an empty form would save over it.
  if s is null then raise exception 'The encrypted part of this is missing from Supabase Vault. Delete it and add it again.'; end if;
  select title into t from public.cred_items where id = p_item;
  perform public.cred_note(p_item, t,
    case when p_part in ('edit', 'old') then 'opened' when p_copy then 'copied' else 'viewed' end,
    case p_part when 'edit' then 'to change it' when 'old' then 'earlier passwords' when 'key' then 'private key' when 'notes' then 'private notes' else p_part end);
  return case p_part when 'edit' then s - 'old' when 'old' then coalesce(s -> 'old', '[]') else to_jsonb(coalesce(s ->> p_part, '')) end;
end $$;

/* The history: one item's, or everything this person looks after. Deleted items show only to Team Admins. */
create or replace function public.cred_history(p_item uuid default null, p_before bigint default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.cred_sees_history() then raise exception 'Only Team Admins, and Leads they pick, can see the history.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from (
    select l.id, l.at, l.member_name as who, l.item_id, l.item_title as title, l.action, l.detail
    from public.cred_log l
    where (p_item is null or l.item_id = p_item) and (p_before is null or l.id < p_before)
      and (public.is_team_admin() or public.cred_level(l.item_id, auth.uid()) = 'manage')
    order by l.id desc limit 100) x), '[]');
end $$;

/* Leads who aren't Team Admins, and whether each can see the history. For Team Admins to pick from. */
create or replace function public.cred_history_people()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team_admin() then raise exception 'Only a Team Admin can pick who sees the history.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.username), 'on', a.member_id is not null) order by p.full_name)
    from public.profiles p left join public.cred_history_access a on a.member_id = p.id
    where p.role = 'lead' and not p.is_team_admin and p.status = 'active'), '[]');
end $$;

create or replace function public.cred_history_allow(p_member uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare n text;
begin
  if not public.is_team_admin() then raise exception 'Only a Team Admin can pick who sees the history.'; end if;
  select coalesce(nullif(full_name, ''), username) into n from public.profiles
    where id = p_member and (not p_on or (role = 'lead' and status = 'active'));
  if n is null then raise exception 'Only an active Lead can be given the history.'; end if;
  if p_on then
    insert into public.cred_history_access (member_id, granted_by) values (p_member, auth.uid()) on conflict do nothing;
  else
    delete from public.cred_history_access where member_id = p_member;
  end if;
  if found then perform public.cred_note(null, 'The history', case when p_on then 'shared' else 'unshared' end, 'with ' || n); end if;
end $$;

-- ============================================================
-- 4. Changing
-- ============================================================
/*
 * Adds an item (p_id null) or changes one. p_seen is updated_at as the form had it, so two people can't save over each other.
 * The form sends password, key and notes in full. The last 5 replaced passwords and keys are kept, encrypted with the rest.
 */
create or replace function public.cred_save(p_id uuid, p_seen timestamptz, d jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  i public.cred_items; lvl text; was jsonb := '{}'; now_ jsonb; old jsonb := '[]'; sid uuid; f text;
  secret_changed boolean; what text[] := '{}'; aud text := coalesce(d ->> 'audience', 'leads');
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
    lvl := public.cred_level(p_id, auth.uid());
    if lvl is null then raise exception 'You don''t have access to that.'; end if;
    if lvl = 'view' then raise exception 'You can see this, but not change it.'; end if;
    if p_seen is distinct from i.updated_at then raise exception 'Someone else changed this while you had it open. Close it and open it again.'; end if;
    if aud <> i.audience and not public.is_team_admin() then raise exception 'Only a Team Admin can change which Leads see it.'; end if;
    was := public.cred_secret(p_id);
    if was is null then raise exception 'The encrypted part of this is missing from Supabase Vault. Delete it and add it again.'; end if;
    old := coalesce(was -> 'old', '[]');
  end if;

  now_ := jsonb_build_object('password', coalesce(d ->> 'password', ''), 'key', coalesce(d ->> 'key', ''), 'notes', coalesce(d ->> 'notes', ''));
  foreach f in array array['password', 'key'] loop
    if coalesce(was ->> f, '') <> '' and was ->> f <> now_ ->> f then
      old := jsonb_build_array(jsonb_build_object('part', f, 'value', was ->> f, 'until', now())) || old;
    end if;
  end loop;
  select coalesce(jsonb_agg(x order by n), '[]') into old from jsonb_array_elements(old) with ordinality as o(x, n) where n <= 5;
  -- Only a new password or key makes the old one useless to people who saw it. New notes don't.
  secret_changed := coalesce(was ->> 'password', '') <> now_ ->> 'password' or coalesce(was ->> 'key', '') <> now_ ->> 'key';

  if p_id is null then
    sid := vault.create_secret(new_secret => (now_ || jsonb_build_object('old', old))::text);
    insert into public.cred_items (kind, title, category, username, url, about, audience, secret_id, has_password, has_key, has_notes, secret_changed_by, created_by)
    values (coalesce(d ->> 'kind', 'login'), ttl, trim(coalesce(d ->> 'category', '')), trim(coalesce(d ->> 'username', '')), link, trim(coalesce(d ->> 'about', '')), aud, sid,
            now_ ->> 'password' <> '', now_ ->> 'key' <> '', now_ ->> 'notes' <> '', auth.uid(), auth.uid())
    returning * into i;
    perform public.cred_note(i.id, i.title, 'added');
    return i.id;
  end if;

  if was ->> 'password' is distinct from now_ ->> 'password' then what := what || 'password'::text; end if;
  if was ->> 'key' is distinct from now_ ->> 'key' then what := what || 'private key'::text; end if;
  if was ->> 'notes' is distinct from now_ ->> 'notes' then what := what || 'private notes'::text; end if;
  if cardinality(what) > 0 then perform vault.update_secret(secret_id => i.secret_id, new_secret => (now_ || jsonb_build_object('old', old))::text); end if;
  if i.title <> ttl then what := what || format('name (was %s)', i.title); end if;
  if i.username <> trim(coalesce(d ->> 'username', '')) then what := what || 'username'::text; end if;
  if i.audience <> aud then what := what || case aud when 'admins' then 'now Team Admins only' else 'now all Leads' end; end if;
  if cardinality(what) = 0 then what := array['details']; end if;

  update public.cred_items set
    kind = coalesce(d ->> 'kind', kind), title = ttl, category = trim(coalesce(d ->> 'category', '')), username = trim(coalesce(d ->> 'username', '')),
    url = link, about = trim(coalesce(d ->> 'about', '')), audience = aud,
    has_password = now_ ->> 'password' <> '', has_key = now_ ->> 'key' <> '', has_notes = now_ ->> 'notes' <> '',
    secret_changed_at = case when secret_changed then now() else secret_changed_at end,
    secret_changed_by = case when secret_changed then auth.uid() else secret_changed_by end,
    updated_at = now()
  where id = p_id;
  perform public.cred_note(p_id, ttl, 'changed', array_to_string(what, ', '));
  return p_id;
end $$;

/* Shares an item with one person ('view' or 'edit'), or takes it away ('none'). */
create or replace function public.cred_share(p_item uuid, p_member uuid, p_level text)
returns void language plpgsql security definer set search_path = public as $$
declare t text; n text;
begin
  if public.cred_level(p_item, auth.uid()) is distinct from 'manage' then raise exception 'Only a Lead who looks after this can share it.'; end if;
  select title into t from public.cred_items where id = p_item;
  select coalesce(nullif(full_name, ''), username) into n from public.profiles where id = p_member and (status = 'active' or p_level = 'none');
  if n is null then raise exception 'That person doesn''t have an active account.'; end if;
  if p_level = 'none' then
    delete from public.cred_access where item_id = p_item and member_id = p_member;
    if found then perform public.cred_note(p_item, t, 'unshared', 'with ' || n); end if;
  elsif p_level in ('view', 'edit') then
    insert into public.cred_access (item_id, member_id, can_edit, granted_by) values (p_item, p_member, p_level = 'edit', auth.uid())
    on conflict (item_id, member_id) do update set can_edit = excluded.can_edit, granted_by = excluded.granted_by, granted_at = now();
    perform public.cred_note(p_item, t, 'shared', 'with ' || n || case p_level when 'edit' then ', can change it' else '' end);
  else
    raise exception 'Unknown level.';
  end if;
end $$;

create or replace function public.cred_delete(p_item uuid)
returns void language plpgsql security definer set search_path = public as $$
declare i public.cred_items;
begin
  if public.cred_level(p_item, auth.uid()) is distinct from 'manage' then raise exception 'Only a Lead who looks after this can delete it.'; end if;
  delete from public.cred_items where id = p_item returning * into i;
  delete from vault.secrets where id = i.secret_id;
  perform public.cred_note(i.id, i.title, 'deleted');
end $$;

/* Everything, readable, for a backup or to move to a password manager. Team Admins only. */
create or replace function public.cred_export()
returns jsonb language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  if not public.is_team_admin() then raise exception 'Only a Team Admin can download everything.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('title', i.title, 'category', i.category, 'username', i.username, 'url', i.url, 'about', i.about)
    || (public.cred_secret(i.id) - 'old') order by lower(i.category), lower(i.title)), '[]') into out from public.cred_items i;
  -- One line per item, so "has seen it and can't open it any more" counts a download too.
  insert into public.cred_log (member_id, member_name, item_id, item_title, action, detail)
  select p.id, coalesce(nullif(p.full_name, ''), p.username), i.id, i.title, 'exported', 'in the download of everything'
  from public.cred_items i, public.profiles p where p.id = auth.uid();
  return out;
end $$;

-- ============================================================
-- 5. Only signed-in people can call these, and the inside ones can't be called at all
-- ============================================================
revoke all on function public.cred_level(uuid, uuid), public.cred_note(uuid, text, text, text), public.cred_secret(uuid) from public, anon, authenticated;
revoke all on function public.cred_open(), public.cred_list(), public.cred_reveal(uuid, text, boolean), public.cred_history(uuid, bigint),
  public.cred_sees_history(), public.cred_history_people(), public.cred_history_allow(uuid, boolean),
  public.cred_save(uuid, timestamptz, jsonb), public.cred_share(uuid, uuid, text), public.cred_delete(uuid), public.cred_export() from public, anon;
grant execute on function public.cred_open(), public.cred_list(), public.cred_reveal(uuid, text, boolean), public.cred_history(uuid, bigint),
  public.cred_sees_history(), public.cred_history_people(), public.cred_history_allow(uuid, boolean),
  public.cred_save(uuid, timestamptz, jsonb), public.cred_share(uuid, uuid, text), public.cred_delete(uuid), public.cred_export() to authenticated;

notify pgrst, 'reload schema';
