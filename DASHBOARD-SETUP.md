# My Dashboard and Team Dashboard setup

1. In Supabase → SQL editor, run `supabase/migrations/0097_dashboard.sql` (after 0096) **before** the code goes live.
   Safe to run twice. If 0085 or 0092 is ever run again, run 0097 again after it.
2. No new packages and no new environment variables. Phone alerts use ntfy and email uses Resend, as in the other apps.
3. Commit and push. Open the portal and click the left edge, or swipe right on a phone.

## Who can do what (defaults, change them in Settings → Permissions → Dashboards)

| Role | Own dashboard | See the Team Dashboard | Share widgets they made | Edit and publish the team page |
| --- | --- | --- | --- | --- |
| Lead, Finance Lead, Team Admin | yes | yes | yes | yes |
| Mentor, Business Mentor | yes | yes | yes | yes |
| Team Captain | yes | yes | yes | yes |
| Sub-Team Lead | yes | yes | yes | no |
| Student | yes | yes | yes | no |
| Parent only | yes | yes | no | no |

A widget only shows what the person looking at it may already see in that app. The Team Dashboard says so in Edit,
for example when a money graph won't show for students.

## Alerts

- A running timer or a countdown is handed to ntfy ahead of time, so it buzzes on time with the portal closed.
  Pausing or resetting takes it back. ntfy holds messages for up to 3 days; later ones are handed over by the background job.
- Number alerts ("batteries ready below 4") are looked at when the background job runs (30 minutes unless a Lead changed it).
- Team alerts reach members who left them on in Settings → My Notifications → Dashboards → More.

## Try it

1. As a student: Edit, drag a widget by its bar, pull its corner, add a Graph, press Done, reload.
2. Change S / M / L. Phones start on Small, computers on Medium; each device type keeps its own size and layout.
3. As a captain: Team → Edit → add an Announcement marked important → Publish.
4. On a real phone: start a one-minute timer with "Alert my phone" on, lock the phone, and wait.
