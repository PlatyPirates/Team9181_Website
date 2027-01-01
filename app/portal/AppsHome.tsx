import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { roleLabel } from "@/lib/auth";
import { myMissingFields } from "@/lib/profile-server";
import { appsFor } from "@/lib/app-access";
import PortalTile, { TileAction, TileBadge, TileNote } from "@/components/PortalTile";
import SnowPlay from "@/components/SnowPlay";
import PollBar from "@/components/PollBar";
import AttTileCheckIn from "@/components/AttTileCheckIn";
import AttTileSync from "@/components/AttTileSync";
import { clock, type MeetingWindow } from "@/lib/attendance";
import { createClient } from "@/utils/supabase/server";
import type { Member } from "@/lib/auth";
import { getCalendarContext } from "@/lib/calendar/server";
import { getTrnContext } from "@/lib/training-server";
import { getEvtContext, needsMe, ordersDue } from "@/lib/events-server";
import { atLabel } from "@/lib/events";
import { dueLabel, todayCT, type Counts } from "@/lib/tasks";
import { editRights } from "@/lib/training";
import { getPurContext, waitingCounts } from "@/lib/purchases-server";
import { getFinContext, pendingRequests } from "@/lib/finance-server";
import { subsNeedingAttention } from "@/app/portal/finances/subscriptions/_data";
import { getFundingContext, pendingCounts } from "@/lib/funding-server";
import { createAdminClient } from "@/utils/supabase/admin";
import { after } from "next/server";

/** Until a non-Lead finishes the required profile, the apps and the dashboard wait. */
export const homeLocked = (m: Member, r: Awaited<ReturnType<typeof myMissingFields>>) => m.role !== "lead" && !!r && r.missing.length > 0;

/**
 * True the first time an approved member opens the portal home (welcomed_at is empty),
 * and marks the visit so every later visit says "Welcome back". If migration 0037
 * hasn't been run, it quietly says "Welcome back" as before.
 */
async function firstVisit(memberId: string): Promise<boolean> {
  try {
    const sb = await createClient();
    const { data, error } = await sb.from("profiles").select("welcomed_at").eq("id", memberId).maybeSingle();
    if (error || !data || data.welcomed_at) return false;
    after(async () => {
      await createAdminClient().from("profiles").update({ welcomed_at: new Date().toISOString() }).eq("id", memberId).is("welcomed_at", null);
    });
    return true;
  } catch {
    return false;
  }
}

