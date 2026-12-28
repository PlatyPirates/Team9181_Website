import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { decrypt } from "./crypto";
import { calendarViewOnly, categoryNames, exceptionsFor, loadVisibleRows } from "./server";
import { siteUrl } from "./notify";
import { buildGooglePayload, footerLines, type GoogleEventBody } from "./google-payload";
import { pullFromGoogle, type MapRow } from "./google-pull";
import { changedFields, fingerprint, type Fingerprint, type GoogleItem } from "./google-read";
import {
  calendarExists, createTeamCalendar, gcal, GoogleError, googleReady, refreshAccessToken,
} from "./google";

// Each connected member's "PlatyPirates" calendar is brought in line with what
// they can see in the portal. Any write that could change that marks every link
// dirty (database triggers in 0005), and the background job pushes dirty links.
// Content hashes mean an unchanged event costs no Google calls.
//
// Members on two-way sync (0106) also get their Google changes read back first,
// on every run (google-pull.ts). Whatever they weren't allowed to change is then
// put back by the push.

const PAST_DAYS = 30;
const FUTURE_DAYS = 366;

interface LinkRow {
  user_id: string;
  refresh_token_enc: string;
  google_calendar_id: string | null;
  status: string;
  mode: "push" | "two_way";
  sync_token: string | null;
  // From 0106; missing until it has run.
  claimed_until?: string;
  pushed_at?: string;
}

/** Links worked on at the same time (nearly all of a run is waiting on Google). */
const AT_ONCE = 3;
/** Longer than any run can take, so a crashed run frees its member by itself. */
const CLAIM_MS = 5 * 60_000;

const path = (calId: string, eventId?: string) =>
  `/calendars/${encodeURIComponent(calId)}/events${eventId ? `/${encodeURIComponent(eventId)}` : ""}`;

/** An update that leaves alone what the member set themselves in Google (reminders, color, guests). */
function patchBody(b: GoogleEventBody) {
  const time = (t: GoogleEventBody["start"]) => ({ date: t.date ?? null, dateTime: t.dateTime ?? null, timeZone: t.timeZone ?? null });
  return {
    status: b.status, summary: b.summary, description: b.description ?? null, location: b.location ?? null,
    start: time(b.start), end: time(b.end), recurrence: b.recurrence ?? null,
    visibility: b.visibility, extendedProperties: b.extendedProperties,
  };
}

/** Insert-or-update by a fixed id. Returns the event as Google saved it. */
async function putEvent(token: string, calId: string, body: GoogleEventBody, known: boolean): Promise<GoogleItem> {
  const saved = (d: GoogleItem | null): GoogleItem => (d?.id ? d : (body as GoogleItem));
  if (known) {
    try {
      const r = await gcal<GoogleItem>(token, "PATCH", path(calId, body.id), patchBody(body));
      if (r.status === 200) return saved(r.data);
    } catch (e) {
      if (!(e instanceof GoogleError) || e.status !== 400) throw e;
      const r = await gcal<GoogleItem>(token, "PUT", path(calId, body.id), body);
      if (r.status === 200) return saved(r.data);
    }
  }
  const ins = await gcal<GoogleItem>(token, "POST", path(calId), body);
  if (ins.status === 200) return saved(ins.data);
  if (ins.status === 409) {
    // The id exists already (e.g. deleted earlier, which Google keeps as cancelled).
    const r = await gcal<GoogleItem>(token, "PUT", path(calId, body.id), body);
    if (r.status === 200) return saved(r.data);
  }
  if (ins.status === 404) throw new CalendarGone("The PlatyPirates calendar is missing in Google. It will be recreated on the next sync.");
  throw new GoogleError(`Couldn't save "${body.summary}" to Google (${ins.status}).`, ins.status);
}

async function removeEvent(token: string, calId: string, googleId: string) {
  await gcal(token, "DELETE", path(calId, googleId)); // 404/410 = already gone
}

class CalendarGone extends Error {}

export interface SyncResult {
  pushed: number;
  removed: number;
  unchanged: number;
  done: boolean;
}

