// Subscriptions & Renewals: shared types, labels and helpers (safe in client components).
// Tables live in supabase/migrations/0039_subscriptions.sql.

import { daysBetween } from "@/lib/funding";

export type SubKind = "subscription" | "renewal";
export type Recurring = "none" | SubKind;

export const KINDS: { key: SubKind; label: string; hint: string }[] = [
  { key: "subscription", label: "Subscription", hint: "A recurring charge, like a monthly software plan" },
  { key: "renewal", label: "Renewal", hint: "Something that expires and has to be renewed, like a domain, license or membership" },
];
export const KIND_LABEL: Record<string, string> = { subscription: "Subscription", renewal: "Renewal" };

/** Billing cycle presets, in months. Anything else shows as "Every N months". */
export const CYCLES: { months: number; label: string }[] = [
  { months: 1, label: "Monthly" },
  { months: 3, label: "Every 3 months" },
  { months: 6, label: "Every 6 months" },
  { months: 12, label: "Yearly" },
  { months: 24, label: "Every 2 years" },
  { months: 36, label: "Every 3 years" },
];
export function cycleLabel(months: number | null | undefined): string {
  if (!months) return "–";
  return CYCLES.find((c) => c.months === months)?.label ?? (months % 12 === 0 ? `Every ${months / 12} years` : `Every ${months} months`);
}
export const cycleUnit = (months: number) => (months === 1 ? "mo" : months === 12 ? "yr" : cycleLabel(months).toLowerCase());

export const REMIND_OPTIONS = [0, 3, 7, 14, 30, 60, 90];
export const remindLabel = (d: number) => (d === 0 ? "On the day" : d === 1 ? "1 day before" : `${d} days before`);

export interface Subscription {
  id: string; name: string; kind: SubKind; vendor_id: string | null; vendor: string | null; amount: number; cycle_months: number;
  next_due: string | null; started_on: string | null; auto_renew: boolean; owner_id: string | null; remind_days: number;
  account_login: string | null; manage_url: string | null; method_id: string | null; category_id: string | null; fund_id: string | null;
  status: "active" | "cancelled"; ends_on: string | null; notes: string | null; purchase_id: string | null;
  created_by: string | null; created_at: string; updated_at: string;
  /** The purchase it came from was edited to this price, and nobody has said yet whether to use it (0114). */
  price_ask: number | null; price_ask_from: string | null;
}
/** Numbers come back from the database as text. */
export const readSub = (s: Subscription): Subscription => ({ ...s, amount: Number(s.amount), price_ask: s.price_ask == null ? null : Number(s.price_ask) });
export const SUB_COLS = "id, name, kind, vendor_id, vendor, amount, cycle_months, next_due, started_on, auto_renew, owner_id, remind_days, account_login, manage_url, method_id, category_id, fund_id, status, ends_on, notes, purchase_id, created_by, created_at, updated_at, price_ask, price_ask_from";

export interface SubEvent {
  id: number; sub_id: string; at: string; kind: string; due_before: string | null; due_after: string | null; amount: number | null;
  note: string | null; expense_id: string | null; purchase_id: string | null; actor_id: string | null;
}
export const EVENT_LABEL: Record<string, string> = {
  added: "Added", renewed: "Renewed", auto_renewed: "Renewed automatically", cancelled: "Cancelled", reactivated: "Reactivated", changed: "Changed", price_kept: "Price kept",
};

/** For the Purchases "renews an existing one" picker (fin_sub_pick_list). */
export interface SubPick {
  id: string; name: string; kind: SubKind; vendor_id: string | null; amount: number; cycle_months: number; next_due: string | null;
  auto_renew: boolean; owner_id: string | null; remind_days: number; account_login: string | null; manage_url: string | null;
  category_id: string | null; fund_id: string | null;
}

/** Cost spread over a month / a year, to compare monthly and yearly things. */
export const perMonth = (s: Pick<Subscription, "amount" | "cycle_months">) => Number(s.amount) / Math.max(1, s.cycle_months);
export const perYear = (s: Pick<Subscription, "amount" | "cycle_months">) => perMonth(s) * 12;

/** d + n months, same rule as the database (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(ymd: string, months: number): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

export type DueState = "cancelled" | "lapsed" | "due_today" | "soon" | "ok" | "no_date";
export const DUE_STYLE: Record<DueState, { label: string; color: string }> = {
  cancelled: { label: "Cancelled", color: "#64748b" },
  lapsed: { label: "Overdue", color: "#b91c1c" },
  due_today: { label: "Due today", color: "#b91c1c" },
  soon: { label: "Coming up", color: "#b45309" },
  ok: { label: "Active", color: "#2f6b3a" },
  no_date: { label: "No date set", color: "#64748b" },
};

/** Where a subscription stands today. "soon" = inside its reminder window. */
export function dueState(s: Pick<Subscription, "status" | "next_due" | "remind_days" | "auto_renew">, today: string): { state: DueState; days: number | null } {
  if (s.status === "cancelled") return { state: "cancelled", days: null };
  if (!s.next_due) return { state: "no_date", days: null };
  const days = daysBetween(today, s.next_due);
  if (days < 0) return { state: s.auto_renew ? "ok" : "lapsed", days };
  if (days === 0) return { state: "due_today", days };
  if (days <= Math.max(s.remind_days, 7)) return { state: "soon", days };
  return { state: "ok", days };
}

export function inDays(days: number | null): string {
  if (days == null) return "";
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}
