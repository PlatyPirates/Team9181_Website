-- 0019: lock an account for 15 minutes after 15 wrong passwords in a row.
-- Only the server (service role) reads or writes this; members never see it.

create table if not exists public.login_attempts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  failed_count integer not null default 0,
  last_failed_at timestamptz,
  locked_until timestamptz,
  lock_count integer not null default 0,   -- locks in the current 24-hour window
  first_lock_at timestamptz                -- start of that window
);

alter table public.login_attempts enable row level security;
-- No policies: anon and signed-in users can't touch it. The service role bypasses RLS.

-- Count one wrong password. Locks the account once max_tries is reached.
-- Returns the lock end time (null if not locked) and how many times it has
-- been locked in the last 24 hours.
create or replace function public.record_failed_login(uid uuid, max_tries integer default 15, lock_minutes integer default 15)
returns table (locked_until timestamptz, recent_locks integer)
language plpgsql security definer set search_path = public as $$
declare r public.login_attempts;
begin
  insert into public.login_attempts as la (user_id, failed_count, last_failed_at)
  values (uid, 1, now())
  on conflict (user_id) do update
     set failed_count = la.failed_count + 1,
         last_failed_at = now()
  returning * into r;

  if r.failed_count >= max_tries then
    update public.login_attempts la
       set failed_count = 0,
           locked_until = now() + make_interval(mins => lock_minutes),
           lock_count = case when la.first_lock_at is null or la.first_lock_at < now() - interval '24 hours' then 1 else la.lock_count + 1 end,
           first_lock_at = case when la.first_lock_at is null or la.first_lock_at < now() - interval '24 hours' then now() else la.first_lock_at end
     where la.user_id = uid
     returning * into r;
    return query select r.locked_until, r.lock_count;
  else
    return query select null::timestamptz, 0;
  end if;
end;
$$;

-- A correct password clears the count (lock history is kept for the 24-hour window).
create or replace function public.clear_failed_logins(uid uuid)
returns void language sql security definer set search_path = public as $$
  update public.login_attempts set failed_count = 0, locked_until = null where user_id = uid;
$$;

revoke all on function public.record_failed_login(uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.clear_failed_logins(uuid) from public, anon, authenticated;
grant execute on function public.record_failed_login(uuid, integer, integer) to service_role;
grant execute on function public.clear_failed_logins(uuid) to service_role;
