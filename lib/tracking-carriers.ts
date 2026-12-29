import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import type { LiveCarrier, ShipStatus } from "@/lib/tracking";

// Asks UPS, FedEx and DHL where a package is (0116). Each one is off until its keys are set in Vercel:
//   UPS_CLIENT_ID + UPS_CLIENT_SECRET        developer.ups.com
//   FEDEX_API_KEY + FEDEX_SECRET_KEY         developer.fedex.com
//   DHL_API_KEY                              developer.dhl.com (free level: 250 a day, 1 a second)
// Only the tracking number is sent. USPS limits its service to whoever shipped the package, so it only gets a link.

export interface TrackResult { status: ShipStatus; detail: string | null; eta: string | null; delivered: string | null }

/**
 * Off for now (SirFelix, 2026-12-29): tracking is only a number and a link to open. While this is false no carrier
 * is ever contacted, even with keys set, and the pages show nothing about automatic updates. Set it to true to turn them on.
 */
export const AUTO_TRACKING: boolean = false;

const env = (k: string) => process.env[k]?.trim() || null;
export function carriersOn(): Record<LiveCarrier, boolean> {
  if (!AUTO_TRACKING) return { ups: false, fedex: false, dhl: false };
  return {
    ups: !!(env("UPS_CLIENT_ID") && env("UPS_CLIENT_SECRET")),
    fedex: !!(env("FEDEX_API_KEY") && env("FEDEX_SECRET_KEY")),
    dhl: !!env("DHL_API_KEY"),
  };
}

/** Shown to members, so it never carries a carrier's raw reply. */
class TrackError extends Error {}
const NOT_FOUND = "The carrier doesn't know this number yet. It can take a day after the label is made.";

/* eslint-disable @typescript-eslint/no-explicit-any -- carrier replies, every field may be missing */
async function call(url: string, init: RequestInit, name: string): Promise<{ status: number; body: any }> {
  let res: Response;
  try { res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(6000) }); }
  catch { throw new TrackError(`${name} didn't answer. Trying again later.`); }
  if (res.status === 401 || res.status === 403) throw new TrackError(`${name} refused our key. A Lead should check it in Vercel.`);
  if (res.status === 429) throw new TrackError(`${name}'s limit is used up for now. Trying again later.`);
  if (res.status >= 500) throw new TrackError(`${name} is having trouble. Trying again later.`);
  return { status: res.status, body: await res.json().catch(() => null) };
}

const tokens = new Map<string, { token: string; until: number }>();
async function token(name: string, url: string, init: RequestInit): Promise<string> {
  const have = tokens.get(name);
  if (have && have.until > Date.now()) return have.token;
  const { status, body } = await call(url, { method: "POST", ...init }, name);
  if (typeof body?.access_token !== "string") throw new TrackError(status < 300 ? `${name} didn't answer properly. Trying again later.` : `${name} refused our key. A Lead should check it in Vercel.`);
  tokens.set(name, { token: body.access_token, until: Date.now() + Math.max(60, Number(body.expires_in ?? 3600) - 120) * 1000 });
  return body.access_token;
}

const ymd = (v: unknown): string | null => {
  const s = String(v ?? ""), m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(s);
  if (!m) return null;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  return Number.isNaN(Date.parse(`${day}T00:00:00Z`)) ? null : day;
};
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null);

export function readUps(body: any, number: string): TrackResult {
  const packs: any[] = (body?.trackResponse?.shipment ?? []).flatMap((s: any) => s?.package ?? []);
  const p = packs.find((x) => x?.trackingNumber === number) ?? packs[0];
  if (!p) throw new TrackError(NOT_FOUND);
  const day = (t: string) => ymd((p.deliveryDate ?? []).find((d: any) => d?.type === t)?.date);
  const last = p.activity?.[0], detail = text(p.currentStatus?.description) ?? text(last?.status?.description);
  const type = String(last?.status?.type ?? "").toUpperCase(), code = String(p.currentStatus?.code ?? "");
  const delivered = code === "011" || type === "D" || !!day("DEL");
  const status: ShipStatus = delivered ? "delivered" : /out for delivery/i.test(detail ?? "") ? "out" : type === "X" ? "problem" : type === "M" || type === "MV" ? "label" : "transit";
  return { status, detail, eta: day("RDD") ?? day("SDD"), delivered: delivered ? day("DEL") ?? ymd(last?.date) : null };
}

