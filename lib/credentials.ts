// Team Credentials (/portal/credentials): types and small helpers. The database side is supabase/migrations/0109_team_credentials.sql and 0110_credentials_details.sql.
import { cycleLabel } from "@/lib/subscriptions";

export type CredKind = "login" | "key" | "note";
/** `field:<label>` is a hidden detail. */
export type CredPart = "password" | "key" | "notes" | `field:${string}`;
export const KINDS: { key: CredKind; label: string }[] = [
  { key: "login", label: "Account" }, { key: "key", label: "Private key" }, { key: "note", label: "Private note" },
];
const PART_LABEL: Record<string, string> = { password: "Password", key: "Private key", notes: "Private notes", totp: "Setup key for 6-digit codes" };
export const partLabel = (p: string) => PART_LABEL[p] ?? p.replace(/^field:/, "");

/** Any other info: a name and a value. A hidden one's value is encrypted, so it isn't in the list. */
export interface CredDetail { label: string; value?: string; hidden: boolean }
/** Names to start from, and whether they're usually worth hiding. */
export const DETAIL_IDEAS: { label: string; hidden: boolean }[] = [
  { label: "Signs in with", hidden: false }, { label: "Linked to", hidden: false }, { label: "Device", hidden: false }, { label: "Passkey on", hidden: false },
  { label: "2-step phone", hidden: false }, { label: "Account number", hidden: false }, { label: "Limits", hidden: false },
  { label: "API key", hidden: true }, { label: "Hint", hidden: true }, { label: "Recovery codes", hidden: true },
];

/** What it costs and when it renews: a line in Finances > Subscriptions & Renewals. No amount = this person can't see Finances. */
export interface CredPay { id: string; name: string; kind: string; cycle_months: number; next_due: string | null; auto_renew: boolean; status: string; ends_on: string | null; amount: number | null }
export interface CredTotp { secret: string; digits: number; period: number; algorithm: string }

export interface CredItem {
  id: string; kind: CredKind; title: string; category: string; username: string; url: string; about: string;
  audience: "leads" | "admins";
  has_password: boolean; has_key: boolean; has_notes: boolean;
  has_totp: boolean; details: CredDetail[]; pay: CredPay | null;
  changed_at: string; changed_by: string | null; updated_at: string;
  level: "manage" | "edit" | "view";
  /** Who it's shared with by name. Only for people who can manage it, like `lost`. */
  people: { id: string; name: string; can_edit: boolean; active: boolean }[] | null;
  /** People who have seen what's in there now, and can't open it any more. */
  lost: { name: string; parts: string[] }[] | null;
}
export interface CredMember { id: string; name: string; role: string; admin: boolean }
export interface CredSub { id: string; name: string; next_due: string | null }
export interface CredList { can_pay: boolean; /** In Finances already, to pick from. */ subs: CredSub[]; lead: boolean; admin: boolean; /** Team Admins, and Leads one of them picked. */ history: boolean; items: CredItem[]; members: CredMember[] | null }
export interface CredLog { id: number; at: string; who: string; item_id: string | null; title: string; action: string; detail: string }
export interface CredSecret { password: string; key: string; notes: string; fields?: { label: string; value: string }[]; totp?: CredTotp | null }
export interface CredOld { part: string; value: string; until: string }
export type CredExport = CredSecret & { title: string; category: string; username: string; url: string; about: string; details: CredDetail[]; pay: Pick<CredPay, "name" | "amount" | "cycle_months" | "next_due"> | null };

export const parts = (i: CredItem): CredPart[] =>
  [i.has_password && "password", i.has_key && "key", i.has_notes && "notes"].filter(Boolean) as CredPart[];
export const isUrl = (v: string) => /^https?:\/\/\S+$/i.test(v);

const VERB: Record<string, string> = {
  added: "added it", viewed: "looked at the", copied: "copied the", opened: "opened", changed: "changed the", shared: "shared it", unshared: "stopped sharing it", deleted: "deleted it", exported: "saved it",
};
export const logLine = (l: CredLog) => {
  if (l.action === "opened") return l.detail === "earlier passwords" ? "looked at what it was before" : "opened it to change it";
  return `${VERB[l.action] ?? l.action}${l.detail ? ` ${l.detail}` : ""}`;
};

