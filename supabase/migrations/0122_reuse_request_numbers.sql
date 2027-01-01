-- Purchases: a cancelled request doesn't keep its number. The next request takes the lowest number that isn't in use.
-- Also covers deleted drafts and numbers that were skipped. A cancelled request still shows the number it had.
-- Run after 0121. Safe to run again. The code doesn't depend on it, so it can go before or after deploying.

-- Finds the number. It has to see every request, also those the person asking can't.
create or replace function public.pur_request_number()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('pur_requests.num')); -- two requests at the same moment can't get the same one
  select min(n) into new.num
    from generate_series(1, (select coalesce(max(num), 0) + 1 from public.pur_requests where status <> 'cancelled')) n
   where not exists (select 1 from public.pur_requests r where r.num = n and r.status <> 'cancelled');
  return new;
end$$;
revoke all on function public.pur_request_number() from public, anon, authenticated;

drop trigger if exists pur_request_number on public.pur_requests;
create trigger pur_request_number before insert on public.pur_requests
  for each row execute function public.pur_request_number();

-- Only one open request per number.
create unique index if not exists pur_requests_num on public.pur_requests(num) where status <> 'cancelled';

notify pgrst, 'reload schema';
