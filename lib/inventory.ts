// Inventory app: shared types and display helpers (browser and server).
// Data comes from the inv_* functions in supabase/migrations/0038_inventory.sql.

export const INV_PERMS = [
  "open_app", "move_stock", "allocate", "request_edits", "edit_parts", "add_parts", "delete_parts", "approve_edits",
  "manage_locations", "undo_moves", "export", "manage_categories", "settings", "manage_permissions",
] as const;
export type InvPerm = (typeof INV_PERMS)[number];

export type Shape = "none" | "sheet" | "bar" | "round" | "fastener" | "spacer" | "gear" | "linear";
export type LowLevel = "ok" | "low" | "below" | "out";

export interface SpecField {
  key: string;
  label: string;
  type: "text" | "number" | "choice" | "bool";
  unit?: string;
  choices?: string[];
  in_table?: boolean;
}

export interface Category {
  id: string;
  parent_id: string | null;
  name: string;
  icon: string | null;
  sort: number;
  default_shape: Shape;
  fields: SpecField[];
  subteam: string | null;
  /** IPN abbreviation, 3 letters or numbers, unique (default: first 3 letters of the name). Starts its parts' IPNs: FAS-M3X10. */
  ipn_code?: string | null;
  /** New names for the usual shape's size fields, by size key: Wheels { od: "Diameter", id_text: "Bore", t: "Width" }. */
  size_labels?: Record<string, string> | null;
}

export interface Location {
  id: string;
  parent_id: string | null;
  code: string;
  name: string;
  color: LocColor | null;
  eff_color: LocColor | null;
  sort: number;
  notes: string | null;
}

export interface Catalog {
  version: number;
  categories: Category[];
  locations: Location[];
  vendors: { id: string; name: string }[];
  subteams: string[];
  settings: { kerf: number; scrap_len: number; scrap_side: number; buffer_pct: number; buffer_min: number; require_approval: boolean };
}

export interface LocRef { id: string; code: string; name: string; color: LocColor | null; path?: string }

/** One part as search results, tables and cards show it (inv_part_row). */
export interface PartRow {
  id: string;
  code: string;
  ipn?: string | null;
  name: string;
  size_line: string | null;
  category_id: string;
  specs: Record<string, string>;
  size: Record<string, string | number>;
  shape: Shape;
  unit: string;
  on_hand: number;
  allocated: number;
  available: number;
  low_level: LowLevel;
  min_qty: number | null;
  track_pieces: boolean;
  consumable: boolean;
  vendor_id: string | null;
  price: number | null;
  photo: string | null;
  loc: LocRef | null;
  more_locs: number;
  here?: number;
}

export interface Part {
  id: string;
  code: string;
  /** Typed part of the IPN (M3X10); the full IPN (FAS-M3X10) is built by the database. */
  ipn_suffix: string | null;
  ipn: string | null;
  name: string;
  description: string | null;
  category_id: string;
  shape: Shape;
  size: Record<string, string | number>;
  specs: Record<string, string>;
  part_no: string | null;
  vendor_id: string | null;
  vendor2_id: string | null;
  url: string | null;
  unit: string;
  pack_qty: number | null;
  price: number | null;
  price_on: string | null;
  links: { label: string; url: string }[];
  default_location_id: string | null;
  min_qty: number | null;
  track_pieces: boolean;
  keep_uncut: boolean;
  is_component: boolean;
  is_assembly: boolean;
  is_virtual: boolean;
  purchasable: boolean;
  made_in_house: boolean;
  consumable: boolean;
  locked: boolean;
  subteam: string | null;
  tags: string[];
  notes: string | null;
  photos: string[];
  on_hand: number;
  allocated: number;
  available: number;
  low_level: LowLevel;
  uncut_left: number | null;
  archived_at: string | null;
  archive_reason: string | null;
  updated_at: string;
}

export interface Move {
  id: number;
  kind: string;
  qty: number;
  after_qty: number | null;
  reason: string | null;
  note: string | null;
  at: string;
  undone: boolean;
  actor_id: string | null;
  who: string | null;
  loc_code: string | null;
  loc_color?: LocColor | null;
  build: string | null;
  code?: string;
  name?: string;
  size_line?: string | null;
  unit?: string;
  source?: string;
}

export interface Piece {
  id: string;
  code: string;
  len: number;
  width: number | null;
  full_size: boolean;
  status: string;
  location_id: string | null;
  loc_code: string | null;
  loc_color: LocColor | null;
}

export interface PartView {
  part: Part;
  size_line: string | null;
  category_path: string;
  low_threshold: number | null;
  vendor: { id: string; name: string; website: string | null } | null;
  vendor2: { id: string; name: string } | null;
  stock: (LocRef & { location_id: string; qty: number; path: string })[];
  default_location: (LocRef & { path: string }) | null;
  pieces: Piece[];
  allocations: ({ id: string; build_id: string; build: string; due_on: string | null; qty: number; used_qty: number; note: string | null } & CutList)[];
  history: Move[];
  log: { id: number; action: string; changes: Record<string, unknown> | null; at: string; who: string | null }[];
  assembly: { part_id: string; code: string; name: string; size_line: string | null; qty: number; note: string | null; available: number }[];
  used_in: { code: string; name: string; qty: number }[];
  favorite: boolean;
  my_request: { id: string; changes: Record<string, unknown>; note: string | null } | null;
  pending_requests: number;
  incoming: { request_id: string; num: number; status: string; qty: number; received: number; expected_on: string | null }[];
  /** "FAS" (or the top-level code when no subcategory has one), or null when there's no code yet. */
  ipn_prefix: string | null;
  codes: PartCode[];
}

