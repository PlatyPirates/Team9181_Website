// Builds the season cashflow Sankey from fin_flows() rows. Pure functions, no I/O.
//
// Columns, left to right:
//   0  where money came from: carried in, each money-in group (sponsorships, grants, fees, fundraisers…)
//   1  funds: General, plus one per restricted grant
//   2  spending groups (Competition, Travel, Robot…) and Unspent
//   3  categories of an opened group
//   4  subcategories of an opened category
// Every fund balances: anything it didn't spend flows to Unspent, and an overspend is fed by Shortfall.

import { CategoryTree, type Flow, type Fund } from "@/lib/finance";

export interface SankeyNode {
  id: string;
  label: string;
  color: string;
  col: number;
  value: number;
  /** Category id, when the node is a category. */
  categoryId?: string;
  /** Has children that can be shown. */
  expandable?: boolean;
  open?: boolean;
  /** What to add to or remove from `open` when the node is clicked. */
  toggleKey?: string;
  kind: "source" | "fund" | "spend" | "unspent" | "shortfall" | "carry" | "inkind" | "funder";
}
export interface SankeyLink { from: string; to: string; value: number; pledged: boolean }
export interface SankeyData { nodes: SankeyNode[]; links: SankeyLink[]; totalIn: number; totalOut: number; unspent: number; carry: number }

export interface SankeyOptions {
  season: string;
  pledged: boolean;
  inkind: boolean;
  /** Category ids (and 'funders:<category id>') that are opened. */
  open: Set<string>;
  minShare: number;
  /** Viewer can see funder names (view_detail). */
  detail: boolean;
}

const catId = (key: string) => (key.startsWith("cat:") ? key.slice(4) : null);

/** Money carried into `season`: everything received minus everything paid in earlier seasons, plus opening balances. */
export function carryIn(flows: Flow[], season: string): number {
  let n = 0;
  for (const f of flows) {
    if (f.pledged) continue;
    const intoFund = f.dst.startsWith("fund:") && !f.src.startsWith("fund:");
    const outOfFund = f.src.startsWith("fund:");
    if (f.src === "opening") { if (f.season <= season) n += f.amount; continue; }
    if (f.season >= season) continue;
    if (intoFund) n += f.amount;
    else if (outOfFund) n -= f.amount;
  }
  return Math.round(n * 100) / 100;
}

