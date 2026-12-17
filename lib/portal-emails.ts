import "server-only";
import { TEAM_EMAIL } from "@/lib/team-contact";

/**
 * Branded emails the portal sends itself through Resend (the auth emails Supabase
 * sends live in supabase/templates/). Same look as those templates.
 */

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const FONT = "'Segoe UI',Helvetica,Arial,sans-serif";

function frame(preheader: string, body: string, footer: string) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:0;background-color:#f1e6cf;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f1e6cf;">
    <tr><td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
        <tr><td align="center" style="padding:0 0 20px 0;">
          <img src="https://www.team9181.org/Platy_Pirates%20Mascot_PNG.png" width="96" alt="Platy Pirates mascot" style="display:block;width:96px;height:auto;border:0;">
          <div style="font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:bold;color:#221d1b;padding-top:8px;">Platy Pirates</div>
          <div style="font-family:'Courier New',Courier,monospace;font-size:11px;letter-spacing:2px;color:#6b1e2a;padding-top:2px;">FRC TEAM No. 9181</div>
        </td></tr>
        <tr><td style="background-color:#fffdf8;border:1px solid #d9c7a3;border-radius:12px;padding:36px 36px 32px 36px;">${body}</td></tr>
        <tr><td align="center" style="padding:20px 24px 0 24px;font-family:${FONT};font-size:12px;line-height:1.6;color:#6e625a;">
          ${footer}<br>
          Questions? Email <a href="mailto:${TEAM_EMAIL}" style="color:#6b1e2a;">${TEAM_EMAIL}</a>.<br>
          <a href="https://www.team9181.org" style="color:#6b1e2a;">team9181.org</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/** Welcome email for an account a Lead created in Admin. */
export function welcomeEmail(x: { full_name: string; username: string; email: string; setPasswordUrl: string | null; loginUrl: string }) {
  const first = x.full_name.trim().split(/\s+/)[0] || x.username;
  const button = (href: string, text: string) => `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0;"><tr>
      <td align="center" bgcolor="#6b1e2a" style="border-radius:6px;">
        <a href="${esc(href)}" target="_blank" style="display:inline-block;padding:14px 32px;font-family:${FONT};font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:6px;">${text}</a>
      </td></tr></table>`;
  const body = `
    <div style="font-family:'Courier New',Courier,monospace;font-size:11px;letter-spacing:2px;color:#6b1e2a;text-transform:uppercase;">Member Portal</div>
    <h1 style="margin:8px 0 16px 0;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.2;color:#221d1b;">Welcome aboard, ${esc(first)}!</h1>
    <p style="margin:0 0 16px 0;font-family:${FONT};font-size:16px;line-height:1.6;color:#221d1b;">
      A team Lead just set up your Platy Pirates Member Portal account. It's active, so you can sign in right away.
    </p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px 0;"><tr>
      <td style="padding:10px 16px;border:1px solid #d9c9a8;border-radius:6px;background-color:#fbf6ea;font-family:${FONT};font-size:15px;line-height:1.5;color:#221d1b;">
        Your username: <strong style="font-family:'Courier New',Courier,monospace;font-size:16px;">${esc(x.username)}</strong><br>
        <span style="font-size:13px;color:#6e625a;">Sign in with this or ${esc(x.email)}.</span>
      </td></tr></table>
    ${
      x.setPasswordUrl
        ? `${button(x.setPasswordUrl, "Choose my password")}
    <p style="margin:0 0 16px 0;font-family:${FONT};font-size:14px;line-height:1.6;color:#221d1b;">
      This link works for a limited time. After that, sign in with the temporary password your Lead gives you,
      or use <a href="${esc(x.loginUrl.replace(/\/login$/, "/forgot-password"))}" style="color:#6b1e2a;">Forgot password</a> to get a new link.
    </p>`
        : `${button(x.loginUrl, "Sign in")}
    <p style="margin:0 0 16px 0;font-family:${FONT};font-size:14px;line-height:1.6;color:#221d1b;">
      Your Lead will give you a temporary password. Change it from your Profile after you sign in.
    </p>`
    }`;
  return {
    subject: "Welcome to the Platy Pirates Member Portal",
    html: frame(
      "Your Platy Pirates Member Portal account is ready.",
      body,
      "You're getting this because a team Lead created a portal account for this address.",
    ),
  };
}