/** A barcode or QR code (manufacturer, vendor) linked to a part. Scanning it opens the part. */
export interface PartCode { id: string; code: string; format: string | null; label: string | null; added_at: string; who: string | null }

/** What a stock-changing function returns, so the screen updates without a reload. */
/** A cut-list allocation: cut_count pieces of cut_len (× cut_width for sheets), cut_done of them cut so far. Null for a plain one. */
export interface CutList { cut_count: number | null; cut_len: number | null; cut_width: number | null; cut_done: number }

/** "4 × 22 in." or "2 × 22 × 34 in." for a cut list. */
export const cutListLabel = (a: CutList) =>
  a.cut_count ? `${a.cut_count} × ${a.cut_width ? `${frac(a.cut_width)} × ` : ""}${frac(a.cut_len)} in.` : "";

/** The full length (long stock) or W × H (sheet) of a cut-stock part, from its size. */
export function fullSize(p: { shape: Shape; size: Record<string, string | number> }): { len: number | null; width: number | null } {
  const n = (v: unknown) => (v == null || v === "" ? null : parseLen(String(v)));
  return p.shape === "sheet" ? { len: n(p.size.h), width: n(p.size.w) } : { len: n(p.size.len), width: null };
}

/** How many cuts of len (× width for sheets) fit in one full length or sheet, with kerf. Same as SQL inv_cuts_per_full. */
export function cutsPerFull(p: { shape: Shape; size: Record<string, string | number> }, len: number | null, width: number | null, kerf: number): number {
  const f = fullSize(p);
  if (!len || len <= 0 || !f.len) return 0;
  if (p.shape !== "sheet") return Math.floor((f.len + kerf) / (len + kerf));
  if (!width || width <= 0 || !f.width) return 0;
  const fit = (a: number, b: number) => Math.floor((f.width! + kerf) / (a + kerf)) * Math.floor((f.len! + kerf) / (b + kerf));
  return Math.max(fit(width, len), fit(len, width));
}

export interface MoveReply {
  move_id: number | null;
  on_hand: number;
  allocated: number;
  available: number;
  low_level: LowLevel;
  uncut_left: number | null;
  stock: { location_id: string; qty: number }[];
  codes?: string[];
  /** inv_cut: the build allocation this cut counted against. */
  counted?: { build: string; cut_done?: number; cut_count?: number; used?: number } | null;
}

// ---------------------------------------------------------------- dashboard
export const CARD_TYPES = [
  { type: "recent", label: "Recently viewed", hint: "The last parts you opened" },
  { type: "fav_parts", label: "Favorite parts", hint: "Parts you starred, with a quick + / −" },
  { type: "fav_categories", label: "Favorite categories", hint: "Category tiles you starred" },
  { type: "low_stock", label: "Low stock", hint: "Parts at or near their minimum" },
  { type: "active_pos", label: "Active purchase orders", hint: "Open orders from Purchases" },
  { type: "incoming", label: "Incoming for my parts", hint: "Ordered items linked to parts you starred" },
  { type: "my_allocations", label: "My allocations", hint: "Stock you reserved for builds" },
  { type: "recent_moves", label: "Recent stock changes", hint: "The latest adds and takes" },
  { type: "pending_edits", label: "Pending edits", hint: "Edit requests waiting, and your own" },
  { type: "location", label: "Location shortcut", hint: "Everything in one bin or cabinet" },
] as const;
export type CardType = (typeof CARD_TYPES)[number]["type"];
export interface Card { type: CardType; size?: "compact" | "tall"; filter?: string; location_id?: string }
export const cardKey = (c: Card) => (c.type === "location" && c.location_id ? `location:${c.location_id}` : c.type);

// ---------------------------------------------------------------- locations
export const LOC_COLORS = {
  blue: { label: "Blue", hex: "#2563eb" },
  purple: { label: "Purple", hex: "#7c3aed" },
  green: { label: "Green", hex: "#15803d" },
  red: { label: "Red", hex: "#dc2626" },
  orange: { label: "Orange", hex: "#ea580c" },
  yellow: { label: "Yellow", hex: "#ca8a04" },
  teal: { label: "Teal", hex: "#0f766e" },
  pink: { label: "Pink", hex: "#db2777" },
  gray: { label: "Gray", hex: "#64748b" },
  black: { label: "Black", hex: "#1f2937" },
} as const;
export type LocColor = keyof typeof LOC_COLORS;
export const locHex = (c: string | null | undefined) => (c && c in LOC_COLORS ? LOC_COLORS[c as LocColor].hex : "#94a3b8");