export function buildSankey(allFlows: Flow[], tree: CategoryTree, funds: Fund[], opt: SankeyOptions): SankeyData {
  const flows = allFlows.filter((f) => f.season === opt.season && f.src !== "opening" && (opt.pledged || !f.pledged) && (opt.inkind || f.dst !== "inkind"));
  const nodes = new Map<string, SankeyNode>();
  const links = new Map<string, SankeyLink>();
  const addNode = (n: Omit<SankeyNode, "value">) => {
    if (!nodes.has(n.id)) nodes.set(n.id, { ...n, value: 0 });
    return nodes.get(n.id)!;
  };
  const addLink = (from: string, to: string, value: number, pledged: boolean) => {
    if (value <= 0) return;
    const k = `${from}→${to}→${pledged ? 1 : 0}`;
    const l = links.get(k);
    if (l) l.value += value; else links.set(k, { from, to, value, pledged });
  };
  const fundMap = new Map(funds.map((f) => [f.id, f]));
  const fundNode = (key: string) => {
    const id = key.slice(5);
    const f = fundMap.get(id);
    return addNode({ id: key, label: id === "general" ? "General fund" : f?.name ?? "Restricted fund", color: id === "general" ? "#57534e" : "#1f4e86", col: 1, kind: "fund" });
  };

  // ---- carry
  const carry = carryIn(allFlows, opt.season);
  if (carry > 0) {
    addNode({ id: "carry", label: "Carried in", color: "#78716c", col: 0, kind: "carry" });
    fundNode("fund:general");
    addLink("carry", "fund:general", carry, false);
  }

  // ---- money in
  const smallIn = new Map<string, number>();
  for (const f of flows) {
    if (!f.src.startsWith("cat:")) continue;
    const id = catId(f.src)!;
    const path = tree.path(id);
    const root = path[0];
    if (!root) continue;
    let srcId: string;
    if (f.dst === "inkind") {
      srcId = `cat:${root.id}`;
      addNode({ id: srcId, label: root.label, color: root.color, col: 0, kind: "source", categoryId: root.id });
      addNode({ id: "inkind", label: "Donated goods & services", color: root.color, col: 2, kind: "inkind" });
      addLink(srcId, "inkind", f.amount, f.pledged);
      continue;
    }
    // Opened: show funders (for award streams) or the next level of categories.
    let node = root;
    for (let d = 1; d < path.length && opt.open.has(path[d - 1]!.id); d++) node = path[d]!;
    if (opt.open.has(`funders:${root.id}`) && f.label) {
      srcId = `fdr:${root.id}:${f.label}`;
      addNode({ id: srcId, label: f.label, color: root.color, col: 0, kind: "funder", categoryId: root.id, expandable: true, open: true, toggleKey: `funders:${root.id}` });
    } else {
      srcId = `cat:${node.id}`;
      addNode({
        id: srcId, label: node.label, color: node.color || root.color, col: 0, kind: "source", categoryId: node.id,
        expandable: root.is_system ? opt.detail && root.key !== "in_fees" : tree.children(node.id).length > 0 || node.id !== root.id,
        open: opt.open.has(node.id) || opt.open.has(`funders:${root.id}`) || node.id !== root.id,
        // A shown child with nothing under it collapses its parent when clicked.
        toggleKey: root.is_system ? `funders:${root.id}` : tree.children(node.id).length > 0 ? node.id : node.parent_id ?? node.id,
      });
    }
    fundNode(f.dst);
    addLink(srcId, f.dst, f.amount, f.pledged);
    smallIn.set(srcId, (smallIn.get(srcId) ?? 0) + f.amount);
  }

  // ---- money out
  for (const f of flows) {
    if (!f.src.startsWith("fund:") || !f.dst.startsWith("cat:")) continue;
    const path = tree.path(catId(f.dst)!);
    if (!path.length) continue;
    fundNode(f.src);
    let prev = f.src;
    for (let d = 0; d < path.length; d++) {
      const c = path[d]!;
      const id = `cat:${c.id}`;
      const kids = tree.children(c.id);
      addNode({ id, label: c.label, color: path[0]!.color, col: 2 + d, kind: "spend", categoryId: c.id, expandable: kids.length > 0 && d < 2, open: opt.open.has(c.id), toggleKey: c.id });
      addLink(prev, id, f.amount, f.pledged);
      prev = id;
      const isLast = d === path.length - 1;
      if (!opt.open.has(c.id) || d >= 2) break;
      if (isLast) {
        // Spent on the group itself while it's opened: show as "Other <group>".
        const rest = `rest:${c.id}`;
        addNode({ id: rest, label: `${c.label}, not split`, color: path[0]!.color, col: 3 + d, kind: "spend" });
        addLink(id, rest, f.amount, f.pledged);
      }
    }
  }

  // ---- balance each fund
  const fundIn = new Map<string, number>();
  const fundOut = new Map<string, number>();
  for (const l of links.values()) {
    if (l.to.startsWith("fund:")) fundIn.set(l.to, (fundIn.get(l.to) ?? 0) + l.value);
    if (l.from.startsWith("fund:")) fundOut.set(l.from, (fundOut.get(l.from) ?? 0) + l.value);
  }
  let unspent = 0;
  for (const n of [...nodes.values()].filter((n) => n.kind === "fund")) {
    const diff = Math.round(((fundIn.get(n.id) ?? 0) - (fundOut.get(n.id) ?? 0)) * 100) / 100;
    if (diff > 0) {
      addNode({ id: "unspent", label: "Unspent", color: "#a8a29e", col: 2, kind: "unspent" });
      addLink(n.id, "unspent", diff, false);
      unspent += diff;
    } else if (diff < 0) {
      addNode({ id: "shortfall", label: "Shortfall", color: "#b91c1c", col: 0, kind: "shortfall" });
      addLink("shortfall", n.id, -diff, false);
    }
  }

  // ---- merge tiny sources into "Other sources"
  const totalSrc = [...smallIn.values()].reduce((s, v) => s + v, 0) + Math.max(carry, 0);
  if (opt.minShare > 0 && totalSrc > 0) {
    const tiny = [...smallIn.entries()].filter(([id, v]) => v / totalSrc < opt.minShare && id.startsWith("fdr:"));
    if (tiny.length > 1) {
      addNode({ id: "small", label: `${tiny.length} smaller sources`, color: "#a8a29e", col: 0, kind: "source" });
      for (const [id] of tiny) {
        for (const [k, l] of [...links.entries()]) {
          if (l.from !== id) continue;
          links.delete(k);
          addLink("small", l.to, l.value, l.pledged);
        }
        nodes.delete(id);
      }
    }
  }

  // ---- node values
  const linkList = [...links.values()];
  for (const n of nodes.values()) {
    const inV = linkList.filter((l) => l.to === n.id).reduce((s, l) => s + l.value, 0);
    const outV = linkList.filter((l) => l.from === n.id).reduce((s, l) => s + l.value, 0);
    n.value = Math.max(inV, outV);
  }

  // ---- order: by category sort within each column, fixed kinds first/last
  const rank = (n: SankeyNode): number => {
    if (n.kind === "carry") return -1e6;
    if (n.kind === "shortfall") return 1e6;
    if (n.kind === "unspent") return 2e6;
    if (n.kind === "inkind") return 1.5e6;
    if (n.kind === "fund") return n.id === "fund:general" ? -1 : 0;
    if (n.categoryId) {
      const p = tree.path(n.categoryId);
      return p.reduce((s, c, i) => s + (c.sort + 1) * Math.pow(1000, 2 - i), 0) + (n.kind === "funder" ? 0.5 : 0);
    }
    if (n.id.startsWith("rest:")) {
      const p = tree.path(n.id.slice(5));
      return p.reduce((s, c, i) => s + (c.sort + 1) * Math.pow(1000, 2 - i), 0) + 999;
    }
    return 5e5;
  };
  const ordered = [...nodes.values()].sort((a, b) => a.col - b.col || rank(a) - rank(b) || b.value - a.value);

  const totalIn = linkList.filter((l) => l.to.startsWith("fund:")).reduce((s, l) => s + l.value, 0);
  const totalOut = linkList.filter((l) => l.from.startsWith("fund:") && l.to !== "unspent").reduce((s, l) => s + l.value, 0);
  return { nodes: ordered, links: linkList, totalIn, totalOut, unspent, carry };
}