/** "Your account has been approved" email for a member a Lead just approved. */
export function approvedEmail(x: { full_name: string; username: string; email: string; loginUrl: string }) {
  const first = x.full_name.trim().split(/\s+/)[0] || x.username;
  const body = `
    <div style="font-family:'Courier New',Courier,monospace;font-size:11px;letter-spacing:2px;color:#6b1e2a;text-transform:uppercase;">Member Portal</div>
    <h1 style="margin:8px 0 16px 0;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.2;color:#221d1b;">You're approved, ${esc(first)}!</h1>
    <p style="margin:0 0 16px 0;font-family:${FONT};font-size:16px;line-height:1.6;color:#221d1b;">
      A team Lead approved your Platy Pirates Member Portal account. You can sign in now.
    </p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px 0;"><tr>
      <td style="padding:10px 16px;border:1px solid #d9c9a8;border-radius:6px;background-color:#fbf6ea;font-family:${FONT};font-size:15px;line-height:1.5;color:#221d1b;">
        Your username: <strong style="font-family:'Courier New',Courier,monospace;font-size:16px;">${esc(x.username)}</strong><br>
        <span style="font-size:13px;color:#6e625a;">Sign in with this or ${esc(x.email)}.</span>
      </td></tr></table>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0;"><tr>
      <td align="center" bgcolor="#6b1e2a" style="border-radius:6px;">
        <a href="${esc(x.loginUrl)}" target="_blank" style="display:inline-block;padding:14px 32px;font-family:${FONT};font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:6px;">Sign in</a>
      </td></tr></table>
    <p style="margin:0;font-family:${FONT};font-size:14px;line-height:1.6;color:#221d1b;">
      Forgot your password? Use <a href="${esc(x.loginUrl.replace(/\/login$/, "/forgot-password"))}" style="color:#6b1e2a;">Forgot password</a> on the sign-in page.
    </p>`;
  return {
    subject: "Your Platy Pirates portal account is approved",
    html: frame("Your Member Portal account is approved. You can sign in now.", body, "You're getting this because you signed up for the Platy Pirates Member Portal."),
  };
}

/** Invite for someone who filled out a Join Us form: a link to sign up with their answers ready. */
export function recruitInviteEmail(x: { name: string; inviteUrl: string; invitedBy: string }) {
  const first = x.name.trim().split(/\s+/)[0] || "there";
  const body = `
    <div style="font-family:'Courier New',Courier,monospace;font-size:11px;letter-spacing:2px;color:#6b1e2a;text-transform:uppercase;">Member Portal</div>
    <h1 style="margin:8px 0 16px 0;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.2;color:#221d1b;">Welcome to the crew, ${esc(first)}!</h1>
    <p style="margin:0 0 16px 0;font-family:${FONT};font-size:16px;line-height:1.6;color:#221d1b;">
      Thanks for filling out our interest form. ${esc(x.invitedBy)} invited you to make your Platy Pirates Member Portal account,
      where you'll find the team calendar, training and everything else the team uses.
    </p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0;"><tr>
      <td align="center" bgcolor="#6b1e2a" style="border-radius:6px;">
        <a href="${esc(x.inviteUrl)}" target="_blank" style="display:inline-block;padding:14px 32px;font-family:${FONT};font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:6px;">Create my account</a>
      </td></tr></table>
    <p style="margin:0 0 16px 0;font-family:${FONT};font-size:14px;line-height:1.6;color:#221d1b;">
      Your name and email are already filled in. Once you sign in, your Profile can fill itself in from the answers on your interest form.
      This link works for 30 days.
    </p>`;
  return {
    subject: "Create your Platy Pirates portal account",
    html: frame(
      "You're invited to the Platy Pirates Member Portal.",
      body,
      "You're getting this because you filled out a Platy Pirates interest form.",
    ),
  };
}

/** Send one portal email through Resend. Never throws. */
export async function sendPortalEmail(to: string, subject: string, html: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key || !to) {
    if (!key) console.error("[portal-email] RESEND_API_KEY is not set, so no email was sent");
    return;
  }
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.PORTAL_FROM_EMAIL || "PlatyPirates Team 9181 <noreply@team9181.org>",
        to: [to],
        reply_to: TEAM_EMAIL,
        subject,
        html,
      }),
    });
    if (!r.ok) console.error("[portal-email] Resend failed for", to, r.status, await r.text());
  } catch (e) {
    console.error("[portal-email] send failed", e);
  }
}

/** Email a member that their account was approved. Never throws. */
export async function notifyApproved(p: { full_name: string | null; username: string; email: string | null }) {
  if (!p.email) return;
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.team9181.org").replace(/\/$/, "");
  const m = approvedEmail({ full_name: p.full_name ?? "", username: p.username, email: p.email, loginUrl: `${site}/portal/login` });
  await sendPortalEmail(p.email, m.subject, m.html);
}