export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
/** A date with no time, like 2029-07-21. */
export const dateLabel = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
export const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" });

/** Letters, digits and symbols that aren't easy to mix up (no 0/O, 1/l/I). */
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!#%*+-=?@";
export function newPassword(length = 20): string {
  let out = "";
  while (out.length < length) {
    // Values past the last full round are thrown away, so every letter is as likely as the next.
    for (const b of crypto.getRandomValues(new Uint8Array(length))) {
      if (b < 256 - (256 % LETTERS.length) && out.length < length) out += LETTERS[b % LETTERS.length];
    }
  }
  return out;
}

const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
/** What someone pasted as the setup key: the key itself, or the otpauth:// link inside the QR code. */
export function readTotp(text: string): Partial<CredTotp> | null {
  const t = text.trim();
  if (!t) return null;
  if (!/^otpauth:/i.test(t)) return { secret: t };
  const q = new URLSearchParams(t.split("?")[1] ?? "");
  return { secret: q.get("secret") ?? "?", digits: Number(q.get("digits")) || 6, period: Number(q.get("period")) || 30, algorithm: (q.get("algorithm") ?? "SHA1").replace("-", "") };
}
/** Back to text: just the key when it's the usual kind, else the link, so nothing is lost. */
export const totpText = (t: CredTotp | null | undefined, name = "") => !t?.secret ? ""
  : t.digits === 6 && t.period === 30 && t.algorithm === "SHA1" ? t.secret
  : `otpauth://totp/${encodeURIComponent(name || "Team")}?secret=${t.secret}&digits=${t.digits}&period=${t.period}&algorithm=${t.algorithm}`;

/** "Renews Jul 21, 2029 · Yearly · $11.98" */
export function payLine(p: CredPay): string {
  if (p.status === "cancelled") return `Cancelled${p.ends_on ? `, works until ${dateLabel(p.ends_on)}` : ""}`;
  const verb = p.auto_renew ? "Renews" : p.kind === "renewal" ? "Expires" : "Payment due";
  return [p.next_due && `${verb} ${dateLabel(p.next_due)}`, cycleLabel(p.cycle_months), p.amount !== null && (Number(p.amount) > 0 ? `$${Number(p.amount).toFixed(2)}` : "Free")].filter(Boolean).join(" · ");
}
/** Worth a warning in the list: it runs out within 30 days unless someone renews it, or it already has. */
export const payDue = (p: CredPay | null, today: string): string | null => {
  if (!p?.next_due || p.auto_renew || p.status !== "active") return null;
  const days = Math.round((Date.parse(p.next_due) - Date.parse(today)) / 86400000);
  const what = p.kind === "renewal" ? ["Expired", "Expires"] : ["Payment was due", "Payment due"];
  return days < 0 ? `${what[0]} ${dateLabel(p.next_due)}` : days <= 30 ? `${what[1]} ${dateLabel(p.next_due)}` : null;
};

/** The columns Proton Pass reads under Settings > Import > Generic CSV. It has no place for a key, so that goes in the note. */
export function protonCsv(rows: CredExport[]): string {
  const lines = rows.map((r) => {
    const mail = /^\S+@\S+\.\S+$/.test(r.username);
    const note = [r.about, r.category && `Category: ${r.category}`, ...r.details.filter((d) => !d.hidden).map((d) => `${d.label}: ${d.value}`), ...(r.fields ?? []).map((f) => `${f.label}: ${f.value}`),
      r.pay && `Payments and dates: ${r.pay.name}, $${r.pay.amount} ${cycleLabel(r.pay.cycle_months).toLowerCase()}, next ${r.pay.next_due ?? "not set"}`, r.notes, r.key].filter(Boolean).join("\n\n");
    return [r.title, r.url, mail ? r.username : "", mail ? "" : r.username, r.password, note, totpText(r.totp, r.title)].map(cell).join(",");
  });
  return ["name,url,email,username,password,note,totp", ...lines].join("\r\n");
}

export const keyFileName = (title: string, key: string) => {
  const name = title.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "key";
  return `${name}.${/^\s*[{[]/.test(key) ? "json" : /-----BEGIN/.test(key) ? "pem" : "txt"}`;
};
