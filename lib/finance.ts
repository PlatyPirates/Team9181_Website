// Finances: shared types, labels and small helpers (safe in client components).
// Tables live in supabase/migrations/0012_finance.sql.

export { money, seasonLabel, seasonFor, prevSeason, nextSeason, shortDate, todayCT, MONTHS } from "@/lib/funding";

export const FIN_PERMS = [
  "open_app", "view_summary", "view_detail", "view_fees", "submit_expense", "record", "approve",
  "manage_fees", "manage_budget", "manage_subscriptions", "export", "settings", "grant_access", "manage_permissions",
] as const;
export type FinPerm = (typeof FIN_PERMS)[number];

export interface Category {
  id: string;
  key: string | null;
  direction: "in" | "out";
  parent_id: string | null;
  label: string;
  color: string;
  sort: number;
  is_system: boolean;
  archived_at: string | null;
}
export const CATEGORY_COLS = "id, key, direction, parent_id, label, color, sort, is_system, archived_at";

export interface Fund {
  id: string;
  season: string;
  name: string;
  restricted: boolean;
  funding_item_id: string | null;
  allowed_category_ids: string[];
  spend_by: string | null;
  notes: string | null;
  archived_at: string | null;
}
export const FUND_COLS = "id, season, name, restricted, funding_item_id, allowed_category_ids, spend_by, notes, archived_at";

export interface Account {
  id: string;
  name: string;
  kind: string;
  opening_balance: number;
  opening_date: string | null;
  reconciled_through: string | null;
  sort: number;
  archived_at: string | null;
}

export const ACCOUNT_KINDS = [
  { key: "bank", label: "Bank account" },
  { key: "school", label: "School activity account" },
  { key: "online", label: "PayPal, Venmo or similar" },
  { key: "cash", label: "Cash box" },
  { key: "other", label: "Other" },
] as const;

export const EXPENSE_STATUSES = [
  { key: "requested", label: "Requested", color: "#b45309" },
  { key: "approved", label: "Approved, not paid", color: "#1f4e86" },
  { key: "paid", label: "Paid", color: "#2f6b3a" },
  { key: "declined", label: "Declined", color: "#9f1d1d" },
  { key: "void", label: "Void", color: "#64748b" },
] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number]["key"];
export const EXPENSE_STATUS: Record<string, { label: string; color: string }> = Object.fromEntries(
  EXPENSE_STATUSES.map((s) => [s.key, { label: s.label, color: s.color }]),
);

export const PAY_METHODS = [
  { key: "cash", label: "Cash" },
  { key: "check", label: "Check" },
  { key: "online", label: "Online" },
  { key: "other", label: "Other" },
] as const;

export const APPLIES_TO = [
  { key: "all", label: "All students" },
  { key: "new", label: "New students" },
  { key: "returning", label: "Returning students" },
  { key: "travelers", label: "Students who travel" },
  { key: "custom", label: "Picked by hand" },
] as const;

export interface ExpenseRow {
  id: string; season: string; spent_on: string; vendor: string | null; description: string; amount: number;
  category_id: string; fund_id: string | null; account_id: string | null; status: ExpenseStatus; paid_by: "team" | "person";
  reimburse_to: string | null; reimbursed_on: string | null; receipt_path: string | null; notes: string | null;
  decision_note: string | null; import_batch_id: string | null; requested_by: string | null; approved_by: string | null;
  approved_at: string | null; created_by: string | null; created_at: string;
}
export interface IncomeRow {
  id: string; season: string; received_on: string; category_id: string; amount: number; source_name: string | null;
  description: string | null; fund_id: string | null; account_id: string | null; notes: string | null;
  import_batch_id: string | null; created_by: string | null; created_at: string;
}

/** A row of fin_flows(): one aggregated money movement. */
export interface Flow {
  season: string;
  month: string | null;
  src: string;
  dst: string;
  amount: number;
  pledged: boolean;
  label: string | null;
}

// ---------------------------------------------------------------- category tree