/** One member: read their Google changes (two-way), then bring their Google calendar in line with the portal. */
export async function syncUser(userId: string, deadline = Date.now() + 25_000, wasDirty = true): Promise<SyncResult> {
  const admin = createAdminClient();
  const { data: link } = await admin
    .from("google_calendar_links")
    .select("*") // * so this works before 0106
    .eq("user_id", userId)
    .maybeSingle<LinkRow>();
  if (!link || link.status === "revoked") return { pushed: 0, removed: 0, unchanged: 0, done: true };

  const { data: prof } = await admin.from("profiles").select("status, role").eq("id", userId).maybeSingle();
  if (prof?.status !== "active") return { pushed: 0, removed: 0, unchanged: 0, done: true };

  const refresh = decrypt(link.refresh_token_enc);
  if (!refresh) throw new GoogleError("The saved Google sign-in can't be read (was CALENDAR_ENC_KEY changed?).", 401, "invalid_grant");
  const token = await refreshAccessToken(refresh);

  // Make sure our calendar still exists; recreate it if the member deleted it.
  let calId = link.google_calendar_id;
  const twoWay = link.mode === "two_way" && "claimed_until" in link;
  // While the calendar is view-only for them, Google changes wait.
  const pull = twoWay && calId && (prof.role === "lead" || !(await calendarViewOnly(admin)))
    ? await pullFromGoogle(admin, token, link, calId)
    : null;
  if (pull && !pull.gone && !pull.changed && !pull.full && !wasDirty) return { pushed: 0, removed: 0, unchanged: 0, done: true };
  if (!calId || (pull ? pull.gone : !(await calendarExists(token, calId)))) {
    calId = await createTeamCalendar(token);
    await admin.from("google_event_map").delete().eq("user_id", userId);
    await admin.from("google_calendar_links").update({ google_calendar_id: calId, sync_token: null, updated_at: new Date().toISOString() }).eq("user_id", userId);
  }
  // Everything waiting, and what the pull just saved, is about to be pushed.
  if (pull) await admin.from("google_calendar_links").update({ dirty: false }).eq("user_id", userId);

  const now = Date.now();
  const winStart = new Date(now - PAST_DAYS * 86400000).toISOString();
  const winEnd = new Date(now + FUTURE_DAYS * 86400000).toISOString();
  const [visible, catBy, mapRes, hiddenRes] = await Promise.all([
    loadVisibleRows(userId, winStart, winEnd),
    categoryNames(),
    admin.from("google_event_map").select("*").eq("user_id", userId),
    admin.from("calendar_hidden_events").select("*").eq("user_id", userId),
  ]);
  // Without the map every event would look new (or gone).
  if (mapRes.error || hiddenRes.error) throw new Error((mapRes.error ?? hiddenRes.error)!.message);
  /** event id -> dates they took out of their Google calendar ('' = the whole event). */
  const hidden = new Map<string, Set<string>>();
  for (const h of (hiddenRes.data ?? []) as { event_id: string; on_date?: string }[]) {
    hidden.set(h.event_id, (hidden.get(h.event_id) ?? new Set()).add(h.on_date ?? ""));
  }
  const rows = visible.filter((r) => !hidden.get(r.id)?.has(""));
  const ex = await exceptionsFor(admin, rows);
  const map = new Map(((mapRes.data ?? []) as MapRow[]).map((m) => [m.event_id, m]));
  const portalUrl = `${siteUrl()}/portal/calendar`;
  const res: SyncResult = { pushed: 0, removed: 0, unchanged: 0, done: true };

  // Soonest first, so a cut-off backfill still covers the next few weeks.
  const adopted: Record<string, unknown>[] = [];
  rows.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  for (const row of rows) {
    const cat = (row.category_id && catBy.get(row.category_id)) || row.custom_label || null;
    const m = map.get(row.id);
    const opts = { category: cat, portalUrl, googleId: m?.google_event_id, hiddenDates: hidden.get(row.id) };
    const p = buildGooglePayload(row, ex.get(row.id) ?? [], opts);
    const bodies = [p.main, ...p.extras];
    const extra = { f: footerLines(row, opts), n: Boolean(row.notes) || (ex.get(row.id) ?? []).some((x) => x.notes) };
    const known = twoWay ? (m?.pushed ?? {}) : {};
    let same = m?.content_hash === p.hash;
    if (same && twoWay && pull?.full) {
      // First look: remember events that still match; anything else is put back.
      const inGoogle = bodies.map((b) => pull.full!.get(b.id));
      same = inGoogle.every((g, i) => g && g.status !== "cancelled" && !changedFields(fingerprint(bodies[i]), fingerprint(g)).length);
      if (same && !known[p.main.id]) {
        adopted.push({
          user_id: userId, event_id: row.id, google_event_id: p.main.id, extra_ids: p.extras.map((x) => x.id), content_hash: p.hash,
          pushed: Object.fromEntries(inGoogle.map((g) => [g!.id, fingerprint(g!, extra)])),
        });
      }
    } else if (same && twoWay && !known[p.main.id]) {
      same = false;
    }
    if (same) {
      res.unchanged++;
      continue;
    }
    if (Date.now() > deadline) {
      res.done = false;
      break;
    }
    const snap: Record<string, Fingerprint> = {};
    const main = await putEvent(token, calId, p.main, Boolean(m));
    snap[p.main.id] = fingerprint(main, extra);
    const oldExtras = new Set(m?.extra_ids ?? []);
    for (const x of p.extras) {
      snap[x.id] = fingerprint(await putEvent(token, calId, x, oldExtras.has(x.id)), extra);
      oldExtras.delete(x.id);
    }
    for (const stale of oldExtras) await removeEvent(token, calId, stale);
    const { error } = await admin.from("google_event_map").upsert({
      user_id: userId,
      event_id: row.id,
      google_event_id: p.main.id,
      extra_ids: p.extras.map((x) => x.id),
      content_hash: p.hash,
      etag: main.etag ?? null,
      pushed_at: new Date().toISOString(),
      ...(twoWay ? { pushed: snap } : {}),
    });
    if (error) throw new Error(error.message);
    res.pushed++;
  }

  for (let i = 0; i < adopted.length; i += 100) {
    const { error } = await admin.from("google_event_map").upsert(adopted.slice(i, i + 100));
    if (error) throw new Error(error.message);
  }

  // Remove what they can no longer see. Events that simply aged out of the
  // window (ended more than PAST_DAYS ago) stay in their calendar as history.
  if (res.done) {
    const seen = new Set(rows.map((r) => r.id));
    const orphans = [...map.values()].filter((m) => !seen.has(m.event_id));
    if (orphans.length) {
      const { data: still } = await admin
        .from("calendar_events")
        .select("id, status, starts_at, ends_at, rrule, rrule_until")
        .in("id", orphans.map((o) => o.event_id).slice(0, 300));
      const byId = new Map((still ?? []).map((e) => [e.id as string, e]));
      for (const o of orphans) {
        if (Date.now() > deadline) {
          res.done = false;
          break;
        }
        const e = byId.get(o.event_id);
        const lastEnd = e ? ((e.rrule ? e.rrule_until : e.ends_at) as string | null) : null;
        const agedOut = e && e.status === "approved" && lastEnd !== null && Date.parse(lastEnd) < Date.parse(winStart);
        if (agedOut) continue;
        // Further ahead than we push (they added it in Google, or moved it there): keep it while they can see it.
        if (e && e.status === "approved" && Date.parse(e.starts_at as string) >= Date.parse(winEnd) && !hidden.get(o.event_id)?.has("")) {
          const { data: sees } = await admin.rpc("cal_can_see_event", { eid: o.event_id, uid: userId });
          if (sees === true) continue;
        }
        await removeEvent(token, calId, o.google_event_id);
        for (const x of o.extra_ids ?? []) await removeEvent(token, calId, x);
        await admin.from("google_event_map").delete().eq("user_id", userId).eq("event_id", o.event_id);
        res.removed++;
      }
    }
  }
  if (res.done && "pushed_at" in link) {
    await admin.from("google_calendar_links").update({ pushed_at: new Date().toISOString() }).eq("user_id", userId);
  }
  return res;
}

