import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { siteUrl } from "@/lib/calendar/notify";
import { money, ref } from "@/lib/purchases";
import { cycleLabel } from "@/lib/subscriptions";
import { topicFor } from "@/lib/alerts";

// Purchases alerts by email (Resend) and phone push (ntfy), using the same
// notification_prefs row as Join Us and calendar alerts. Members switch them off with
// notification_prefs.pur_email / pur_push (Purchases home > My alerts). Never throws.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

interface Alert { title: string; message: string; path: string }

async function deliver(userIds: string[], alert: Alert, opts: { email?: boolean; push?: boolean } = {}) {
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  if (!ids.length) return;
  const admin = createAdminClient();
  const [{ data: people }, { data: prefs }] = await Promise.all([
    admin.from("profiles").select("id, email, status").in("id", ids),
    admin.from("notification_prefs").select("*").in("user_id", ids),
  ]);
  const byId = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));
  const link = `${siteUrl()}${alert.path}`;
  const jobs: Promise<unknown>[] = [];
  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.PURCHASES_FROM_EMAIL || process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>";
  const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
  for (const p of people ?? []) {
    if (p.status !== "active") continue;
    const pr = byId.get(p.id as string);
    const wantsEmail = opts.email !== false && (pr ? pr.pur_email !== false : true);
    const topic = topicFor(pr, "purchases");
    const wantsPush = opts.push !== false && pr?.pur_push !== false && topic;
    if (wantsEmail && resendKey && p.email) {
      jobs.push(fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from, to: [p.email], subject: alert.title,
          html: `<div style="font-family:system-ui,sans-serif">
            <h2 style="margin:0 0 8px">${esc(alert.title)}</h2>
            <p style="margin:0 0 16px;white-space:pre-line">${esc(alert.message)}</p>
            <p><a href="${esc(link)}">Open it in Purchases →</a></p>
            <p style="color:#777;font-size:12px">You get these because of your role in the Purchases app. Turn them off on the Purchases home page under My alerts.</p>
          </div>`,
        }),
      }).then(async (r) => { if (!r.ok) console.error("[purchases] Resend failed", r.status, await r.text()); }));
    }
    if (wantsPush) {
      jobs.push(fetch(ntfyServer, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, title: alert.title, message: alert.message, click: link, tags: ["shopping_cart"] }),
      }).then((r) => { if (!r.ok) console.error("[purchases] ntfy failed", r.status); }));
    }
  }
  await Promise.allSettled(jobs);
}

