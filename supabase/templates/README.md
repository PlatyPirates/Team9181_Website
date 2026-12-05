# Supabase auth email templates

Copies of the email templates set in the Supabase dashboard, kept here for history.
Supabase does not read these files: after changing one, paste it into
Authentication → Emails → Templates (Source view) and save.

| File | Supabase template | Subject |
| --- | --- | --- |
| `confirm-signup.html` | Confirm sign up | Confirm your email for the Platy Pirates portal |
| `reset-password.html` | Reset password | Reset your Platy Pirates portal password |
| `change-email.html` | Change email address | Confirm your new Platy Pirates portal email |
| `invite-user.html` | Invite user | You're invited to the Platy Pirates portal |
| `magic-link.html` | Magic link or OTP | Your Platy Pirates sign-in link |
| `reauthentication.html` | Reauthentication | Your Platy Pirates verification code |

The portal doesn't send Invite, Magic link or Reauthentication emails today (Leads create
accounts directly and everyone signs in with a password); those templates are ready in case
it ever does, or if someone sends one from the Supabase dashboard.

Templates use Go template syntax: `{{ .ConfirmationURL }}`, `{{ .Email }}`, `{{ .NewEmail }}`,
`{{ .Token }}` (6-digit code), `{{ .TokenHash }}`, `{{ .RedirectTo }}` and `{{ .Data.full_name }}` (from signup metadata).

`confirm-signup.html` and `reset-password.html` link straight to team9181.org (no supabase.co hop):
`confirm-signup.html` → `{{ .RedirectTo }}?token_hash=...&type=email` (redirectTo = <site>/portal/auth/confirm).
`reset-password.html` links to `{{ .RedirectTo }}?token_hash=...&type=recovery`; the app always
passes `redirectTo = <site>/portal/auth/reset`, which must be in Authentication → URL Configuration →
Redirect URLs. That route verifies the token, so the link works on any device.

Emails are sent through custom SMTP (Resend), sender `noreply@team9181.org`.