/** One run at a time per member: two at once would push, or import, the same event twice. */
async function claimLink(admin: ReturnType<typeof createAdminClient>, link: LinkRow, push: boolean): Promise<boolean> {
  const now = new Date();
  let q = admin.from("google_calendar_links").update({
    ...(push ? { dirty: false } : {}),
    ...("claimed_until" in link ? { claimed_until: new Date(now.getTime() + CLAIM_MS).toISOString() } : {}),
  }).eq("user_id", link.user_id);
  // Before 0106 there's no claim, only the flag (and nothing but pushes).
  q = "claimed_until" in link ? q.lt("claimed_until", now.toISOString()) : q.eq("dirty", true);
  const { data, error } = await q.select("user_id");
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}

/** True once 0106_google_two_way.sql has run. */
export async function twoWayReady(): Promise<boolean> {
  const { error } = await createAdminClient().from("google_calendar_links").select("claimed_until").limit(1);
  return !error;
}

export interface SyncWhat {
  /** Portal → Google: members with changes waiting. (Two-way members' Google changes are always read first, so a push can't run over them.) */
  push?: boolean;
  /** Google → portal: look for changes from everyone on two-way. */
  pull?: boolean;
  /** Just this member. */
  only?: string;
}

/** Sync every link that needs it, within a time budget. Never throws. */
export async function syncDirtyLinks(budgetMs = 25_000, { push = true, pull = true, only }: SyncWhat = {}): Promise<{ users: number; errors: number }> {
  if (!googleReady() || !(push || pull)) return { users: 0, errors: 0 };
  const deadline = Date.now() + budgetMs;
  const admin = createAdminClient();
  let users = 0;
  let errors = 0;

  const one = async (link: LinkRow & { dirty: boolean }) => {
    if (!(await claimLink(admin, link, push))) return;
    users++;
    const free = "claimed_until" in link ? { claimed_until: new Date(0).toISOString() } : {};
    try {
      const r = await syncUser(link.user_id, deadline, push && link.dirty);
      await admin
        .from("google_calendar_links")
        .update({
          ...(r.done ? { last_synced_at: new Date().toISOString() } : { dirty: true }),
          ...free,
          last_error: null,
          status: "active",
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", link.user_id);
    } catch (e) {
      errors++;
      const reconnect = e instanceof GoogleError && e.needsReconnect;
      console.error("[calendar] Google sync failed", link.user_id, e);
      await admin
        .from("google_calendar_links")
        .update({
          ...free,
          ...(push || reconnect ? { dirty: !reconnect } : {}),
          status: reconnect ? "revoked" : "active",
          last_error: reconnect
            ? "Google sign-in expired or was removed. Connect again."
            : (e instanceof Error ? e.message : String(e)).slice(0, 500),
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", link.user_id);
    }
  };

  try {
    let q = admin
      .from("google_calendar_links")
      .select("*")
      .eq("status", "active");
    q = push && pull ? q.or("dirty.eq.true,mode.eq.two_way") : push ? q.eq("dirty", true) : q.eq("mode", "two_way");
    if (only) q = q.eq("user_id", only);
    const { data, error } = await q.order("last_synced_at", { ascending: true, nullsFirst: true }).limit(100);
    if (error) throw new Error(error.message);
    const queue = (data ?? []) as (LinkRow & { dirty: boolean })[];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let link = queue.shift(); link && Date.now() < deadline; link = queue.shift()) await one(link);
    }));
  } catch (e) {
    errors++;
    console.error("[calendar] Google sync run failed", e);
  }
  return { users, errors };
}

/**
 * Call from a server action or route after a calendar change. Every change
 * marks every linked member dirty, and a push rebuilds each one's calendar, so
 * pushing on every save gets costly when several people edit at once. By
 * default the background job pushes the batch instead (Google lags up to 30
 * minutes). Set CALENDAR_SYNC_ON_SAVE=1 on Vercel to push right after each save.
 */
export function queueGoogleSync() {
  if (!googleReady() || process.env.CALENDAR_SYNC_ON_SAVE !== "1") return;
  after(() => syncDirtyLinks(20_000, { pull: false }).then(() => undefined));
}

/** Re-check everyone once a day so new dates roll into the 12-month window. */
export async function markStaleLinksDirty() {
  const admin = createAdminClient();
  const dayAgo = new Date(Date.now() - 86400000).toISOString();
  const { error } = await admin
    .from("google_calendar_links")
    .update({ dirty: true })
    .eq("status", "active")
    .lt("pushed_at", dayAgo);
  // Before 0106 there's only last_synced_at (which two-way moves on every look).
  if (error) await admin.from("google_calendar_links").update({ dirty: true }).eq("status", "active").lt("last_synced_at", dayAgo);
}
