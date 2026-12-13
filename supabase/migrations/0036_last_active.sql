-- Who's online / last active for Leads (2026-12-09). Run after 0035. Safe to re-run.
-- "Online now" uses Supabase Realtime presence from the browser (no table).
-- "Last active" reads Supabase's own sign-in records: auth.users.last_sign_in_at
-- and each session's last token refresh (about hourly while a portal tab is open).

create or replace function public.member_last_active()
returns table (id uuid, full_name text, username text, role text, status text,
               last_sign_in_at timestamptz, last_active_at timestamptz, open_sessions int)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_lead() then raise exception 'Only coaches and team admins can see this.'; end if;
  return query
  select p.id, p.full_name, p.username, p.role::text, p.status::text,
         u.last_sign_in_at,
         greatest(u.last_sign_in_at, max(coalesce(s.refreshed_at, s.updated_at, s.created_at))) as last_active_at,
         count(s.id) filter (where s.not_after is null or s.not_after > now())::int as open_sessions
    from public.profiles p
    join auth.users u on u.id = p.id
    left join auth.sessions s on s.user_id = p.id
   where p.status in ('active', 'pending')
   group by p.id, p.full_name, p.username, p.role, p.status, u.last_sign_in_at
   order by last_active_at desc nulls last;
end $$;
revoke execute on function public.member_last_active() from public, anon;
grant execute on function public.member_last_active() to authenticated;