async function info(id: string) {
  const admin = createAdminClient();
  const { data: r } = await admin.from("pur_requests")
    .select("id, num, title, est_total, approved_total, actual_total, requested_by, vendor_id, reason, order_id, status, pays, gift, recurring, sub_cycle_months")
    .eq("id", id).maybeSingle();
  if (!r) return null;
  const [{ data: who }, { data: v }] = await Promise.all([
    admin.from("profiles").select("full_name, username").eq("id", r.requested_by as string).maybeSingle(),
    r.vendor_id ? admin.from("pur_vendors").select("name").eq("id", r.vendor_id as string).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return {
    r,
    name: `${ref(r.num as number)} ${r.title as string}`,
    who: ((who?.full_name as string) || (who?.username as string)) ?? "Someone",
    vendor: (v?.name as string) ?? "",
    path: `/portal/purchases/${id}`,
  };
}

/** A request needs approval (new, second approver, overrun, emergency review). */
export async function notifyApprovers(id: string, why: "new" | "second" | "overrun" | "emergency" | "changed") {
  try {
    const i = await info(id);
    if (!i) return;
    const { data } = await createAdminClient().rpc("pur_approvers", { req: id });
    const ids = ((data ?? []) as unknown[]).map((x) => (typeof x === "string" ? x : (x as { pur_approvers: string }).pur_approvers));
    const amount = money(Number(why === "changed" ? i.r.est_total : i.r.actual_total ?? i.r.est_total));
    const title = {
      new: `Approve? ${i.name} (${amount})`,
      second: `Second approval needed: ${i.name} (${amount})`,
      overrun: `Cost went up: ${i.name} now ${amount}`,
      changed: `Total changed, approve again? ${i.name} now ${amount}`,
      emergency: `Emergency buy to review: ${i.name} (${amount})`,
    }[why];
    const recurring = i.r.recurring && i.r.recurring !== "none"
      ? `\n${i.r.recurring === "renewal" ? "Renewal" : "Subscription"}, ${cycleLabel(i.r.sub_cycle_months as number | null).toLowerCase()}: approving adds it to Finances > Subscriptions.`
      : "";
    await deliver(ids, { title, message: `${i.who}${i.vendor ? ` · ${i.vendor}` : ""}\n${String(i.r.reason ?? "").slice(0, 300)}${recurring}`, path: i.path });
  } catch (e) {
    console.error("[purchases] notifyApprovers failed", e);
  }
}

/** Tell the requester what happened. */
export async function notifyRequester(id: string, what: "approved" | "declined" | "sent_back" | "ordered" | "received" | "problem" | "paid" | "gifted" | "gift_sponsor", note?: string | null) {
  try {
    const i = await info(id);
    if (!i?.r.requested_by) return;
    const word = {
      approved: i.r.gift ? "Approved. Add your receipt so your gift can be recorded" : i.r.pays === "person" ? "Approved. Add your receipt so you can be paid back" : "Approved and waiting to be ordered",
      declined: "Declined", sent_back: "Sent back for changes", ordered: "Ordered", received: "Arrived",
      problem: "Arrived with a problem", paid: "You've been paid back",
      gifted: "Thank you for your gift to the team", gift_sponsor: "Thank you! You can now be listed as a team sponsor",
    }[what];
    await deliver([i.r.requested_by as string], {
      title: `${word}: ${i.name}`,
      message: [note && `Note: ${note}`, ["paid", "gifted", "gift_sponsor"].includes(what) ? money(Number(i.r.actual_total ?? i.r.approved_total)) : null,
        what === "gift_sponsor" ? "Open Purchases to choose whether to be listed, and under what name." : null].filter(Boolean).join("\n") || i.name,
      path: what === "gift_sponsor" ? "/portal/purchases" : i.path,
    }, { email: what !== "received" });
  } catch (e) {
    console.error("[purchases] notifyRequester failed", e);
  }
}

/** Someone who gave enough asked to be listed as a sponsor: tell the people who can publish it. */
export async function notifySponsorReviewers(userId: string) {
  try {
    const admin = createAdminClient();
    const { data: g } = await admin.from("gift_sponsors").select("status, display_name").eq("user_id", userId).maybeSingle();
    if (g?.status !== "asked") return;
    const { data } = await admin.rpc("gift_sponsor_reviewers");
    const ids = ((data ?? []) as unknown[]).map((x) => (typeof x === "string" ? x : (x as { gift_sponsor_reviewers: string }).gift_sponsor_reviewers));
    await deliver(ids, {
      title: `List as a sponsor? ${g.display_name as string}`,
      message: "Their gifts to the team reached the sponsor amount and they'd like to be on the Sponsors page.",
      path: "/portal/sponsors/requests",
    });
  } catch (e) {
    console.error("[purchases] notifySponsorReviewers failed", e);
  }
}

/** An approved team purchase is ready to order: tell people who can place orders (push only, no email flood). */
export async function notifyOrderers(id: string) {
  try {
    const i = await info(id);
    if (!i) return;
    const { data } = await createAdminClient().rpc("pur_people_with", { want: "order" });
    const checks = ((data ?? []) as unknown[]).map((x) => (typeof x === "string" ? x : (x as { pur_people_with: string }).pur_people_with));
    await deliver(checks.filter(Boolean) as string[], {
      title: `Ready to order: ${i.name}`,
      message: `${money(Number(i.r.approved_total ?? i.r.est_total))}${i.vendor ? ` from ${i.vendor}` : ""}`,
      path: "/portal/purchases/order",
    }, { email: false });
  } catch (e) {
    console.error("[purchases] notifyOrderers failed", e);
  }
}

/** A line arrived damaged or wrong: tell the requester and whoever placed the order. */
export async function notifyProblem(id: string, lineName: string, condition: string) {
  try {
    const i = await info(id);
    if (!i) return;
    const admin = createAdminClient();
    const { data: o } = i.r.order_id ? await admin.from("pur_orders").select("placed_by").eq("id", i.r.order_id as string).maybeSingle() : { data: null };
    await deliver([i.r.requested_by as string, o?.placed_by as string], {
      title: `${condition === "wrong" ? "Wrong item" : "Damaged"}: ${lineName} (${i.name})`,
      message: "Open the purchase to start a return.",
      path: i.path,
    });
  } catch (e) {
    console.error("[purchases] notifyProblem failed", e);
  }
}
