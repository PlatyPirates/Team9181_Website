// Daily CPU budget meter (migration 0035). Each server instance adds up its own
// CPU time (process.cpuUsage, including start-up) and reports it to Supabase
// every few hours (Lead-set), at shutdown, or on "Measure now"; Supabase keeps today's total and says whether the site is over
// the Lead's cap ("low-power mode"). Started once per instance from
// instrumentation.ts. Plain fetch only, so it adds almost nothing itself.

type Usage = { user: number; system: number };
interface MeterState {
  reported: Usage;
  lastReport: number;
  busy: boolean;
  lean: boolean;
  checkedAt: number;
  totalMs: number;
  capMs: number;
  reportEveryMs: number;
}

const KEY = Symbol.for("team9181.cpuMeter");
const CHECK_EVERY_MS = 60_000;
const DEFAULT_REPORT_EVERY_MS = 6 * 3600_000; // Lead-set (cpu_budget.report_minutes); 6 hours until the first answer

function state(): MeterState | undefined {
  return (globalThis as Record<symbol, MeterState | undefined>)[KEY];
}

function env() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url: url.replace(/\/$/, ""), key } : null;
}

async function rest(path: string, init: RequestInit = {}) {
  const e = env();
  if (!e) return null;
  const r = await fetch(`${e.url}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: e.key, Authorization: `Bearer ${e.key}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    cache: "no-store",
  });
  return r.ok ? r.json() : null;
}

async function warnLeads(totalMs: number, capMs: number) {
  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) return;
  const leads = ((await rest("profiles?select=email&role=eq.lead&status=eq.active")) ?? []) as { email: string | null }[];
  const to = leads.map((l) => l.email).filter(Boolean) as string[];
  if (!to.length) return;
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.team9181.org").replace(/\/$/, "");
  const min = (ms: number) => (ms / 60000).toFixed(1);
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.CALENDAR_FROM_EMAIL || process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>",
      to,
      subject: `Website server time: ${min(totalMs)} of ${min(capMs)} minutes used today`,
      html: `<p>The website has used about <b>${min(totalMs)} of its ${min(capMs)}-minute</b> daily server-time budget.</p>
        <p>At the cap it switches to low-power mode until midnight Central: background runs pause, Training autosave and time tracking pause. Browsing and saving keep working.</p>
        <p><a href="${site}/portal/calendar/settings#budget">Daily CPU budget settings</a></p>`,
    }),
  }).catch(() => undefined);
}

async function report(s: MeterState, now: Usage) {
  const ms = Math.round((now.user - s.reported.user + now.system - s.reported.system) / 1000);
  s.busy = true;
  try {
    const r = (await rest("rpc/cpu_meter_add", { method: "POST", body: JSON.stringify({ p_ms: ms }) })) as
      | { total_ms: number; cap_ms: number; lean: boolean; warn: boolean; report_minutes?: number }
      | null;
    s.reported = now; // count it as sent even if the database isn't set up yet
    s.lastReport = Date.now();
    if (r) {
      s.lean = !!r.lean;
      s.totalMs = Number(r.total_ms) || 0;
      s.capMs = Number(r.cap_ms) || 0;
      s.checkedAt = Date.now();
      const every = Number(r.report_minutes);
      if (every >= 5) s.reportEveryMs = every * 60_000;
      if (r.warn) await warnLeads(s.totalMs, s.capMs);
    }
  } catch {
    // Never let the meter break a request.
  } finally {
    s.busy = false;
  }
}

export function startCpuMeter() {
  if (state() || !env()) return;
  const s: MeterState = {
    reported: { user: 0, system: 0 }, // start-up CPU counts too
    lastReport: Date.now(),
    busy: false,
    lean: false,
    checkedAt: 0,
    totalMs: 0,
    capMs: 0,
    reportEveryMs: DEFAULT_REPORT_EVERY_MS,
  };
  (globalThis as Record<symbol, MeterState>)[KEY] = s;
  const tick = () => {
    if (s.busy || Date.now() - s.lastReport < s.reportEveryMs) return;
    void report(s, process.cpuUsage());
  };
  setInterval(tick, CHECK_EVERY_MS).unref?.();
  // Best effort: report what's left when the instance is shut down.
  process.once("SIGTERM", () => { if (!s.busy) void report(s, process.cpuUsage()); });
}

/** "Measure now": report this instance's CPU right away and return today's totals. */
export async function measureNow(): Promise<{ totalMs: number; capMs: number; lean: boolean } | null> {
  const s = state();
  if (!s) return null;
  await report(s, process.cpuUsage());
  return { totalMs: s.totalMs, capMs: s.capMs, lean: s.lean };
}

/**
 * Is the site in low-power mode (today's CPU at the Lead's cap)? Uses this
 * instance's last answer when it's under 10 minutes old, else asks Supabase.
 * False when the meter isn't set up.
 */
export async function siteIsLean(): Promise<boolean> {
  const s = state();
  if (s && Date.now() - s.checkedAt < 10 * 60_000) return s.lean;
  const lean = (await rest("rpc/cpu_is_lean", { method: "POST", body: "{}" }).catch(() => null)) === true;
  if (s) { s.lean = lean; s.checkedAt = Date.now(); }
  return lean;
}
