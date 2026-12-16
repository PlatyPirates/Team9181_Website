-- Choose which Leads get outage emails (2026-12-16). Run after 0046. Safe to run more than once.
--
-- Stores who is left OUT, so a newly added Lead gets the emails until someone
-- unchecks them under Admin > Uptime & outages.

alter table public.site_monitor add column if not exists alert_skip uuid[] not null default '{}';

create or replace function public.site_monitor_alert(p_subject text, p_html text)
returns void language plpgsql security definer set search_path = public as $$
declare m public.site_monitor;
begin
  select * into m from public.site_monitor where id;
  if not m.alerts then return; end if;
  perform public.site_monitor_email(
    array(select email from public.profiles
           where role = 'lead' and status = 'active' and coalesce(email, '') <> '' and not (id = any (m.alert_skip))),
    p_subject, p_html);
end $$;
revoke execute on function public.site_monitor_alert(text, text) from public, anon, authenticated;

-- Replaces the two-argument version; leaving p_skip out keeps the current list.
drop function if exists public.set_site_monitor(boolean, boolean);
create or replace function public.set_site_monitor(p_enabled boolean, p_alerts boolean, p_skip uuid[] default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.is_lead(), false) then raise exception 'Only coaches and team admins can change the uptime monitor.'; end if;
  if p_alerts and p_skip is not null and not exists (
    select 1 from public.profiles
     where role = 'lead' and status = 'active' and coalesce(email, '') <> '' and not (id = any (p_skip))) then
    raise exception 'Pick at least one person, or turn outage emails off.';
  end if;
  update public.site_monitor
     set enabled = p_enabled, alerts = p_alerts, alert_skip = coalesce(p_skip, alert_skip), updated_by = auth.uid(), updated_at = now()
   where id;
  if not p_enabled then
    update public.site_monitor set request_id = null, fails = 0, first_fail_at = null where id;
    update public.site_incidents set ended_at = now() where ended_at is null;
  end if;
end $$;
revoke execute on function public.set_site_monitor(boolean, boolean, uuid[]) from public, anon;
grant execute on function public.set_site_monitor(boolean, boolean, uuid[]) to authenticated;
