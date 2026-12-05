-- 0017: keep profiles.email in step with the sign-in email.
-- Members can change their sign-in email from Profile (Supabase sends a
-- confirmation link). When the change goes through, auth.users.email changes;
-- this copies it to profiles.email, which sign-in by email and alerts read.

create or replace function public.sync_profile_email()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is distinct from old.email and new.email is not null then
    update public.profiles set email = new.email where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function public.sync_profile_email();

-- Catch up anyone whose emails already differ.
update public.profiles p
   set email = u.email
  from auth.users u
 where u.id = p.id and u.email is not null and p.email is distinct from u.email;
