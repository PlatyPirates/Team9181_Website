// Where things sit on a page: photo sizes, and layouts made of sections side by side or stacked.
// Shared by Documentation pages and Training lessons. The matching styles are in app/globals.css.

export const PIC_SIZES = [[33, "Small"], [50, "Medium"], [75, "Large"], [100, "Full"]] as const;
export const PIC_SIDES = [["left", "Left"], ["center", "Center"], ["right", "Right"]] as const;
export type PicSide = (typeof PIC_SIDES)[number][0];

/** How wide a photo or video is on its page (a percent, or null for its own size) and where it sits. Beside words on the left or right. */
export function pictureBox(a: { size?: unknown; side?: unknown }): { size: number | null; side: PicSide | null } {
  const size = typeof a.size === "number" && Number.isFinite(a.size) ? Math.min(100, Math.max(15, Math.round(a.size))) : null;
  return { size, side: a.side === "left" || a.side === "center" || a.side === "right" ? a.side : null };
}

export type LayDir = "row" | "col";
export const layDir = (v: unknown): LayDir => (v === "col" ? "col" : "row");
/** A layout holds up to this many sections, and sections can be split this many layouts deep. */
export const MAX_CELLS = 6, MAX_LAYERS = 4;
/** How much of a row a section takes, next to the others in it. */
export const cellShare = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(6, Math.max(1, Math.round(v))) : 2);

/** A ready-made structure. A part with its own parts is split again. */
export interface Shape { dir: LayDir; parts: { g: number; in?: Shape }[] }
const line = (dir: LayDir, ...g: number[]): Shape => ({ dir, parts: g.map((x) => ({ g: x })) });
const rows = (...r: Shape[]): Shape => ({ dir: "col", parts: r.map((x) => ({ g: 2, in: x })) });
const row = (...g: number[]) => line("row", ...g);
export const SHAPES: { name: string; shape: Shape }[] = [
  { name: "2 columns", shape: row(2, 2) },
  { name: "Narrow and wide columns", shape: row(2, 4) },
  { name: "Wide and narrow columns", shape: row(4, 2) },
  { name: "3 columns", shape: row(2, 2, 2) },
  { name: "Wide middle column", shape: row(2, 4, 2) },
  { name: "4 columns", shape: row(2, 2, 2, 2) },
  { name: "2 rows", shape: line("col", 2, 2) },
  { name: "3 rows", shape: line("col", 2, 2, 2) },
  { name: "2 by 2 grid", shape: rows(row(2, 2), row(2, 2)) },
  { name: "3 by 2 grid", shape: rows(row(2, 2, 2), row(2, 2, 2)) },
  { name: "2 over 1", shape: { dir: "col", parts: [{ g: 2, in: row(2, 2) }, { g: 2 }] } },
  { name: "1 over 2", shape: { dir: "col", parts: [{ g: 2 }, { g: 2, in: row(2, 2) }] } },
  { name: "1 beside 2 stacked", shape: { dir: "row", parts: [{ g: 2 }, { g: 2, in: line("col", 2, 2) }] } },
  { name: "2 stacked beside 1", shape: { dir: "row", parts: [{ g: 2, in: line("col", 2, 2) }, { g: 2 }] } },
  { name: "3 over narrow and wide", shape: rows(row(2, 2, 2), row(2, 4)) },
  { name: "Wide and narrow, then switched", shape: rows(row(4, 2), row(2, 4)) },
];
export const shapeLayers = (s: Shape): number => 1 + Math.max(0, ...s.parts.map((p) => (p.in ? shapeLayers(p.in) : 0)));