// ---------------------------------------------------------------- low stock
export const LOW = {
  ok: { label: "OK", color: "#15803d" },
  low: { label: "Low", color: "#b45309" },
  below: { label: "Below minimum", color: "#b91c1c" },
  out: { label: "Out", color: "#b91c1c" },
} as const;

// ---------------------------------------------------------------- sizes
export const SHAPES: { key: Shape; label: string; fields: { key: string; label: string; text?: boolean; unit?: string }[] }[] = [
  { key: "none", label: "No size", fields: [] },
  { key: "sheet", label: "Sheet / plate", fields: [{ key: "w", label: "W", unit: "in." }, { key: "h", label: "H", unit: "in." }, { key: "t", label: "Thickness", unit: "in." }] },
  { key: "bar", label: "Extrusion / bar / rect. tube", fields: [{ key: "w", label: "W", unit: "in." }, { key: "h", label: "H", unit: "in." }, { key: "len", label: "Length", unit: "in." }, { key: "wall", label: "Wall", unit: "in." }] },
  { key: "round", label: "Round tube / rod / shaft", fields: [{ key: "od", label: "OD / size", unit: "in." }, { key: "profile", label: "Profile", text: true }, { key: "len", label: "Length", unit: "in." }, { key: "wall", label: "Wall", unit: "in." }] },
  { key: "fastener", label: "Fastener", fields: [{ key: "thread", label: "Thread or diameter", text: true }, { key: "len", label: "Length", unit: "in." }, { key: "head", label: "Head", text: true }] },
  { key: "spacer", label: "Spacer / bearing / washer", fields: [{ key: "id", label: "ID", unit: "in." }, { key: "id_text", label: "ID (text, e.g. 1/2 hex)", text: true }, { key: "od", label: "OD", unit: "in." }, { key: "t", label: "Thickness", unit: "in." }] },
  { key: "gear", label: "Gear / pulley / sprocket", fields: [{ key: "teeth", label: "Teeth" }, { key: "pitch", label: "Pitch", text: true }, { key: "bore", label: "Bore", text: true }] },
  { key: "linear", label: "Wire / belt / chain", fields: [{ key: "gauge", label: "Gauge or pitch", text: true }, { key: "len", label: "Length" }, { key: "len_unit", label: "Unit (ft, in., m)", text: true }] },
];
export const PIECE_SHAPES: Shape[] = ["sheet", "bar", "round"];

/** The size keys of a shape: a spec field with one of these keys is that size's table column, not a second input. */
export const sizeKeys = (shape: Shape) => new Set((SHAPES.find((x) => x.key === shape)?.fields ?? []).map((f) => f.key));

/**
 * A shape's size fields, with the category's own names when the part uses the category's usual shape:
 * its size name, else the name of the spec column for that size. Text sizes also get that column's choices.
 */
export function sizeFieldsFor(shape: Shape, cat: Pick<Category, "default_shape" | "size_labels" | "fields"> | null | undefined) {
  const def = SHAPES.find((x) => x.key === shape) ?? SHAPES[0]!;
  const own = !!cat && cat.default_shape === shape;
  const labels = own ? cat.size_labels ?? {} : {};
  return def.fields.map((f) => {
    const col = own ? cat.fields.find((x) => x.key === f.key) : undefined;
    return { ...f, label: labels[f.key]?.trim() || col?.label.trim() || f.label, choices: f.text && col?.type === "choice" ? col.choices ?? [] : [] };
  });
}

/** Other words people use for each size field, to catch spec fields that repeat a size. */
const SIZE_WORDS: Record<string, string[]> = {
  w: ["w", "width"], h: ["h", "height"], t: ["t", "thickness", "thick"], len: ["length", "len", "l", "long"],
  wall: ["wall", "wall thickness"], od: ["od", "outer diameter", "outside diameter", "diameter", "dia", "size"],
  profile: ["profile", "shape"], thread: ["thread", "thread size", "screw size", "diameter", "dia", "size"], head: ["head", "head type", "head style"],
  id: ["id", "inner diameter", "inside diameter", "bore", "hole"], id_text: ["bore", "bore type", "hole"],
  teeth: ["teeth", "tooth count", "tooth"], pitch: ["pitch"], bore: ["bore", "hole"], gauge: ["gauge", "awg"],
  len_unit: ["unit"],
};
const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)|[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/**
 * The size field a spec label repeats, if any, for this shape: "Diameter" on a spacer → OD.
 * Spacers and gears call their thickness "width" too (wheels, pulleys).
 */
export function sizeClash(label: string, shape: Shape, labels?: Record<string, string> | null, type?: SpecField["type"]): { key: string; label: string } | null {
  const l = norm(label);
  if (!l) return null;
  const def = SHAPES.find((x) => x.key === shape);
  const hits = (def?.fields ?? []).filter((f) => {
    const words = [...(SIZE_WORDS[f.key] ?? []), norm(f.label), norm(labels?.[f.key] ?? "")];
    if (f.key === "t" && shape === "spacer") words.push("width", "face width", "tread width");
    return words.filter(Boolean).includes(l);
  });
  // A text spec ("1/2 hex") belongs in a text size field; a number in a number one.
  const f = hits.find((h) => !!h.text === (type === "text" || type === "choice")) ?? hits[0];
  return f ? { key: f.key, label: labels?.[f.key]?.trim() || f.label } : null;
}

const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
};