export class CategoryTree {
  readonly byId: Map<string, Category>;
  readonly kids: Map<string | null, Category[]>;
  constructor(readonly all: Category[]) {
    this.byId = new Map(all.map((c) => [c.id, c]));
    this.kids = new Map();
    for (const c of [...all].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label))) {
      const k = c.parent_id;
      this.kids.set(k, [...(this.kids.get(k) ?? []), c]);
    }
  }
  children(id: string | null, includeArchived = false): Category[] {
    return (this.kids.get(id) ?? []).filter((c) => includeArchived || !c.archived_at);
  }
  roots(direction: "in" | "out", includeArchived = false): Category[] {
    return this.children(null, includeArchived).filter((c) => c.direction === direction);
  }
  /** Ancestors from the root down, including the category itself. */
  path(id: string): Category[] {
    const out: Category[] = [];
    let c = this.byId.get(id);
    while (c) { out.unshift(c); c = c.parent_id ? this.byId.get(c.parent_id) : undefined; }
    return out;
  }
  root(id: string): Category | undefined { return this.path(id)[0]; }
  depth(id: string): number { return this.path(id).length; }
  /** The category and everything under it. */
  subtree(id: string): string[] {
    const out = [id];
    for (const k of this.children(id, true)) out.push(...this.subtree(k.id));
    return out;
  }
  label(id: string | null | undefined, full = false): string {
    if (!id) return "–";
    const p = this.path(id);
    if (!p.length) return "Unknown";
    return full ? p.map((c) => c.label).join(" › ") : p[p.length - 1]!.label;
  }
  /** Flat list for a <select>: every category with indentation, in tree order. */
  options(direction: "in" | "out", opts: { manualOnly?: boolean } = {}): { id: string; label: string; depth: number }[] {
    const out: { id: string; label: string; depth: number }[] = [];
    const walk = (list: Category[], depth: number) => {
      for (const c of list) {
        if (opts.manualOnly && c.is_system) continue;
        out.push({ id: c.id, label: c.label, depth });
        walk(this.children(c.id), depth + 1);
      }
    };
    walk(this.roots(direction), 0);
    return out;
  }
  byKey(key: string): Category | undefined { return this.all.find((c) => c.key === key); }
}

export const indentLabel = (o: { label: string; depth: number }) => `${" ".repeat(o.depth)}${o.depth ? "› " : ""}${o.label}`;

// ---------------------------------------------------------------- parsing

/** Parse CSV or tab-separated text (pasted from a spreadsheet). Handles quotes. */
export function parseDelimited(text: string): string[][] {
  const clean = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const firstLine = clean.split("\n", 1)[0] ?? "";
  const delim = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? "\t"
    : (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (q) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ""));
}

/** "$1,234.50", "(45.00)", "-12" → number. Parentheses mean negative. */
export function parseAmount(v: string | null | undefined): number | null {
  if (v == null) return null;
  let s = String(v).trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/[$,\s]/g, "");
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); }
  if (s.endsWith("-")) { neg = !neg; s = s.slice(0, -1); }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return Math.round((neg ? -n : n) * 100) / 100;
}

/** 2026-10-05, 10/5/2026, 10/5/26, 10-05-2026, Oct 5 2026 → "2026-10-05". */
export function parseDate(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return ymd(+m[1]!, +m[2]!, +m[3]!);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    let y = +m[3]!;
    if (y < 100) y += 2000;
    return ymd(y, +m[1]!, +m[2]!);
  }
  const t = Date.parse(s);
  if (Number.isFinite(t)) {
    const d = new Date(t);
    return ymd(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  return null;
}
function ymd(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Season label for a YYYY-MM-DD date. */
export function seasonForYmd(ymdStr: string, startMonth = 8): string {
  const y = parseInt(ymdStr.slice(0, 4), 10);
  const m = parseInt(ymdStr.slice(5, 7), 10);
  const start = m >= startMonth ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** First day of a season, YYYY-MM-DD. */
export const seasonStart = (season: string, startMonth = 8) => `${season.slice(0, 4)}-${String(startMonth).padStart(2, "0")}-01`;

export const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const money2 = (n: number | null | undefined) =>
  n == null ? "–" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n));

// ---------------------------------------------------------------- budget rows

export interface BudgetRow {
  id: string;
  label: string;
  color: string;
  budget: number | null;
  actual: number;
  committed: number;
  children: BudgetRow[];
}

/**
 * Budget vs actual for one direction. A category's actual includes everything under it.
 * Its budget is its own line if set, otherwise the sum of its children's budgets (null if none).
 */
export function buildBudgetRows(
  tree: CategoryTree, direction: "in" | "out",
  budget: Map<string, number>, actual: Map<string, number>, committed: Map<string, number>,
  opts: { hideEmpty?: boolean } = {},
): BudgetRow[] {
  const make = (c: Category): BudgetRow => {
    const children = tree.children(c.id).map(make);
    const own = budget.get(c.id);
    const kidsBudget = children.some((k) => k.budget != null) ? children.reduce((s, k) => s + (k.budget ?? 0), 0) : null;
    const sum = (m: Map<string, number>) => tree.subtree(c.id).reduce((s, id) => s + (m.get(id) ?? 0), 0);
    return {
      id: c.id, label: c.label, color: tree.root(c.id)?.color ?? c.color,
      budget: own != null ? own : kidsBudget,
      actual: sum(actual), committed: sum(committed),
      children: opts.hideEmpty ? children.filter((k) => k.budget != null || k.actual || k.committed) : children,
    };
  };
  const rows = tree.roots(direction).filter((c) => c.key !== "in_inkind").map(make);
  return opts.hideEmpty ? rows.filter((r) => r.budget != null || r.actual || r.committed) : rows;
}