// ---------------------------------------------------------------- layout

export interface LaidNode extends SankeyNode { x: number; y: number; h: number }
export interface LaidLink extends SankeyLink { path: string; color: string; sy: number; ty: number; h: number }

export function layoutSankey(d: SankeyData, width: number, opts: { left?: number; right?: number; top?: number; gap?: number; minH?: number } = {}) {
  const left = opts.left ?? 190, right = opts.right ?? 210, top = opts.top ?? 24, gap = opts.gap ?? 10, nodeW = 14;
  const cols = Math.max(3, ...d.nodes.map((n) => n.col + 1));
  const byCol = Array.from({ length: cols }, (_, c) => d.nodes.filter((n) => n.col === c));
  const maxCount = Math.max(...byCol.map((c) => c.length), 1);
  const plotH = Math.max(opts.minH ?? 420, maxCount * 30);
  const colSum = byCol.map((c) => c.reduce((s, n) => s + n.value, 0));
  const maxSum = Math.max(...colSum, 1);
  const k = (plotH - gap * (maxCount - 1)) / maxSum;
  const xOf = (c: number) => left + (c * (width - left - right - nodeW)) / (cols - 1);
  const laid = new Map<string, LaidNode>();
  byCol.forEach((list, c) => {
    const h = list.reduce((s, n) => s + Math.max(n.value * k, 2), 0) + gap * (list.length - 1);
    let y = top + (plotH - h) / 2;
    for (const n of list) {
      const nh = Math.max(n.value * k, 2);
      laid.set(n.id, { ...n, x: xOf(c), y, h: nh });
      y += nh + gap;
    }
  });
  const order = new Map(d.nodes.map((n, i) => [n.id, i]));
  const outOff = new Map<string, number>();
  const inOff = new Map<string, number>();
  const sorted = [...d.links].sort((a, b) => (order.get(a.to)! - order.get(b.to)!) || (order.get(a.from)! - order.get(b.from)!) || Number(a.pledged) - Number(b.pledged));
  const result: LaidLink[] = [];
  // Offsets at the source follow target order; offsets at the target follow source order.
  const bySource = [...sorted];
  const byTarget = [...d.links].sort((a, b) => (order.get(a.from)! - order.get(b.from)!) || (order.get(a.to)! - order.get(b.to)!) || Number(a.pledged) - Number(b.pledged));
  const sOff = new Map<SankeyLink, number>();
  for (const l of bySource) {
    const s = laid.get(l.from)!;
    const o = outOff.get(l.from) ?? 0;
    sOff.set(l, s.y + o);
    outOff.set(l.from, o + l.value * k);
  }
  for (const l of byTarget) {
    const s = laid.get(l.from)!, t = laid.get(l.to)!;
    const o = inOff.get(l.to) ?? 0;
    const ty = t.y + o;
    inOff.set(l.to, o + l.value * k);
    const sy = sOff.get(l)!;
    const h = Math.max(l.value * k, 0.5);
    const sx = s.x + nodeW, tx = t.x, mx = (sx + tx) / 2;
    const path = `M${sx} ${sy}C${mx} ${sy} ${mx} ${ty} ${tx} ${ty}L${tx} ${ty + h}C${mx} ${ty + h} ${mx} ${sy + h} ${sx} ${sy + h}Z`;
    const color = s.kind === "fund" ? t.color : s.color;
    result.push({ ...l, path, color, sy, ty, h });
  }
  return { nodes: [...laid.values()], links: result, height: top * 2 + plotH, nodeW, cols };
}