/** "2 assigned · 1 due soon" for the Training tile. */
async function trainingNote(memberId: string): Promise<string | null> {
  try {
    const sb = await createClient();
    const { data } = await sb.rpc("trn_assigned_to", { uid: memberId });
    const open = ((data ?? []) as { due_on: string | null; status: string }[]).filter((a) => a.status !== "completed");
    if (!open.length) return null;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    const soon = new Date(Date.now() + 3 * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    const overdue = open.filter((a) => a.due_on && a.due_on < today).length;
    const dueSoon = open.filter((a) => a.due_on && a.due_on >= today && a.due_on <= soon).length;
    return [`${open.length} assigned`, overdue ? `${overdue} overdue` : null, dueSoon ? `${dueSoon} due soon` : null].filter(Boolean).join(" · ");
  } catch {
    return null;
  }
}

/** Attendance tile: a Check in button while a meeting's check-in window is open (or opens today). */
async function attendanceTile(memberId: string, role: string): Promise<{ note: string | null; ok?: boolean; action: ReactNode; since: string | null } | null> {
  try {
    const sb = await createClient();
    const [{ data: win }, { data: open }, { data: s }] = await Promise.all([
      sb.rpc("att_my_window"),
      sb.from("att_sessions").select("started_at, kind").eq("member_id", memberId).is("ended_at", null).maybeSingle(),
      sb.from("att_settings").select("student_kiosk_only").maybeSingle(),
    ]);
    const meeting = win as MeetingWindow | null;
    const tracking = open?.kind === "tracked" ? "Tracking hours now" : null;
    const since = (open?.started_at as string | undefined) ?? null;
    if (!meeting) return { note: tracking, action: null, since };
    const inMeeting = open?.kind === "meeting";
    const blocked = role === "student" && !!s?.student_kiosk_only;
    return {
      since,
      ok: inMeeting,
      note: inMeeting ? `On deck for ${meeting.title}` : tracking ?? `${meeting.title}: check-in ${meeting.open ? "open" : `opens ${clock(meeting.opens_at)}`}`,
      action: inMeeting ? null : <AttTileCheckIn key={since ?? "none"} meeting={meeting} inMeeting={false} blocked={blocked} />,
    };
  } catch {
    return null;
  }
}

/** Attendance requests waiting on this person: time fixes (approve) + tracked hours in their scope (approve_hours). */
async function attendanceWaiting(memberId: string, role: string): Promise<number> {
  try {
    const sb = await createClient();
    const [{ data: perms }, { data: hrs }] = await Promise.all([sb.rpc("att_my_perms"), sb.rpc("att_track_pending_count")]);
    const canFix = ((perms as string[] | null) ?? []).includes("approve");
    // Deletions of a student's entry go to any other mentor or Lead.
    const adult = role === "mentor" || role === "lead";
    let fq = sb.from("att_fix_requests").select("id", { count: "exact", head: true }).eq("status", "pending").neq("member_id", memberId)
      .or(`requested_by.is.null,requested_by.neq.${memberId}`);
    if (!adult) fq = fq.neq("kind", "delete");
    if (!canFix) fq = fq.eq("kind", "delete");
    const fixes = canFix || adult ? (await fq).count ?? 0 : 0;
    return fixes + Number(hrs ?? 0);
  } catch {
    return 0;
  }
}

/** New accounts waiting for approval (Admin tile). */
async function pendingAccounts(): Promise<number> {
  try {
    const sb = await createClient();
    const { count } = await sb.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pending");
    return count ?? 0;
  } catch {
    return 0;
  }
}

/** Tasks tile: late, waiting for my check, or asking for help on a board I run; and what's next. */
async function tasksTile(): Promise<{ badge: number; note: string | null }> {
  try {
    const { data } = await (await createClient()).rpc("tsk_my_counts");
    const c = data as Counts | null;
    if (!c) return { badge: 0, note: null };
    return { badge: c.overdue + c.review + c.help, note: c.next ? `Next: ${c.next.title}${c.next.due ? ` · ${dueLabel(c.next.due, todayCT()).text.toLowerCase()}` : ""}` : null };
  } catch {
    return { badge: 0, note: null };
  }
}

/** Count for an app's tile badge; any failure just means no badge. */
async function safe(f: () => Promise<number>): Promise<number> {
  try { return await f(); } catch { return 0; }
}

/** Things waiting on this person in one app, for the red badge on its tile. */
function waitingIn(key: string, m: Member): Promise<number> {
  const count: Record<string, () => Promise<number>> = {
    attendance: () => attendanceWaiting(m.id, m.role),
    admin: () => pendingAccounts(),
    calendar: () => safe(async () => {
      const ctx = await getCalendarContext(m);
      if (!ctx.perms.includes("approve_requests")) return 0;
      const { count } = await (await createClient()).from("calendar_events").select("id", { count: "exact", head: true }).eq("status", "pending");
      return count ?? 0;
    }),
    training: () => safe(async () => {
      const ctx = await getTrnContext(m);
      const sb = await createClient();
      const [q, r] = await Promise.all([
        ctx.can("signoff") ? sb.rpc("trn_signoff_queue") : Promise.resolve({ data: [] }),
        ctx.can("publish") ? sb.from("trn_modules").select("areas, owner_id").not("review_requested_at", "is", null) : Promise.resolve({ data: [] }),
      ]);
      const signoffs = Array.isArray(q.data) ? q.data.length : 0;
      const reviews = ((r.data ?? []) as { areas: string[]; owner_id: string | null }[]).filter((x) => editRights(ctx, x).publish).length;
      return signoffs + reviews;
    }),
    purchases: () => safe(async () => {
      await getPurContext(m);
      const w = await waitingCounts();
      return w.approvals + w.to_order + w.to_receive + w.to_pay;
    }),
    finances: () => safe(async () => {
      const ctx = await getFinContext(m);
      const [req, subs] = await Promise.all([pendingRequests(ctx), subsNeedingAttention(ctx, await createClient())]);
      return req + subs;
    }),
    sponsors: () => safe(async () => {
      const c = await pendingCounts(await getFundingContext(m));
      return c.suggestions + c.requests + c.listings;
    }),
    recruiting: () => safe(async () => {
      const { count } = await (await createClient()).from("recruiting_inquiries").select("id", { count: "exact", head: true }).eq("status", "new");
      return count ?? 0;
    }),
    events: () => safe(async () => {
      const n = await needsMe(await getEvtContext(m));
      return n.parentOks + n.reflections + n.pitches + n.wrapups + n.orders;
    }),
    checklists: () => safe(async () => { const c = (await (await createClient()).rpc("chk_my_counts")).data as { mine: number; stuck: number } | null; return (c?.mine ?? 0) + (c?.stuck ?? 0); }),
    scouting: () => safe(async () => Number((await (await createClient()).rpc("sct_crew_waiting")).data ?? 0)),
    documentation: () => safe(async () => Number((await (await createClient()).rpc("doc_inbox_count")).data ?? 0)),
  };
  return count[key]?.() ?? Promise.resolve(0);
}

// The tiles show right away. Each of these fills in when its own answer arrives, so one slow count only delays itself.
async function Badge({ count }: { count: Promise<number> }) {
  return <TileBadge count={await count} />;
}
async function Note({ note }: { note: Promise<{ note: string | null; ok?: boolean } | null> }) {
  const n = await note;
  return n?.note ? <TileNote ok={n.ok}>{n.note}</TileNote> : null;
}
async function CheckIn({ tile, me }: { tile: ReturnType<typeof attendanceTile>; me: string }) {
  const t = await tile;
  if (!t) return null;
  return <><AttTileSync me={me} since={t.since} />{t.action && <TileAction>{t.action}</TileAction>}</>;
}

/** Food orders to put in, above the tiles. */
async function FoodOrders({ memberId }: { memberId: string }) {
  const orders = await ordersDue(memberId).catch(() => []);
  return orders.map((o) => (
    <Link key={o.slot_id} href={`/portal/events/${o.event_id}#lists`}
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-2 border-[#c2410c] bg-[color:var(--p-surface)] px-4 py-3 text-[color:var(--p-text)] no-underline hover:bg-[color:var(--p-hint-bg)]">
      <span className="text-2xl" aria-hidden>🍽</span>
      <span className="min-w-0 flex-1">
        <b>Put in your food order: {o.event_title}</b>
        <span className="block text-sm text-[color:var(--p-text-muted)]">{o.label}{o.close_at ? ` · closes ${atLabel(o.close_at)}` : ""}</span>
      </span>
      <span className="font-mono text-xs uppercase tracking-[0.12em] text-[color:var(--p-accent)]">Order →</span>
    </Link>
  ));
}

/** The portal home: the greeting and the app tiles. Also behind My Dashboard, ready to swipe to (`behind`), which doesn't count as a visit. */
export default async function AppsHome({ m, behind = false }: { m: Member; behind?: boolean }) {
  const [apps, r, isFirst] = await Promise.all([appsFor(m), myMissingFields(m), !behind && firstVisit(m.id)]);
  const locked = homeLocked(m, r);
  // Locked apps show no badge, so only ask about the open ones. None of these are awaited here, and none of them throw.
  const open = new Set(apps.filter((a) => !a.soon && !locked).map((a) => a.key));
  const att = open.has("attendance") ? attendanceTile(m.id, m.role) : null;
  const tasks = open.has("tasks") ? tasksTile() : null;
  const notes: Record<string, Promise<{ note: string | null; ok?: boolean } | null> | null> = {
    training: open.has("training") ? trainingNote(m.id).then((note) => ({ note })) : null,
    attendance: att,
    tasks,
  };
  const badge = (key: string): Promise<number> | null =>
    key === "profile" ? Promise.resolve(r?.missing.length ?? 0) // required items still to fill in
      : key === "tasks" ? tasks?.then((t) => t.badge) ?? null
      : open.has(key) ? waitingIn(key, m) : null;
  return (
    <main className="mx-auto max-w-[1200px] px-4 pb-24 pt-8 sm:px-6 sm:pt-10 md:pb-10">
      {!locked && <PollBar />}
      <div className="mb-10">
        <span className="font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">
          {roleLabel(m)}
        </span>
        <h1 className="mt-1 font-display text-3xl font-extrabold sm:text-4xl text-[color:var(--p-text)]">
          {isFirst ? "Welcome" : "Welcome back"}, {m.full_name?.split(" ")[0] || m.username}!
        </h1>
        <p className="mt-2 max-w-xl text-[color:var(--p-text-muted)]">
          {isFirst ? "Glad to have you aboard. Pick an app to get started." : "Pick an app to pick up where you left off."}
        </p>
      </div>
      {r && r.missing.length > 0 ? <ProfileNudge missing={r.missing} total={r.total} locked={locked} /> : null}
      {open.has("events") && <Suspense fallback={null}><FoodOrders memberId={m.id} /></Suspense>}
      <div className="mb-4 flex items-center gap-3">
        <span className="font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Your apps</span>
        <span className="h-px flex-1 bg-[color:var(--p-border)]" />
        {!locked && <Link href="/portal/links" className="py-2 text-sm font-semibold text-[color:var(--p-accent)]! no-underline hover:underline!">Screens and links →</Link>}
      </div>
      <SnowPlay className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
        {apps.map((app) => {
          const count = badge(app.key), note = notes[app.key];
          return (
            <PortalTile key={app.key} app={app} locked={locked && app.key !== "profile"}
              note={note && <Suspense fallback={null}><Note note={note} /></Suspense>}
              action={app.key === "attendance" && att && <Suspense fallback={null}><CheckIn tile={att} me={m.id} /></Suspense>}
              badge={count && <Suspense fallback={null}><Badge count={count} /></Suspense>} />
          );
        })}
      </SnowPlay>
    </main>
  );
}

function ProfileNudge({ missing, total, locked }: { missing: string[]; total: number; locked: boolean }) {
  const pct = total ? Math.round(((total - missing.length) / total) * 100) : 100;
  return (
    <Link
      href="/portal/profile?setup=1"
      className="portal-surface mb-8 flex flex-wrap items-center gap-4 rounded-xl border-2 border-[color:var(--p-accent-strong)] bg-[color:var(--p-surface)] p-5 text-[color:var(--p-text)] no-underline hover:border-[color:var(--p-accent)]"
    >
      <div className="min-w-0 flex-1">
        <div className="font-display text-lg font-extrabold">
          {locked ? "Finish your profile to unlock your apps" : "Finish your profile"} ({pct}% done)
        </div>
        <div className="mt-0.5 text-sm text-[color:var(--p-text-muted)]">
          {missing.length} required {missing.length === 1 ? "item" : "items"} left: {missing.slice(0, 4).join(", ")}
          {missing.length > 4 ? ` and ${missing.length - 4} more` : ""}.
          {locked ? " We'll walk you through each one; it only takes a few minutes." : ""}
        </div>
        <div className="mt-2 h-2 max-w-md overflow-hidden rounded-full bg-[color:var(--p-hint-bg)]">
          <div className="h-full rounded-full bg-[color:var(--p-cta-bg)]" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <span className="rounded-lg bg-[color:var(--p-cta-bg)] px-4 py-2 font-semibold text-[color:var(--p-cta-text)]">
        {locked ? "Start →" : "Open profile →"}
      </span>
    </Link>
  );
}
