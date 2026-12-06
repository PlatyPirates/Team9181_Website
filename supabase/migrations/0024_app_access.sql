-- 0024: Finances and Purchases become opt-in for students.
--
-- Each app gets an "Open app" permission (open_app). It is the master switch:
-- without it, every other permission in that app is off too. Mentors, Leads and
-- parents get it by default; students and student leaders don't, so a student
-- needs a per-person grant (or a Team Admin turning it on for the whole role).
--
-- Who can grant it: a new "Student access" permission (grant_access), on by
-- default for Leads, the Finance Lead, Business Mentors and Team Admins. It lets
-- them turn open_app on or off for students only, from each app's
-- Student access page. The full permission grid still needs manage_permissions.
--
-- Run after 0014_purchases.sql. Safe to run more than once.

-- ============================================================
-- 1. New permissions
-- ============================================================
insert into public.fin_perms (key, label, description, grp, sort) values
  ('open_app',     'Open app',       'See Finances in the app list and open it. Without it, every other Finances permission is off', 'seeing', 5),
  ('grant_access', 'Student access', 'Let individual students open Finances', 'running', 105)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;
update public.fin_perms
   set description = 'See the season Sankey, tiles and charts by group'
 where key = 'view_summary';

insert into public.pur_perms (key, label, description, grp, sort) values
  ('open_app',     'Open app',       'See Purchases in the app list and open it. Without it, every other Purchases permission is off', 'seeing', 5),
  ('grant_access', 'Student access', 'Let individual students open Purchases', 'running', 115)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

-- open_app: everyone but students. grant_access: Leads, Finance Lead, Business Mentors, Team Admins.
insert into public.fin_role_defaults (role_key, perm)
select r, p from (values
  ('mentor','open_app'), ('mentor_business','open_app'), ('parent','open_app'),
  ('lead','open_app'), ('lead_finance','open_app'), ('team_admin','open_app'),
  ('mentor_business','grant_access'), ('lead','grant_access'), ('lead_finance','grant_access'), ('team_admin','grant_access')
) as v(r, p)
on conflict do nothing;

insert into public.pur_role_defaults (role_key, perm)
select r, p from (values
  ('mentor','open_app'), ('mentor_business','open_app'), ('parent','open_app'),
  ('lead','open_app'), ('lead_finance','open_app'), ('team_admin','open_app'),
  ('mentor_business','grant_access'), ('lead','grant_access'), ('lead_finance','grant_access'), ('team_admin','grant_access')
) as v(r, p)
on conflict do nothing;

-- ============================================================
-- 2. open_app gates every other permission
-- ============================================================
-- One permission for one person, from their override or their role default.
create or replace function public.fin_has(want text, p public.profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select o.allow from public.fin_perm_overrides o
      where o.user_id = p.id and o.perm = want
        and (o.expires_on is null or o.expires_on >= current_date)),
    exists (select 1 from public.fin_role_defaults d
             where d.role_key = public.funding_role_key(p) and d.perm = want));
$$;

create or replace function public.fin_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else public.fin_has('open_app', p) and (want = 'open_app' or public.fin_has(want, p))
    end
    from public.profiles p where p.id = uid
  ), false);
$$;

-- Same as fin_has, plus the "who can submit" switch: in 'selected' mode a plain
-- student submits only with a per-person override.
create or replace function public.pur_has(want text, p public.profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select o.allow from public.pur_perm_overrides o
      where o.user_id = p.id and o.perm = want
        and (o.expires_on is null or o.expires_on >= current_date)),
    case when want = 'submit' and public.funding_role_key(p) = 'student'
              and (select submit_mode from public.pur_settings limit 1) = 'selected' then false
         else exists (select 1 from public.pur_role_defaults d
                       where d.role_key = public.funding_role_key(p) and d.perm = want) end);
$$;

create or replace function public.pur_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else public.pur_has('open_app', p) and (want = 'open_app' or public.pur_has(want, p))
    end
    from public.profiles p where p.id = uid
  ), false);
$$;

-- ============================================================
-- 3. Grantors may set open_app for students (and only that)
-- ============================================================
create or replace function public.is_student(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = uid and role = 'student');
$$;

drop policy if exists "grantors read student access" on public.fin_perm_overrides;
create policy "grantors read student access" on public.fin_perm_overrides for select
  using (perm = 'open_app' and public.fin_can('grant_access'));
drop policy if exists "grantors set student access" on public.fin_perm_overrides;
create policy "grantors set student access" on public.fin_perm_overrides for all
  using (perm = 'open_app' and public.fin_can('grant_access') and public.is_student(user_id))
  with check (perm = 'open_app' and public.fin_can('grant_access') and public.is_student(user_id));

drop policy if exists "grantors read student access" on public.pur_perm_overrides;
create policy "grantors read student access" on public.pur_perm_overrides for select
  using (perm = 'open_app' and public.pur_can('grant_access'));
drop policy if exists "grantors set student access" on public.pur_perm_overrides;
create policy "grantors set student access" on public.pur_perm_overrides for all
  using (perm = 'open_app' and public.pur_can('grant_access') and public.is_student(user_id))
  with check (perm = 'open_app' and public.pur_can('grant_access') and public.is_student(user_id));
