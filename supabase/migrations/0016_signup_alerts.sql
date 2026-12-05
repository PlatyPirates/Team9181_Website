-- 0016: "New portal accounts" alerts.
-- Profile → Alerts gets a fourth choice, `signups`. Leads are emailed / pushed
-- when someone creates an account that is waiting for approval.
-- Turn it on for everyone who already has alert settings, and for new rows.

alter table public.notification_prefs
  alter column kinds set default array['student','mentor','sponsor','signups'];

update public.notification_prefs
   set kinds = array_append(kinds, 'signups'),
       updated_at = now()
 where not ('signups' = any(kinds));
