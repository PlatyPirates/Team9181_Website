-- 0018: decline pending accounts.
-- A Lead can decline a pending signup from Admin. Declined accounts can't sign
-- in, and are deleted for good 30 days after they were declined (or sooner,
-- with "Delete now" in Admin). Deleting the auth user removes the profile too.

alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles
  add constraint profiles_status_check check (status in ('pending','active','disabled','declined'));

alter table public.profiles add column if not exists declined_at timestamptz;
alter table public.profiles add column if not exists declined_by uuid references public.profiles(id) on delete set null;

-- Deletes declined accounts older than 30 days. Returns how many it removed.
-- Admin calls this when a Lead opens the page; the daily job below also runs it.
create or replace function public.purge_declined_accounts()
returns integer language plpgsql security definer set search_path = public, auth as $$
declare n integer;
begin
  with gone as (
    delete from auth.users u
     using public.profiles p
     where p.id = u.id
       and p.status = 'declined'
       and p.declined_at < now() - interval '30 days'
    returning u.id
  )
  select count(*) into n from gone;
  return n;
end;
$$;

revoke all on function public.purge_declined_accounts() from public, anon, authenticated;
grant execute on function public.purge_declined_accounts() to service_role;

-- Daily clean-up at 09:15 UTC, if pg_cron is turned on (Database → Extensions).
-- Without it, declined accounts are still cleaned up whenever a Lead opens Admin.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'purge-declined-accounts';
    perform cron.schedule('purge-declined-accounts', '15 9 * * *', 'select public.purge_declined_accounts()');
  end if;
end;
$$;
