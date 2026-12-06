-- 0023: event reminders default to phone push on, email off.
-- Only touches members who haven't turned reminders on yet, so nobody's
-- working reminder setup changes. Safe to run more than once.
alter table public.notification_prefs alter column cal_reminder_email set default false;
alter table public.notification_prefs alter column cal_reminder_ntfy set default true;
update public.notification_prefs
   set cal_reminder_email = false, cal_reminder_ntfy = true
 where cal_reminders = false;
