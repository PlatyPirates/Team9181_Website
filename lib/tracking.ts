// Tracking numbers on purchases (0116): which carrier a number belongs to, and where to follow it. No secrets here.

export type Carrier = "ups" | "fedex" | "dhl" | "usps" | "amazon" | "ontrac" | "other";
export const CARRIERS: Record<Carrier, string> = { ups: "UPS", fedex: "FedEx", dhl: "DHL", usps: "USPS", amazon: "Amazon", ontrac: "OnTrac", other: "Other" };
/** Carriers with a free service that tells anyone holding the number when the package should arrive. */
export const LIVE_CARRIERS = ["ups", "fedex", "dhl"] as const;
export type LiveCarrier = (typeof LIVE_CARRIERS)[number];

export type ShipStatus = "new" | "label" | "transit" | "out" | "delivered" | "problem";
export const SHIP_STATUS: Record<ShipStatus, string> = {
  new: "Not checked yet", label: "Label made, not shipped yet", transit: "On the way", out: "Out for delivery", delivered: "Delivered", problem: "Problem or delay",
};

export interface Shipment {
  id: string; order_id: string | null; request_id: string | null; carrier: Carrier; number: string | null; url: string | null; status: ShipStatus;
  detail: string | null; eta: string | null; delivered_on: string | null; checked_at: string | null; error: string | null;
}
export const SHIP_COLS = "id, order_id, request_id, carrier, number, url, status, detail, eta, delivered_on, checked_at, error";
export interface TrackInput { carrier: Carrier; number: string | null; url: string | null }

const PATTERNS: [Carrier, RegExp][] = [
  ["ups", /^1Z[0-9A-Z]{16}$/],
  ["amazon", /^TBA\d{10,15}$/],
  ["usps", /^(420\d{5}(\d{4})?)?9[1-5]\d{18,20}$/],
  ["usps", /^[A-Z]{2}\d{9}US$/],
  ["fedex", /^(\d{12}|\d{15}|96\d{20}|61\d{18})$/],
  ["dhl", /^(\d{10}|JD\d{16,18}|JJD\d{14,20}|GM\d{16,20})$/],
  ["ontrac", /^([CD]\d{14}|1LS[0-9A-Z]{10,20})$/],
];
const HOSTS: [Carrier, RegExp][] = [
  ["ups", /(^|\.)ups\.com$/], ["fedex", /(^|\.)fedex\.com$/], ["dhl", /(^|\.)dhl\.(com|de)$/], ["usps", /(^|\.)usps\.com$/],
  ["amazon", /(^|\.)amazon\.com$/], ["ontrac", /(^|\.)ontrac\.com$/],
];
const compact = (s: string) => s.replace(/[\s-]/g, "").toUpperCase();

export const carrierOf = (number: string): Carrier | null => PATTERNS.find(([, p]) => p.test(compact(number)))?.[0] ?? null;

export function trackUrl(s: Pick<Shipment, "carrier" | "number" | "url">): string | null {
  const n = s.number && encodeURIComponent(s.number);
  if (n) switch (s.carrier) {
    case "ups": return `https://www.ups.com/track?tracknum=${n}`;
    case "fedex": return `https://www.fedex.com/fedextrack/?trknbr=${n}`;
    case "dhl": return `https://www.dhl.com/us-en/home/tracking.html?tracking-id=${n}`;
    case "usps": return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`;
    case "amazon": if (!s.url) return `https://track.amazon.com/tracking/${n}`; break;
    case "ontrac": return `https://www.ontrac.com/tracking/?number=${n}`;
  }
  return s.url && /^https?:\/\//i.test(s.url) ? s.url : null;
}

function fromUrl(raw: string): TrackInput | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = HOSTS.find(([, p]) => p.test(u.hostname.toLowerCase()))?.[0] ?? null;
  // The number is one of the link's values or a piece of its path. A store's own page may carry its order number, so only trust clear matches there.
  const parts = [...u.searchParams.values(), ...u.pathname.split("/"), ...u.hash.split(/[/=&#?]/)].flatMap((p) => p.split(/[,\s]/)).map(compact).filter(Boolean);
  for (const p of parts) {
    const c = carrierOf(p);
    if (c && (c === host || (!host && (c === "ups" || c === "amazon")))) return { carrier: c, number: p, url: raw };
  }
  return { carrier: host ?? "other", number: null, url: raw };
}

/** Reads one or more numbers or links, on separate lines or separated by commas or spaces. A number no carrier matches is kept as "Other". `bad` is what can't be a tracking number. */
export function parseTracking(text: string, pick: Carrier | null = null): { items: TrackInput[]; bad: string[] } {
  const items: TrackInput[] = [], bad: string[] = [];
  const add = (i: TrackInput) => { if (!items.some((x) => (x.number ?? x.url) === (i.number ?? i.url))) items.push(i); };
  const number = (raw: string) => {
    const n = compact(raw), c = pick ?? carrierOf(n) ?? "other";
    if (/^(?=.*\d)[0-9A-Z]{6,60}$/.test(n)) { add({ carrier: c, number: n, url: null }); return true; }
    return false;
  };
  for (const chunk of text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)) {
    if (/^(https?:\/\/|www\.)\S+$/i.test(chunk) || /https?:\/\//i.test(chunk)) {
      for (const word of chunk.split(/\s+/)) {
        const url = /^www\./i.test(word) ? `https://${word}` : word;
        const got = /^https?:/i.test(url) && url.length <= 1000 ? fromUrl(url) : null;
        if (got) add(got); else if (!number(word)) bad.push(word);
      }
      continue;
    }
    // "9400 1000 0000 ..." is one number; "1Z... 1Z..." is two.
    if (carrierOf(chunk) || (pick && !/\s/.test(chunk))) { number(chunk); continue; }
    for (const word of chunk.split(/\s+/)) if (!number(word)) bad.push(word);
  }
  return { items, bad };
}
