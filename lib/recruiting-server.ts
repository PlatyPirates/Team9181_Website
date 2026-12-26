import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { KIND_SINGULAR, type InquiryKind, type SourceMode } from "@/lib/recruiting";
import { topicFor } from "@/lib/alerts";

export interface NewInquiry {
  kind: InquiryKind;
  source: SourceMode;
  externalId?: string | null;
  name: string;
  email: string;
  phone?: string | null;
  organization?: string | null;
  message?: string | null;
  details: Record<string, string>;
  submittedAt?: string | null;
}

export type RecordResult =
  | { ok: true; id: string; duplicate: boolean; inquiry: NewInquiry }
  | { ok: false; error: string };

/** Save one submission. Every source (native form, Google Apps Script) goes through here. */
export async function recordInquiry(input: NewInquiry): Promise<RecordResult> {
  const admin = createAdminClient();

  if (input.externalId) {
    const { data: existing } = await admin
      .from("recruiting_inquiries")
      .select("id")
      .eq("external_id", input.externalId)
      .maybeSingle();
    if (existing) return { ok: true, id: existing.id as string, duplicate: true, inquiry: input };
  }

  const submitted = input.submittedAt ? new Date(input.submittedAt) : null;
  const { data, error } = await admin
    .from("recruiting_inquiries")
    .insert({
      kind: input.kind,
      source: input.source,
      external_id: input.externalId || null,
      name: input.name.slice(0, 200),
      email: input.email.slice(0, 320),
      phone: input.phone?.slice(0, 50) || null,
      organization: input.organization?.slice(0, 200) || null,
      message: input.message?.slice(0, 5000) || null,
      details: input.details,
      submitted_at: submitted && !isNaN(submitted.getTime()) ? submitted.toISOString() : new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error || !data) return { ok: false, error: error?.message ?? "Insert failed" };
  return { ok: true, id: data.id as string, duplicate: false, inquiry: input };
}

function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://www.team9181.org").replace(/\/$/, "");
}

interface Recipient {
  email: string;
  full_name: string;
  wants_email: boolean;
  wants_push: boolean;
  ntfy_topic: string | null;
  kinds: string[];
}

async function recipientsFor(kind: InquiryKind | "signups"): Promise<Recipient[]> {
  const admin = createAdminClient();
  const { data: leads } = await admin
    .from("profiles")
    .select("id, email, full_name")
    .eq("role", "lead")
    .eq("status", "active");
  if (!leads?.length) return [];
  const { data: prefs } = await admin
    .from("notification_prefs")
    .select("*")
    .in("user_id", leads.map((l) => l.id));
  const byId = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));
  return leads
    .map((l) => {
      const p = byId.get(l.id as string);
      return {
        email: l.email as string,
        full_name: l.full_name as string,
        // Leads who never opened their alert settings still get email.
        wants_email: (p?.join_email ?? p?.email_alerts) !== false, // email_alerts: before 0085_settings.sql
        wants_push: p?.join_push !== false && !!p?.ntfy_enabled,
        ntfy_topic: topicFor(p, "join"),
        kinds: (p?.kinds as string[] | undefined) ?? ["student", "mentor", "sponsor", "signups"],
      };
    })
    .filter((r) => kind === "other" || r.kinds.includes(kind));
}

/**
 * The team inbox address(es) from the environment, unless a Lead turned this kind of
 * alert off for the team inbox (Settings → My Notifications → Team inbox).
 */