/** 0.5 → "1/2", 1.25 → "1 1/4", 9.875 → "9 7/8"; other values stay decimal. Same as SQL inv_frac(). */
export function frac(v: unknown): string {
  const n = num(v);
  if (n == null) return "";
  if (Number.isInteger(n)) return String(n);
  const sixteenths = n * 16;
  if (Math.abs(sixteenths - Math.round(sixteenths)) < 1e-9) {
    const whole = Math.trunc(n);
    let top = Math.round((n - whole) * 16);
    let bottom = 16;
    while (top % 2 === 0 && bottom > 1) { top /= 2; bottom /= 2; }
    return `${whole > 0 ? `${whole} ` : ""}${top}/${bottom}`;
  }
  return String(Math.round(n * 10000) / 10000);
}

/** Parse "1/2", "1 1/4", "0.5", "22", "1-1/4" into inches. */
export function parseLen(s: string): number | null {
  const t = s.trim().replace(/(in\.?|")$/i, "").trim();
  if (!t) return null;
  const m = t.match(/^(\d+)?[\s-]*(\d+)\s*\/\s*(\d+)$/);
  if (m) {
    const whole = m[1] ? Number(m[1]) : 0;
    const d = Number(m[3]);
    return d ? whole + Number(m[2]) / d : null;
  }
  return num(t);
}

/** One readable size line. Same rules as SQL inv_size_line(). */
export function sizeLine(shape: Shape, s: Record<string, unknown>): string {
  const j = (...xs: (string | null | undefined)[]) => xs.filter((x) => x).join(" × ");
  const f = (k: string) => frac(s[k]) || null;
  const t = (k: string) => (s[k] ? String(s[k]) : null);
  const inch = (x: string) => (x ? `${x} in.` : "");
  switch (shape) {
    case "sheet": return inch(j(f("w"), f("h"), f("t")));
    case "bar": return inch(j(f("w"), f("h"), f("len"))) + (f("wall") ? `, ${f("wall")} wall` : "");
    case "round": return inch(j(f("od") ? `${f("od")}${t("profile") ? ` ${t("profile")}` : ""}` : null, f("len"))) + (f("wall") ? `, ${f("wall")} wall` : "");
    case "fastener": return j(t("thread"), f("len") ? `${f("len")} in.` : null) + (t("head") ? ` ${t("head")}` : "");
    case "spacer": return inch(j(t("id_text") ?? f("id"), f("od"), f("t")));
    case "gear": return j(s.teeth ? `${s.teeth} T` : null, t("pitch"), t("bore"));
    case "linear": return j(t("gauge"), s.len ? `${s.len} ${t("len_unit") ?? "ft"}` : null);
    default: return "";
  }
}

/** "24", "2.4", "0.838" sheets → short display. */
export const qty = (n: number | string | null | undefined) => {
  const v = Number(n ?? 0);
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
};

export const signed = (n: number) => (n > 0 ? `+${qty(n)}` : n < 0 ? `−${qty(-n)}` : "0");

/** "sheets" / "lengths" for cut stock, the part's unit otherwise. */
export const stockUnit = (p: { track_pieces: boolean; shape: Shape; unit: string }) =>
  p.track_pieces ? (p.shape === "sheet" ? "sheets" : "lengths") : p.unit === "each" ? "" : p.unit;

export const pieceSize = (pc: { len: number; width: number | null }) =>
  pc.width ? `${frac(pc.width)} × ${frac(pc.len)} in.` : `${frac(pc.len)} in.`;

export const shortDate = (d: string | null | undefined) =>
  d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";

export const when = (d: string) => {
  const t = new Date(d);
  const mins = Math.round((Date.now() - t.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24 && t.getDate() === new Date().getDate()) return t.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return t.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " " + t.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
};

export const money = (n: number | null | undefined) =>
  n == null ? "" : `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const REASONS = {
  take: ["Used on robot", "Used in build", "Broken / scrap", "Count fix", "Returned to vendor"],
  add: ["Received", "Returned", "Found", "Count fix", "Made in shop"],
} as const;

export const MOVE_LABEL: Record<string, string> = {
  add: "Added", take: "Took", count: "Recount", move: "Moved", receive: "Received", use: "Used in build",
  cut: "Cut", build: "Assembly", undo: "Undo",
};

// ---------------------------------------------------------------- cut stock math
export interface CutOption { label: string; keep: { len: number; width?: number }[]; scrap: { len: number; width?: number }[] }

/** Leftover of a long-stock cut, minus kerf. Below scrapLen is offered as scrap. */
export function longCut(pieceLen: number, cut: number, kerf: number, scrapLen: number): CutOption {
  const left = Math.max(0, Math.round((pieceLen - cut - (pieceLen - cut > 0 ? kerf : 0)) * 10000) / 10000);
  if (left <= 0) return { label: "No leftover", keep: [], scrap: [] };
  return left < scrapLen
    ? { label: `${frac(left)} in. left`, keep: [], scrap: [{ len: left }] }
    : { label: `${frac(left)} in. left`, keep: [{ len: left }], scrap: [] };
}

/**
 * The two straight (guillotine) cut options for a W × L cut taken from a corner of a pw × pl sheet.
 * A: first cut across the length → (pw − W − kerf) × L strip + pw × (pl − L − kerf) remainder.
 * B: first cut along the width  → W × (pl − L − kerf) strip + (pw − W − kerf) × pl remainder.
 * Rectangles are returned as {width, len}; ones under scrapSide on either side are scrap.
 */
export function sheetCuts(pw: number, pl: number, w: number, l: number, kerf: number, scrapSide: number): CutOption[] {
  // Rotate the cut if it only fits the other way.
  if (!(w <= pw && l <= pl) && l <= pw && w <= pl) [w, l] = [l, w];
  const r = (x: number) => Math.max(0, Math.round(x * 10000) / 10000);
  const restW = r(pw - w - (pw > w ? kerf : 0));
  const restL = r(pl - l - (pl > l ? kerf : 0));
  const split = (rects: { width: number; len: number }[]) => {
    const real = rects.filter((x) => x.width > 0 && x.len > 0);
    const big = (x: { width: number; len: number }) => Math.min(x.width, x.len) >= scrapSide;
    return {
      keep: real.filter(big).map((x) => ({ len: x.len, width: x.width })),
      scrap: real.filter((x) => !big(x)).map((x) => ({ len: x.len, width: x.width })),
    };
  };
  const a = split([{ width: restW, len: l }, { width: pw, len: restL }]);
  const b = split([{ width: w, len: restL }, { width: restW, len: pl }]);
  return [
    { label: "First cut across", ...a },
    { label: "First cut along", ...b },
  ];
}

/** Clean a size object for saving: numbers as numbers, text trimmed, empties dropped. */
export function cleanSize(shape: Shape, s: Record<string, unknown>): Record<string, string | number> {
  const def = SHAPES.find((x) => x.key === shape);
  const out: Record<string, string | number> = {};
  for (const f of def?.fields ?? []) {
    const v = s[f.key];
    if (v == null || String(v).trim() === "") continue;
    if (f.text) out[f.key] = String(v).trim();
    else {
      const n = parseLen(String(v));
      if (n != null) out[f.key] = n;
    }
  }
  return out;
}

export function categoryPath(cats: Category[], id: string | null | undefined): Category[] {
  const byId = new Map(cats.map((c) => [c.id, c]));
  const out: Category[] = [];
  let c = id ? byId.get(id) : undefined;
  while (c && out.length < 8) { out.unshift(c); c = c.parent_id ? byId.get(c.parent_id) : undefined; }
  return out;
}

export function locationPath(locs: Location[], id: string | null | undefined): string {
  const byId = new Map(locs.map((l) => [l.id, l]));
  const out: string[] = [];
  let l = id ? byId.get(id) : undefined;
  while (l && out.length < 10) { out.unshift(l.name); l = l.parent_id ? byId.get(l.parent_id) : undefined; }
  return out.join(" › ");
}

/** Tree order with depth, for pickers. */
export function treeOrder<T extends { id: string; parent_id: string | null; sort: number; name: string }>(items: T[]): (T & { depth: number })[] {
  const kids = new Map<string | null, T[]>();
  for (const i of items) kids.set(i.parent_id, [...(kids.get(i.parent_id) ?? []), i]);
  const out: (T & { depth: number })[] = [];
  const walk = (pid: string | null, depth: number) => {
    for (const i of (kids.get(pid) ?? []).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))) {
      out.push({ ...i, depth });
      if (depth < 8) walk(i.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export const partHref = (code: string) => `/portal/inventory/p/${encodeURIComponent(code)}`;
export const locHref = (code: string) => `/portal/inventory/l/${encodeURIComponent(code)}`;

/** Labels encode a normal portal link, so a phone camera opens it too. */
export const labelUrl = (origin: string, kind: "p" | "l", code: string) => `${origin}/portal/inventory/${kind}/${encodeURIComponent(code)}`;

/**
 * What a scanned value points at: a portal label link (part or location), or anything else
 * (part code, IPN, piece, location code, or a manufacturer barcode / QR) to look up.
 */
export function codeFromScan(raw: string): { kind: "p" | "l" | "any"; code: string } | null {
  const s = raw.trim();
  if (!s || s.length > 500) return null;
  const m = s.match(/\/portal\/inventory\/(p|l)\/([^/?#\s]+)/i);
  if (m) return { kind: m[1]!.toLowerCase() as "p" | "l", code: decodeURIComponent(m[2]!) };
  return { kind: "any", code: s };
}

// ---------------------------------------------------------------- IPN (internal part number)
// FAS-M3X10: the part's category abbreviation (or the nearest one above it that has one), then the typed number.
// Same rules as SQL inv_ipn_prefix() / inv_part_ipn() in 0042_inventory_codes.sql.
export const IPN_SUFFIX_RE = /^[A-Z0-9][A-Z0-9.-]{0,19}$/;
export const cleanIpnSuffix = (s: string) => s.trim().toUpperCase().replace(/\s+/g, "");

export function ipnPrefix(cats: Category[], id: string | null | undefined): string | null {
  const path = categoryPath(cats, id);
  return [...path].reverse().find((c) => c.ipn_code)?.ipn_code ?? null;
}

/** Default abbreviation for a category: the first 3 letters of its name (the database picks another if taken). */
export const defaultIpnCode = (name: string) => name.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);

/** Printed codes always point at the live site, even when made on a preview or local copy. */
export const SITE_ORIGIN = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.team9181.org").replace(/\/$/, "");

/**
 * What a part's QR code holds by default: a portal link, so a phone camera opens the part (after signing in)
 * and the Scan page reads it too. The path uses the permanent part code (P-XXXX), so the label keeps working
 * if the IPN changes; the IPN and name ride along in the query for anyone reading the raw text.
 */
export function partQrUrl(p: { code: string; ipn?: string | null; name: string }) {
  const q = new URLSearchParams();
  if (p.ipn) q.set("ipn", p.ipn);
  q.set("n", p.name);
  return `${SITE_ORIGIN}/portal/inventory/p/${encodeURIComponent(p.code)}?${q.toString()}`;
}

/**
 * Plain-text option: the IPN and the part name on two lines, or just the name when there's no IPN yet.
 * inv_lookup reads it back (whole value, then the first line, then an exact, unique part name).
 */
export const partQrText = (p: { ipn?: string | null; name: string }) => (p.ipn ? `${p.ipn}\n${p.name}` : p.name);

/** What a part's QR can hold: the link with the IPN and name, only the link (fewer, bigger squares), or plain text. */
export type PartQrKind = "link" | "url" | "text";

/**
 * The text and error correction for a part's QR. "Only the link" also uses level L, so the code has as few
 * squares as possible. A part that isn't saved yet has no link, so it gets the plain text.
 */
export function partQr(kind: PartQrKind, p: { code: string | null; ipn?: string | null; name: string }): { text: string; ecc: "L" | "M" } {
  if (kind === "text" || !p.code) return { text: partQrText(p), ecc: "M" };
  if (kind === "url") return { text: labelUrl(SITE_ORIGIN, "p", p.code), ecc: "L" };
  return { text: partQrUrl({ code: p.code, ipn: p.ipn, name: p.name }), ecc: "M" };
}

/** Readable names for what the camera reported. */
export const CODE_FORMATS: Record<string, string> = {
  qr_code: "QR", data_matrix: "Data Matrix", aztec: "Aztec", pdf417: "PDF417", ean_13: "EAN-13", ean_8: "EAN-8",
  upc_a: "UPC-A", upc_e: "UPC-E", code_128: "Code 128", code_39: "Code 39", code_93: "Code 93", codabar: "Codabar", itf: "ITF", typed: "Typed",
};

// ---------------------------------------------------------------- New-part suggestions
// Built from the category, size and specs while a new part is filled in. Each field stays
// filled automatically until the person types in it; clearing it hands it back.

export interface PartSuggestion { name: string; description: string; ipnSuffix: string; tags: string[] }

/** One IPN piece: "1/2 hex" → "0.5HEX", "#10-32" → "10-32", 0.125 → "0.125". */
function ipnToken(v: unknown): string {
  let s = typeof v === "number" ? String(Math.round(v * 10000) / 10000) : String(v ?? "").trim();
  s = s.replace(/(\d+)[\s-]+(\d+)\/(\d+)|(\d+)\/(\d+)/g, (m) => {
    const n = parseLen(m);
    return n == null ? m : String(Math.round(n * 10000) / 10000);
  });
  return s.toUpperCase().replace(/[^A-Z0-9.-]/g, "").replace(/^[.-]+|[.-]+$/g, "");
}

/** Size keys left out of the IPN: they describe the part but don't tell sizes apart. */
const IPN_SKIP = new Set(["head", "len_unit", "wall", "profile"]);

/** A multi-word category as initials for names: "Socket Head Cap Screws" → "SHCS", "Lock Nuts" → "LN".
 *  Small words are skipped; a word that's already an acronym (COTS) or has digits (3D) stays whole. */
export function shortCat(name: string): string {
  const words = name.trim().split(/[\s/_-]+/).filter((w) => w && !/^(and|&|of|the|for|with|a|an)$/i.test(w));
  if (words.length <= 1) return name.trim();
  return words.map((w) => (/^[A-Z0-9]{2,}$/.test(w) || /\d/.test(w) ? w : w[0]!.toUpperCase())).join("");
}

export function suggestPart(cats: Category[], categoryId: string | null | undefined, shape: Shape,
  size: Record<string, unknown>, specs: Record<string, unknown>): PartSuggestion {
  const path = categoryPath(cats, categoryId);
  const cat = path[path.length - 1];
  const clean = cleanSize(shape, size);
  const line = sizeLine(shape, clean);
  const fields = cat?.fields ?? [];
  const val = (k: string) => String(specs[k] ?? "").trim();

  // Name, kept short: subcategory, compact size (1/2 hex×3×1"), then up to two choice specs not already in the size.
  const compact = line.replace(/ × /g, "×").replace(/ in\./g, '"').replace(/, /g, " ");
  const words = fields.filter((f) => f.type === "choice" && val(f.key) && !line.toLowerCase().includes(val(f.key).toLowerCase())).map((f) => val(f.key)).slice(0, 2);
  const name = [shortCat(cat?.name ?? ""), compact, ...words].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();

  // Description: where it lives, its size and every filled spec.
  const specText = fields.map((f) => {
    const v = val(f.key);
    if (!v) return null;
    if (f.type === "bool") return v === "true" ? f.label : null;
    return `${f.label}: ${v}${f.type === "number" && f.unit ? ` ${f.unit}` : ""}`;
  }).filter(Boolean);
  const description = [
    path.length ? path.map((c) => c.name).join(" › ") : null,
    line ? `Size: ${line}` : null,
    specText.length ? specText.join(", ") : null,
  ].filter(Boolean).join(". ") + (path.length || line || specText.length ? "." : "");

  // IPN number: the sizes in order (M3X10, 0.5HEX-3X1), or the specs if there's no size.
  const def = SHAPES.find((x) => x.key === shape);
  let toks = (def?.fields ?? []).filter((f) => !IPN_SKIP.has(f.key) && clean[f.key] != null)
    .map((f) => ipnToken(f.key === "teeth" ? `${clean[f.key]}T` : clean[f.key])).filter(Boolean);
  if (!toks.length) toks = fields.filter((f) => f.type !== "bool" && val(f.key)).map((f) => ipnToken(val(f.key))).filter(Boolean);
  let ipnSuffix = toks.reduce((acc, t) => (!acc ? t : `${acc}${/[A-Z]$/.test(acc) ? "-" : "X"}${t}`), "");
  ipnSuffix = ipnSuffix.slice(0, 20).replace(/[.-]+$/, "");
  if (!IPN_SUFFIX_RE.test(ipnSuffix)) ipnSuffix = "";

  // Tags: the category path, text and choice values (thread, bore, color), and Yes specs.
  const raw = [
    ...path.map((c) => c.name),
    ...(def?.fields ?? []).filter((f) => f.text && clean[f.key] != null && f.key !== "len_unit").map((f) => String(clean[f.key])),
    ...fields.filter((f) => (f.type === "choice" || f.type === "text") && val(f.key)).map((f) => val(f.key)),
    ...fields.filter((f) => f.type === "bool" && val(f.key) === "true").map((f) => f.label),
  ];
  const tags = [...new Set(raw.map((x) => x.toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ").trim()).filter((x) => x && x.length <= 30))].slice(0, 10);

  return { name, description, ipnSuffix, tags };
}

// Learning from the parts already in the category: each sibling's name, IPN number, description
// and tags are turned into a template by swapping its own values for slots ("3 in. Compliant
// Wheels" → "{s.od:f} in. {p.type} {cat}"), and the template most siblings share is filled in
// with the new part's values. Fields with no usable pattern fall back to suggestPart().

export interface SiblingPart {
  name: string; description: string | null; ipn_suffix: string | null; tags: string[] | null;
  shape: Shape; size: Record<string, unknown> | null; specs: Record<string, unknown> | null;
}

type Slots = Map<string, string>; // slot → text for this part

const decStr = (n: number) => String(Math.round(n * 10000) / 10000);

/** The values a part's text can be built from, keyed by slot. */
function textSlots(catName: string, shape: Shape, size: Record<string, unknown>, specs: Record<string, unknown>): Slots {
  const m: Slots = new Map();
  const clean = cleanSize(shape, size);
  const line = sizeLine(shape, clean);
  if (line) m.set("{size}", line);
  if (catName) m.set("{cat}", catName);
  for (const [k, v] of Object.entries(clean)) {
    if (typeof v === "number") { m.set(`{s.${k}:f}`, frac(v)); m.set(`{s.${k}:d}`, decStr(v)); }
    else m.set(`{s.${k}}`, v);
  }
  for (const [k, v] of Object.entries(specs)) {
    const s = String(v ?? "").trim();
    if (s && s !== "true" && s !== "false") m.set(`{p.${k}}`, s);
  }
  return m;
}

function ipnSlots(shape: Shape, size: Record<string, unknown>, specs: Record<string, unknown>): Slots {
  const m: Slots = new Map();
  for (const [k, v] of Object.entries(cleanSize(shape, size))) { const t = ipnToken(v); if (t) m.set(`{s.${k}}`, t); }
  for (const [k, v] of Object.entries(specs)) {
    const s = String(v ?? "").trim();
    if (s && s !== "true" && s !== "false") { const t = ipnToken(s); if (t) m.set(`{p.${k}}`, t); }
  }
  return m;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Swap a part's own values in its text for slots. Longest values first; whole values only. */
function toTemplate(text: string, slots: Slots, ipn = false): string | null {
  const pairs = [...slots].filter(([, v]) => v.length > 0).sort((a, b) => b[1].length - a[1].length);
  const used: string[] = []; // matched slots, in order; slot i is marked by private-use char U+E000+i
  const keys = new Set<string>(); // one form (fraction or decimal) per size value
  let out = text;
  for (const [slot, v] of pairs) {
    const key = slot.replace(/:[fd]\}$/, "}");
    if (keys.has(key) || used.length > 200) continue;
    const before = ipn ? (/^[0-9.]/.test(v) ? "(?<![0-9.])" : "(?<![A-Z])") : "(?<![A-Za-z0-9./#])";
    const after = ipn ? (/[0-9.]$/.test(v) ? "(?![0-9.])" : "(?![A-Z])") : "(?![A-Za-z0-9/]|\\.\\d)";
    const re = new RegExp(before + esc(v) + after, ipn ? "g" : "gi");
    if (!re.test(out)) continue;
    out = out.replace(re, String.fromCharCode(0xe000 + used.length));
    used.push(slot);
    keys.add(key);
  }
  // Only a pattern if it uses at least one of the part's own values, not just the category name.
  if (!used.some((x) => x !== "{cat}")) return null;
  return out.replace(/[\ue000-\ue0ff]/g, (c) => used[c.charCodeAt(0) - 0xe000]!);
}

/** Fill a template; slots the new part has no value for are dropped, with their separators. */
function fillTemplate(tpl: string, slots: Slots, ipn = false): string | null {
  let missing = 0;
  let filled = 0;
  let out = tpl.replace(/\{[a-z]+(?:\.[a-z0-9_]+)?(?::[fd])?\}/gi, (slot) => {
    const v = slots.get(slot);
    if (v == null || v === "") { missing++; return "\u0002"; }
    if (slot !== "{cat}") filled++;
    return v;
  });
  if (!filled) return null;
  if (missing) {
    out = ipn
      ? out.replace(/[X-]?\u0002/g, "").replace(/^[X.-]+|[X.-]+$/g, "")
      : out.replace(/\s*[×x,·-]?\s*\u0002\s*/g, " ").replace(/\(\s*\)/g, "");
  }
  return out.replace(/\s+/g, " ").replace(/\s+([.,])/g, "$1").trim();
}

function mostCommon(xs: (string | null)[]): string | null {
  const n = new Map<string, number>();
  for (const x of xs) if (x) n.set(x, (n.get(x) ?? 0) + 1);
  let best: string | null = null;
  for (const [k, c] of n) if (best == null || c > n.get(best)!) best = k; // ties keep the most recent
  return best;
}

/** Suggestions for a new part, patterned on the other parts in its category (newest first). */
export function suggestFromSiblings(cats: Category[], categoryId: string | null | undefined, shape: Shape,
  size: Record<string, unknown>, specs: Record<string, unknown>, siblings: SiblingPart[]): PartSuggestion & { learned: boolean } {
  const base = suggestPart(cats, categoryId, shape, size, specs);
  const path = categoryPath(cats, categoryId);
  const catName = path[path.length - 1]?.name ?? "";
  if (!siblings.length) return { ...base, learned: false };
  const mine = textSlots(catName, shape, size, specs);
  const mineIpn = ipnSlots(shape, size, specs);
  const sib = siblings.map((p) => ({ p, t: textSlots(catName, p.shape, p.size ?? {}, p.specs ?? {}), i: ipnSlots(p.shape, p.size ?? {}, p.specs ?? {}) }));

  const pick = (tpls: (string | null)[], slots: Slots, ipn = false) => {
    const tpl = mostCommon(tpls);
    return tpl ? fillTemplate(tpl, slots, ipn) : null;
  };
  const name = pick(sib.map((s) => toTemplate(s.p.name, s.t)), mine);
  const description = pick(sib.map((s) => (s.p.description ? toTemplate(s.p.description, s.t) : null)), mine);
  let ipnSuffix = pick(sib.map((s) => (s.p.ipn_suffix ? toTemplate(s.p.ipn_suffix, s.i, true) : null)), mineIpn, true);
  if (ipnSuffix && !IPN_SUFFIX_RE.test(ipnSuffix)) ipnSuffix = null;

  // Tags: the ones most siblings share (as slots when they are the sibling's own values), filled in.
  const counts = new Map<string, number>();
  for (const s of sib) {
    const seen = new Set<string>();
    for (const tag of s.p.tags ?? []) {
      const slot = [...s.t].find(([, v]) => v.toLowerCase() === tag.toLowerCase())?.[0];
      seen.add(slot ?? tag.toLowerCase());
    }
    for (const k of seen) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const need = Math.max(1, Math.ceil(sib.length / 2));
  const learnedTags = [...counts].filter(([, c]) => c >= need).sort((a, b) => b[1] - a[1])
    .map(([k]) => (k.startsWith("{") ? mine.get(k)?.toLowerCase() : k)).filter((x): x is string => !!x);
  const tags = [...new Set([...learnedTags, ...(learnedTags.length ? [] : base.tags)])].slice(0, 10);

  return {
    name: name || base.name,
    description: description || base.description,
    ipnSuffix: ipnSuffix ?? base.ipnSuffix,
    tags,
    learned: !!(name || description || ipnSuffix || learnedTags.length),
  };
}