export function readFedex(body: any): TrackResult {
  const r = body?.output?.completeTrackResults?.[0]?.trackResults?.[0];
  if (!r || r.error || !r.latestStatusDetail) throw new TrackError(NOT_FOUND);
  const day = (t: string) => ymd((r.dateAndTimes ?? []).find((d: any) => d?.type === t)?.dateTime);
  const code = String(r.latestStatusDetail.derivedCode ?? r.latestStatusDetail.code ?? "").toUpperCase();
  const window = (w: any) => ymd(w?.window?.ends) ?? ymd(w?.window?.begins);
  const delivered = code === "DL";
  const status: ShipStatus = delivered ? "delivered" : code === "OD" ? "out" : ["DE", "SE", "CA", "RS", "DY"].includes(code) ? "problem" : ["OC", "IN"].includes(code) ? "label" : "transit";
  return {
    status, detail: text(r.latestStatusDetail.statusByLocale) ?? text(r.latestStatusDetail.description),
    eta: day("ESTIMATED_DELIVERY") ?? window(r.estimatedDeliveryTimeWindow) ?? window(r.standardTransitTimeWindow),
    delivered: delivered ? day("ACTUAL_DELIVERY") ?? ymd(r.scanEvents?.[0]?.date) : null,
  };
}

export function readDhl(body: any): TrackResult {
  const s = body?.shipments?.[0];
  if (!s) throw new TrackError(NOT_FOUND);
  const code = String(s.status?.statusCode ?? "").toLowerCase(), detail = text(s.status?.description) ?? text(s.status?.status);
  const delivered = code === "delivered";
  const status: ShipStatus = delivered ? "delivered" : code === "failure" ? "problem" : code === "pre-transit" ? "label" : /out for delivery|with delivery courier/i.test(detail ?? "") ? "out" : "transit";
  return { status, detail, eta: ymd(s.estimatedTimeOfDelivery), delivered: delivered ? ymd(s.status?.timestamp) : null };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

async function ask(carrier: LiveCarrier, number: string): Promise<TrackResult> {
  if (carrier === "ups") {
    const t = await token("UPS", "https://onlinetools.ups.com/security/v1/oauth/token", {
      headers: { Authorization: `Basic ${Buffer.from(`${env("UPS_CLIENT_ID")}:${env("UPS_CLIENT_SECRET")}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    });
    const { status, body } = await call(`https://onlinetools.ups.com/api/track/v1/details/${encodeURIComponent(number)}?locale=en_US`, {
      headers: { Authorization: `Bearer ${t}`, transId: crypto.randomUUID(), transactionSrc: "purchases" },
    }, "UPS");
    if (status >= 400) throw new TrackError(NOT_FOUND);
    return readUps(body, number);
  }
  if (carrier === "fedex") {
    const t = await token("FedEx", "https://apis.fedex.com/oauth/token", {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: env("FEDEX_API_KEY")!, client_secret: env("FEDEX_SECRET_KEY")! }).toString(),
    });
    const { status, body } = await call("https://apis.fedex.com/track/v1/trackingnumbers", {
      method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json", "X-locale": "en_US" },
      body: JSON.stringify({ includeDetailedScans: false, trackingInfo: [{ trackingNumberInfo: { trackingNumber: number } }] }),
    }, "FedEx");
    if (status >= 400) throw new TrackError(NOT_FOUND);
    return readFedex(body);
  }
  const { status, body } = await call(`https://api-eu.dhl.com/track/shipments?trackingNumber=${encodeURIComponent(number)}&language=en`, { headers: { "DHL-API-Key": env("DHL_API_KEY")! } }, "DHL");
  if (status >= 400) throw new TrackError(NOT_FOUND);
  return readDhl(body);
}

/** Checks packages that are due, or just `ids`. Used by the background job, after adding a number, and by "Check now". */
export async function checkShipments({ ids, budgetMs = 8000 }: { ids?: string[]; budgetMs?: number } = {}): Promise<number | "skipped"> {
  const on = carriersOn(), carriers = (Object.keys(on) as LiveCarrier[]).filter((c) => on[c]);
  if (!carriers.length || (ids && !ids.length)) return "skipped";
  const started = Date.now(), admin = createAdminClient();
  const { data, error } = await admin.rpc("pur_ship_due", { p_carriers: carriers, p_limit: 12, p_ids: ids ?? null });
  if (error) throw new Error(error.message);
  const due = (data ?? []) as { id: string; carrier: LiveCarrier; number: string }[];
  let done = 0;
  // Each carrier in turn, one package at a time, the carriers side by side. What doesn't fit is asked at the next check.
  await Promise.all(carriers.map(async (c) => {
    for (const [i, s] of due.filter((d) => d.carrier === c).entries()) {
      if (Date.now() - started > budgetMs) return;
      if (c === "dhl" && i) await new Promise((r) => setTimeout(r, 1100));
      let args: Record<string, unknown>;
      try {
        const r = await ask(c, s.number);
        args = { p_status: r.status, p_detail: r.detail, p_eta: r.eta, p_delivered: r.delivered };
      } catch (e) {
        if (!(e instanceof TrackError)) console.error("[tracking]", c, e instanceof Error ? e.message : e);
        args = { p_status: "new", p_detail: null, p_eta: null, p_delivered: null, p_error: e instanceof TrackError ? e.message : "Couldn't read the carrier's answer." };
      }
      const { error: bad } = await admin.rpc("pur_ship_result", { p_ship: s.id, ...args });
      if (bad) console.error("[tracking] save", bad.message); else done++;
    }
  }));
  return done;
}