async function teamEmails(kind: string): Promise<string[]> {
  const list = (process.env.SIGNUP_ALERT_EMAIL && kind !== "student" && kind !== "mentor" && kind !== "sponsor" && kind !== "other"
    ? process.env.SIGNUP_ALERT_EMAIL
    : process.env.RECRUITING_ALERT_EMAIL || ""
  ).split(",").map((e) => e.trim()).filter(Boolean);
  if (!list.length || kind === "other") return list;
  try {
    const { data } = await createAdminClient().from("team_alert_settings").select("email_kinds").maybeSingle();
    // No row yet (migration not run) means everything stays on.
    if (data && !(data.email_kinds as string[]).includes(kind)) return [];
  } catch (e) {
    console.error("[alerts] team settings read failed", e);
  }
  return list;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Email (Resend) + phone push (ntfy) to every Lead who opted in. Never throws. */
export async function notifyNewInquiry(id: string, inq: NewInquiry) {
  try {
    const recipients = await recipientsFor(inq.kind);
    const who = inq.name || inq.email || "Someone";
    const what = KIND_SINGULAR[inq.kind];
    const title = `New ${what} inquiry: ${who}`;
    const link = `${siteUrl()}/portal/recruiting?tab=${inq.kind === "other" ? "all" : inq.kind}#inq-${id}`;
    const summary = [
      inq.email && `Email: ${inq.email}`,
      inq.phone && `Phone: ${inq.phone}`,
      inq.organization && `Org/school: ${inq.organization}`,
      inq.message && `\n${inq.message.slice(0, 400)}`,
    ]
      .filter(Boolean)
      .join("\n");

    const jobs: Promise<unknown>[] = [];

    // One email per address: until a domain is verified, Resend rejects a
    // whole send if any recipient isn't the account owner, so keep them apart.
    const team = await teamEmails(inq.kind);
    const emailTo = [
      ...new Set([...team, ...recipients.filter((r) => r.wants_email && r.email).map((r) => r.email)].map((e) => e.toLowerCase())),
    ];
    const resendKey = process.env.RESEND_API_KEY;
    if (resendKey && emailTo.length) {
      const rows = Object.entries(inq.details)
        .filter(([, v]) => String(v ?? "").trim())
        .map(([q, a]) => `<tr><td style="padding:4px 12px 4px 0;vertical-align:top;color:#6b1e2a"><b>${esc(q)}</b></td><td style="padding:4px 0">${esc(String(a)).replace(/\n/g, "<br>")}</td></tr>`)
        .join("");
      const html = `<div style="font-family:system-ui,sans-serif">
              <h2 style="margin:0 0 8px">${esc(title)}</h2>
              <p style="margin:0 0 16px;color:#555">Via ${inq.source === "google" ? "Google Form" : "the website"}. Reply to this email to answer them directly.</p>
              <table style="border-collapse:collapse">${rows}</table>
              <p style="margin-top:20px"><a href="${esc(link)}">Open in the Recruiting app →</a></p>
            </div>`;
      for (const to of emailTo) {
        jobs.push(
          fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              from: process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>",
              to: [to],
              reply_to: inq.email || undefined,
              subject: title,
              html,
            }),
          }).then(async (r) => {
            if (!r.ok) console.error("[recruiting] Resend failed for", to, r.status, await r.text());
          }),
        );
      }
    }

    const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
    const topics = [...new Set(recipients.filter((r) => r.wants_push && r.ntfy_topic).map((r) => r.ntfy_topic!))];
    for (const topic of topics) {
      jobs.push(
        fetch(ntfyServer, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic, title, message: summary || title, click: link, tags: ["pirate_flag"] }),
        }).then((r) => {
          if (!r.ok) console.error("[recruiting] ntfy failed", r.status);
        }),
      );
    }

    await Promise.allSettled(jobs);
  } catch (e) {
    console.error("[recruiting] notify failed", e);
  }
}

export interface NewSignup {
  full_name: string;
  username: string;
  email: string;
  joining_as: string;
  student_names: string[];
}

/**
 * A new portal account was created and is waiting for approval. Email the team
 * address and every Lead who wants "New portal accounts" alerts, and push to
 * their phones. Never throws.
 */
export async function notifyNewSignup(s: NewSignup) {
  try {
    const recipients = await recipientsFor("signups");
    const joining = s.joining_as === "mentor" ? "mentor or volunteer" : s.joining_as === "parent" ? "parent or guardian" : "student";
    const title = `New account waiting for approval: ${s.full_name || s.username}`;
    const link = `${siteUrl()}/portal/admin`;
    const lines: [string, string][] = [
      ["Name", s.full_name],
      ["Username", s.username],
      ["Email", s.email],
      ["Joining as", joining],
      ...(s.student_names.length ? ([["Their student(s)", s.student_names.join(", ")]] as [string, string][]) : []),
    ];
    const jobs: Promise<unknown>[] = [];

    const team = await teamEmails("signups");
    const emailTo = [
      ...new Set([...team, ...recipients.filter((r) => r.wants_email && r.email).map((r) => r.email)].map((e) => e.toLowerCase())),
    ];
    const resendKey = process.env.RESEND_API_KEY;
    if (resendKey && emailTo.length) {
      const rows = lines
        .map(([q, a]) => `<tr><td style="padding:4px 12px 4px 0;vertical-align:top;color:#6b1e2a"><b>${esc(q)}</b></td><td style="padding:4px 0">${esc(a)}</td></tr>`)
        .join("");
      const html = `<div style="font-family:system-ui,sans-serif">
              <h2 style="margin:0 0 8px">${esc(title)}</h2>
              <p style="margin:0 0 16px;color:#555">Someone just created a Member Portal account. It stays pending until a Lead approves it. They've been asked to confirm their email address.</p>
              <table style="border-collapse:collapse">${rows}</table>
              <p style="margin-top:20px"><a href="${esc(link)}">Review it in Admin →</a></p>
            </div>`;
      for (const to of emailTo) {
        jobs.push(
          fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              from: process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>",
              to: [to],
              reply_to: s.email || undefined,
              subject: title,
              html,
            }),
          }).then(async (r) => {
            if (!r.ok) console.error("[signup] Resend failed for", to, r.status, await r.text());
          }),
        );
      }
    }

    const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
    const topics = [...new Set(recipients.filter((r) => r.wants_push && r.ntfy_topic).map((r) => r.ntfy_topic!))];
    const message = `${s.full_name || s.username} signed up as a ${joining} (${s.email}). Tap to review.`;
    for (const topic of topics) {
      jobs.push(
        fetch(ntfyServer, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic, title, message, click: link, tags: ["pirate_flag"] }),
        }).then((r) => {
          if (!r.ok) console.error("[signup] ntfy failed", r.status);
        }),
      );
    }

    await Promise.allSettled(jobs);
  } catch (e) {
    console.error("[signup] notify failed", e);
  }
}

/**
 * A Lead created an account in Admin (it starts active). Email the team address and
 * every Lead who wants "New portal accounts" alerts, push to their phones, and send
 * the new member a welcome email. Never throws.
 */
export async function notifyAccountCreated(x: {
  full_name: string;
  username: string;
  email: string;
  role: string;
  created_by: string;
  setPasswordUrl: string | null;
}) {
  try {
    const { welcomeEmail } = await import("@/lib/portal-emails");
    const recipients = await recipientsFor("signups");
    const title = `New account created: ${x.full_name || x.username}`;
    const link = `${siteUrl()}/portal/admin`;
    const lines: [string, string][] = [
      ["Name", x.full_name],
      ["Username", x.username],
      ["Email", x.email],
      ["Role", x.role],
      ["Created by", x.created_by],
    ];
    const jobs: Promise<unknown>[] = [];
    const resendKey = process.env.RESEND_API_KEY;
    const send = (to: string, subject: string, html: string, from: string, replyTo?: string) =>
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [to], reply_to: replyTo, subject, html }),
      }).then(async (r) => {
        if (!r.ok) console.error("[account-created] Resend failed for", to, r.status, await r.text());
      });

    if (!resendKey) console.error("[account-created] RESEND_API_KEY is not set, so no emails were sent");

    // Team + Leads
    const team = await teamEmails("signups");
    const emailTo = [
      ...new Set([...team, ...recipients.filter((r) => r.wants_email && r.email).map((r) => r.email)].map((e) => e.toLowerCase())),
    ];
    if (resendKey && emailTo.length) {
      const rows = lines
        .map(([q, a]) => `<tr><td style="padding:4px 12px 4px 0;vertical-align:top;color:#6b1e2a"><b>${esc(q)}</b></td><td style="padding:4px 0">${esc(a)}</td></tr>`)
        .join("");
      const html = `<div style="font-family:system-ui,sans-serif">
              <h2 style="margin:0 0 8px">${esc(title)}</h2>
              <p style="margin:0 0 16px;color:#555">A Lead created this Member Portal account in Admin. It's already active, and a welcome email went to the new member.</p>
              <table style="border-collapse:collapse">${rows}</table>
              <p style="margin-top:20px"><a href="${esc(link)}">Open Admin →</a></p>
            </div>`;
      const from = process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>";
      for (const to of emailTo) jobs.push(send(to, title, html, from));
    }

    // The new member
    if (resendKey && x.email) {
      const w = welcomeEmail({
        full_name: x.full_name,
        username: x.username,
        email: x.email,
        setPasswordUrl: x.setPasswordUrl,
        loginUrl: `${siteUrl()}/portal/login`,
      });
      const from = process.env.PORTAL_FROM_EMAIL || "Platy Pirates Team 9181 <noreply@team9181.org>";
      jobs.push(send(x.email, w.subject, w.html, from, "team@platypirates.org"));
    }

    // Phone push
    const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
    const topics = [...new Set(recipients.filter((r) => r.wants_push && r.ntfy_topic).map((r) => r.ntfy_topic!))];
    const message = `${x.created_by} created an account for ${x.full_name || x.username} (${x.role}, ${x.email}).`;
    for (const topic of topics) {
      jobs.push(
        fetch(ntfyServer, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic, title, message, click: link, tags: ["pirate_flag"] }),
        }).then((r) => {
          if (!r.ok) console.error("[account-created] ntfy failed", r.status);
        }),
      );
    }

    await Promise.allSettled(jobs);
  } catch (e) {
    console.error("[account-created] notify failed", e);
  }
}

/** Lead email + push when the same account is locked again within 24 hours. Never throws. */
export async function notifyAccountLocked(x: { username: string; full_name: string; email: string; locks: number; minutes: number }) {
  try {
    // Security alerts go to every Lead with alerts on, whatever topics they picked.
    const recipients = await recipientsFor("other");
    const who = x.full_name || x.username;
    const title = `Account locked again: ${who}`;
    const link = `${siteUrl()}/portal/admin`;
    const message = `${who} (@${x.username}) has been locked out ${x.locks} times in 24 hours after 15 wrong passwords each time. It could be a forgotten password or someone guessing.`;
    const jobs: Promise<unknown>[] = [];

    const team = await teamEmails("lockouts");
    const emailTo = [
      ...new Set([...team, ...recipients.filter((r) => r.wants_email && r.email).map((r) => r.email)].map((e) => e.toLowerCase())),
    ];
    const resendKey = process.env.RESEND_API_KEY;
    if (resendKey && emailTo.length) {
      const html = `<div style="font-family:system-ui,sans-serif">
              <h2 style="margin:0 0 8px">${esc(title)}</h2>
              <p style="margin:0 0 12px">${esc(message)}</p>
              <p style="margin:0 0 12px;color:#555">Each lock lasts ${x.minutes} minutes. If it isn't them, consider sending a password reset from Admin or reaching out at ${esc(x.email)}.</p>
              <p style="margin-top:20px"><a href="${esc(link)}">Open Admin →</a></p>
            </div>`;
      for (const to of emailTo) {
        jobs.push(
          fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              from: process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>",
              to: [to],
              subject: title,
              html,
            }),
          }).then(async (r) => {
            if (!r.ok) console.error("[lockout] Resend failed for", to, r.status, await r.text());
          }),
        );
      }
    }

    const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
    const topics = [...new Set(recipients.filter((r) => r.wants_push && r.ntfy_topic).map((r) => r.ntfy_topic!))];
    for (const topic of topics) {
      jobs.push(
        fetch(ntfyServer, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic, title, message, click: link, tags: ["lock"], priority: 4 }),
        }).then((r) => {
          if (!r.ok) console.error("[lockout] ntfy failed", r.status);
        }),
      );
    }

    await Promise.allSettled(jobs);
  } catch (e) {
    console.error("[lockout] notify failed", e);
  }
}

/** Send one test push so a Lead can confirm their phone is set up. */
export async function sendTestPush(topic: string) {
  const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
  const r = await fetch(ntfyServer, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      topic,
      title: "Platy Pirates test alert",
      message: "Phone alerts are working. The apps you picked in Settings will show up here.",
      click: `${siteUrl()}/portal/settings`,
      tags: ["pirate_flag"],
    }),
  });
  return r.ok;
}
